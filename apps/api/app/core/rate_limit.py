"""
Limitação de taxa por IP. Usa Redis quando disponível (contagem global) e cai para memória do
processo. Em serverless sem Redis o limite vale por instância: reduz abuso, não o elimina.
"""
import hmac
import time
from collections import defaultdict, deque
from typing import Deque, Dict

from fastapi import HTTPException, Request, status

from app.core.config import settings
from app.core.redis_client import get_redis

_hits: Dict[str, Deque[float]] = defaultdict(deque)


def client_ip(request: Request) -> str:
    # Requisições vindas do frontend chegam com o IP da Vercel; o real só vale acompanhado do segredo.
    secret, sent = settings.API_PROXY_SECRET, request.headers.get("x-arenago-proxy", "")
    if secret and hmac.compare_digest(sent.encode(), secret.encode()):
        forwarded = request.headers.get("x-arenago-client-ip")
        if forwarded:
            return forwarded[:45]
    # x-real-ip é sobrescrito pelo proxy (Vercel ou Nginx); x-forwarded-for vem do cliente e não é confiável.
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")


async def hit(key: str, limit: int, window_seconds: int) -> bool:
    redis = await get_redis()
    if redis:
        try:
            rk = f"rl:{key}:{int(time.time() // window_seconds)}"
            count = await redis.incr(rk)
            if count == 1:
                await redis.expire(rk, window_seconds)
            return count <= limit
        except Exception:
            pass
    now = time.monotonic()
    if len(_hits) > 10_000:
        _hits.clear()
    bucket = _hits[key]
    while bucket and bucket[0] <= now - window_seconds:
        bucket.popleft()
    if len(bucket) >= limit:
        return False
    bucket.append(now)
    return True


def rate_limit(scope: str, limit: int, window_seconds: int):
    async def dependency(request: Request) -> None:
        if settings.ENVIRONMENT == "testing" and not getattr(request.app.state, "enforce_rate_limit", False):
            return
        if not await hit(f"{scope}:{client_ip(request)}", limit, window_seconds):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.",
                headers={"Retry-After": str(window_seconds)},
            )
    return dependency
