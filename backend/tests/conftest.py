import os
import pathlib
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

TEST_DB = os.getenv("TEST_DATABASE_URL", "postgresql://postgres@/studifi_e2e?host=/tmp&port=5433")


@pytest.fixture(scope="session")
def database_url():
    base = TEST_DB.rsplit("/", 1)
    admin_url = TEST_DB.replace("/studifi_e2e", "/postgres")
    subprocess.run(["psql", admin_url, "-q", "-c", "drop database if exists studifi_e2e"], check=True)
    subprocess.run(["psql", admin_url, "-q", "-c", "create database studifi_e2e"], check=True)
    for f in [ROOT / "tests" / "supabase_stub.sql",
              ROOT.parent / "supabase" / "migrations" / "20261113000000_adaptive_learning.sql"]:
        subprocess.run(["psql", TEST_DB, "-q", "-v", "ON_ERROR_STOP=1", "-f", str(f)], check=True,
                       capture_output=True)
    return TEST_DB
