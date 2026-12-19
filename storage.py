"""SQLite for local use, or a private PostgreSQL schema shared by Nexora servers."""

import os
import secrets
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool


def database_url():
    secret = os.getenv("NEXORA_DATABASE_FILE")
    if secret:
        url = Path(secret).read_text().strip()
    else:
        url = os.getenv("NEXORA_DATABASE_URL")
    if url is not None and not url.strip():
        raise RuntimeError("Connexion PostgreSQL vide.")
    return url


def postgres_options(url):
    try:
        parsed = urlsplit(url)
        if parsed.scheme not in ("postgres", "postgresql") or not parsed.hostname:
            raise ValueError
        local = parsed.hostname in ("localhost", "127.0.0.1", "::1")
        if parsed.query or parsed.fragment or parsed.path in ("", "/"):
            raise ValueError
    except ValueError:
        raise RuntimeError(
            "URI PostgreSQL invalide. Fournir une URI sans paramètres avec le mot de passe encodé."
        ) from None
    options = dict(row_factory=dict_row, prepare_threshold=None, connect_timeout=10)
    if not local:
        options.update(
            sslmode="verify-full", sslrootcert=os.getenv("NEXORA_CA_FILE", "system")
        )
    return options


class PgTransaction:
    def __init__(self, conn):
        self.conn = conn

    def execute(self, sql, args=()):
        # Only internal SQL with positional ? markers. Values remain bound.
        return self.conn.execute(sql.replace("?", "%s"), args)


class Storage:
    def __init__(self, root, url=None):
        self.root = root
        self.shared = url is not None
        if self.shared:
            self.pool = ConnectionPool(
                url,
                kwargs=postgres_options(url),
                min_size=1,
                max_size=4,
                timeout=15,
                open=True,
                check=ConnectionPool.check_connection,
            )
            try:
                self.pool.wait(timeout=16)
                with self.pool.connection() as conn:
                    conn.execute("SELECT pg_advisory_xact_lock(761932814)")
                    conn.execute(Path(__file__).with_name("postgres.sql").read_text())
                    conn.execute(
                        "INSERT INTO nexora.installation VALUES(1,%s) ON CONFLICT DO NOTHING",
                        (secrets.token_bytes(32),),
                    )
            except Exception:
                self.pool.close()
                raise RuntimeError(
                    "Initialisation PostgreSQL impossible. Vérifiez l’URI, TLS, le réseau et les droits de création du schéma nexora."
                ) from None
        else:
            with self.db() as conn:
                conn.executescript(Path(__file__).with_name("sqlite.sql").read_text())

    @contextmanager
    def db(self, *, snapshot=False):
        if self.shared:
            with self.pool.connection() as conn:
                if snapshot:
                    conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
                conn.execute("SET LOCAL search_path TO pg_catalog, nexora, pg_temp")
                yield PgTransaction(conn)
        else:
            conn = sqlite3.connect(self.root / "studio.db", timeout=15)
            conn.row_factory = sqlite3.Row
            try:
                with conn:
                    if snapshot:
                        conn.execute("BEGIN")
                    yield conn
            finally:
                conn.close()

    def put(self, tx, name, data):
        if self.shared:
            tx.execute("INSERT INTO objects(name,body) VALUES(?,?)", (name, data))
        else:
            (self.root / name).write_bytes(data)

    def get(self, name):
        if not self.shared:
            return (self.root / name).read_bytes()
        with self.db() as conn:
            found = conn.execute(
                "SELECT body FROM objects WHERE name=?", (name,)
            ).fetchone()
        if not found:
            raise FileNotFoundError("Objet absent du stockage partagé")
        return found["body"]
