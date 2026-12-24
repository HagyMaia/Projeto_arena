import asyncio
import json
import logging
from typing import Optional
from fastapi import HTTPException, APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.services.realtime_service import RealtimeBroadcaster

logger = logging.getLogger("arenago.realtime_endpoint")

router = APIRouter(prefix="/realtime", tags=["Sincronização em Tempo Real"])


@router.get("/events")
async def sse_events(
    request: Request,
    venue_id: Optional[str] = Query(None, description="Filtrar eventos por ID da Arena"),
    booking_id: Optional[str] = Query(None, description="Filtrar eventos por ID da Reserva")
):
    """
    Canal de Server-Sent Events (SSE) para atualização instantânea de agendamentos e pagamentos.
    Permite ao painel do gestor e ao checkout receberem notificações imediatas sem sobrecarregar com polling.
    """
    if not venue_id and not booking_id:
        raise HTTPException(status_code=400, detail="Informe venue_id ou booking_id.")
    queue = RealtimeBroadcaster.subscribe()

    async def event_generator():
        try:
            # Ping inicial com header SSE padrão
            yield ": connected\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    data = msg.get("data", {})
                    # Filtragem opcional
                    if venue_id and data.get("venue_id") and str(data.get("venue_id")) != str(venue_id):
                        continue
                    if booking_id and data.get("booking_id") and str(data.get("booking_id")) != str(booking_id):
                        continue

                    event_name = msg.get("event", "message")
                    if not booking_id:
                        # Canal público da arena: só o que muda na grade, sem identificar reservas
                        data = {k: data[k] for k in ("venue_id", "court_id", "status") if k in data}
                    payload_json = json.dumps(data)
                    yield f"event: {event_name}\ndata: {payload_json}\n\n"
                except asyncio.TimeoutError:
                    # Keep-alive heartbeat para manter conexões abertas através de proxies
                    yield ": keepalive\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            RealtimeBroadcaster.unsubscribe(queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        }
    )
