"""One definition for the three tables shared by migrations and lazy initialization."""

import os
from pathlib import Path

import psycopg

ROOMS = "CREATE TABLE IF NOT EXISTS relay_rooms (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL)"
STUDIES = "CREATE TABLE IF NOT EXISTS relay_studies(id bigserial PRIMARY KEY, saved_at timestamptz DEFAULT now(), study jsonb NOT NULL)"
RUNS = "CREATE TABLE IF NOT EXISTS runs(id bigserial PRIMARY KEY, config jsonb, result jsonb)"
PROBES = (
    "SELECT id, revision, payload FROM relay_rooms LIMIT 0",
    "SELECT id, saved_at, study FROM relay_studies LIMIT 0",
    "SELECT id, config, result FROM runs LIMIT 0",
)


def room_path():
    return Path(
        os.environ.get(
            "RELAY_ROOMS_PATH", Path.home() / ".local" / "share" / "relay" / "rooms.db"
        )
    )


def check_schema(db):
    for sql in PROBES:
        db.execute(sql)


def migrate(url):
    # A transaction-scoped lock serializes parallel starts on the same database.
    with psycopg.connect(
        url, connect_timeout=4, options="-c statement_timeout=15000"
    ) as db:
        db.execute("SELECT pg_advisory_xact_lock(193017)")
        for sql in (ROOMS, STUDIES, RUNS):
            db.execute(sql)
        check_schema(db)


if __name__ == "__main__":
    if not os.getenv("DATABASE_URL"):
        raise SystemExit("Set DATABASE_URL to initialize PostgreSQL.")
    try:
        migrate(os.environ["DATABASE_URL"])
    except psycopg.Error:
        raise SystemExit(
            "Database initialization failed. No schema changes were committed."
        ) from None
    print("Relay storage schema verified.")
