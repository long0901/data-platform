import os
import urllib.request
import json
import pytest

METABASE_URL = os.getenv("METABASE_URL", "http://127.0.0.1:3020")
ADMIN_EMAIL = os.getenv("METABASE_ADMIN_EMAIL", "admin@example.com")
ADMIN_PASSWORD = os.getenv("METABASE_ADMIN_PASSWORD")
if not ADMIN_PASSWORD:
    raise RuntimeError("METABASE_ADMIN_PASSWORD is required in environment")


def test_metabase_health():
    req = urllib.request.Request(f"{METABASE_URL}/api/health")
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200
        data = json.loads(resp.read().decode())
        assert data.get("status") == "ok"


def test_metabase_admin_login():
    payload = json.dumps({"username": ADMIN_EMAIL, "password": ADMIN_PASSWORD}).encode()
    req = urllib.request.Request(
        f"{METABASE_URL}/api/session",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200
        data = json.loads(resp.read().decode())
        assert "id" in data
