from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel
from sqlalchemy import select, or_, and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user_payload, get_optional_user_payload
from app.models.booking import Booking, CourtBlock
from app.models.payment import PaymentEventLog
from app.models.user import User
from app.models.venue import Court, Venue
from app.schemas.booking import BookingCreate, BookingResponse
from app.core.rate_limit import rate_limit
from app.services.booking_service import create_booking_with_lock, enforce_booking_privileges
from app.services.mercadopago_service import MercadoPagoService, decrypt_token
from app.services.venue_time import venue_now_wall
from app.services.email_service import (
    generate_booking_confirmation_html,
    notify_booking_change,
    send_booking_confirmation_email,
)

from app.services.plan_service import get_subscription, is_suspended

router = APIRouter(prefix="/bookings", tags=["Reservas de Jogadores"])


class CheckAvailabilityRequest(BaseModel):
    court_id: str
    start_time: datetime
    end_time: datetime


class CheckAvailabilityResponse(BaseModel):
    available: bool
    is_own_hold: bool = False
    court_id: str
    court_name: Optional[str] = None
    venue_name: Optional[str] = None
    message: str


@router.post("/check-availability", response_model=CheckAvailabilityResponse)
async def check_booking_availability(
    req: CheckAvailabilityRequest,
    user_payload: Optional[dict] = Depends(get_optional_user_payload),
    db: AsyncSession = Depends(get_db)
):
    """
    Revalida a disponibilidade de um horário antes ou após o login do usuário,
    garantindo que não ocorram reservas duplicadas ou conflitos de agendamento.
    Diferencia hold temporário do próprio usuário de conflitos de terceiros.
    """
    from app.services.booking_service import expire_unpaid_bookings
    await expire_unpaid_bookings(db)

    # 1. Carregar quadra e arena
    c_res = await db.execute(
        select(Court).where(Court.id == req.court_id, Court.is_active.is_(True)).options(selectinload(Court.venue))
    )
    court = c_res.scalar_one_or_none()
    if not court:
        return CheckAvailabilityResponse(
            available=False,
            is_own_hold=False,
            court_id=req.court_id,
            message="Quadra não encontrada ou inativa."
        )

    # 2. Ajustar timezones caso venham naive
    start_dt = req.start_time if req.start_time.tzinfo else req.start_time.replace(tzinfo=timezone.utc)
    end_dt = req.end_time if req.end_time.tzinfo else req.end_time.replace(tzinfo=timezone.utc)

    if court.venue and start_dt <= venue_now_wall(court.venue):
        return CheckAvailabilityResponse(
            available=False,
            court_id=court.id,
            court_name=court.name,
            venue_name=court.venue.name,
            message="Este horário já passou. Escolha um horário futuro."
        )

    if court.venue and is_suspended(await get_subscription(db, court.venue.organization_id)):
        return CheckAvailabilityResponse(
            available=False, court_id=court.id, court_name=court.name, venue_name=court.venue.name,
            message="Esta arena não está recebendo novas reservas no momento.",
        )

    # 3. Verificar sobreposição no banco de dados
    now = datetime.now(timezone.utc)
    overlap_query = select(Booking).where(
        Booking.court_id == req.court_id,
        or_(
            Booking.status == "CONFIRMED",
            and_(
                Booking.status == "PENDING",
                or_(Booking.expires_at.is_(None), Booking.expires_at > now)
            )
        ),
        or_(
            and_(Booking.start_time <= start_dt, Booking.end_time > start_dt),
            and_(Booking.start_time < end_dt, Booking.end_time >= end_dt),
            and_(Booking.start_time >= start_dt, Booking.end_time <= end_dt)
        )
    )
    existing_result = await db.execute(overlap_query)
    conflicts = existing_result.scalars().all()

    c_name = court.name
    v_name = court.venue.name if court.venue else "ArenaGo"

    user_id = user_payload.get("sub") if user_payload else None
    third_party_conflict = any(c.status == "CONFIRMED" or (c.user_id != user_id) for c in conflicts)

    if third_party_conflict:
        return CheckAvailabilityResponse(
            available=False,
            is_own_hold=False,
            court_id=court.id,
            court_name=c_name,
            venue_name=v_name,
            message="O horário selecionado não está mais disponível pois já foi reservado ou está em processo de pagamento por outro usuário."
        )
    elif conflicts and user_id:
        # Conflito é unicamente da reserva em hold do próprio usuário autenticado
        return CheckAvailabilityResponse(
            available=True,
            is_own_hold=True,
            court_id=court.id,
            court_name=c_name,
            venue_name=v_name,
            message="Você já possui uma reserva em andamento para este horário. Prossiga para concluir o pagamento."
        )

    # 4. Verificar se há bloqueio administrativo (manutenção / reformas)
    block_query = select(CourtBlock).where(
        CourtBlock.court_id == req.court_id,
        or_(
            and_(CourtBlock.start_time <= start_dt, CourtBlock.end_time > start_dt),
            and_(CourtBlock.start_time < end_dt, CourtBlock.end_time >= end_dt),
            and_(CourtBlock.start_time >= start_dt, CourtBlock.end_time <= end_dt)
        )
    )
    block_result = await db.execute(block_query)
    existing_block = block_result.scalars().first()
    if existing_block:
        return CheckAvailabilityResponse(
            available=False,
            court_id=court.id,
            court_name=c_name,
            venue_name=v_name,
            message=f"A quadra está bloqueada para manutenção ou evento: {existing_block.reason or 'Bloqueio administrativo'}."
        )

    return CheckAvailabilityResponse(
        available=True,
        court_id=court.id,
        court_name=c_name,
        venue_name=v_name,
        message="Horário disponível para reserva!"
    )


@router.post("", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
async def create_booking(
    booking_in: BookingCreate,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    user_id = payload.get("sub")
    await enforce_booking_privileges(db, payload, booking_in)
    booking = await create_booking_with_lock(db=db, user_id=user_id, data=booking_in)

    # Obter dados do usuário para personalização e envio de email
    u_res = await db.execute(select(User).where(User.id == user_id))
    user = u_res.scalar_one_or_none()

    # Obter dados da quadra e arena parceira
    c_res = await db.execute(
        select(Court).where(Court.id == booking.court_id).options(selectinload(Court.venue))
    )
    court = c_res.scalar_one_or_none()

    c_name = court.name if court else "Quadra Esportiva"
    s_type = booking.sport_type or (court.sport_type if court else "Esporte")
    v_name = court.venue.name if (court and court.venue) else "ArenaGo Partner"
    v_addr = (
        f"{court.venue.address_street}, n. {court.venue.address_number}, {court.venue.neighborhood}, {court.venue.city} - {court.venue.state}"
        if (court and court.venue)
        else ""
    )

    # Disparo de e-mail de confirmação ao jogador
    # Confirmação só é enviada quando a reserva está de fato confirmada; hold pendente não gera e-mail.
    player_name = user.full_name if user else "Atleta"
    date_formatted = booking.start_time.strftime("%d/%m")
    time_range = f"{booking.start_time.strftime('%H:%M')} às {booking.end_time.strftime('%H:%M')}"
    booking_code = f"{booking.id[:8].upper()}"

    if user and booking.status == "CONFIRMED" and not booking.customer_name:
        await send_booking_confirmation_email(
            to_email=user.email,
            player_name=player_name,
            booking_code=booking_code,
            venue_name=v_name,
            court_name=c_name,
            date_formatted=date_formatted,
            time_range=time_range,
            total_amount=float(booking.total_amount),
            payment_method=booking.payment_method or "PIX"
        )

    return BookingResponse(
        id=booking.id,
        court_id=booking.court_id,
        user_id=booking.user_id,
        booking_type=booking.booking_type,
        start_time=booking.start_time,
        end_time=booking.end_time,
        total_amount=booking.total_amount,
        status=booking.status,
        payment_method=booking.payment_method,
        payment_status=booking.payment_status,
        notes=booking.notes,
        created_at=booking.created_at,
        court_name=c_name,
        venue_name=v_name,
        venue_address=v_addr,
        sport_type=s_type
    )



@router.get("/me", response_model=List[BookingResponse])
async def list_my_bookings(
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    user_id = payload.get("sub")
    from app.models.venue import Court
    result = await db.execute(
        select(Booking)
        .where(Booking.user_id == user_id)
        .options(selectinload(Booking.court).selectinload(Court.venue))
        .order_by(Booking.start_time.desc())
    )
    bookings = result.scalars().all()
    out = []
    for b in bookings:
        c_name = b.court.name if b.court else None
        s_type = b.sport_type or (b.court.sport_type if b.court else None)
        v_name = b.court.venue.name if (b.court and b.court.venue) else None
        v_addr = f"{b.court.venue.address_street}, n. {b.court.venue.address_number}, {b.court.venue.neighborhood}, {b.court.venue.city} - {b.court.venue.state}" if (b.court and b.court.venue) else None
        
        b_res = BookingResponse(
            id=b.id,
            court_id=b.court_id,
            user_id=b.user_id,
            booking_type=b.booking_type,
            start_time=b.start_time,
            end_time=b.end_time,
            total_amount=b.total_amount,
            status=b.status,
            payment_method=b.payment_method,
            payment_status=b.payment_status,
            notes=b.notes,
            created_at=b.created_at,
            court_name=c_name,
            venue_name=v_name,
            venue_address=v_addr,
            sport_type=s_type
        )
        out.append(b_res)
    return out


async def verify_booking_manager_access(booking: Booking, payload: dict, db: AsyncSession):
    """
    Garante isolamento estrito multi-tenant:
    - Jogador só acessa suas próprias reservas.
    - SuperAdmin acessa globalmente.
    - Gestor só acessa reservas de arenas pertencentes à sua organização.
    """
    role = payload.get("role")
    user_id = payload.get("sub")
    if role == "SUPERADMIN" or booking.user_id == user_id:
        return
    if role not in ("MANAGER", "EMPLOYEE"):
        raise HTTPException(status_code=403, detail="Não autorizado a gerenciar esta reserva.")

    c_res = await db.execute(
        select(Court).where(Court.id == booking.court_id).options(selectinload(Court.venue))
    )
    court = c_res.scalar_one_or_none()
    if not court or not court.venue:
        raise HTTPException(status_code=403, detail="Acesso negado: arena não identificada para esta reserva.")

    from app.models.organization import OrganizationMember
    mem_res = await db.execute(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == court.venue.organization_id,
            OrganizationMember.user_id == user_id
        )
    )
    if not mem_res.scalar_one_or_none():
        raise HTTPException(status_code=403, detail="Acesso negado: você não tem permissão para gerenciar reservas desta arena.")


@router.get("/{booking_id}", response_model=BookingResponse)
async def get_booking_details(
    booking_id: str,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    query = select(Booking).where(Booking.id == booking_id).options(selectinload(Booking.payment))
    result = await db.execute(query)
    booking = result.scalar_one_or_none()

    if not booking:
        raise HTTPException(status_code=404, detail="Reserva não encontrada.")

    await verify_booking_manager_access(booking, payload, db)

    return booking


@router.post("/{booking_id}/cancel", response_model=BookingResponse)
async def cancel_booking(
    booking_id: str,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Booking).where(Booking.id == booking_id).options(
            selectinload(Booking.payment),
            selectinload(Booking.court).selectinload(Court.venue).selectinload(Venue.payment_account),
        )
    )
    booking = result.scalar_one_or_none()

    if not booking:
        raise HTTPException(status_code=404, detail="Reserva não encontrada.")

    await verify_booking_manager_access(booking, payload, db)

    if booking.status in ["CANCELLED", "COMPLETED"]:
        raise HTTPException(status_code=400, detail=f"A reserva já está {booking.status.lower()}.")

    payment = booking.payment
    if payment and payment.status == "PENDING":
        # Invalida a cobrança em aberto para que não seja paga depois do cancelamento
        if payment.mp_payment_id:
            account = booking.court.venue.payment_account if booking.court and booking.court.venue else None
            token = decrypt_token(account.encrypted_access_token) if account else None
            await MercadoPagoService.cancel_payment_on_gateway(payment.mp_payment_id, access_token=token)
        payment.status = "CANCELLED"
        booking.payment_status = "CANCELLED"
    elif payment and payment.status == "PAID":
        # O reembolso não é automático: segue a política da arena e é executado pelo gestor.
        db.add(PaymentEventLog(
            booking_id=booking.id,
            payment_id=payment.id,
            event_type="PAID_BOOKING_CANCELLED_REFUND_REVIEW",
            payload=f"Reserva paga cancelada por {payload.get('sub')}; reembolso aguarda análise da arena.",
            status="PENDING"
        ))

    was_paid = bool(payment and payment.status == "PAID")
    booking.status = "CANCELLED"
    await db.commit()
    await db.refresh(booking)
    await notify_booking_change(
        db, booking, "Reserva cancelada",
        "O pagamento foi recebido e o reembolso está em análise pela arena." if was_paid else "Nenhuma cobrança será feita.",
    )
    return booking


class ResendEmailRequest(BaseModel):
    recipient_email: Optional[str] = None


@router.post("/{booking_id}/send-confirmation-email", dependencies=[Depends(rate_limit("resend-email", 5, 600))])
async def resend_confirmation_email(
    booking_id: str,
    req: Optional[ResendEmailRequest] = None,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    """
    Reenvia o e-mail de confirmação de agendamento com o modelo oficial.
    Permite especificar um e-mail de destino alternativo ou utiliza o do usuário autenticado.
    """
    query = (
        select(Booking)
        .where(Booking.id == booking_id)
        .options(selectinload(Booking.court).selectinload(Court.venue))
    )
    result = await db.execute(query)
    booking = result.scalar_one_or_none()

    if not booking:
        raise HTTPException(status_code=404, detail="Reserva não encontrada.")

    await verify_booking_manager_access(booking, payload, db)

    u_res = await db.execute(select(User).where(User.id == booking.user_id))
    user = u_res.scalar_one_or_none()

    if booking.status != "CONFIRMED":
        raise HTTPException(status_code=400, detail="O comprovante só fica disponível após a confirmação da reserva.")

    target_email = (req.recipient_email if req and req.recipient_email else (user.email if user else "")).strip()
    if not target_email:
        raise HTTPException(status_code=400, detail="Informe um e-mail de destino.")
    player_name = user.full_name if user else "Atleta"
    venue_name = booking.court.venue.name if (booking.court and booking.court.venue) else "Arena"
    court_name = booking.court.name if booking.court else "Quadra Esportiva"
    date_formatted = booking.start_time.strftime("%d/%m")
    time_range = f"{booking.start_time.strftime('%H:%M')} às {booking.end_time.strftime('%H:%M')}"
    booking_code = f"{booking.id[:8].upper()}"

    sent = await send_booking_confirmation_email(
        to_email=target_email,
        player_name=player_name,
        booking_code=booking_code,
        venue_name=venue_name,
        court_name=court_name,
        date_formatted=date_formatted,
        time_range=time_range,
        total_amount=float(booking.total_amount),
        payment_method=booking.payment_method or "PIX"
    )

    if not sent and settings.ENVIRONMENT != "testing":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="O envio de e-mail está indisponível no momento. Seu voucher continua disponível no portal."
        )

    return {
        "success": True,
        "message": f"E-mail de confirmação enviado com sucesso para {target_email}",
        "recipient": target_email
    }


@router.get("/{booking_id}/email-preview", response_class=HTMLResponse)
async def preview_booking_email(
    booking_id: str,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna o HTML exato do e-mail de confirmação de agendamento para visualização direta ou iframe.
    """
    query = (
        select(Booking)
        .where(Booking.id == booking_id)
        .options(selectinload(Booking.court).selectinload(Court.venue))
    )
    result = await db.execute(query)
    booking = result.scalar_one_or_none()

    if not booking:
        raise HTTPException(status_code=404, detail="Agendamento não encontrado.")

    await verify_booking_manager_access(booking, payload, db)

    u_res = await db.execute(select(User).where(User.id == booking.user_id))
    user = u_res.scalar_one_or_none()

    player_name = user.full_name if user else "Atleta ArenaGo"
    venue_name = booking.court.venue.name if (booking.court and booking.court.venue) else "Arena"
    court_name = booking.court.name if booking.court else "Quadra"
    date_formatted = booking.start_time.strftime("%d/%m")
    time_range = f"{booking.start_time.strftime('%H:%M')} às {booking.end_time.strftime('%H:%M')}"
    booking_code = f"{booking.id[:8].upper()}"

    return generate_booking_confirmation_html(
        player_name=player_name,
        booking_code=booking_code,
        venue_name=venue_name,
        court_name=court_name,
        date_formatted=date_formatted,
        time_range=time_range,
        total_amount=float(booking.total_amount),
        payment_method=booking.payment_method or "PIX"
    )

