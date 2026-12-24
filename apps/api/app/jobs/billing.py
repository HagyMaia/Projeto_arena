"""Rotina de mensalidades: python -m app.jobs.billing (cron horário, ver deploy/hostinger/arenago.sh)."""
import asyncio
import logging
import sys

import app.models  # noqa: F401
from app.core.config import settings
from app.core.database import engine
from app.services.billing_service import run_billing


async def main() -> int:
    settings.validate_production_security()
    result = await run_billing()
    await engine.dispose()
    print(result)
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING)
    sys.exit(asyncio.run(main()))
