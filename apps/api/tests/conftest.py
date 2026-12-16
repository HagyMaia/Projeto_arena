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

import pytest
from app.core.database import AsyncSessionLocal, Base, engine
from app.services.seed_service import (
    seed_initial_data,
    seed_platform_contacts,
    seed_venues_catalog,
)


def _cleanup_test_db_file():
    if os.path.exists(_TEST_DB_FILE):
        try:
            os.remove(_TEST_DB_FILE)
        except OSError:
            pass


@pytest.fixture(scope="session", autouse=True)
async def initialize_isolated_test_db():
    assert "sqlite" in str(engine.url).lower(), (
        f"Testes devem rodar em banco isolado, nunca em produção: {engine.url}"
    )
    _cleanup_test_db_file()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as session:
        await seed_initial_data(session)
        await seed_venues_catalog(session)
        await seed_platform_contacts(session)
    yield
    await engine.dispose()
    _cleanup_test_db_file()
