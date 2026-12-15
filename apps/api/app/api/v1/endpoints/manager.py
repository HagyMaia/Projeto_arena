import re
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import get_current_user_payload, get_password_hash, require_roles
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.subscription import Plan, Subscription
from app.models.user import User
from app.models.venue import Court, CourtImage, OperatingHour, Venue, WhatsAppContact
from app.services.booking_service import acquire_court_advisory_lock
from app.services.operating_hours_service import (
    generate_operational_hourly_slots,
    get_venue_day_operating_hours,
)
from app.schemas.venue import (
    CourtDetailResponse,
    CourtManagerCreate,
    CourtManagerUpdate,
    ManagerProfileUpdate,
    OperatingHourItem,
    OperatingHoursUpdatePayload,
    PublicationChecklistResponse,
    VenueUpdatePayload,
    WhatsAppContactCreate,
    WhatsAppContactResponse,
    WhatsAppContactUpdate,
)

router = APIRouter(prefix="/manager", tags=["Painel do Gestor da Arena"])


async def verify_venue_manager_access(venue_id: str, payload: dict, db: AsyncSession) -> Venue:
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id, Venue.is_deleted == False))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")
    if payload.get("role") == "SUPERADMIN":
        return venue
    user_id = payload.get("sub")
    mem_res = await db.execute(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == venue.organization_id,
            OrganizationMember.user_id == user_id
        )
    )
    if not mem_res.scalar_one_or_none():
        raise HTTPException(status_code=403, detail="Acesso negado: você não tem permissão para gerenciar esta arena.")
    return venue


@router.get("/timeline")
async def get_manager_timeline(
    target_date: Optional[date] = Query(None, description="Data da timeline (padrão hoje)"),
    venue_id: Optional[str] = Query(None, description="Filtrar por arena específica"),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna a linha do tempo diária para a arena do gestor.
    """
    if not target_date:
        target_date = datetime.now(timezone.utc).date()

    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    # Identificar organização do gestor se não for SuperAdmin
    org_id = None
    if not is_superadmin:
        org_res = await db.execute(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        org_id = org_res.scalar_one_or_none()
        if not org_id:
            return {"date": target_date.isoformat(), "timeline": []}

    # Buscar arenas e quadras da organização (excluindo arenas deletadas)
    venue_query = (
        select(Venue)
        .where(Venue.is_deleted == False)
        .options(
            selectinload(Venue.courts),
            selectinload(Venue.operating_hours)
        )
        .order_by(Venue.is_active.desc(), Venue.is_published.desc(), Venue.name.asc())
    )
    if venue_id:
        if not is_superadmin:
            venue_query = venue_query.where(Venue.organization_id == org_id, Venue.id == venue_id)
        else:
            venue_query = venue_query.where(Venue.id == venue_id)
    elif org_id:
        venue_query = venue_query.where(Venue.organization_id == org_id)

    venues_res = await db.execute(venue_query)
    venues = venues_res.scalars().all()

    if not venues:
        return {"date": target_date.isoformat(), "timeline": []}

    day_start = datetime.combine(target_date, time(0, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(target_date, time(23, 59, 59), tzinfo=timezone.utc)

    timeline_data = []
    for venue in venues:
        venue_timeline = {
            "venue_id": venue.id,
            "venue_name": venue.name,
            "courts": []
        }
        op_hour = get_venue_day_operating_hours(venue.operating_hours, target_date)
        operational_slots = generate_operational_hourly_slots(op_hour, target_date)

        for court in venue.courts:
            # Reservas do dia para esta quadra
            bookings_res = await db.execute(
                select(Booking)
                .where(
                    Booking.court_id == court.id,
                    Booking.status.in_(["PENDING", "CONFIRMED"]),
                    Booking.start_time <= day_end,
                    Booking.end_time >= day_start
                )
                .options(selectinload(Booking.user))
            )
            bookings = bookings_res.scalars().all()

            # Bloqueios do dia para esta quadra
            blocks_res = await db.execute(
                select(CourtBlock)
                .where(
                    CourtBlock.court_id == court.id,
                    CourtBlock.start_time <= day_end,
                    CourtBlock.end_time >= day_start
                )
            )
            court_blocks = blocks_res.scalars().all()

            slots = []
            for slot_info in operational_slots:
                slot_time = slot_info["slot_time"]
                slot_end = slot_info["slot_end"]
                slot_dt_start = slot_info["start_time"]
                slot_dt_end = slot_info["end_time"]

                booking = next((b for b in bookings if b.start_time < slot_dt_end and b.end_time > slot_dt_start), None)
                block = next((bk for bk in court_blocks if bk.start_time < slot_dt_end and bk.end_time > slot_dt_start), None)

                if booking:
                    is_hold = booking.status == "PENDING" or booking.payment_status == "PENDING"
                    is_paid = booking.payment_status == "PAID"
                    slots.append({
                        "hour": slot_time,
                        "end_hour": slot_end,
                        "status": "HOLD" if is_hold else "BOOKED",
                        "color": "#D97706" if is_hold else "#0F172A",
                        "booking_id": booking.id,
                        "customer_name": booking.user.full_name if booking.user else "Cliente Balcão",
                        "customer_email": booking.user.email if booking.user else None,
                        "booking_type": booking.booking_type,
                        "payment_status": booking.payment_status,
                        "is_paid": is_paid,
                        "label": f"{slot_time} - {slot_end} • {court.name} -- {'Aguardando Pagamento (Hold)' if is_hold else 'Confirmado'}",
                        "total_amount": float(booking.total_amount)
                    })
                elif block:
                    slots.append({
                        "hour": slot_time,
                        "end_hour": slot_end,
                        "status": "BLOCKED",
                        "color": "#DC2626",  # Vermelho para bloqueio/manutenção
                        "block_id": block.id,
                        "customer_name": "BLOQUEIO",
                        "booking_type": "MAINTENANCE",
                        "label": f"{slot_time} - {slot_end} • {court.name} -- {block.reason or 'Manutenção'}",
                        "reason": block.reason
                    })
                else:
                    slots.append({
                        "hour": slot_time,
                        "end_hour": slot_end,
                        "status": "AVAILABLE",
                        "color": "#059669",  # Verde-esmeralda oficial
                        "booking_id": None,
                        "customer_name": None,
                        "booking_type": None,
                        "label": "Disponível • Horário livre",
                        "hourly_rate": float(court.default_hourly_rate)
                    })

            venue_timeline["courts"].append({
                "court_id": court.id,
                "court_name": court.name,
                "sport_type": court.sport_type,
                "surface": court.surface,
                "is_indoor": court.is_indoor,
                "slots": slots
            })
        timeline_data.append(venue_timeline)

    return {
        "date": target_date.isoformat(),
        "timeline": timeline_data
    }


@router.get("/stats")
async def get_manager_stats(
    venue_id: Optional[str] = Query(None, description="Filtrar métricas por arena"),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    today = datetime.now(timezone.utc).date()
    day_start = datetime.combine(today, time(0, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(today, time(23, 59, 59), tzinfo=timezone.utc)

    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    org_id = None
    if not is_superadmin:
        org_res = await db.execute(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        org_id = org_res.scalar_one_or_none()
        if not org_id:
            return {
                "today": today.isoformat(),
                "total_bookings_today": 0,
                "revenue_today": 0.0,
                "occupancy_rate_percentage": 0.0,
                "active_courts_count": 0
            }

    court_query = (
        select(Court.id)
        .join(Venue, Court.venue_id == Venue.id)
        .where(Venue.is_deleted == False, Court.is_active == True)
    )
    if venue_id:
        if not is_superadmin:
            court_query = court_query.where(Venue.organization_id == org_id, Venue.id == venue_id)
        else:
            court_query = court_query.where(Venue.id == venue_id)
    elif org_id:
        court_query = court_query.where(Venue.organization_id == org_id)

    c_res = await db.execute(court_query)
    court_ids = c_res.scalars().all()
    active_courts_count = len(court_ids)

    if not court_ids:
        return {
            "today": today.isoformat(),
            "total_bookings_today": 0,
            "revenue_today": 0.0,
            "occupancy_rate_percentage": 0.0,
            "active_courts_count": 0
        }

    # Contagem de reservas de hoje
    booking_query = select(func.count(Booking.id)).where(
        Booking.court_id.in_(court_ids),
        Booking.start_time >= day_start,
        Booking.start_time <= day_end,
        Booking.status.in_(["PENDING", "CONFIRMED"])
    )
    res_count = await db.execute(booking_query)
    total_bookings_today = res_count.scalar() or 0

    # Receita confirmada de hoje
    rev_query = select(func.sum(Booking.total_amount)).where(
        Booking.court_id.in_(court_ids),
        Booking.start_time >= day_start,
        Booking.start_time <= day_end,
        Booking.payment_status == "PAID"
    )
    revenue_res = await db.execute(rev_query)
    today_revenue = revenue_res.scalar() or Decimal("0.00")

    # Cálculo dinâmico da capacidade operacional de slots com base no horário de funcionamento real
    venue_q = (
        select(Venue)
        .where(Venue.is_deleted == False)
        .options(selectinload(Venue.courts), selectinload(Venue.operating_hours))
    )
    if venue_id:
        if not is_superadmin:
            venue_q = venue_q.where(Venue.organization_id == org_id, Venue.id == venue_id)
        else:
            venue_q = venue_q.where(Venue.id == venue_id)
    elif org_id:
        venue_q = venue_q.where(Venue.organization_id == org_id)

    v_res = await db.execute(venue_q)
    venues_for_stats = v_res.scalars().all()

    total_slots = 0
    for v in venues_for_stats:
        op_h = get_venue_day_operating_hours(v.operating_hours, today)
        day_slots = generate_operational_hourly_slots(op_h, today)
        active_courts = [c for c in v.courts if c.is_active]
        total_slots += len(active_courts) * len(day_slots)

    occupancy_rate = min(100.0, round((total_bookings_today / total_slots) * 100.0, 1)) if total_slots > 0 else 0.0

    return {
        "today": today.isoformat(),
        "total_bookings_today": total_bookings_today,
        "revenue_today": float(today_revenue),
        "occupancy_rate_percentage": occupancy_rate,
        "active_courts_count": active_courts_count
    }


@router.get("/venues")
async def list_manager_venues(
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Lista as arenas que o gestor autenticado administra, incluindo quadras
    e canais de atendimento WhatsApp cadastrados.
    """
    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    query = (
        select(Venue)
        .where(Venue.is_deleted == False)
        .options(
            selectinload(Venue.courts),
            selectinload(Venue.whatsapp_contacts)
        )
        .order_by(Venue.is_active.desc(), Venue.is_published.desc(), Venue.name.asc())
    )

    if not is_superadmin:
        org_res = await db.execute(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        org_id = org_res.scalar_one_or_none()
        if not org_id:
            return []
        query = query.where(Venue.organization_id == org_id)

    venues_res = await db.execute(query)
    venues = venues_res.scalars().all()

    result = []
    for v in venues:
        result.append({
            "id": v.id,
            "name": v.name,
            "slug": v.slug,
            "description": v.description,
            "phone": v.phone,
            "cover_image_url": v.cover_image_url,
            "address_street": v.address_street,
            "address_number": v.address_number,
            "neighborhood": v.neighborhood,
            "city": v.city,
            "state": v.state,
            "courts": [
                {
                    "id": c.id,
                    "name": c.name,
                    "sport_type": c.sport_type,
                    "surface": c.surface,
                    "default_hourly_rate": float(c.default_hourly_rate),
                    "discount_percentage": float(c.discount_percentage or 0),
                    "promo_badge": c.promo_badge,
                    "promo_subtext": c.promo_subtext,
                    "is_active": c.is_active
                }
                for c in v.courts
            ],
            "whatsapp_contacts": [
                {
                    "id": w.id,
                    "venue_id": w.venue_id,
                    "department": w.department,
                    "label": w.label,
                    "phone_number": w.phone_number,
                    "custom_message": w.custom_message,
                    "is_primary": w.is_primary,
                    "is_active": w.is_active
                }
                for w in v.whatsapp_contacts
            ]
        })

    return result


@router.post("/venues/{venue_id}/whatsapp-contacts", response_model=WhatsAppContactResponse, status_code=status.HTTP_201_CREATED)
async def create_venue_whatsapp_contact(
    venue_id: str,
    data: WhatsAppContactCreate,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Cadastra um novo número de WhatsApp para uma arena gerida pelo usuário.
    Permite setorizar (Reservas, Atendimento, Financeiro, Torneios, etc.).
    """
    venue = await verify_venue_manager_access(venue_id, payload, db)

    # Se for marcado como principal, desmarcar anteriores
    if data.is_primary:
        existing_contacts = await db.execute(
            select(WhatsAppContact).where(WhatsAppContact.venue_id == venue.id)
        )
        for contact in existing_contacts.scalars().all():
            contact.is_primary = False

    new_contact = WhatsAppContact(
        venue_id=venue.id,
        department=data.department or "Reservas",
        label=data.label,
        phone_number=data.phone_number,
        custom_message=data.custom_message,
        is_primary=data.is_primary,
        is_active=data.is_active
    )
    db.add(new_contact)
    await db.commit()
    await db.refresh(new_contact)
    return new_contact


@router.put("/whatsapp-contacts/{contact_id}", response_model=WhatsAppContactResponse)
async def update_venue_whatsapp_contact(
    contact_id: str,
    data: WhatsAppContactUpdate,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Atualiza número, setor, mensagem ou status do contato de WhatsApp da arena.
    """
    contact_res = await db.execute(select(WhatsAppContact).where(WhatsAppContact.id == contact_id))
    contact = contact_res.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contato não encontrado.")

    if contact.venue_id:
        await verify_venue_manager_access(contact.venue_id, payload, db)

    if data.is_primary and contact.venue_id:
        other_contacts = await db.execute(
            select(WhatsAppContact).where(
                WhatsAppContact.venue_id == contact.venue_id,
                WhatsAppContact.id != contact.id
            )
        )
        for c in other_contacts.scalars().all():
            c.is_primary = False

    update_dict = data.model_dump(exclude_unset=True)
    for field, value in update_dict.items():
        setattr(contact, field, value)

    await db.commit()
    await db.refresh(contact)
    return contact


@router.delete("/whatsapp-contacts/{contact_id}")
async def delete_venue_whatsapp_contact(
    contact_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Remove um contato de WhatsApp de uma arena.
    """
    contact_res = await db.execute(select(WhatsAppContact).where(WhatsAppContact.id == contact_id))
    contact = contact_res.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contato não encontrado.")

    if contact.venue_id:
        await verify_venue_manager_access(contact.venue_id, payload, db)

    await db.delete(contact)
    await db.commit()
    return {"success": True, "message": "Contato WhatsApp removido com sucesso."}


class CourtBlockCreate(BaseModel):
    start_time: datetime
    end_time: datetime
    reason: Optional[str] = "Manutenção preventiva / Evento interno"


class CourtBlockResponse(BaseModel):
    id: str
    court_id: str
    start_time: datetime
    end_time: datetime
    reason: Optional[str] = None
    created_at: datetime
    model_config = {"from_attributes": True}


@router.get("/venues/{venue_id}/courts/{court_id}/blocks", response_model=List[CourtBlockResponse])
async def list_court_blocks(
    venue_id: str,
    court_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Lista todos os bloqueios ativos ou futuros cadastrados para uma quadra.
    """
    await verify_venue_manager_access(venue_id, payload, db)

    court_res = await db.execute(select(Court).where(Court.id == court_id, Court.venue_id == venue_id))
    if not court_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Quadra não encontrada nesta arena.")

    res = await db.execute(
        select(CourtBlock)
        .where(CourtBlock.court_id == court_id)
        .order_by(CourtBlock.start_time.asc())
    )
    return list(res.scalars().all())


@router.post("/venues/{venue_id}/courts/{court_id}/blocks", response_model=CourtBlockResponse, status_code=status.HTTP_201_CREATED)
async def create_court_block(
    venue_id: str,
    court_id: str,
    data: CourtBlockCreate,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Cadastra um bloqueio de horário em uma quadra (ex: manutenção, evento privado, chuva).
    Impede novas reservas online/balcão e valida conflito com reservas existentes.
    """
    await verify_venue_manager_access(venue_id, payload, db)

    court_res = await db.execute(select(Court).where(Court.id == court_id, Court.venue_id == venue_id))
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada nesta arena.")

    start_dt = data.start_time if data.start_time.tzinfo else data.start_time.replace(tzinfo=timezone.utc)
    end_dt = data.end_time if data.end_time.tzinfo else data.end_time.replace(tzinfo=timezone.utc)

    if start_dt >= end_dt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O horário de início do bloqueio deve ser anterior ao de término."
        )

    # 0. Controle de concorrência transacional compartilhado por quadra (Advisory Lock)
    await acquire_court_advisory_lock(db, court_id)

    # 1. Validar se há reservas confirmadas ou pendentes no intervalo
    now = datetime.now(timezone.utc)
    overlap_booking = await db.execute(
        select(Booking).where(
            Booking.court_id == court_id,
            Booking.status.in_(["CONFIRMED", "PENDING"]),
            or_(Booking.expires_at.is_(None), Booking.expires_at > now),
            or_(
                and_(Booking.start_time <= start_dt, Booking.end_time > start_dt),
                and_(Booking.start_time < end_dt, Booking.end_time >= end_dt),
                and_(Booking.start_time >= start_dt, Booking.end_time <= end_dt)
            )
        )
    )
    if overlap_booking.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Não é possível criar o bloqueio pois já existe uma reserva confirmada ou em andamento neste horário."
        )

    # 2. Validar se há outro bloqueio sobreposto
    overlap_block = await db.execute(
        select(CourtBlock).where(
            CourtBlock.court_id == court_id,
            or_(
                and_(CourtBlock.start_time <= start_dt, CourtBlock.end_time > start_dt),
                and_(CourtBlock.start_time < end_dt, CourtBlock.end_time >= end_dt),
                and_(CourtBlock.start_time >= start_dt, CourtBlock.end_time <= end_dt)
            )
        )
    )
    if overlap_block.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Já existe um bloqueio cadastrado para esta quadra que sobrepõe o horário informado."
        )

    new_block = CourtBlock(
        court_id=court_id,
        start_time=start_dt,
        end_time=end_dt,
        reason=data.reason
    )
    db.add(new_block)
    await db.commit()
    await db.refresh(new_block)
    return new_block


@router.delete("/venues/{venue_id}/courts/{court_id}/blocks/{block_id}")
async def delete_court_block(
    venue_id: str,
    court_id: str,
    block_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Remove um bloqueio de horário, liberando a quadra para reservas novamente.
    """
    await verify_venue_manager_access(venue_id, payload, db)

    court_res = await db.execute(select(Court).where(Court.id == court_id, Court.venue_id == venue_id))
    if not court_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Quadra não encontrada nesta arena.")

    block_res = await db.execute(
        select(CourtBlock).where(CourtBlock.id == block_id, CourtBlock.court_id == court_id)
    )
    block = block_res.scalar_one_or_none()
    if not block:
        raise HTTPException(status_code=404, detail="Bloqueio não encontrado.")

    await db.delete(block)
    await db.commit()
    return {"success": True, "message": "Bloqueio removido com sucesso. Horário liberado para reservas."}


class RecordPaymentRequest(BaseModel):
    payment_method: str = "CASH_AT_VENUE"  # CASH_AT_VENUE, PIX_AT_VENUE, CARD_AT_VENUE
    amount: Optional[Decimal] = None
    notes: Optional[str] = None


@router.post("/bookings/{booking_id}/record-payment")
async def record_operator_payment(
    booking_id: str,
    data: RecordPaymentRequest,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Registra o recebimento de pagamento presencial (balcão/mensalista) por um operador autorizado.
    Separa o ciclo de vida da reserva e do pagamento com auditoria completa.
    """
    stmt = (
        select(Booking)
        .where(Booking.id == booking_id)
        .options(
            selectinload(Booking.payment),
            selectinload(Booking.court).selectinload(Court.venue),
            selectinload(Booking.user)
        )
    )
    res = await db.execute(stmt)
    booking = res.scalar_one_or_none()
    if not booking:
        raise HTTPException(status_code=404, detail="Reserva não encontrada.")

    # Validação multi-tenant
    if booking.court and booking.court.venue:
        await verify_venue_manager_access(booking.court.venue.id, payload, db)

    if booking.payment_status == "PAID":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta reserva já possui pagamento confirmado anteriormente."
        )

    now = datetime.now(timezone.utc)
    payment_amount = data.amount if data.amount is not None else booking.total_amount

    # Atualizar reserva
    booking.payment_status = "PAID"
    if booking.status == "PENDING":
        booking.status = "CONFIRMED"
    booking.expires_at = None

    # Atualizar ou criar registro de pagamento
    payment = booking.payment
    if payment:
        payment.status = "PAID"
        payment.paid_at = now
        payment.payment_method = data.payment_method
        payment.amount = payment_amount
        payment.net_venue_amount = payment_amount
    else:
        import uuid
        payment = Payment(
            booking_id=booking.id,
            venue_id=booking.court.venue.id if booking.court and booking.court.venue else None,
            amount=payment_amount,
            platform_fee=Decimal("0.00"),
            gateway_fee=Decimal("0.00"),
            net_venue_amount=payment_amount,
            payment_method=data.payment_method,
            status="PAID",
            paid_at=now,
            payer_name=booking.user.full_name if booking.user else "Cliente Balcão"
        )
        db.add(payment)

    import json
    log = PaymentEventLog(
        booking_id=booking.id,
        payment_id=payment.id if payment else None,
        event_type="OPERATOR_PAYMENT_RECORDED",
        payload=json.dumps({
            "operator_id": payload.get("sub"),
            "operator_role": payload.get("role"),
            "payment_method": data.payment_method,
            "amount": float(payment_amount),
            "notes": data.notes,
            "recorded_at": now.isoformat()
        }),
        status="SUCCESS"
    )
    db.add(log)

    await db.commit()
    await db.refresh(booking)

    return {
        "success": True,
        "message": "Pagamento presencial registrado com sucesso pelo operador.",
        "booking_id": booking.id,
        "payment_status": booking.payment_status,
        "booking_status": booking.status,
        "amount": float(payment_amount),
        "payment_method": data.payment_method,
        "paid_at": now.isoformat()
    }


# ==============================================================================
# AUTONOMIA DO GESTOR & CONFIGURAÇÃO "MINHA ARENA"
# ==============================================================================

async def get_manager_venue(payload: dict, db: AsyncSession, venue_id: Optional[str] = None) -> Venue:
    """
    Retorna a arena sob gestão do usuário logado (MANAGER ou SUPERADMIN).
    """
    if venue_id:
        return await verify_venue_manager_access(venue_id, payload, db)

    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    if is_superadmin:
        stmt = (
            select(Venue)
            .where(Venue.is_deleted == False)
            .order_by(Venue.created_at.desc())
        )
        res = await db.execute(stmt)
        venue = res.scalars().first()
        if not venue:
            raise HTTPException(status_code=404, detail="Nenhuma arena cadastrada no sistema.")
        return venue

    stmt = (
        select(Venue)
        .join(OrganizationMember, OrganizationMember.organization_id == Venue.organization_id)
        .where(
            OrganizationMember.user_id == user_id,
            Venue.is_deleted == False
        )
    )
    res = await db.execute(stmt)
    venue = res.scalars().first()
    if not venue:
        raise HTTPException(status_code=404, detail="Nenhuma arena vinculada à sua conta de gestor.")
    return venue


@router.get("/venues/current")
async def get_current_manager_venue(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna todos os dados da arena gerenciada, incluindo configurações e status de publicação.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    # Carregar contagens e plano
    courts_res = await db.execute(
        select(func.count(Court.id)).where(Court.venue_id == venue.id, Court.is_active == True)
    )
    active_courts_count = courts_res.scalar() or 0

    sub_res = await db.execute(
        select(Subscription)
        .options(selectinload(Subscription.plan))
        .where(Subscription.organization_id == venue.organization_id)
    )
    subscription = sub_res.scalar_one_or_none()

    return {
        "id": venue.id,
        "organization_id": venue.organization_id,
        "name": venue.name,
        "slug": venue.slug,
        "description": venue.description,
        "phone": venue.phone,
        "address_street": venue.address_street,
        "address_number": venue.address_number,
        "address_complement": venue.address_complement,
        "neighborhood": venue.neighborhood,
        "city": venue.city,
        "state": venue.state,
        "postal_code": venue.postal_code,
        "latitude": venue.latitude,
        "longitude": venue.longitude,
        "cover_image_url": venue.cover_image_url,
        "logo_url": venue.logo_url,
        "amenities": venue.amenities,
        "cancellation_rules": venue.cancellation_rules,
        "rating_average": venue.rating_average,
        "rating_count": venue.rating_count,
        "is_active": venue.is_active,
        "is_published": venue.is_published,
        "active_courts_count": active_courts_count,
        "subscription_plan": subscription.plan.tier if subscription and subscription.plan else "START",
        "created_at": venue.created_at.isoformat() if venue.created_at else None,
        "updated_at": venue.updated_at.isoformat() if venue.updated_at else None,
    }


@router.put("/venues/current")
async def update_current_manager_venue(
    data: VenueUpdatePayload,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Atualiza as informações cadastrais e operacionais da arena pelo proprietário.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    update_dict = data.model_dump(exclude_unset=True)
    for field, val in update_dict.items():
        if hasattr(venue, field):
            setattr(venue, field, val)

    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(venue)

    return {
        "success": True,
        "message": "Informações da arena atualizadas com sucesso.",
        "venue": {
            "id": venue.id,
            "name": venue.name,
            "slug": venue.slug,
            "description": venue.description,
            "phone": venue.phone,
            "address_street": venue.address_street,
            "address_number": venue.address_number,
            "address_complement": venue.address_complement,
            "neighborhood": venue.neighborhood,
            "city": venue.city,
            "state": venue.state,
            "postal_code": venue.postal_code,
            "cover_image_url": venue.cover_image_url,
            "logo_url": venue.logo_url,
            "amenities": venue.amenities,
            "cancellation_rules": venue.cancellation_rules,
            "is_published": venue.is_published,
        }
    }


@router.get("/venues/current/operating-hours")
async def get_current_operating_hours(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna a matriz de horários de funcionamento da semana (0 = Domingo a 6 = Sábado).
    """
    venue = await get_manager_venue(payload, db, venue_id)

    res = await db.execute(
        select(OperatingHour)
        .where(OperatingHour.venue_id == venue.id)
        .order_by(OperatingHour.day_of_week.asc())
    )
    existing_hours = {oh.day_of_week: oh for oh in res.scalars().all()}

    result = []
    for day in range(7):
        if day in existing_hours:
            oh = existing_hours[day]
            result.append({
                "day_of_week": day,
                "open_time": oh.open_time.strftime("%H:%M") if oh.open_time else "07:00",
                "close_time": oh.close_time.strftime("%H:%M") if oh.close_time else "23:00",
                "is_closed": oh.is_closed,
            })
        else:
            result.append({
                "day_of_week": day,
                "open_time": "07:00",
                "close_time": "23:00",
                "is_closed": False,
            })

    return result


@router.put("/venues/current/operating-hours")
async def update_current_operating_hours(
    payload_data: OperatingHoursUpdatePayload,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Salva a configuração de horários de funcionamento semanais da arena.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    res = await db.execute(
        select(OperatingHour).where(OperatingHour.venue_id == venue.id)
    )
    existing_hours = {oh.day_of_week: oh for oh in res.scalars().all()}

    for item in payload_data.hours:
        try:
            ot_parts = item.open_time.split(":")
            ct_parts = item.close_time.split(":")
            ot = time(int(ot_parts[0]), int(ot_parts[1]))
            ct = time(int(ct_parts[0]), int(ct_parts[1]))
        except Exception:
            raise HTTPException(
                status_code=400,
                detail=f"Formato de horário inválido para o dia {item.day_of_week}. Use HH:MM."
            )

        if item.day_of_week in existing_hours:
            oh = existing_hours[item.day_of_week]
            oh.open_time = ot
            oh.close_time = ct
            oh.is_closed = item.is_closed
        else:
            new_oh = OperatingHour(
                venue_id=venue.id,
                day_of_week=item.day_of_week,
                open_time=ot,
                close_time=ct,
                is_closed=item.is_closed,
            )
            db.add(new_oh)

    await db.commit()
    return {"success": True, "message": "Horários de funcionamento atualizados com sucesso."}


@router.get("/venues/current/courts")
async def list_current_courts(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Lista todas as quadras da arena com detalhes técnicos e fotos.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    stmt = (
        select(Court)
        .where(Court.venue_id == venue.id)
        .options(selectinload(Court.images))
        .order_by(Court.name.asc())
    )
    res = await db.execute(stmt)
    courts = res.scalars().all()

    result = []
    for c in courts:
        imgs = [img.image_url for img in c.images] if c.images else []
        result.append({
            "id": c.id,
            "venue_id": c.venue_id,
            "name": c.name,
            "sport_type": c.sport_type,
            "surface": c.surface,
            "is_indoor": c.is_indoor,
            "description": c.description,
            "dimensions": c.dimensions,
            "capacity": c.capacity,
            "rules": c.rules,
            "default_hourly_rate": float(c.default_hourly_rate),
            "discount_percentage": float(c.discount_percentage or 0.0),
            "promo_badge": c.promo_badge,
            "promo_subtext": c.promo_subtext,
            "is_active": c.is_active,
            "images": imgs,
        })
    return result


@router.post("/venues/current/courts")
async def create_current_court(
    data: CourtManagerCreate,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Cadastra uma nova quadra na arena respeitando o limite do plano contratado.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    # Validar limites do plano contratado
    sub_res = await db.execute(
        select(Subscription)
        .options(selectinload(Subscription.plan))
        .where(Subscription.organization_id == venue.organization_id)
    )
    subscription = sub_res.scalar_one_or_none()

    allowed_courts = 2
    if subscription:
        if subscription.custom_max_courts:
            allowed_courts = subscription.custom_max_courts
        elif subscription.plan and subscription.plan.max_courts:
            allowed_courts = subscription.plan.max_courts

    count_res = await db.execute(
        select(func.count(Court.id)).where(Court.venue_id == venue.id)
    )
    current_count = count_res.scalar() or 0

    if current_count >= allowed_courts:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Limite de quadras atingido para o plano atual ({allowed_courts} quadras). Atualize seu plano para cadastrar mais quadras."
        )

    court = Court(
        venue_id=venue.id,
        name=data.name.strip(),
        sport_type=data.sport_type,
        surface=data.surface,
        is_indoor=data.is_indoor,
        description=data.description,
        dimensions=data.dimensions,
        capacity=data.capacity,
        rules=data.rules,
        default_hourly_rate=data.default_hourly_rate,
        discount_percentage=data.discount_percentage,
        promo_badge=data.promo_badge,
        promo_subtext=data.promo_subtext,
        is_active=data.is_active,
    )
    db.add(court)
    await db.commit()
    await db.refresh(court)

    return {
        "success": True,
        "message": "Quadra cadastrada com sucesso.",
        "court": {
            "id": court.id,
            "name": court.name,
            "sport_type": court.sport_type,
            "surface": court.surface,
            "is_indoor": court.is_indoor,
            "default_hourly_rate": float(court.default_hourly_rate),
            "is_active": court.is_active,
        }
    }


@router.put("/venues/current/courts/{court_id}")
async def update_current_court(
    court_id: str,
    data: CourtManagerUpdate,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Atualiza as configurações, modalidades, dimensões e tarifas da quadra.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    court_res = await db.execute(
        select(Court).where(Court.id == court_id, Court.venue_id == venue.id)
    )
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")

    update_dict = data.model_dump(exclude_unset=True)
    for field, val in update_dict.items():
        if hasattr(court, field):
            setattr(court, field, val)

    court.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(court)

    return {
        "success": True,
        "message": "Quadra atualizada com sucesso.",
        "court": {
            "id": court.id,
            "name": court.name,
            "sport_type": court.sport_type,
            "surface": court.surface,
            "is_indoor": court.is_indoor,
            "default_hourly_rate": float(court.default_hourly_rate),
            "discount_percentage": float(court.discount_percentage or 0.0),
            "promo_badge": court.promo_badge,
            "is_active": court.is_active,
        }
    }


@router.delete("/venues/current/courts/{court_id}")
async def delete_current_court(
    court_id: str,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Exclui ou desativa a quadra garantindo a integridade de reservas e pagamentos existentes.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    court_res = await db.execute(
        select(Court).where(Court.id == court_id, Court.venue_id == venue.id)
    )
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")

    # Verificar existência de reservas vinculadas
    booking_count_res = await db.execute(
        select(func.count(Booking.id)).where(Booking.court_id == court_id)
    )
    booking_count = booking_count_res.scalar() or 0

    if booking_count > 0:
        court.is_active = False
        await db.commit()
        return {
            "success": True,
            "action": "DEACTIVATED",
            "message": f"A quadra possui {booking_count} reservas registradas. Por segurança fiscal e contábil, ela foi desativada em vez de excluída."
        }

    await db.delete(court)
    await db.commit()
    return {
        "success": True,
        "action": "DELETED",
        "message": "Quadra excluída com sucesso."
    }


@router.get("/venues/current/subscription")
async def get_current_subscription(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna detalhes do plano contratado, limites e status financeiro do SaaS.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    sub_res = await db.execute(
        select(Subscription)
        .options(selectinload(Subscription.plan))
        .where(Subscription.organization_id == venue.organization_id)
    )
    subscription = sub_res.scalar_one_or_none()

    count_res = await db.execute(
        select(func.count(Court.id)).where(Court.venue_id == venue.id, Court.is_active == True)
    )
    active_courts_count = count_res.scalar() or 0

    if not subscription:
        return {
            "tier": "START",
            "name": "Plano Start",
            "commercial_modality": "FIXED",
            "monthly_price": 97.00,
            "max_courts": 2,
            "active_courts": active_courts_count,
            "commission_percentage": 0.00,
            "status": "ACTIVE",
            "trial_end_date": None,
            "can_add_court": active_courts_count < 2,
        }

    allowed_courts = subscription.custom_max_courts or (subscription.plan.max_courts if subscription.plan else 2)
    plan_name = subscription.plan.name if subscription.plan else "Plano Start"
    plan_tier = subscription.plan.tier if subscription.plan else "START"
    monthly_price = float(subscription.custom_monthly_price or (subscription.plan.monthly_price if subscription.plan else 0))
    commission_pct = float(subscription.custom_commission_percentage or (subscription.plan.commission_percentage if subscription.plan else 0))

    return {
        "id": subscription.id,
        "tier": plan_tier,
        "name": plan_name,
        "commercial_modality": subscription.plan.commercial_modality if subscription.plan else "FIXED",
        "monthly_price": monthly_price,
        "max_courts": allowed_courts,
        "active_courts": active_courts_count,
        "commission_percentage": commission_pct,
        "status": subscription.status,
        "current_period_end": subscription.current_period_end.isoformat() if subscription.current_period_end else None,
        "trial_end_date": subscription.trial_end_date.isoformat() if subscription.trial_end_date else None,
        "is_custom_contract": subscription.is_custom_contract,
        "can_add_court": active_courts_count < allowed_courts,
    }


@router.get("/venues/current/employees")
async def list_current_employees(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna os funcionários e colaboradores com acesso à organização da arena.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    stmt = (
        select(OrganizationMember)
        .options(selectinload(OrganizationMember.user))
        .where(OrganizationMember.organization_id == venue.organization_id)
    )
    res = await db.execute(stmt)
    members = res.scalars().all()

    result = []
    for m in members:
        if m.user:
            result.append({
                "id": m.id,
                "user_id": m.user_id,
                "email": m.user.email,
                "full_name": m.user.full_name,
                "phone": m.user.phone,
                "role": m.role,
                "is_active": m.user.is_active,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            })
    return result


class AddEmployeeRequest(BaseModel):
    email: str
    full_name: str
    phone: Optional[str] = None
    role: str = "EMPLOYEE"  # MANAGER, EMPLOYEE


@router.post("/venues/current/employees")
async def add_current_employee(
    data: AddEmployeeRequest,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Adiciona um novo colaborador à organização da arena.
    """
    venue = await get_manager_venue(payload, db, venue_id)
    clean_email = data.email.strip().lower()

    # Buscar se o usuário já existe
    user_res = await db.execute(select(User).where(User.email == clean_email))
    user = user_res.scalar_one_or_none()

    if not user:
        # Criar usuário novo com senha temporária
        import uuid
        temp_pwd = str(uuid.uuid4())[:8]
        user = User(
            email=clean_email,
            hashed_password=get_password_hash(temp_pwd),
            full_name=data.full_name.strip(),
            phone=data.phone,
            role=data.role,
            is_active=True,
        )
        db.add(user)
        await db.flush()

    # Verificar se já é membro
    mem_res = await db.execute(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == venue.organization_id,
            OrganizationMember.user_id == user.id,
        )
    )
    if mem_res.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este usuário já faz parte da equipe desta arena."
        )

    membership = OrganizationMember(
        organization_id=venue.organization_id,
        user_id=user.id,
        role=data.role,
    )
    db.add(membership)
    await db.commit()

    return {
        "success": True,
        "message": f"Colaborador {user.full_name} vinculado com sucesso à arena.",
        "employee": {
            "user_id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": membership.role,
        }
    }


@router.delete("/venues/current/employees/{user_id}")
async def remove_current_employee(
    user_id: str,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Remove o acesso de um colaborador da arena.
    """
    venue = await get_manager_venue(payload, db, venue_id)
    caller_id = payload.get("sub")

    if user_id == caller_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Você não pode remover seu próprio acesso administrativo."
        )

    mem_res = await db.execute(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == venue.organization_id,
            OrganizationMember.user_id == user_id,
        )
    )
    membership = mem_res.scalar_one_or_none()
    if not membership:
        raise HTTPException(status_code=404, detail="Colaborador não encontrado na organização.")

    await db.delete(membership)
    await db.commit()
    return {"success": True, "message": "Colaborador desvinculado com sucesso."}


def is_valid_cancellation_policy(text: Optional[str]) -> bool:
    """
    Valida se a política de cancelamento é real e substantiva.
    Rejeita placeholders como 'teste', 'test', strings genéricas ou muito curtas.
    """
    if not text:
        return False
    cleaned = text.strip()
    if len(cleaned) < 15:
        return False
    lower = cleaned.lower()
    placeholders = {
        "teste", "test", "testing", "asdf", "qwerty", "placeholder",
        "regras", "regra", "a definir", "padrao", "padrão", "sem regras",
        "nenhuma", "nao informado", "não informado", "cancelamento",
        "politica", "política", "sem regra", "n/a", "qualquer"
    }
    if lower in placeholders:
        return False
    words = [w for w in re.split(r"\s+", lower) if w]
    if len(words) < 2:
        return False
    if all(w in placeholders for w in words):
        return False
    # Rejeitar strings com caracteres essencialmente repetidos
    if len(set(lower.replace(" ", ""))) < 4:
        return False
    return True


@router.get("/venues/current/checklist", response_model=PublicationChecklistResponse)
async def get_publication_checklist(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Avalia os 9 critérios obrigatórios para a publicação da arena no marketplace público.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    # 1. Dados gerais
    has_general_info = bool(venue.name and len(venue.name.strip()) >= 3 and venue.description)

    # 2. Endereço completo
    has_address = bool(
        venue.address_street and venue.address_number and venue.neighborhood and venue.city and venue.state
    )

    # 3. Contato configurado
    contact_count_res = await db.execute(
        select(func.count(WhatsAppContact.id)).where(
            WhatsAppContact.venue_id == venue.id,
            WhatsAppContact.is_active == True,
        )
    )
    contact_count = contact_count_res.scalar() or 0
    has_contact = bool(venue.phone or contact_count > 0)

    # 4. Identidade visual (logo ou foto de capa)
    has_visual = bool(venue.logo_url or venue.cover_image_url)

    # 5. Pelo menos uma quadra
    court_res = await db.execute(
        select(Court).where(Court.venue_id == venue.id, Court.is_active == True)
    )
    courts = court_res.scalars().all()
    has_court = len(courts) > 0

    # 6. Horários configurados
    oh_res = await db.execute(
        select(func.count(OperatingHour.id)).where(OperatingHour.venue_id == venue.id)
    )
    oh_count = oh_res.scalar() or 0
    has_hours = oh_count >= 1

    # 7. Preços definidos (pelo menos uma quadra com tarifa > 0)
    has_pricing = any(c.default_hourly_rate > 0 for c in courts)

    # 8. Regras de cancelamento (política real e substantiva, sem placeholders como 'teste')
    has_cancellation = is_valid_cancellation_policy(venue.cancellation_rules)

    # 9. Método de pagamento disponível (Mercado Pago ou Presencial)
    has_payment = True  # Presencial é sempre aceito por padrão

    items = [
        {
            "id": "general_info",
            "title": "Dados gerais preenchidos",
            "description": "Nome comercial e descrição informativa da arena.",
            "completed": has_general_info,
            "action_tab": "general",
            "required": True,
        },
        {
            "id": "address",
            "title": "Endereço e localização",
            "description": "Logradouro, número, bairro, cidade e estado preenchidos.",
            "completed": has_address,
            "action_tab": "contact",
            "required": True,
        },
        {
            "id": "contact",
            "title": "Canais de contato",
            "description": "Telefone ou número de WhatsApp para atendimento a clientes.",
            "completed": has_contact,
            "action_tab": "contact",
            "required": True,
        },
        {
            "id": "visual_identity",
            "title": "Identidade visual definida",
            "description": "Logo ou foto de capa carregada para destaque no marketplace.",
            "completed": has_visual,
            "action_tab": "visual",
            "required": False,
        },
        {
            "id": "courts",
            "title": "Pelo menos uma quadra cadastrada",
            "description": "Quadra ativa com modalidade e tipo de piso definidos.",
            "completed": has_court,
            "action_tab": "courts",
            "required": True,
        },
        {
            "id": "hours",
            "title": "Horários de funcionamento confirmados",
            "description": "Definição dos dias e horários de abertura e fechamento.",
            "completed": has_hours,
            "action_tab": "hours",
            "required": True,
        },
        {
            "id": "pricing",
            "title": "Tarifas horárias definidas",
            "description": "Preço da hora cadastrado em pelo menos uma quadra ativa.",
            "completed": has_pricing,
            "action_tab": "pricing",
            "required": True,
        },
        {
            "id": "cancellation_policy",
            "title": "Política de cancelamento configurada",
            "description": "Regras claras sobre prazos e reembolso em cancelamentos (mínimo 15 caracteres, sem termos de teste).",
            "completed": has_cancellation,
            "action_tab": "rules",
            "required": True,
        },
        {
            "id": "payment_method",
            "title": "Método de recebimento habilitado",
            "description": "Recebimento presencial (balcão) habilitado por padrão.",
            "completed": has_payment,
            "action_tab": "payments",
            "required": True,
        },
    ]

    is_ready = all(item["completed"] for item in items if item.get("required", True))

    return {
        "is_ready": is_ready,
        "is_published": venue.is_published,
        "items": items,
    }


@router.post("/venues/current/publish")
async def toggle_current_publication(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Publica ou retira a arena do marketplace público.
    Exige o preenchimento dos requisitos essenciais para publicação.
    """
    venue = await get_manager_venue(payload, db, venue_id)

    if not venue.is_active or venue.is_deleted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não é possível publicar uma arena inativa ou arquivada."
        )

    if not venue.is_published:
        # Validar requisitos essenciais
        checklist = await get_publication_checklist(venue_id=venue.id, payload=payload, db=db)
        is_ready = checklist.get("is_ready") if isinstance(checklist, dict) else getattr(checklist, "is_ready", False)
        checklist_items = checklist.get("items") if isinstance(checklist, dict) else getattr(checklist, "items", [])

        if not is_ready:
            missing = [
                item["title"] if isinstance(item, dict) else item.title
                for item in checklist_items
                if not (item["completed"] if isinstance(item, dict) else item.completed)
                and (item.get("required", True) if isinstance(item, dict) else getattr(item, "required", True))
            ]
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Não é possível publicar a arena. Requisitos obrigatórios pendentes: {', '.join(missing)}."
            )
        venue.is_published = True
        msg = "Arena publicada com sucesso no marketplace ArenaGo!"
    else:
        venue.is_published = False
        msg = "Arena recolhida para modo rascunho (DRAFT). Não está mais visível no marketplace público."

    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()

    return {
        "success": True,
        "is_published": venue.is_published,
        "message": msg,
    }


@router.get("/profile")
async def get_manager_profile(
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna os dados do perfil do gestor logado.
    """
    user_id = payload.get("sub")
    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")

    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "phone": user.phone,
        "avatar_url": user.avatar_url,
        "role": user.role,
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }


@router.put("/profile")
async def update_manager_profile(
    data: ManagerProfileUpdate,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
    db: AsyncSession = Depends(get_db)
):
    """
    Permite ao gestor atualizar nome completo e telefone de contato.
    """
    user_id = payload.get("sub")
    user_res = await db.execute(select(User).where(User.id == user_id))
    user = user_res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")

    if data.full_name is not None:
        user.full_name = data.full_name.strip()
    if data.phone is not None:
        user.phone = data.phone.strip()

    user.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(user)

    return {
        "success": True,
        "message": "Perfil atualizado com sucesso.",
        "profile": {
            "id": user.id,
            "full_name": user.full_name,
            "email": user.email,
            "phone": user.phone,
        }
    }


