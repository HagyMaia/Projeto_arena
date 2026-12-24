import os
import tempfile
import uuid

# Força ambiente e banco isolado de testes ANTES de importar módulos da aplicação
os.environ["ENVIRONMENT"] = "testing"
_TEST_DB_FILE = os.path.join(
    tempfile.gettempdir(), f"arenago_test_{os.getpid()}_{uuid.uuid4().hex[:8]}.db"
)
if not os.environ.get("TEST_DATABASE_URL"):
    os.environ["TEST_DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEST_DB_FILE.replace(os.sep, '/')}"

from pathlib import Path

import pytest
from app.core.database import AsyncSessionLocal, Base, engine
from app.services.seed_service import (
    seed_initial_data,
    seed_platform_contacts,
    seed_venues_catalog,
)


MIGRATIONS = Path(__file__).resolve().parents[3] / "migrations"


def _cleanup_test_db_file():
    if os.path.exists(_TEST_DB_FILE):
        try:
            os.remove(_TEST_DB_FILE)
        except OSError:
            pass


@pytest.fixture(scope="session", autouse=True)
async def initialize_isolated_test_db():
    is_sqlite = engine.url.get_backend_name() == "sqlite"
    is_local_postgres = engine.url.host in ("localhost", "127.0.0.1") and "test" in (engine.url.database or "")
    assert is_sqlite or is_local_postgres, "Testes só rodam em SQLite temporário ou PostgreSQL local com 'test' no nome."
    _cleanup_test_db_file()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
        if not is_sqlite:
            # Aplica as migrations versionadas: GiST, índices e colunas valem como em produção
            raw = (await conn.get_raw_connection()).driver_connection
            for path in sorted(MIGRATIONS.glob("0*.sql")):
                if "rollback" not in path.name:
                    await raw.execute(path.read_text(encoding="utf-8"))
    async with AsyncSessionLocal() as session:
        await seed_initial_data(session)
        await seed_venues_catalog(session)
        await seed_platform_contacts(session)
    yield
    await engine.dispose()
    _cleanup_test_db_file()
