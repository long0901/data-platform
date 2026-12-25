"""Dynamic Connections Registry — quản lý kết nối DB nguồn qua UI & .connections.json.

Lưu trữ dùng chung tại `<workspace_dir>/.connections.json` (mount chung giữa platform-api
và airflow-scheduler) để thay đổi có hiệu lực ngay mà không cần restart container.
Mật khẩu được mã hóa authenticated-encryption (PBKDF2-HMAC-SHA256 + SHA256-CTR + HMAC-SHA256)
trước khi ghi xuống đĩa và KHÔNG BAO GIỜ trả về plaintext qua API.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

from app.core.config import get_settings

CONNECTION_NAME_RE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")
VALID_DB_TYPES = {"postgres", "mysql", "mssql"}
DEFAULT_PORTS: dict[str, int] = {
    "postgres": 5432,
    "mysql": 3306,
    "mssql": 1433,
}
_ENC_PREFIX = "enc:v1:"
_SYSTEM_CA_BUNDLE = "/etc/ssl/certs/ca-certificates.crt"


def _encryption_secret() -> bytes:
    raw = (
        os.environ.get("PLATFORM_CONNECTION_KEY")
        or os.environ.get("AIRFLOW__CORE__FERNET_KEY")
        or os.environ.get("PLATFORM_API_TOKEN")
        or "data-platform-local-conn-key-v1"
    )
    return raw.encode("utf-8")


def _derive_keys(salt: bytes) -> tuple[bytes, bytes]:
    material = hashlib.pbkdf2_hmac("sha256", _encryption_secret(), salt, 60_000, dklen=64)
    return material[:32], material[32:]


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    blocks = bytearray()
    counter = 0
    while len(blocks) < length:
        blocks.extend(hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest())
        counter += 1
    return bytes(blocks[:length])


def encrypt_secret(plaintext: str) -> str:
    if not plaintext:
        return ""
    salt = os.urandom(16)
    nonce = os.urandom(16)
    enc_key, mac_key = _derive_keys(salt)
    data = plaintext.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(data))
    ct = bytes(a ^ b for a, b in zip(data, stream, strict=True))
    tag = hmac.new(mac_key, salt + nonce + ct, hashlib.sha256).digest()
    token = base64.urlsafe_b64encode(salt + nonce + tag + ct).decode("ascii")
    return f"{_ENC_PREFIX}{token}"


def decrypt_secret(stored: str) -> str:
    if not stored:
        return ""
    if not stored.startswith(_ENC_PREFIX):
        return stored
    raw = base64.urlsafe_b64decode(stored[len(_ENC_PREFIX) :].encode("ascii"))
    if len(raw) < 64:
        raise ValueError("Corrupted encrypted secret")
    salt, nonce, tag, ct = raw[:16], raw[16:32], raw[32:64], raw[64:]
    enc_key, mac_key = _derive_keys(salt)
    expected = hmac.new(mac_key, salt + nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected):
        raise ValueError("Invalid secret signature — check PLATFORM_CONNECTION_KEY")
    stream = _keystream(enc_key, nonce, len(ct))
    pt = bytes(a ^ b for a, b in zip(ct, stream, strict=True))
    return pt.decode("utf-8")


def _connections_file() -> Path:
    return Path(get_settings().workspace_dir) / ".connections.json"


def _load_raw_store() -> dict[str, dict[str, Any]]:
    path = _connections_file()
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {k: v for k, v in data.items() if isinstance(k, str) and isinstance(v, dict)}
    except Exception:
        return {}
    return {}


def _save_raw_store(records: dict[str, dict[str, Any]]) -> None:
    path = _connections_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(dir=str(path.parent), prefix=".connections_", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.chmod(tmp_path, 0o664)
        except OSError:
            pass
        os.replace(tmp_path, path)
    except Exception:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)
        raise


def build_sqlalchemy_url(
    db_type: str,
    host: str,
    port: int,
    database: str,
    username: str,
    password: str,
    ssl: bool = False,
) -> str:
    driver_map = {
        "postgres": "postgresql+psycopg2",
        "mysql": "mysql+pymysql",
        "mssql": "mssql+pymssql",
    }
    driver = driver_map.get(db_type)
    if not driver:
        raise ValueError(f"Unsupported db_type '{db_type}' (allowed: {sorted(VALID_DB_TYPES)})")
    user_enc = quote_plus(username)
    pass_enc = quote_plus(password)
    db_enc = quote_plus(database)
    base = f"{driver}://{user_enc}:{pass_enc}@{host}:{int(port)}/{db_enc}"
    if ssl:
        if db_type == "postgres":
            return f"{base}?sslmode=require"
        if db_type == "mysql":
            return f"{base}?ssl_ca={quote_plus(_SYSTEM_CA_BUNDLE)}"
    return base


def env_var_for(name: str) -> str:
    return f"PLATFORM_CONN_{name.upper()}"


def list_connection_names() -> list[str]:
    names = set(get_settings().known_connections())
    names.update(_load_raw_store().keys())
    return sorted(names)


def list_connections(source_counts: dict[str, int] | None = None) -> list[dict[str, Any]]:
    counts = source_counts or {}
    store = _load_raw_store()
    env_only = get_settings().known_connections() - set(store.keys())
    items: list[dict[str, Any]] = []

    for name, rec in sorted(store.items()):
        items.append(
            {
                "name": name,
                "db_type": rec.get("db_type", "postgres"),
                "host": rec.get("host", ""),
                "port": int(rec.get("port") or DEFAULT_PORTS.get(rec.get("db_type", "postgres"), 5432)),
                "database": rec.get("database", ""),
                "username": rec.get("username", ""),
                "ssl": bool(rec.get("ssl", False)),
                "has_password": bool(rec.get("password_enc")),
                "managed": True,
                "source_count": counts.get(name, 0),
                "updated_at": rec.get("updated_at"),
            }
        )

    for name in sorted(env_only):
        items.append(
            {
                "name": name,
                "db_type": "env",
                "host": "",
                "port": 0,
                "database": "",
                "username": "",
                "ssl": False,
                "has_password": True,
                "managed": False,
                "source_count": counts.get(name, 0),
                "updated_at": None,
            }
        )

    return items


def _validate_connection_payload(
    name: str,
    db_type: str,
    host: str,
    port: int,
    database: str,
    username: str,
) -> None:
    if not CONNECTION_NAME_RE.match(name):
        raise ValueError(
            f"Invalid connection name '{name}': must be lowercase snake_case (a-z, 0-9, _), starting with letter or '_', max 63 chars."
        )
    if db_type not in VALID_DB_TYPES:
        raise ValueError(f"Unsupported db_type '{db_type}'. Allowed: {', '.join(sorted(VALID_DB_TYPES))}.")
    if not host.strip():
        raise ValueError("Host is required.")
    if not (1 <= int(port) <= 65535):
        raise ValueError(f"Invalid port '{port}' (must be between 1 and 65535).")
    if not database.strip():
        raise ValueError("Database name is required.")
    if not username.strip():
        raise ValueError("Username is required.")


def create_connection(
    *,
    name: str,
    db_type: str,
    host: str,
    port: int,
    database: str,
    username: str,
    password: str,
    ssl: bool = False,
) -> dict[str, Any]:
    clean_name = name.strip().lower()
    _validate_connection_payload(clean_name, db_type, host, port, database, username)
    store = _load_raw_store()
    if clean_name in store or clean_name in get_settings().known_connections():
        raise ValueError(f"Connection '{clean_name}' already exists.")
    if not password:
        raise ValueError("Password is required when creating a new connection.")

    now = datetime.now(UTC).isoformat()
    store[clean_name] = {
        "name": clean_name,
        "db_type": db_type,
        "host": host.strip(),
        "port": int(port),
        "database": database.strip(),
        "username": username.strip(),
        "ssl": bool(ssl),
        "password_enc": encrypt_secret(password),
        "created_at": now,
        "updated_at": now,
    }
    _save_raw_store(store)
    return next(item for item in list_connections() if item["name"] == clean_name)


def update_connection(
    name: str,
    *,
    db_type: str,
    host: str,
    port: int,
    database: str,
    username: str,
    password: str | None = None,
    ssl: bool = False,
) -> dict[str, Any]:
    clean_name = name.strip().lower()
    _validate_connection_payload(clean_name, db_type, host, port, database, username)
    store = _load_raw_store()
    existing = store.get(clean_name)
    if not existing:
        raise KeyError(f"Connection '{clean_name}' not found.")

    password_enc = encrypt_secret(password) if password else existing.get("password_enc", "")
    if not password_enc:
        raise ValueError("Password is required.")

    store[clean_name] = {
        **existing,
        "name": clean_name,
        "db_type": db_type,
        "host": host.strip(),
        "port": int(port),
        "database": database.strip(),
        "username": username.strip(),
        "ssl": bool(ssl),
        "password_enc": password_enc,
        "updated_at": datetime.now(UTC).isoformat(),
    }
    _save_raw_store(store)
    return next(item for item in list_connections() if item["name"] == clean_name)


def delete_connection(name: str) -> None:
    clean_name = name.strip().lower()
    store = _load_raw_store()
    if clean_name not in store:
        raise KeyError(f"Connection '{clean_name}' not found.")
    del store[clean_name]
    _save_raw_store(store)


def resolve_connection_url(name: str) -> str | None:
    clean_name = name.strip().lower()
    store = _load_raw_store()
    rec = store.get(clean_name)
    if rec:
        password = decrypt_secret(str(rec.get("password_enc") or ""))
        return build_sqlalchemy_url(
            db_type=str(rec["db_type"]),
            host=str(rec["host"]),
            port=int(rec["port"]),
            database=str(rec["database"]),
            username=str(rec["username"]),
            password=password,
            ssl=bool(rec.get("ssl", False)),
        )
    return os.environ.get(env_var_for(clean_name))


def test_connection(
    *,
    db_type: str,
    host: str,
    port: int,
    database: str,
    username: str,
    password: str | None = None,
    ssl: bool = False,
    existing_name: str | None = None,
) -> dict[str, Any]:
    if db_type not in VALID_DB_TYPES:
        return {"ok": False, "latency_ms": 0, "message": f"Unsupported db_type '{db_type}'."}
    if not host.strip() or not database.strip() or not username.strip():
        return {"ok": False, "latency_ms": 0, "message": "Host, Database, and Username are required."}
    if not (1 <= int(port) <= 65535):
        return {"ok": False, "latency_ms": 0, "message": f"Invalid port '{port}'."}

    effective_password = password or ""
    if not effective_password and existing_name:
        rec = _load_raw_store().get(existing_name.strip().lower())
        if rec and rec.get("password_enc"):
            effective_password = decrypt_secret(str(rec["password_enc"]))

    start = time.monotonic()
    try:
        if db_type == "postgres":
            import psycopg2

            pg_kwargs: dict[str, Any] = {
                "host": host.strip(),
                "port": int(port),
                "dbname": database.strip(),
                "user": username.strip(),
                "password": effective_password,
                "connect_timeout": 5,
            }
            if ssl:
                pg_kwargs["sslmode"] = "require"
            conn = psycopg2.connect(**pg_kwargs)
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    cur.fetchone()
            finally:
                conn.close()
        elif db_type == "mysql":
            import pymysql

            mysql_kwargs: dict[str, Any] = {
                "host": host.strip(),
                "port": int(port),
                "database": database.strip(),
                "user": username.strip(),
                "password": effective_password,
                "connect_timeout": 5,
                "read_timeout": 5,
            }
            if ssl:
                mysql_kwargs["ssl"] = {"ca": _SYSTEM_CA_BUNDLE}
            conn = pymysql.connect(**mysql_kwargs)
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    cur.fetchone()
            finally:
                conn.close()
        elif db_type == "mssql":
            import pymssql

            conn = pymssql.connect(
                server=host.strip(),
                port=int(port),
                database=database.strip(),
                user=username.strip(),
                password=effective_password,
                login_timeout=5,
                timeout=5,
            )
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    cur.fetchone()
            finally:
                conn.close()

        latency_ms = int((time.monotonic() - start) * 1000)
        return {
            "ok": True,
            "latency_ms": latency_ms,
            "message": f"Connected successfully to {db_type}://{host.strip()}:{int(port)}/{database.strip()} ({latency_ms}ms).",
        }
    except Exception as e:
        latency_ms = int((time.monotonic() - start) * 1000)
        err_msg = str(e).splitlines()[0] if str(e) else type(e).__name__
        return {
            "ok": False,
            "latency_ms": latency_ms,
            "message": f"Connection failed: {err_msg}",
        }
