import os
import secrets
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


# Valores que já foram públicos no repositório: recusados em produção.
PUBLIC_SECRETS = {"arenago_super_jwt_secret_key_change_in_production", "arenago_default_master_encryption_key_32", "arenago_state_secret_32"}
PUBLIC_PASSWORDS = {"admin123", "arena123", "player123", "ArenaGo@2026", "SenhaForte@2026"}


def running_on_vercel() -> bool:
    return bool(os.getenv("VERCEL"))


def get_default_environment() -> str:
    """Na Vercel, a ausência de ENVIRONMENT significa produção (nunca development)."""
    return os.getenv("ENVIRONMENT") or ("production" if running_on_vercel() else "development")


def default_secret_key() -> str:
    """Chave aleatória só em desenvolvimento. Em produção a ausência fica vazia e a API não sobe."""
    production = running_on_vercel() or get_default_environment().lower() in ("production", "prod", "staging")
    return "" if production else secrets.token_urlsafe(48)


def get_default_database_url() -> str:
    """
    Resolve a URL do banco exclusivamente por variáveis de ambiente.
    Credenciais nunca têm fallback no código. SQLite só é usado em desenvolvimento local.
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
    if running_on_vercel() or get_default_environment().lower() in ("production", "prod", "staging"):
        return ""
    return "sqlite+aiosqlite:///./arenago.db"


class Settings(BaseSettings):
    PROJECT_NAME: str = "ArenaGo API"
    SLOGAN: str = "Sua próxima partida a um clique."
    VERSION: str = "6.0.0"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = get_default_environment()

    SECRET_KEY: str = os.getenv("SECRET_KEY") or default_secret_key()
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 horas

    # Conexão Banco: PostgreSQL (asyncpg) ou SQLite (aiosqlite)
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
        "https://projetoarena.vercel.app",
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
    EMAILS_FROM_EMAIL: str = os.getenv("EMAILS_FROM_EMAIL") or os.getenv("SMTP_USER") or "no-reply@arenago.com.br"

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
    # Cartão só é oferecido depois de homologado em Sandbox com a tokenização oficial
    CARD_PAYMENTS_ENABLED: bool = os.getenv("CARD_PAYMENTS_ENABLED", "false").lower() in ("true", "1", "yes")
    PAYMENTS_SUSPENDED: bool = os.getenv("PAYMENTS_SUSPENDED", "false").lower() in ("true", "1", "yes")
    ENCRYPTION_KEY: str = os.getenv("ENCRYPTION_KEY", "")
    PUBLIC_BASE_URL: str = os.getenv("PUBLIC_BASE_URL", "https://projetoarena.vercel.app").rstrip("/")

    # Cobrança das mensalidades: off, sandbox (só fora de produção, token TEST-) ou live. Ver plan_service.billing_mode
    SUBSCRIPTION_BILLING: str = os.getenv("SUBSCRIPTION_BILLING", "off").strip().lower()
    SUBSCRIPTION_RECURRING_ENABLED: bool = os.getenv("SUBSCRIPTION_RECURRING_ENABLED", "false").lower() in ("true", "1", "yes")
    # Conta da ArenaGo que recebe as mensalidades. Nunca é a conta de uma arena.
    BILLING_MP_ACCESS_TOKEN: str = os.getenv("BILLING_MP_ACCESS_TOKEN", "")

    # Segredo compartilhado com o middleware do frontend: só com ele o IP informado é aceito.
    API_PROXY_SECRET: str = os.getenv("API_PROXY_SECRET", "")

    @property
    def is_production(self) -> bool:
        # VERCEL_ENV é definido pela plataforma: um ENVIRONMENT errado não desliga as proteções.
        return self.ENVIRONMENT.lower() in ("production", "prod", "staging") or os.getenv("VERCEL_ENV") == "production"

    def validate_production_security(self) -> None:
        """Falha fechada: em produção a API não sobe com segredo público ou sem PostgreSQL."""
        import logging
        log = logging.getLogger("arenago")
        if not self.is_production:
            return
        problems = []
        if not self.DATABASE_URL or "sqlite" in self.DATABASE_URL.lower():
            problems.append("DATABASE_URL deve apontar para PostgreSQL")
        if self.SECRET_KEY in PUBLIC_SECRETS or len(self.SECRET_KEY) < 32:
            problems.append("SECRET_KEY exclusiva, com 32 caracteres ou mais, é obrigatória")
        if not self.ENCRYPTION_KEY:
            problems.append("ENCRYPTION_KEY é obrigatória")
        elif self.ENCRYPTION_KEY in PUBLIC_SECRETS | {self.SECRET_KEY}:
            problems.append("ENCRYPTION_KEY deve ser exclusiva e diferente da SECRET_KEY")
        if problems:
            raise RuntimeError("Configuração de produção inválida: " + "; ".join(problems))
        if not self.MERCADOPAGO_WEBHOOK_SECRET:
            log.warning("MERCADOPAGO_WEBHOOK_SECRET ausente: webhooks assinados serão recusados.")

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
