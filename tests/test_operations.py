import os
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import make_conninfo

from backend.main import app
from backend.storage import migrate
from ops.database import backup, restore

client = TestClient(app)


@pytest.fixture
def local(monkeypatch, tmp_path):
    path = tmp_path / "rooms.sqlite"
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("RELAY_ROOMS_PATH", str(path))
    return path


def test_local_check_is_read_only_and_uncached(local):
    assert client.get("/healthz").json() == {"status": "alive", "version": "19.0"}
    data = client.get("/readyz")
    assert data.status_code == 200 and data.json()["storage"] == "SQLite"
    assert data.headers["Cache-Control"] == "no-store"
    assert not local.exists()
    local.write_bytes(b"corrupt file")
    assert client.get("/readyz").status_code == 503
    assert client.get("/healthz").status_code == 200


def test_no_secrets_or_file_names_in_failed_checks(monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL", "postgresql://relay:private-value@127.0.0.1:1/relay"
    )
    response = client.get("/readyz")
    assert response.status_code == 503 and response.json()["status"] == "unavailable"
    assert "private-value" not in response.text and "127.0.0.1" not in response.text


def test_http_metrics_exclude_probes_and_track_errors(local):
    before = client.get("/readyz").json()
    client.get("/healthz")
    client.get("/metrics")
    client.get("/not-a-route?name=dummy")
    assert client.get("/api/studies").status_code == 503
    data = client.get("/readyz").json()
    assert data["requests"] == before["requests"] + 2
    assert data["failures"] == before["failures"] + 1
    metrics = client.get("/metrics")
    assert metrics.status_code == 200
    assert "relay_http_requests_total " + str(data["requests"]) + "\n" in metrics.text
    assert "dummy" not in metrics.text


@pytest.fixture
def pg():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Needs disposable PostgreSQL")
    names = []

    def provision():
        name = "test_relay_" + uuid4().hex
        with psycopg.connect(url, autocommit=True) as conn:
            conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        names.append(name)
        return make_conninfo(url, dbname=name)

    try:
        yield provision
    finally:
        with psycopg.connect(url, autocommit=True) as conn:
            for name in names:
                conn.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))


def test_migrate_backup_recover_and_check_database(pg, tmp_path, monkeypatch):
    source = pg()
    monkeypatch.setenv("DATABASE_URL", source)
    assert client.get("/readyz").status_code == 503
    migrate(source)
    with psycopg.connect(source) as db:
        db.execute("insert into relay_rooms values ('demo',2,'{}')")
        db.execute("insert into relay_studies(study) values ('{}')")
        db.execute("insert into runs(config,result) values ('{}','{}')")
    migrate(source)
    response = client.get("/readyz")
    assert response.status_code == 200 and response.json()["storage"] == "PostgreSQL"
    path = tmp_path / "verified.dump"
    backup(source, path)
    assert path.stat().st_mode & 0o777 == 0o600
    with pytest.raises(FileExistsError):
        backup(source, path)
    with pytest.raises(ValueError, match="empty"):
        restore(source, path)
    dest = pg()
    restore(dest, path)
    with psycopg.connect(dest) as db:
        assert db.execute(
            "select revision from relay_rooms where id='demo'"
        ).fetchone() == (2,)
        assert db.execute("select study from relay_studies").fetchone() == ({},)
        assert db.execute("select config,result from runs").fetchone() == ({}, {})
        assert db.execute(
            "insert into runs default values returning id"
        ).fetchone() == (2,)


def test_incompatible_schema_rolls_back_migration(pg):
    url = pg()
    with psycopg.connect(url) as db:
        db.execute("create table runs(bad integer)")
    with pytest.raises(psycopg.errors.UndefinedColumn):
        migrate(url)
    with psycopg.connect(url) as db:
        assert db.execute("select to_regclass('relay_rooms')").fetchone() == (None,)
