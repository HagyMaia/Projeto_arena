import os
from typing import AsyncGenerator
from urllib.parse import urlparse, parse_qs, urlencode, urlunparse
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.core.config import settings


def parse_database_url(raw_url: str):
    """
    Normaliza a URL do banco para suporte universal:
    - Converte 'postgres://' e 'postgresql://' para 'postgresql+asyncpg://'
    - Trata SSL para o asyncpg (requerido pelo Neon.tech e cloud DBs)
    - Remove parâmetros específicos de libpq (sslmode, channel_binding) que não são aceitos pelo asyncpg
    """
    url = raw_url.strip().strip("'").strip('"')
    connect_args = {}

    if "sqlite" in url:
        connect_args["check_same_thread"] = False
        return url, connect_args

    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+asyncpg://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+asyncpg://", 1)

    parsed = urlparse(url)

    if "neon.tech" in parsed.netloc or "sslmode" in parsed.query or "channel_binding" in parsed.query:
        connect_args["ssl"] = True

    # asyncpg não aceita parâmetros de libpq psql na URL (ex: channel_binding, sslmode)
    clean_url = urlunparse((
        parsed.scheme,
        parsed.netloc,
        parsed.path,
        "",
        "",
        ""
    ))

    return clean_url, connect_args


effective_url = (
    settings.TEST_DATABASE_URL
    if (settings.ENVIRONMENT == "testing" and settings.TEST_DATABASE_URL)
    else (
        "sqlite+aiosqlite:///./test_arenago_suite.db"
        if settings.ENVIRONMENT == "testing"
        else settings.DATABASE_URL
    )
)

if not effective_url:
    raise RuntimeError("DATABASE_URL não configurada. Defina a variável de ambiente do PostgreSQL.")

db_url, connect_args = parse_database_url(effective_url)

# Engine assíncrona compatível com PostgreSQL (asyncpg) e SQLite (aiosqlite)
# Em ambiente de testes ou serverless (Vercel), usa NullPool para evitar reaproveitamento de conexões entre event loops distintos.
engine_kwargs = {
    "echo": settings.ENVIRONMENT == "development",
    "future": True,
    "connect_args": connect_args,
}
if settings.ENVIRONMENT == "testing" or os.getenv("VERCEL"):
    engine_kwargs["poolclass"] = NullPool
else:
    engine_kwargs["pool_pre_ping"] = True

engine = create_async_engine(db_url, **engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
