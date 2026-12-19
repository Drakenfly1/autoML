import os

for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[key] = "1"
from pathlib import Path
import secrets, sqlite3, time, json, hashlib, logging, math
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
from typing import Literal
from fastapi import FastAPI, Request, Response, HTTPException, Depends, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
import engine as ml
import artifacts

root = Path(os.getenv("NEXORA_HOME", "var")).resolve()
root.mkdir(exist_ok=True, parents=True)
app = FastAPI(title="Nexora AI", version="1.0")
pool = ThreadPoolExecutor(1)
passwords = PasswordHasher()


def uid():
    return secrets.token_hex(16)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def require(ok, msg="Accès refusé", code=403):
    if not ok:
        raise HTTPException(code, msg)


@contextmanager
def db():
    con = sqlite3.connect(root / "studio.db", timeout=15)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()


def rows(sql, *args):
    with db() as con:
        return [dict(r) for r in con.execute(sql, args)]


def write(sql, *args):
    with db() as con:
        return con.execute(sql, args).rowcount


with db() as con:
    con.executescript("""
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY,hash TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,email TEXT,expires REAL);
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT,owner TEXT,active TEXT,key TEXT);
 CREATE TABLE IF NOT EXISTS members(pid TEXT,email TEXT,role TEXT,PRIMARY KEY(pid,email));
 CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,pid TEXT,name TEXT,hash TEXT,profile TEXT);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,pid TEXT,dataset TEXT,config TEXT,state TEXT,step TEXT,n INTEGER,result TEXT,created REAL);
 CREATE TABLE IF NOT EXISTS events(pid TEXT,job TEXT,ts REAL,ms REAL,bins TEXT,status INTEGER);
 CREATE INDEX IF NOT EXISTS by_job ON events(job,ts);
 CREATE TABLE IF NOT EXISTS audit(pid TEXT,email TEXT,action TEXT,ts REAL);
 CREATE TABLE IF NOT EXISTS installation(id INTEGER PRIMARY KEY, signing_key BLOB);
 INSERT OR IGNORE INTO installation VALUES (1,randomblob(32));
 CREATE TABLE IF NOT EXISTS flow_log(jid TEXT,state TEXT,step TEXT,n INTEGER,ts REAL);
 CREATE INDEX IF NOT EXISTS by_flow ON flow_log(jid);
 CREATE TRIGGER IF NOT EXISTS flow_created AFTER INSERT ON jobs BEGIN
   INSERT INTO flow_log VALUES (NEW.id,NEW.state,NEW.step,NEW.n,NEW.created);
 END;
 CREATE TRIGGER IF NOT EXISTS flow_changed AFTER UPDATE OF step,state,n ON jobs BEGIN
   INSERT INTO flow_log VALUES (NEW.id,NEW.state,NEW.step,NEW.n,(julianday('now')-2440587.5)*86400);
 END;
 UPDATE jobs SET state='failed',step='Serveur redémarré' WHERE state IN ('queued','running');
 """)


@app.middleware("http")
async def guard(req: Request, next):
    if req.method == "POST" and not (
        req.headers.get("x-nexora") == "1"
        or req.headers.get("authorization", "").startswith("Bearer ")
    ):
        return Response(status_code=403)
    res = await next(req)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["X-Frame-Options"] = "DENY"
    res.headers["Cache-Control"] = "no-store"
    return res


def user(req: Request):
    found = rows(
        "SELECT email FROM sessions WHERE token=? AND expires>?",
        digest(req.cookies.get("nx", "")),
        time.time(),
    )
    require(found, "Connexion requise", 401)
    return found[0]["email"]


class Login(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=200)
    password: str = Field(min_length=10, max_length=200)
    create_account: bool = Field(default=False, alias="register")


@app.post("/api/auth")
def auth(data: Login, response: Response):
    email = data.email.lower()
    if data.create_account:
        require(
            write(
                "INSERT OR IGNORE INTO users VALUES (?,?)",
                email,
                passwords.hash(data.password),
            ),
            "Adresse déjà utilisée",
            409,
        )
    else:
        found = rows("SELECT hash FROM users WHERE email=?", email)
        try:
            require(
                found and passwords.verify(found[0]["hash"], data.password),
                "Identifiants invalides",
                401,
            )
        except VerifyMismatchError:
            raise HTTPException(401, "Identifiants invalides")
    token = secrets.token_urlsafe(32)
    write(
        "INSERT INTO sessions VALUES (?,?,?)", digest(token), email, time.time() + 86400
    )
    response.set_cookie(
        "nx",
        token,
        max_age=86400,
        httponly=True,
        samesite="strict",
        secure=os.getenv("HTTPS") == "1",
    )
    return dict(email=email)


@app.post("/api/logout")
def logout(req: Request, response: Response):
    write("DELETE FROM sessions WHERE token=?", digest(req.cookies.get("nx", "")))
    response.delete_cookie("nx")
    return {}


@app.get("/api/me")
def me(email=Depends(user)):
    return dict(
        email=email,
        projects=rows(
            "SELECT id,name,role FROM projects JOIN members ON projects.id=members.pid WHERE email=?",
            email,
        ),
    )


class Project(BaseModel):
    name: str = Field(min_length=1, max_length=65)


@app.post("/api/projects")
def create(data: Project, email=Depends(user)):
    pid = uid()
    require(data.name.strip(), "Nom requis", 422)
    with db() as con:
        con.execute(
            "INSERT INTO projects VALUES (?,?,?,NULL,NULL)", (pid, data.name, email)
        )
        con.execute("INSERT INTO members VALUES (?,?,?)", (pid, email, "admin"))
    return dict(id=pid)


def access(pid: str, email=Depends(user)):
    found = rows("SELECT role,email FROM members WHERE pid=? AND email=?", pid, email)
    require(found, "Projet introuvable", 404)
    return found[0]


def edit(member=Depends(access)):
    require(member["role"] != "lecture")
    return member


def admin(member=Depends(access)):
    require(member["role"] == "admin")
    return member


def audit(pid, m, action):
    write("INSERT INTO audit VALUES (?,?,?,?)", pid, m["email"], action, time.time())


class Member(BaseModel):
    email: str
    role: Literal["édition", "lecture", "retirer"]


@app.post("/api/{pid}/members")
def share(pid: str, data: Member, m=Depends(admin)):
    email = data.email.lower()
    require(
        email != m["email"] and rows("SELECT 1 FROM users WHERE email=?", email),
        "Sélectionnez un autre compte existant",
        422,
    )
    if data.role == "retirer":
        write("DELETE FROM members WHERE pid=? AND email=?", pid, email)
    else:
        write("INSERT OR REPLACE INTO members VALUES (?,?,?)", pid, email, data.role)
    audit(pid, m, data.role + " · " + email)
    return {}


@app.get("/api/{pid}/state")
def state(pid: str, m=Depends(access)):
    files = rows("SELECT * FROM files WHERE pid=? ORDER BY rowid DESC", pid)
    for f in files:
        f["profile"] = json.loads(f["profile"])
    jobs = rows("SELECT * FROM jobs WHERE pid=? ORDER BY created DESC", pid)
    for j in jobs:
        j["config"] = json.loads(j["config"])
        if j["result"]:
            j["result"] = json.loads(j["result"])
    return dict(
        files=files,
        jobs=jobs,
        active=rows("SELECT active FROM projects WHERE id=?", pid)[0]["active"],
        members=rows("SELECT email,role FROM members WHERE pid=?", pid)
        if m["role"] == "admin"
        else [],
        audit=rows("SELECT * FROM audit WHERE pid=? ORDER BY ts DESC LIMIT 30", pid)
        if m["role"] == "admin"
        else [],
    )


@app.post("/api/{pid}/files")
def upload(pid: str, file: UploadFile, m=Depends(edit)):
    require(bool(file.filename), "Fichier requis", 422)
    return store_csv(pid, file.filename, file.file.read(artifacts.MAX_CSV + 1), m)


def store_csv(pid, filename, raw, m):
    require(len(raw) <= 20000000, "Limite de 20 Mo", 413)
    try:
        profile = ml.profile(ml.parse(raw))
    except (ValueError, IndexError, StopIteration, ml.csv.Error) as exc:
        raise HTTPException(422, "CSV UTF-8 invalide. " + str(exc)[:180])
    fid = uid()
    (root / fid).write_bytes(raw)
    write(
        "INSERT INTO files VALUES (?,?,?,?,?)",
        fid,
        pid,
        filename,
        hashlib.sha256(raw).hexdigest(),
        json.dumps(profile, allow_nan=False),
    )
    audit(pid, m, "Import · " + filename)
    return dict(id=fid)


class Config(BaseModel):
    dataset: str
    target: str
    metric: Literal["F1 macro", "Rappel équilibré", "MAE", "RMSE"]
    exclude: list[str] = []
    trials: int = Field(default=4, ge=3, le=30)
    folds: Literal[3, 5] = 3
    penalty: float = Field(default=0, ge=0, le=2)
    seed: int = Field(default=42, ge=0, le=2147483647)
    parent: str | None = None
    replay: bool = False


class Cancelled(Exception):
    pass


def worker(jid, c, previous):
    def report(step, n):
        if not write(
            "UPDATE jobs SET step=?,n=? WHERE id=? AND state='running'", step, n, jid
        ):
            raise Cancelled

    if not write(
        "UPDATE jobs SET state='running',step='Préparation' WHERE id=? AND state='queued'",
        jid,
    ):
        return
    try:
        raw = (root / c["dataset"]).read_bytes()
        require(hashlib.sha256(raw).hexdigest() == c["hash"], "Empreinte invalide")
        path = root / (jid + ".model")
        result = ml.train(ml.parse(raw), c, path, report, previous)
        report("Registre MLflow", len(result["trials"]))
        result.update(ml.register(root, jid, path, result, c))
        write(
            "UPDATE jobs SET state='done',step='Terminé',result=? WHERE id=? AND state='running'",
            json.dumps(result, allow_nan=False),
            jid,
        )
    except Cancelled:
        return
    except Exception as e:
        logging.exception("Entraînement %s", jid)
        write(
            "UPDATE jobs SET state='failed',step=? WHERE id=? AND state='running'",
            str(e)[:250]
            if isinstance(e, ValueError)
            else "Erreur interne · consulter les journaux",
            jid,
        )


def job(pid, jid):
    found = rows("SELECT * FROM jobs WHERE pid=? AND id=? AND state='done'", pid, jid)
    require(found, "Version introuvable", 404)
    return json.loads(found[0]["config"]), json.loads(found[0]["result"])


@app.post("/api/{pid}/jobs", status_code=202)
def launch(pid: str, data: Config, m=Depends(edit)):
    c = data.model_dump()
    prev = None
    if data.parent:
        old, result = job(pid, data.parent)
        if data.replay:
            c = dict(old, parent=data.parent, replay=True)
            prev = result["trials"]
    require(not data.replay or prev, "Version initiale requise", 422)
    files = rows(
        "SELECT profile,hash FROM files WHERE pid=? AND id=?", pid, c["dataset"]
    )
    require(files, "Données introuvables", 404)
    c["hash"] = files[0]["hash"]
    names = {f["name"] for f in json.loads(files[0]["profile"])["columns"]}
    require(
        c["target"] in names and set(c["exclude"]) <= names - {c["target"]},
        "Colonnes invalides",
        422,
    )
    jid = uid()
    write(
        "INSERT INTO jobs VALUES (?,?,?,?,'queued','En attente',0,NULL,?)",
        jid,
        pid,
        c["dataset"],
        json.dumps(c),
        time.time(),
    )
    pool.submit(worker, jid, c, prev)
    audit(pid, m, "Expérience · " + jid)
    return dict(id=jid)


@app.post("/api/{pid}/cancel/{jid}")
def cancel(pid: str, jid: str, m=Depends(edit)):
    require(
        write(
            "UPDATE jobs SET state='cancelled',step='Annulé' WHERE pid=? AND id=? AND state IN ('queued','running')",
            pid,
            jid,
        ),
        "Expérience terminée",
        409,
    )
    audit(pid, m, "Annulation · " + jid)
    return {}


def load(jid, r):
    path = root / (jid + ".model")
    require(
        hashlib.sha256(path.read_bytes()).hexdigest() == r["digest"],
        "Pipeline altéré",
        503,
    )
    return ml.joblib.load(path)


@app.post("/api/{pid}/deploy/{jid}")
def deploy(pid: str, jid: str, m=Depends(admin)):
    if jid == "stop":
        write("UPDATE projects SET active=NULL,key=NULL WHERE id=?", pid)
        audit(pid, m, "Arrêt")
        return {}
    c, r = job(pid, jid)
    require(r["eligible"], "La référence reste meilleure", 409)
    load(jid, r).predict(ml.pd.DataFrame([{f["name"]: f["base"] for f in r["schema"]}]))
    token = secrets.token_urlsafe(32)
    write("UPDATE projects SET active=?,key=? WHERE id=?", jid, digest(token), pid)
    audit(pid, m, "Activation · " + jid)
    return dict(token=token)


class Inputs(BaseModel):
    inputs: dict[str, float | str | None]
    scenario: bool = False
    explain: bool = False


@app.post("/api/{pid}/predict")
def predict(pid: str, data: Inputs, req: Request):
    row = rows("SELECT active,key FROM projects WHERE id=?", pid)
    require(row and row[0]["active"], "Service inactif", 404)
    if "authorization" in req.headers:
        require(
            secrets.compare_digest(
                digest(req.headers["authorization"].removeprefix("Bearer ")),
                row[0]["key"],
            )
        )
    else:
        access(pid, user(req))
    jid = row[0]["active"]
    start = time.perf_counter()
    status = 422
    bins = None
    try:
        c, r = job(pid, jid)
        schema = r["schema"]
        names = [f["name"] for f in schema]
        require(set(data.inputs) == set(names), "Colonnes incompatibles", 422)
        line = {}
        for f in schema:
            v = data.inputs[f["name"]]
            if v is None:
                v = ml.np.nan
            elif f["num"]:
                try:
                    v = float(v)
                except ValueError:
                    raise HTTPException(422, "Nombre attendu")
                require(math.isfinite(v), "Nombre invalide", 422)
            else:
                v = str(v)
            line[f["name"]] = v
        pipe = load(jid, r)
        frame = ml.pd.DataFrame([line])
        pred = pipe.predict(frame).tolist()[0]
        probs = (
            dict(zip(pipe.classes_.tolist(), pipe.predict_proba(frame)[0].tolist()))
            if hasattr(pipe, "predict_proba")
            else {}
        )
        bins = json.dumps([ml.bucket(f, line[f["name"]]) for f in schema])
        effects = ml.local_effects(pipe, schema, line, pred) if data.explain else []
        status = 200
        return dict(version=jid, prediction=pred, probabilities=probs, effects=effects)
    except HTTPException as exc:
        status = exc.status_code
        raise
    except Exception:
        status = 500
        raise
    finally:
        if not data.scenario:
            write(
                "INSERT INTO events VALUES (?,?,?,?,?,?)",
                pid,
                jid,
                time.time(),
                (time.perf_counter() - start) * 1000,
                bins,
                status,
            )


@app.get("/api/{pid}/monitor")
def monitor(pid: str, m=Depends(access)):
    jid = rows("SELECT active FROM projects WHERE id=?", pid)[0]["active"]
    _, r = job(pid, jid)
    logs = rows(
        "SELECT ts,ms,status FROM events WHERE pid=? AND job=? ORDER BY ts DESC LIMIT 1000",
        pid,
        jid,
    )
    sample = rows(
        "SELECT bins FROM events WHERE pid=? AND job=? AND status=200 ORDER BY ts DESC LIMIT 40",
        pid,
        jid,
    )
    return dict(
        logs=logs[:30],
        total=len(logs),
        errors=sum(l["status"] != 200 for l in logs),
        p95=float(ml.np.percentile([l["ms"] for l in logs], 95)) if logs else None,
        drift=ml.drift(r["schema"], [json.loads(l["bins"]) for l in sample]),
    )


@app.get("/api/{pid}/flows/{jid}")
def flow(pid: str, jid: str, m=Depends(access)):
    with db() as con:
        con.execute("BEGIN")
        job_row = con.execute(
            "SELECT id,state,step,n,created FROM jobs WHERE pid=? AND id=?", (pid, jid)
        ).fetchone()
        require(job_row, "Exécution introuvable", 404)
        events = con.execute(
            "SELECT state,step,n,ts FROM flow_log WHERE jid=? ORDER BY rowid", (jid,)
        )
        return dict(**job_row, events=[dict(e) for e in events], now=time.time())


@app.get("/api/{pid}/flows/{jid}/stream")
def flow_stream(pid: str, jid: str, req: Request, m=Depends(access)):
    """Bounded snapshots allow reconnection without losing short-lived trials."""
    initial = flow(pid, jid, m)

    token = digest(req.cookies.get("nx", ""))

    def snapshots():
        snapshot = initial
        while True:
            yield "data: " + json.dumps(snapshot) + "\n\n"
            if snapshot["state"] not in ("queued", "running"):
                return
            heartbeat = time.monotonic() + 4
            cursor = (snapshot["state"], snapshot["step"], snapshot["n"])
            while True:
                time.sleep(0.12)
                # Check session and project on each poll. Only read the journal
                # when the worker has advanced or a heartbeat is due.
                with db() as con:
                    current = con.execute(
                        """SELECT j.state,j.step,j.n FROM jobs j
                        JOIN members m ON m.pid=j.pid
                        JOIN sessions s ON s.email=m.email
                        WHERE j.pid=? AND j.id=? AND s.token=? AND s.expires>?""",
                        (pid, jid, token, time.time()),
                    ).fetchone()
                if current is None:
                    yield "event: revoked\ndata: {}\n\n"
                    return
                if tuple(current) != cursor or time.monotonic() >= heartbeat:
                    snapshot = flow(pid, jid, m)
                    break

    return StreamingResponse(
        snapshots(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


def signing_key():
    return rows("SELECT signing_key FROM installation WHERE id=1")[0]["signing_key"]


@app.get("/api/{pid}/models/{jid}/export")
def export_model(pid: str, jid: str, m=Depends(admin)):
    c, r = job(pid, jid)
    raw = artifacts.pack(signing_key(), c, r, (root / (jid + ".model")).read_bytes())
    audit(pid, m, "Export de modèle · " + jid)
    return Response(
        raw,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{jid}.nexora"'},
    )


def restore(pid, m, raw):
    require(len(raw) <= artifacts.MAX_MODEL, "Limite de 100 Mo", 413)
    c, r, binary = artifacts.unpack(signing_key(), raw)
    # Never reuse source project IDs to read data in the destination.
    match = rows("SELECT id FROM files WHERE pid=? AND hash=?", pid, c["hash"])
    dataset = match[0]["id"] if match else ""
    c.update(dataset=dataset, parent=None, replay=False)
    jid = uid()
    path = root / (jid + ".model")
    path.write_bytes(binary)
    try:
        load(jid, r).predict(
            ml.pd.DataFrame([{f["name"]: f["base"] for f in r["schema"]}])
        )
        write(
            "INSERT INTO jobs VALUES (?,?,?,?,'done','Modèle importé',?,?,?)",
            jid,
            pid,
            dataset,
            json.dumps(c),
            len(r["trials"]),
            json.dumps(r),
            time.time(),
        )
    except Exception:
        path.unlink(missing_ok=True)
        raise HTTPException(
            422, "Ce pipeline ne peut pas être chargé sur cette installation."
        ) from None
    audit(pid, m, "Import de modèle · " + jid)
    return dict(id=jid)


@app.post("/api/{pid}/models/import")
def import_model(pid: str, file: UploadFile, m=Depends(admin)):
    return restore(pid, m, file.file.read(artifacts.MAX_MODEL + 1))


class CloudSource(BaseModel):
    url: str = Field(max_length=8192)
    kind: Literal["csv", "model"]
    name: str = Field(default="cloud.csv", max_length=120)


@app.post("/api/{pid}/cloud")
def cloud(pid: str, data: CloudSource, m=Depends(edit)):
    model = data.kind == "model"
    if model:
        require(m["role"] == "admin")
    raw = artifacts.fetch(data.url, artifacts.MAX_MODEL if model else artifacts.MAX_CSV)
    if model:
        return restore(pid, m, raw)
    return store_csv(pid, data.name.strip() or "cloud.csv", raw, m)


app.mount("/", StaticFiles(directory="web", html=True))
