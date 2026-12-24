from contextlib import asynccontextmanager
import asyncio
import logging
from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware

import app.models
from sqlalchemy import select

from app.api.v1.router import api_router
from app.core.config import running_on_vercel, settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.models.booking import Booking
from app.models.subscription import Plan, Subscription, SubscriptionContract, SubscriptionInvoice
from app.services.seed_service import seed_initial_data, seed_platform_contacts, seed_venues_catalog

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("arenago")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.validate_production_security()
    logger.info("Inicializando ArenaGo API...")

    # Em ambiente de desenvolvimento local, garante tabelas e dados de teste.
    # Em produção o esquema só muda por migration e a role da aplicação não tem permissão de DDL.
    if not settings.is_production and not running_on_vercel():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            try:
                from sqlalchemy import text
                await conn.execute(text("ALTER TABLE courts ADD COLUMN IF NOT EXISTS discount_percentage NUMERIC(5, 2) DEFAULT 0;"))
                await conn.execute(text("ALTER TABLE courts ADD COLUMN IF NOT EXISTS promo_badge VARCHAR(100);"))
                await conn.execute(text("ALTER TABLE courts ADD COLUMN IF NOT EXISTS promo_subtext VARCHAR(255);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS venue_id VARCHAR(36);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS mp_payment_id VARCHAR(100);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS mp_preference_id VARCHAR(100);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_fee NUMERIC(10, 2) DEFAULT 0;"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS live_mode BOOLEAN DEFAULT FALSE;"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_brand VARCHAR(50);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_last_four VARCHAR(4);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_name VARCHAR(255);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_email VARCHAR(255);"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMP WITH TIME ZONE;"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(10, 2) DEFAULT 0;"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE;"))
                await conn.execute(text("ALTER TABLE payments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE;"))
                await conn.execute(text("ALTER TABLE venues ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT TRUE;"))
                await conn.execute(text("ALTER TABLE venues ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;"))
                await conn.execute(text("ALTER TABLE plans ADD COLUMN IF NOT EXISTS description VARCHAR(255);"))
                await conn.execute(text("ALTER TABLE plans ADD COLUMN IF NOT EXISTS commercial_modality VARCHAR(30) DEFAULT 'FIXED';"))
                await conn.execute(text("ALTER TABLE plans ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(10, 2) DEFAULT 0.00;"))
                await conn.execute(text("ALTER TABLE plans ADD COLUMN IF NOT EXISTS trial_days INTEGER DEFAULT 14;"))
                await conn.execute(text("ALTER TABLE plans ADD COLUMN IF NOT EXISTS promo_months INTEGER DEFAULT 0;"))
                await conn.execute(text("ALTER TABLE plans ADD COLUMN IF NOT EXISTS features TEXT;"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS is_custom_contract BOOLEAN DEFAULT FALSE;"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_monthly_price NUMERIC(10, 2);"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_commission_percentage NUMERIC(5, 2);"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_max_courts INTEGER;"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(10, 2) DEFAULT 0.00;"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_end_date TIMESTAMP WITH TIME ZONE;"))
                await conn.execute(text("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS due_day INTEGER DEFAULT 10;"))
                await conn.execute(text("ALTER TABLE courts ADD COLUMN IF NOT EXISTS sport_types TEXT DEFAULT 'FOOTBALL';"))
                await conn.execute(text("ALTER TABLE court_images ADD COLUMN IF NOT EXISTS is_primary BOOLEAN DEFAULT FALSE;"))
                await conn.execute(text("ALTER TABLE venues ADD COLUMN IF NOT EXISTS timezone VARCHAR(50) DEFAULT 'America/Sao_Paulo';"))
                await conn.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS sport_type VARCHAR(50);"))
            except Exception as e:
                logger.warning(f"Aviso de migração de colunas: {e}")
        logger.info("Tabelas verificadas e criadas.")

        async with AsyncSessionLocal() as session:
            await seed_initial_data(session)
            await seed_venues_catalog(session)
            await seed_platform_contacts(session)
    else:
        logger.info("Produção: esquema e dados não são alterados na inicialização.")


    yield

    logger.info("Finalizando conexões da API...")
    await engine.dispose()


app = FastAPI(
    title=settings.PROJECT_NAME,
    description="ArenaGo — Sua próxima partida a um clique. Marketplace de Quadras & SaaS para Gestores.",
    version=settings.VERSION,
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None if settings.is_production else "/redoc",
    openapi_url=None if settings.is_production else "/openapi.json",
)

# Configuração de CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=(
        r"https://projetoarena(-[a-z0-9-]+)?\.vercel\.app"
        if settings.is_production
        else r"https://projetoarena(-[a-z0-9-]+)?\.vercel\.app|http://localhost:\d+|http://127\.0\.0\.1:\d+"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Rotas principais
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.get("/health", tags=["Sistema"])
@app.get(f"{settings.API_V1_STR}/health", tags=["Sistema"])
async def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "slogan": settings.SLOGAN,
        "environment": settings.ENVIRONMENT
    }


@app.get(f"{settings.API_V1_STR}/health/ready", tags=["Sistema"])
async def readiness_check(response: Response):
    """Pronta só quando o banco responde e tem o esquema desta versão (migrations 005 a 007)."""
    async def probe():
        async with AsyncSessionLocal() as session:
            await session.execute(select(Booking.recurrence_id).limit(1))
            await session.execute(select(Subscription.contracted_max_courts, Subscription.suspended_at, SubscriptionContract.terms_sha256).join(SubscriptionContract).limit(1))
            await session.execute(select(SubscriptionInvoice.id, Plan.sale_ends_on).join(Subscription, Subscription.id == SubscriptionInvoice.subscription_id).join(Plan).limit(1))
    try:
        await asyncio.wait_for(probe(), timeout=5)
    except Exception as exc:
        logger.error("Banco indisponível ou esquema desatualizado: %s", type(exc).__name__)
        response.status_code = 503
        return {"status": "unavailable"}
    return {"status": "ready"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
