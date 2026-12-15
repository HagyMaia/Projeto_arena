import os
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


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
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./arenago.db")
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
        """Valida que configurações inseguras não estejam ativas em produção comercial."""
        if self.is_production:
            if not self.DATABASE_URL or "sqlite" in self.DATABASE_URL.lower():
                raise RuntimeError(
                    "ERRO CRÍTICO DE SEGURANÇA: DATABASE_URL de produção é obrigatória e deve apontar "
                    "para PostgreSQL (Neon). Fallback SQLite é estritamente proibido em ambiente de produção!"
                )
            if not self.SECRET_KEY or self.SECRET_KEY == "arenago_super_jwt_secret_key_change_in_production":
                raise RuntimeError("ERRO CRÍTICO DE SEGURANÇA: SECRET_KEY padrão não permitida em ambiente de produção!")
            if not self.MERCADOPAGO_ACCESS_TOKEN and not self.MERCADOPAGO_SANDBOX:
                raise RuntimeError("ERRO DE CONFIGURAÇÃO: MERCADOPAGO_ACCESS_TOKEN deve ser informado em produção live!")

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
