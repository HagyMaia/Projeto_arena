"""Garantias do hotfix: a API publicada não aceita segredo ou senha que já foi pública."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

API = Path(__file__).resolve().parents[1]
GOOD = {"DATABASE_URL": "postgresql://u:p@localhost/db", "SECRET_KEY": "s" * 48, "ENCRYPTION_KEY": "e" * 48}


def boot(code="settings.validate_production_security()", **env):
    base = {k: v for k, v in os.environ.items() if k not in {*GOOD, "ENVIRONMENT", "VERCEL", "VERCEL_ENV", "TEST_DATABASE_URL"} and not k.startswith("POSTGRES")}
    return subprocess.run([sys.executable, "-c", f"from app.core.config import *; {code}"], cwd=API, env={**base, **env}, capture_output=True, text=True, encoding="utf-8", errors="replace")


@pytest.mark.parametrize("change", [
    {"DATABASE_URL": ""}, {"SECRET_KEY": ""}, {"SECRET_KEY": "curta"}, {"ENCRYPTION_KEY": ""},
    {"SECRET_KEY": "arenago_super_jwt_secret_key_change_in_production"},
    {"ENCRYPTION_KEY": "s" * 48},
])
def test_production_refuses_missing_public_or_shared_secret(change):
    assert boot(VERCEL="1", VERCEL_ENV="production", **{**GOOD, **change}).returncode != 0


def test_production_boots_with_own_secrets():
    r = boot(VERCEL="1", VERCEL_ENV="production", **GOOD)
    assert r.returncode == 0, r.stderr


def test_wrong_environment_name_does_not_disable_protection():
    assert boot(VERCEL="1", VERCEL_ENV="production", ENVIRONMENT="development", **{**GOOD, "SECRET_KEY": ""}).returncode != 0


def test_no_database_credential_in_source():
    r = boot("print(repr(get_default_database_url()))", VERCEL="1")
    assert r.stdout.strip() == "''"
    text = (API / "app/core/config.py").read_text(encoding="utf-8")
    assert "b64decode" not in text and "neon.tech" not in text


async def test_public_password_is_refused_in_production(monkeypatch):
    import httpx
    from app.core.config import settings
    from app.core.database import AsyncSessionLocal, Base, engine
    from app.core.security import get_password_hash
    from app.main import app
    from app.models.user import User
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as db:
        db.add(User(email="publica@test.com", full_name="Conta", hashed_password=get_password_hash("admin123"), role="SUPERADMIN"))
        await db.commit()
    form = {"username": "publica@test.com", "password": "admin123"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
        assert (await c.post("/api/v1/auth/login", data=form)).status_code == 200
        monkeypatch.setenv("VERCEL_ENV", "production")
        assert (await c.post("/api/v1/auth/login", data=form)).status_code == 403
        assert (await c.post("/api/v1/admin/purge-all-test-bookings")).status_code in (401, 403)
