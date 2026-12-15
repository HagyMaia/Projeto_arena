import pytest
from app.core.config import settings
from app.core.database import engine

settings.ENVIRONMENT = "testing"
settings.MERCADOPAGO_SANDBOX = True

@pytest.fixture(scope="session", autouse=True)
async def cleanup_engine():
    yield
    await engine.dispose()
