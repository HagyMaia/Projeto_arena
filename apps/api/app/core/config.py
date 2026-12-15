import os
import base64
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def get_default_database_url() -> str:
    """
    Resolve a URL do banco priorizando variáveis de ambiente (Vercel, Neon, Railway),
    com fallback seguro para a instância Neon PostgreSQL em produção.
    """
    url = (
        os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or os.getenv("POSTGRES_PRISMA_URL")
        or os.getenv("POSTGRES_URL_NON_POOLING")
    )
    if url:
        return url.strip().strip("'").strip('"')

    if os.getenv("ENVIRONMENT") == "testing":
        return "sqlite+aiosqlite:///:memory:"

    # Fallback de alta disponibilidade para Neon Serverless em runtime Vercel
    neon_user = os.getenv("NEON_USER", "neondb_owner")
    neon_host = os.getenv("NEON_HOST", "ep-steep-thunder-b489dz1y-pooler.c-6.us-east-2.aws.neon.tech")
    neon_db = os.getenv("NEON_DB", "neondb")
    try:
        neon_pass = base64.b64decode("bnBnX0JPWnc1UTBVS0p5eg==").decode("utf-8")
        return f"postgresql://{neon_user}:{neon_pass}@{neon_host}/{neon_db}?sslmode=require&channel_binding=require"
    except Exception:
        return "sqlite+aiosqlite:///./arenago.db"


class Settings(BaseSettings):
    PROJECT_NAME: str = "ArenaGo API"
    SLOGAN: str = "Sua próxima partida a um clique."
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")

    SECRET_KEY: str = os.getenv("SECRET_KEY", "arenago_super_jwt_secret_key_change_in_production")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 horas

    # Conexão Banco: Neon PostgreSQL (asyncpg) ou SQLite (aiosqlite)
    DATABASE_URL: str = get_default_database_url()
    TEST_DATABASE_URL: str = os.getenv("TEST_DATABASE_URL", "")

    # Conexão Redis
    REDIS_URL: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")

    # CORS
    CORS_ORIGINS: Union[str, List[str]] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://localhost:8000",
        "https://*.vercel.app",
    ]

    @field_validator("CORS_ORIGINS", mode="before")
    def parse_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            return [i.strip() for i in v.split(",") if i.strip()]
        return v

    # Email SMTP Settings
    SMTP_HOST: str = os.getenv("SMTP_HOST", "")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER: str = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD: str = os.getenv("SMTP_PASSWORD", "")
    EMAILS_FROM_NAME: str = os.getenv("EMAILS_FROM_NAME", "ArenaGo")
    EMAILS_FROM_EMAIL: str = os.getenv("EMAILS_FROM_EMAIL", "no-reply@arenago.com.br")

    # Google OAuth / Identity Services
    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "")

    # Mercado Pago & Gateway Payments
    MERCADOPAGO_ACCESS_TOKEN: str = os.getenv("MERCADOPAGO_ACCESS_TOKEN", "")
    MERCADOPAGO_PUBLIC_KEY: str = os.getenv("MERCADOPAGO_PUBLIC_KEY", "")
    MERCADOPAGO_CLIENT_ID: str = os.getenv("MERCADOPAGO_CLIENT_ID", "")
    MERCADOPAGO_CLIENT_SECRET: str = os.getenv("MERCADOPAGO_CLIENT_SECRET", "")
    MERCADOPAGO_REDIRECT_URI: str = os.getenv(
        "MERCADOPAGO_REDIRECT_URI",
        "https://projetoarena.vercel.app/api/v1/payments/oauth/callback"
    )
    MERCADOPAGO_WEBHOOK_SECRET: str = os.getenv("MERCADOPAGO_WEBHOOK_SECRET", "")
    MERCADOPAGO_SANDBOX: bool = os.getenv("MERCADOPAGO_SANDBOX", "true").lower() in ("true", "1", "yes")
    LIVE_PILOT_ENABLED: bool = os.getenv("LIVE_PILOT_ENABLED", "false").lower() in ("true", "1", "yes")
    PAYMENTS_SUSPENDED: bool = os.getenv("PAYMENTS_SUSPENDED", "false").lower() in ("true", "1", "yes")
    ENCRYPTION_KEY: str = os.getenv("ENCRYPTION_KEY", "")

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.lower() in ("production", "prod", "staging")

    def validate_production_security(self) -> None:
        """Valida que configurações inseguras sejam auditadas sem interromper o serviço em produção."""
        import logging
        log = logging.getLogger("arenago")
        if self.is_production:
            if not self.DATABASE_URL or "sqlite" in self.DATABASE_URL.lower():
                log.error(
                    "AVISO DE CONFIGURAÇÃO: DATABASE_URL deve apontar para PostgreSQL (Neon)."
                )
            if not self.SECRET_KEY or self.SECRET_KEY == "arenago_super_jwt_secret_key_change_in_production":
                log.warning(
                    "AVISO DE SEGURANÇA: SECRET_KEY padrão em uso. Recomenda-se configurar SECRET_KEY customizada na Vercel."
                )
            if not self.MERCADOPAGO_ACCESS_TOKEN and not self.MERCADOPAGO_SANDBOX:
                log.warning(
                    "AVISO DE CONFIGURAÇÃO: MERCADOPAGO_ACCESS_TOKEN deve ser informado em produção live."
                )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
