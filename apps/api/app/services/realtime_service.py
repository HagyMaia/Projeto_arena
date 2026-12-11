import asyncio
import json
import logging
from typing import Any, Dict, Set

logger = logging.getLogger("arenago.realtime")


class RealtimeBroadcaster:
    """
    Broadcaster em tempo real via Server-Sent Events (SSE) para sincronização instantânea
    de agendamentos, pagamentos e status entre checkout e painel do gestor.
    """
    _subscribers: Set[asyncio.Queue] = set()

    @classmethod
    def subscribe(cls) -> asyncio.Queue:
        q = asyncio.Queue(maxsize=100)
        cls._subscribers.add(q)
        logger.info(f"SSE client conectado. Total ouvintes ativos: {len(cls._subscribers)}")
        return q

    @classmethod
    def unsubscribe(cls, q: asyncio.Queue):
        cls._subscribers.discard(q)
        logger.info(f"SSE client desconectado. Total ouvintes ativos: {len(cls._subscribers)}")

    @classmethod
    async def broadcast(cls, event_type: str, data: Dict[str, Any]):
        """
        Envia mensagem a todas as conexões ativas de forma não-bloqueante.
        """
        message = {
            "event": event_type,
            "data": data
        }
        for q in list(cls._subscribers):
            try:
                if q.full():
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                q.put_nowait(message)
            except Exception as e:
                logger.warning(f"Erro ao entregar evento SSE a um ouvinte: {e}")
