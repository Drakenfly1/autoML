import hashlib
import pytest
from storage import Storage, postgres_options, database_url
from configure_supabase import prepare


def test_secret_and_tls(tmp_path, monkeypatch):
    uri = prepare(
        "postgresql://postgres.demo:[YOUR-PASSWORD]@aws-0.eu.pooler.supabase.com:5432/postgres",
        "a?@#%",
    )
    assert "a%3F%40%23%25" in uri
    assert postgres_options(uri)["sslmode"] == "verify-full"
    secret = tmp_path / "db-url"
    monkeypatch.setenv("NEXORA_DATABASE_FILE", str(secret))
    with pytest.raises(FileNotFoundError):
        database_url()
    secret.write_text("  ")
    with pytest.raises(RuntimeError):
        database_url()
    secret.write_text(uri)
    assert database_url() == uri
    with pytest.raises(RuntimeError):
        postgres_options(uri + "?sslmode=disable")


def test_migration(tmp_path):
    from migrate import migrate

    url = database_url()
    if not url:
        pytest.skip("Requires a disposable PostgreSQL database")
    import psycopg
    import secrets

    name = "migration_" + secrets.token_hex(6)
    with psycopg.connect(url, autocommit=True) as admin:
        admin.execute("CREATE DATABASE " + name)
        try:
            source = Storage(tmp_path)
            fid = "b" * 32
            raw = b"first,last\n"
            with source.db() as con:
                con.execute(
                    "INSERT INTO files VALUES (?,?,?,?,?)",
                    (fid, "test", "source.csv", hashlib.sha256(raw).hexdigest(), "{}"),
                )
                con.execute("INSERT INTO users VALUES ('test','hash')")
            (tmp_path / fid).write_bytes(b"changed")
            destination = url.rsplit("/", 1)[0] + "/" + name
            remote = Storage(tmp_path, destination)
            try:
                with pytest.raises(ValueError, match="Empreinte"):
                    migrate(remote)
                with remote.db() as con:
                    assert con.execute("SELECT * FROM users").fetchone() is None
                (tmp_path / fid).write_bytes(raw)
                assert migrate(remote)["files"] == 1
                with pytest.raises(RuntimeError, match="non vide"):
                    migrate(remote)
                assert remote.get(fid) == raw
                assert (tmp_path / fid).read_bytes() == raw
            finally:
                remote.pool.close()
        finally:
            admin.execute("DROP DATABASE " + name)
