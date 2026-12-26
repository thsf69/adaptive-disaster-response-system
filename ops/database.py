"""Logical backups of Relay's dedicated PostgreSQL database. Use matching PostgreSQL clients."""

import argparse
import os
import subprocess
import tempfile
from pathlib import Path

import psycopg
from psycopg.conninfo import conninfo_to_dict

from backend.storage import check_schema


def _env(url):
    params = conninfo_to_dict(url)
    options = {
        "host",
        "hostaddr",
        "port",
        "user",
        "password",
        "dbname",
        "sslmode",
        "sslcert",
        "sslkey",
        "sslrootcert",
        "connect_timeout",
        "passfile",
    }
    if params.keys() - options or not params.get("dbname"):
        raise ValueError(
            "Provide a named database with standard libpq connection parameters."
        )
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith("PG") and not k.endswith("DATABASE_URL")
    }
    for k, v in params.items():
        env["PGDATABASE" if k == "dbname" else "PG" + k.upper()] = v
    return env


def _run(command, env):
    subprocess.run(
        command, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True
    )


def backup(url, path):
    env = _env(url)
    with psycopg.connect(url, connect_timeout=4) as db:
        check_schema(db)
    # Stage on the same filesystem. A failed dump cannot replace a good backup.
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        staged = Path(tmp) / "relay.dump"
        _run(
            [
                "pg_dump",
                "--no-password",
                "--format=custom",
                "--no-owner",
                "--no-acl",
                "--file",
                str(staged),
            ],
            env,
        )
        staged.chmod(0o600)
        _run(["pg_restore", "--list", str(staged)], env)
        os.link(staged, path)


def restore(url, path):
    env = _env(url)
    with psycopg.connect(url, connect_timeout=4) as db:
        populated = db.execute("""SELECT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
            WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema')""").fetchone()[
            0
        ]
        if populated:
            raise ValueError("Recovery requires a new empty database.")
    _run(
        [
            "pg_restore",
            "--no-password",
            "--single-transaction",
            "--no-owner",
            "--no-acl",
            "--dbname",
            env["PGDATABASE"],
            str(path.resolve()),
        ],
        env,
    )
    with psycopg.connect(url, connect_timeout=4) as db:
        check_schema(db)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("backup", "restore"))
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    source = args.action == "backup"
    key = "DATABASE_URL" if source else "RESTORE_DATABASE_URL"
    if not os.getenv(key):
        raise SystemExit("Set " + key + " first.")
    try:
        (backup if source else restore)(os.environ[key], args.path)
    except (OSError, psycopg.Error, subprocess.CalledProcessError, ValueError) as error:
        raise SystemExit(
            str(error)
            if isinstance(error, ValueError)
            else "Operation failed. Check the PostgreSQL clients, database permissions and backup path."
        ) from None
    print("Backup verified." if source else "Recovery complete. Relay schema verified.")
