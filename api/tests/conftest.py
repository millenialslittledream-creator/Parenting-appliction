"""Tests run against a throwaway local Postgres, never against Supabase.

docker run -d --name ld-pg -e POSTGRES_PASSWORD=test -p 54329:5432 postgres:17-alpine
"""
import os
import pathlib
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import psycopg
import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "api"))

ADMIN = os.environ.get("TEST_ADMIN_URL", "postgresql://postgres:test@localhost:54329/postgres")
if "supabase" in ADMIN:
    raise RuntimeError("Tests drop their schema. Point TEST_ADMIN_URL at a local database.")
# The API connects as the least-privilege role, exactly as in production.
os.environ["DATABASE_URL"] = ADMIN.replace("postgres:test@", "parenting_app:apptest@")
os.environ["STAFF_CODE"] = "test-staff-code"
os.environ["PASSWORDLESS_LOGIN"] = "on"

from fastapi.testclient import TestClient  # noqa: E402

from main import app  # noqa: E402

MIGRATIONS = sorted((ROOT / "db" / "migrations").glob("*.sql"))
TODAY = datetime.now(ZoneInfo("America/New_York")).date()  # the API default without X-Timezone


@pytest.fixture(autouse=True)
def database():
    with psycopg.connect(ADMIN, autocommit=True) as conn:
        conn.execute("drop schema if exists parenting cascade")
        for path in MIGRATIONS:
            conn.execute("begin")
            conn.execute(path.read_text(encoding="utf-8"))
            conn.execute("commit")
        conn.execute("alter role parenting_app with password 'apptest'")
    yield


class Adult:
    """A browser with its own cookie jar."""

    def __init__(self, email: str | None = None, name: str = "Sam"):
        self.http = TestClient(app)
        self.email = email
        if email:
            self.post("/auth/enter", {"email": email, "name": name})

    def _call(self, method: str, path: str, status: int, **kwargs):
        response = self.http.request(method, f"/api{path}", **kwargs)
        assert response.status_code == status, f"{method} {path}: {response.status_code} {response.text}"
        return response.json()

    def get(self, path, status=200):
        return self._call("GET", path, status)

    def post(self, path, body=None, status=200):
        return self._call("POST", path, status, json=body or {})

    def put(self, path, body=None, status=200):
        return self._call("PUT", path, status, json=body or {})

    def patch(self, path, body=None, status=200):
        return self._call("PATCH", path, status, json=body or {})

    def delete(self, path, status=200):
        return self._call("DELETE", path, status)

    def child(self, name="Maya", months=14):
        return self.post("/profiles", {"kind": "child", "name": name,
                                       "birth_date": str(TODAY - timedelta(days=int(months * 30.44) + 2))})


def link(a: Adult, b: Adult):
    path = a.post("/invites", {"email": b.email})["path"]
    b.post(f"/invites/{path.rsplit('/', 1)[1]}/accept")
