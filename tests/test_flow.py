import time
from fastapi.testclient import TestClient
from app import app
import pytest


def account(name):
    client = TestClient(app, headers={"x-nexora": "1"})
    r = client.post(
        "/api/auth",
        json=dict(
            email=name + "@example.test", password="local-tests-only", register=True
        ),
    )
    assert r.status_code == 200, r.text
    return client


@pytest.mark.parametrize("classification", [True, False])
def test_flow(classification, monkeypatch):
    client = account("owner" + str(classification))
    other = account("other" + str(classification))
    pid = client.post("/api/projects", json=dict(name="Test")).json()["id"]
    url = "/api/" + pid
    assert other.get(url + "/state").status_code == 404
    assert client.post(
        url + "/members",
        json=dict(
            email="other" + str(classification) + "@example.test", role="lecture"
        ),
    ).is_success
    assert (
        other.post(url + "/files", files={"file": ("data.csv", "x")}).status_code == 403
    )
    raw = "x,group,y\n" + "".join(
        f"{i},{i % 2},{int(i > 49) if classification else i * 2}\n" for i in range(100)
    )
    file = client.post(url + "/files", files={"file": ("data.csv", raw)})
    assert file.is_success, file.text
    config = dict(
        dataset=file.json()["id"],
        target="y",
        metric="F1 macro" if classification else "MAE",
        trials=3,
    )

    def run():
        rr = client.post(url + "/jobs", json=config)
        assert rr.status_code == 202, rr.text
        for _ in range(600):
            job = client.get(url + "/state").json()["jobs"][0]
            if job["state"] in ("failed", "done"):
                break
            time.sleep(0.2)
        assert job["state"] == "done", job["step"]
        return job

    j = run()
    r = j["result"]
    assert len(r["trials"]) == 16 and len(r["schema"]) == 2 and r["run"]
    events = client.get(url + "/flows/" + j["id"]).json()["events"]
    assert events[0]["state"] == "queued" and events[-1]["state"] == "done"
    assert events[-2]["step"] == "Registre MLflow"
    assert events[-1]["n"] == 16
    download = url + "/models/" + j["id"] + "/export"
    assert other.get(download).status_code == 403
    package = client.get(download).content
    assert (
        client.post(
            url + "/models/import", files={"file": ("bad.nexora", package[:-1])}
        ).status_code
        == 422
    )
    import artifacts

    monkeypatch.setattr(artifacts, "fetch", lambda url, limit: package)
    dest = (
        "/api/"
        + client.post("/api/projects", json={"name": "Autre espace"}).json()["id"]
    )
    link = dict(url="https://storage.googleapis.com/backup/test.nexora", kind="model")
    assert other.post(url + "/cloud", json=link).status_code == 403
    restored = client.post(dest + "/cloud", json=link).json()["id"]
    snapshot = client.get(dest + "/state").json()
    assert not snapshot["files"] and snapshot["active"] is None
    assert client.post(dest + "/deploy/" + restored).is_success
    assert other.post(url + "/deploy/" + j["id"]).status_code == 403
    token = client.post(url + "/deploy/" + j["id"]).json()["token"]
    inputs = dict(inputs=dict(x=92, group=0))
    api = TestClient(app, headers={"Authorization": "Bearer " + token})
    p = api.post(url + "/predict", json=inputs)
    assert p.is_success, p.text
    assert (
        client.post(dest + "/predict", json=inputs).json()["prediction"]
        == p.json()["prediction"]
    )
    explained = api.post(
        url + "/predict", json=dict(**inputs, scenario=True, explain=True)
    ).json()
    assert len(explained["effects"]) == 2
    from app import load, ml

    assert (
        load(j["id"], r).predict(ml.pd.DataFrame([inputs["inputs"]])).tolist()[0]
        == p.json()["prediction"]
    )
    assert (
        p.json()["prediction"]
        == client.post(url + "/predict", json=dict(**inputs, scenario=True)).json()[
            "prediction"
        ]
    )
    assert api.post(url + "/predict", json={"inputs": {}}).status_code == 422
    for _ in range(39):
        assert api.post(url + "/predict", json=inputs).is_success
    log = client.get(url + "/monitor").json()
    assert log["total"] == 41 and log["errors"] == 1 and log["drift"][0]["alert"]
    assert client.post(url + "/deploy/stop").is_success
    assert api.post(url + "/predict", json=inputs).status_code == 404
    if classification:
        config.update(parent=j["id"], replay=True)
        again = run()["result"]
        assert again["ranking"] == r["ranking"] and again["split"] == r["split"]


def test_rejected_flow_and_cancel(monkeypatch):
    import app as server

    client = account("operator")
    pid = client.post("/api/projects", json={"name": "Flow"}).json()["id"]
    url = "/api/" + pid
    dataset = client.post(
        url + "/files",
        files={"file": ("x.csv", "x,y\n" + "".join(f"{i},{i}\n" for i in range(60)))},
    ).json()["id"]
    config = dict(dataset=dataset, target="y", metric="F1 macro")
    jid = client.post(url + "/jobs", json=config).json()["id"]
    for _ in range(200):
        log = client.get(url + "/flows/" + jid).json()
        if log["state"] == "failed":
            break
        time.sleep(0.1)
    assert log["state"] == "failed" and log["events"][1]["step"] == "Préparation"
    assert account("outsider").get(url + "/flows/" + jid).status_code == 404
    monkeypatch.setattr(server.pool, "submit", lambda *args: None)
    jid = client.post(url + "/jobs", json=config).json()["id"]
    assert client.post(url + "/cancel/" + jid).is_success
    assert (
        client.get(url + "/flows/" + jid).json()["events"][-1]["state"] == "cancelled"
    )


def test_stream_snapshot_and_revocation():
    import json
    import app as server

    owner = account("flow-owner")
    reader = account("flow-reader")
    pid = owner.post("/api/projects", json={"name": "Journal"}).json()["id"]
    url = "/api/" + pid
    uid = server.uid()
    server.write(
        "INSERT INTO jobs VALUES (?,?,?,?,'queued','En attente',0,NULL,?)",
        uid,
        pid,
        "",
        "{}",
        time.time(),
    )
    path = url + "/flows/" + uid + "/stream"
    assert reader.get(path).status_code == 404
    assert owner.post(
        url + "/members", json={"email": "flow-reader@example.test", "role": "lecture"}
    ).is_success
    from threading import Timer

    timer = Timer(
        0.4,
        lambda: server.write(
            "DELETE FROM members WHERE pid=? AND email=?",
            pid,
            "flow-reader@example.test",
        ),
    )
    timer.start()
    response = reader.get(path)
    timer.join()
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "event: revoked" in response.text
    assert json.loads(response.text.splitlines()[0][6:])["state"] == "queued"
    server.write("UPDATE jobs SET state='running',step='Préparation' WHERE id=?", uid)
    server.write("UPDATE jobs SET step='Référence' WHERE id=?", uid)
    assert owner.post(url + "/cancel/" + uid).is_success
    final = json.loads(owner.get(path).text.splitlines()[0][6:])
    assert final["state"] == "cancelled"
    assert [event["step"] for event in final["events"]] == [
        "En attente",
        "Préparation",
        "Référence",
        "Annulé",
    ]
