import re
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user_payload, get_password_hash, require_roles
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.subscription import Subscription
from app.models.user import User
from app.models.venue import Court, CourtImage, OperatingHour, Venue, WhatsAppContact
from app.services.venue_time import is_valid_timezone, resolve_timezone_name, venue_today, venue_tz
from app.services.booking_service import acquire_court_advisory_lock
from app.services.plan_service import (
    answer_offer, contract_view, effective_terms, ensure_court_capacity, ensure_operational, get_contract, get_subscription,
    is_suspended,
)
from app.services.billing_service import cancel_future_invoices, notify_acceptance, stop_recurring
from app.core.rate_limit import client_ip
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
    parse_court_sport_types,
)

router = APIRouter(prefix="/manager", tags=["Painel do Gestor da Arena"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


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
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna a linha do tempo diária para a arena do gestor.
    """
    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    # Identificar organização do gestor se não for SuperAdmin
    org_ids = []
    if not is_superadmin:
        org_res = await db.execute(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        org_ids = list(org_res.scalars().all())
        if not org_ids:
            return {"date": (target_date or date.today()).isoformat(), "timeline": []}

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
            venue_query = venue_query.where(Venue.organization_id.in_(org_ids), Venue.id == venue_id)
        else:
            venue_query = venue_query.where(Venue.id == venue_id)
    elif org_ids:
        venue_query = venue_query.where(Venue.organization_id.in_(org_ids))

    venues_res = await db.execute(venue_query)
    venues = venues_res.scalars().all()

    if not venues:
        return {"date": (target_date or date.today()).isoformat(), "timeline": []}

    if not target_date:
        target_date = venue_today(venues[0])

    day_start = datetime.combine(target_date, time(0, 0), tzinfo=timezone.utc)
    # Inclui a madrugada seguinte: arenas que fecham depois da meia-noite
    day_end = datetime.combine(target_date + timedelta(days=1), time(23, 59, 59), tzinfo=timezone.utc)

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
                    or_(Booking.status == "CONFIRMED", Booking.expires_at.is_(None), Booking.expires_at > datetime.now(timezone.utc)),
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

                booking = next((b for b in bookings if _as_utc(b.start_time) < slot_dt_end and _as_utc(b.end_time) > slot_dt_start), None)
                block = next((bk for bk in court_blocks if _as_utc(bk.start_time) < slot_dt_end and _as_utc(bk.end_time) > slot_dt_start), None)

                if booking:
                    is_hold = booking.status == "PENDING"
                    is_paid = booking.payment_status == "PAID"
                    slots.append({
                        "hour": slot_time,
                        "slot_start": slot_dt_start.isoformat(),
                        "slot_finish": slot_dt_end.isoformat(),
                        "end_hour": slot_end,
                        "status": "HOLD" if is_hold else "BOOKED",
                        "color": "#D97706" if is_hold else "#0F172A",
                        "booking_id": booking.id,
                        "customer_name": booking.customer_name or (booking.user.full_name if booking.user else "Cliente de balcão"),
                        "customer_phone": booking.customer_phone,
                        "customer_email": booking.user.email if (booking.user and not booking.customer_name) else None,
                        "recurrence_id": booking.recurrence_id,
                        "start_time": _as_utc(booking.start_time).isoformat(),
                        "end_time": _as_utc(booking.end_time).isoformat(),
                        "booking_type": booking.booking_type,
                        "payment_status": booking.payment_status,
                        "is_paid": is_paid,
                        "label": f"{slot_time} - {slot_end} • {court.name} - {'Aguardando pagamento' if is_hold else 'Confirmado'}",
                        "total_amount": float(booking.total_amount)
                    })
                elif block:
                    slots.append({
                        "hour": slot_time,
                        "slot_start": slot_dt_start.isoformat(),
                        "slot_finish": slot_dt_end.isoformat(),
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
                        "slot_start": slot_dt_start.isoformat(),
                        "slot_finish": slot_dt_end.isoformat(),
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
    ref_venue = (
        await db.execute(select(Venue).where(Venue.id == venue_id)) if venue_id
        else await db.execute(
            select(Venue)
            .join(OrganizationMember, OrganizationMember.organization_id == Venue.organization_id)
            .where(OrganizationMember.user_id == payload.get("sub"), Venue.is_deleted == False)
        )
    ).scalars().first()
    today = venue_today(ref_venue)
    day_start = datetime.combine(today, time(0, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(today, time(23, 59, 59), tzinfo=timezone.utc)

    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    org_ids = []
    if not is_superadmin:
        org_res = await db.execute(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        org_ids = list(org_res.scalars().all())
        if not org_ids:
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
            court_query = court_query.where(Venue.organization_id.in_(org_ids), Venue.id == venue_id)
        else:
            court_query = court_query.where(Venue.id == venue_id)
    elif org_ids:
        court_query = court_query.where(Venue.organization_id.in_(org_ids))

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
            venue_q = venue_q.where(Venue.organization_id.in_(org_ids), Venue.id == venue_id)
        else:
            venue_q = venue_q.where(Venue.id == venue_id)
    elif org_ids:
        venue_q = venue_q.where(Venue.organization_id.in_(org_ids))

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
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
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
        org_ids = list(org_res.scalars().all())
        if not org_ids:
            return []
        query = query.where(Venue.organization_id.in_(org_ids))

    venues_res = await db.execute(query)
    venues = venues_res.scalars().all()

    suspended = {s.organization_id for s in (await db.execute(select(Subscription).where(
        Subscription.suspended_at.is_not(None)))).scalars() if is_suspended(s)}
    result = []
    for v in venues:
        result.append({
            "id": v.id,
            "name": v.name,
            "slug": v.slug,
            "suspended": v.organization_id in suspended,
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
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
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
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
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
    if overlap_booking.scalars().first():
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
    if overlap_block.scalars().first():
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
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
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


class ClosureCreate(BaseModel):
    start_date: date
    end_date: date
    reason: str = Field(min_length=2, max_length=120)


def _closure_window(start: date, end: date) -> tuple[datetime, datetime]:
    """Das 5h do primeiro dia às 5h seguintes ao último: a madrugada pertence ao dia anterior da agenda."""
    return (
        datetime.combine(start, time(5), tzinfo=timezone.utc),
        datetime.combine(end + timedelta(days=1), time(5), tzinfo=timezone.utc),
    )


async def _venue_blocks(db: AsyncSession, venue_id: str, *where):
    rows = await db.execute(
        select(CourtBlock, Court.name).join(Court, Court.id == CourtBlock.court_id)
        .where(Court.venue_id == venue_id, *where).order_by(CourtBlock.start_time)
    )
    return rows.all()


@router.get("/venues/{venue_id}/closures")
async def list_closures(
    venue_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
    db: AsyncSession = Depends(get_db)
):
    """Feriados e fechamentos futuros: bloqueios que começam e terminam às 5h, agrupados por período."""
    await verify_venue_manager_access(venue_id, payload, db)
    groups: dict = {}
    for block, _ in await _venue_blocks(db, venue_id, CourtBlock.end_time > datetime.now(timezone.utc) - timedelta(hours=12)):
        if block.start_time.hour == 5 and block.end_time.hour == 5 and block.start_time.minute == block.end_time.minute == 0:
            key = (block.start_time.date(), block.end_time.date() - timedelta(days=1), block.reason)
            groups[key] = groups.get(key, 0) + 1
    return [{"start_date": s, "end_date": e, "reason": r, "courts": n} for (s, e, r), n in groups.items()]


@router.post("/venues/{venue_id}/closures", status_code=status.HTTP_201_CREATED)
async def create_closure(
    venue_id: str,
    data: ClosureCreate,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """Fecha todas as quadras ativas no período. Não cancela reservas: se houver alguma, nada é gravado."""
    await verify_venue_manager_access(venue_id, payload, db)
    if data.end_date < data.start_date or (data.end_date - data.start_date).days > 30:
        raise HTTPException(status_code=422, detail="Informe um período de até 31 dias.")
    if data.end_date < datetime.now(timezone.utc).date() - timedelta(days=1):
        raise HTTPException(status_code=422, detail="Escolha uma data futura.")
    start, end = _closure_window(data.start_date, data.end_date)
    courts = (await db.execute(select(Court).where(Court.venue_id == venue_id, Court.is_active.is_(True)).order_by(Court.id))).scalars().all()
    if not courts:
        raise HTTPException(status_code=409, detail="A arena não tem quadras ativas.")
    for court in courts:
        await acquire_court_advisory_lock(db, court.id)
    ids = [c.id for c in courts]
    booked = await db.scalar(select(func.count(Booking.id)).where(
        Booking.court_id.in_(ids), Booking.start_time < end, Booking.end_time > start,
        or_(Booking.status == "CONFIRMED", and_(Booking.status == "PENDING", or_(Booking.expires_at.is_(None), Booking.expires_at > datetime.now(timezone.utc)))),
    ))
    if booked:
        raise HTTPException(status_code=409, detail=f"Há {booked} reserva(s) no período. Remarque ou cancele antes de fechar a arena.")
    clash = await _venue_blocks(db, venue_id, Court.is_active.is_(True), CourtBlock.start_time < end, CourtBlock.end_time > start)
    if clash:
        raise HTTPException(status_code=409, detail=f"Já existe bloqueio no período em: {', '.join(sorted({name for _, name in clash}))}. Libere-o na agenda antes.")
    db.add_all([CourtBlock(court_id=i, start_time=start, end_time=end, reason=data.reason.strip()) for i in ids])
    await db.commit()
    return {"courts": len(ids)}


@router.delete("/venues/{venue_id}/closures")
async def delete_closure(
    venue_id: str,
    start_date: date,
    end_date: date,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    await verify_venue_manager_access(venue_id, payload, db)
    start, end = _closure_window(start_date, end_date)
    blocks = await _venue_blocks(db, venue_id, CourtBlock.start_time == start, CourtBlock.end_time == end)
    if not blocks:
        raise HTTPException(status_code=404, detail="Fechamento não encontrado.")
    for block, _ in blocks:
        await db.delete(block)
    await db.commit()
    return {"courts": len(blocks)}


class RecordPaymentRequest(BaseModel):
    payment_method: str = "CASH_AT_VENUE"  # CASH_AT_VENUE, PIX_AT_VENUE, CARD_AT_VENUE
    amount: Optional[Decimal] = None
    notes: Optional[str] = None


@router.post("/bookings/{booking_id}/record-payment")
async def record_operator_payment(
    booking_id: str,
    data: RecordPaymentRequest,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")),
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
            payer_name=booking.customer_name or (booking.user.full_name if booking.user else "Cliente Balcão")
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

    subscription = await get_subscription(db, venue.organization_id)
    contact = await get_primary_whatsapp(venue.id, db)

    return {
        "whatsapp": contact.phone_number if contact else None,
        "timezone": resolve_timezone_name(venue.timezone, venue.state),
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
        "subscription_plan": subscription.plan.tier if subscription else None,
        "created_at": venue.created_at.isoformat() if venue.created_at else None,
        "updated_at": venue.updated_at.isoformat() if venue.updated_at else None,
    }


async def get_primary_whatsapp(venue_id: str, db: AsyncSession) -> Optional[WhatsAppContact]:
    res = await db.execute(
        select(WhatsAppContact)
        .where(WhatsAppContact.venue_id == venue_id, WhatsAppContact.is_active == True)
        .order_by(WhatsAppContact.is_primary.desc(), WhatsAppContact.created_at.asc())
    )
    return res.scalars().first()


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
    whatsapp = update_dict.pop("whatsapp", None)
    for field in ("name", "address_street", "address_number", "neighborhood", "city", "state", "postal_code"):
        if field in update_dict and not (update_dict[field] or "").strip():
            if field == "name":
                raise HTTPException(status_code=422, detail="O nome da arena é obrigatório.")
            update_dict[field] = ""  # colunas NOT NULL
    if update_dict.get("timezone") and not is_valid_timezone(update_dict["timezone"]):
        raise HTTPException(status_code=422, detail="Fuso horário inválido.")
    for field, val in update_dict.items():
        setattr(venue, field, val.strip() if isinstance(val, str) else val)

    if whatsapp is not None:
        contact = await get_primary_whatsapp(venue.id, db)
        if whatsapp.strip():
            if contact:
                contact.phone_number = whatsapp.strip()
            else:
                db.add(WhatsAppContact(
                    venue_id=venue.id,
                    department="Reservas",
                    label=f"Atendimento {venue.name}",
                    phone_number=whatsapp.strip(),
                    is_primary=True,
                    is_active=True,
                ))
        elif contact:
            contact.is_active = False

    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(venue)

    contact = await get_primary_whatsapp(venue.id, db)
    return {
        "success": True,
        "message": "Informações da arena atualizadas com sucesso.",
        "venue": {
            "whatsapp": contact.phone_number if contact else None,
            "timezone": resolve_timezone_name(venue.timezone, venue.state),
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
        sorted_imgs = sorted(
            c.images or [],
            key=lambda x: (not bool(getattr(x, "is_primary", False)), getattr(x, "sort_order", 0))
        )
        img_urls = [img.image_url for img in sorted_imgs]
        primary_url = sorted_imgs[0].image_url if sorted_imgs else None
        
        c_sport_types = parse_court_sport_types(c.sport_type, getattr(c, "sport_types", None))

        court_images_list = [
            {
                "id": img.id,
                "court_id": img.court_id,
                "image_url": img.image_url,
                "sort_order": img.sort_order,
                "is_primary": bool(getattr(img, "is_primary", False)),
            }
            for img in sorted_imgs
        ]

        result.append({
            "id": c.id,
            "venue_id": c.venue_id,
            "name": c.name,
            "sport_type": c.sport_type,
            "sport_types": c_sport_types,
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
            "images": img_urls,
            "primary_image_url": primary_url,
            "court_images": court_images_list,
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

    if data.is_active:
        await ensure_court_capacity(db, venue)

    standard_sports = {"FOOTBALL", "SAND_VOLLEYBALL", "FOOTVOLLEY"}
    requested_sports = data.sport_types if data.sport_types else [data.sport_type]
    normalized_sports = [s.strip().upper() for s in requested_sports if s and s.strip()]
    if not normalized_sports or any(s not in standard_sports for s in normalized_sports):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Novas quadras aceitam exclusivamente as modalidades: Futebol (FOOTBALL), Vôlei de Areia (SAND_VOLLEYBALL) e Futevôlei (FOOTVOLLEY).",
        )

    sport_types_str = ",".join(normalized_sports)
    primary_sport = normalized_sports[0]

    court = Court(
        venue_id=venue.id,
        name=data.name.strip(),
        sport_type=primary_sport,
        sport_types=sport_types_str,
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
    if update_dict.get("is_active") and not court.is_active:
        await ensure_court_capacity(db, venue)
    if "sport_types" in update_dict and update_dict["sport_types"]:
        st_list = update_dict["sport_types"]
        court.sport_types = ",".join(st_list)
        if "sport_type" not in update_dict or not update_dict["sport_type"]:
            court.sport_type = st_list[0]
        update_dict.pop("sport_types", None)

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

    subscription = await get_subscription(db, venue.organization_id)
    terms = effective_terms(subscription)
    active_courts = (await db.execute(
        select(func.count(Court.id)).where(Court.venue_id == venue.id, Court.is_active == True)
    )).scalar() or 0
    plan = subscription.plan if subscription else None
    iso = lambda v: v.isoformat() if v else None
    return {
        "id": subscription.id if subscription else None,
        "tier": plan.tier if plan else None,
        "name": plan.name if plan else "Sem plano contratado",
        "commercial_modality": plan.commercial_modality if plan else None,
        "monthly_price": float(terms.monthly_price),
        "commission_percentage": float(terms.commission_percentage),
        "max_courts": terms.max_courts,
        "unlimited_courts": terms.unlimited,
        "active_courts": active_courts,
        "can_add_court": terms.unlimited or active_courts < terms.max_courts,
        "status": subscription.status if subscription else None,
        "current_period_end": iso(subscription.current_period_end) if subscription else None,
        "trial_end_date": iso(subscription.trial_end_date) if subscription else None,
        "is_custom_contract": bool(subscription and subscription.is_custom_contract),
        "contract": contract_view(await get_contract(db, subscription, "ACTIVE")),
        "offer": contract_view(await get_contract(db, subscription, "PENDING")),
    }


class OfferAnswer(BaseModel):
    accept: bool
    terms_version: str


@router.post("/venues/current/subscription/offers/{offer_id}")
async def answer_subscription_offer(
    offer_id: str,
    data: OfferAnswer,
    request: Request,
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(require_roles("MANAGER")),
    db: AsyncSession = Depends(get_db)
):
    """Aceite ou recusa das condições pelo gestor da arena. O SuperAdmin não aceita em nome dela."""
    venue = await get_manager_venue(payload, db, venue_id)
    user = await db.scalar(select(User).join(OrganizationMember, OrganizationMember.user_id == User.id).where(
        OrganizationMember.organization_id == venue.organization_id,
        OrganizationMember.user_id == payload["sub"], OrganizationMember.role == "MANAGER"))
    if not user:
        raise HTTPException(status_code=403, detail="Somente o gestor da arena pode responder a esta proposta.")
    contract = await answer_offer(db, venue.organization_id, offer_id, data.accept, data.terms_version, user.id,
                                  user.full_name, user.email, client_ip(request))
    if data.accept:
        sub = await get_subscription(db, venue.organization_id)
        await stop_recurring(db, sub)  # o valor autorizado era o do contrato anterior
        await cancel_future_invoices(db, sub, "Contrato substituído por novo aceite")
    await db.commit()
    if data.accept:
        await notify_acceptance(db, contract)
    return contract_view(contract)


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
    await ensure_operational(db, venue.organization_id)
    clean_email = data.email.strip().lower()
    member_role = data.role.strip().upper()
    if member_role not in ("MANAGER", "EMPLOYEE"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Função inválida. Use MANAGER ou EMPLOYEE."
        )

    # Buscar se o usuário já existe
    user_res = await db.execute(select(User).where(User.email == clean_email))
    user = user_res.scalar_one_or_none()

    if not user:
        # Senha aleatória e desconhecida: o colaborador entra com Google ou define a própria senha
        import secrets
        temp_pwd = secrets.token_urlsafe(32)
        user = User(
            email=clean_email,
            hashed_password=get_password_hash(temp_pwd),
            full_name=data.full_name.strip(),
            phone=data.phone,
            role=member_role,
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

    # Conta de jogador já existente passa a acessar o painel
    if user.role == "PLAYER":
        user.role = member_role

    membership = OrganizationMember(
        organization_id=venue.organization_id,
        user_id=user.id,
        role=member_role,
    )
    db.add(membership)
    await db.commit()

    return {
        "success": True,
        "message": f"{user.full_name} foi vinculado à arena. O acesso é feito com Google ({user.email}) ou definindo uma senha em \"Esqueci minha senha\".",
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


SPORT_TRANSLATIONS = {
    "FOOTBALL": "Futebol",
    "SAND_VOLLEYBALL": "Vôlei de Areia",
    "FOOTVOLLEY": "Futevôlei",
    "BEACH_TENNIS": "Beach Tennis",
    "FUTSAL": "Futsal",
    "TENNIS": "Tênis",
    "VOLLEYBALL": "Vôlei de Areia",
    "PADEL": "Padel",
    "BASKETBALL": "Basquete",
}


@router.get("/analytics")
async def get_manager_analytics(
    venue_id: Optional[str] = Query(None),
    period: str = Query("month", description="today, week, month, year, custom"),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    court_id: Optional[str] = Query(None),
    sport_type: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    compare_previous: bool = Query(True),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    """
    Dashboard e Indicadores Gerenciais (KPIs, gráficos e comparativos).
    - Baseado 100% em dados reais do Neon PostgreSQL.
    - Isolamento multi-tenant por organização e venue_id.
    - Suporte a filtros temporais, quadras, modalidades e métodos de pagamento.
    - Separação entre transações comerciais LIVE e Sandbox.
    """
    venue = await get_manager_venue(payload, db, venue_id)
    tz = venue_tz(venue)
    now_tz = datetime.now(tz)

    # Definir intervalos do período atual e período anterior para comparação
    period = period.lower().strip()
    if period == "today":
        p_start_local = now_tz.replace(hour=0, minute=0, second=0, microsecond=0)
        p_end_local = now_tz.replace(hour=23, minute=59, second=59, microsecond=999999)
        prev_start_local = p_start_local - timedelta(days=1)
        prev_end_local = p_end_local - timedelta(days=1)
    elif period == "week":
        p_start_local = (now_tz - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
        p_end_local = now_tz.replace(hour=23, minute=59, second=59, microsecond=999999)
        prev_start_local = p_start_local - timedelta(days=7)
        prev_end_local = p_end_local - timedelta(days=7)
    elif period == "year":
        p_start_local = (now_tz - timedelta(days=364)).replace(hour=0, minute=0, second=0, microsecond=0)
        p_end_local = now_tz.replace(hour=23, minute=59, second=59, microsecond=999999)
        prev_start_local = p_start_local - timedelta(days=365)
        prev_end_local = p_end_local - timedelta(days=365)
    elif period == "custom" and start_date and end_date:
        p_start_local = datetime.combine(start_date, time(0, 0), tzinfo=tz)
        p_end_local = datetime.combine(end_date, time(23, 59, 59, 999999), tzinfo=tz)
        delta_days = max(1, (end_date - start_date).days + 1)
        prev_start_local = p_start_local - timedelta(days=delta_days)
        prev_end_local = p_end_local - timedelta(days=delta_days)
    else:  # default "month" (últimos 30 dias)
        period = "month"
        p_start_local = (now_tz - timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0)
        p_end_local = now_tz.replace(hour=23, minute=59, second=59, microsecond=999999)
        prev_start_local = p_start_local - timedelta(days=30)
        prev_end_local = p_end_local - timedelta(days=30)

    p_start_utc = p_start_local.astimezone(timezone.utc)
    p_end_utc = p_end_local.astimezone(timezone.utc)
    prev_start_utc = prev_start_local.astimezone(timezone.utc)
    prev_end_utc = prev_end_local.astimezone(timezone.utc)
    # Reservas são gravadas no horário de parede da arena (ver venue_time); pagamentos, em UTC real
    p_start_wall = p_start_local.replace(tzinfo=timezone.utc)
    p_end_wall = p_end_local.replace(tzinfo=timezone.utc)
    prev_start_wall = prev_start_local.replace(tzinfo=timezone.utc)
    prev_end_wall = prev_end_local.replace(tzinfo=timezone.utc)

    # Buscar quadras da arena para filtros e cálculos de ocupação
    courts_stmt = select(Court).where(Court.venue_id == venue.id, Court.is_active == True)
    courts_res = await db.execute(courts_stmt)
    active_courts = courts_res.scalars().all()
    court_map = {c.id: c.name for c in active_courts}
    active_courts_count = len(active_courts) or 1

    # Buscar horários operacionais
    op_hours_stmt = select(OperatingHour).where(OperatingHour.venue_id == venue.id)
    op_hours_res = await db.execute(op_hours_stmt)
    operating_hours = op_hours_res.scalars().all()

    # 1. Carregar pagamentos do período
    payments_stmt = (
        select(Payment)
        .options(
            selectinload(Payment.booking).selectinload(Booking.court)
        )
        .where(
            Payment.venue_id == venue.id,
            Payment.created_at >= p_start_utc,
            Payment.created_at <= p_end_utc,
        )
    )
    payments_res = await db.execute(payments_stmt)
    period_payments = payments_res.scalars().all()

    # Separar LIVE vs Sandbox
    live_payments = []
    sb_payments = []
    for p in period_payments:
        is_sim = bool(
            ("arenago-pix-" in (p.pix_code or "")) or
            (p.mp_payment_id and any(k in str(p.mp_payment_id) for k in ("mock_", "mp_pix_", "mp_test_", "mp_card_")))
        )
        if is_sim or (p.mp_payment_id and p.live_mode is False):
            sb_payments.append(p)
        else:
            live_payments.append(p)

    effective_payments = live_payments if len(live_payments) > 0 else sb_payments

    # 2. Carregar reservas do período
    bookings_stmt = (
        select(Booking)
        .options(
            selectinload(Booking.court),
            selectinload(Booking.payment),
            selectinload(Booking.user)
        )
        .join(Court, Booking.court_id == Court.id)
        .where(
            Court.venue_id == venue.id,
            Booking.start_time >= p_start_wall,
            Booking.start_time <= p_end_wall,
        )
    )
    if court_id:
        bookings_stmt = bookings_stmt.where(Booking.court_id == court_id)
    if sport_type:
        bookings_stmt = bookings_stmt.where(or_(Booking.sport_type == sport_type, Court.sport_type == sport_type))
    if payment_method:
        bookings_stmt = bookings_stmt.where(Booking.payment_method == payment_method)

    bookings_res = await db.execute(bookings_stmt)
    period_bookings = bookings_res.scalars().all()

    # 3. Métricas do período anterior (para taxa de crescimento e comparativo)
    prev_payments_stmt = (
        select(Payment)
        .options(selectinload(Payment.booking).selectinload(Booking.court))
        .where(
            Payment.venue_id == venue.id,
            Payment.created_at >= prev_start_utc,
            Payment.created_at <= prev_end_utc,
        )
    )
    prev_payments_res = await db.execute(prev_payments_stmt)
    prev_all_payments = prev_payments_res.scalars().all()
    prev_live_payments = []
    prev_sb_payments = []
    for p in prev_all_payments:
        is_sim = bool(
            ("arenago-pix-" in (p.pix_code or "")) or
            (p.mp_payment_id and any(k in str(p.mp_payment_id) for k in ("mock_", "mp_pix_", "mp_test_", "mp_card_")))
        )
        if is_sim or (p.mp_payment_id and p.live_mode is False):
            prev_sb_payments.append(p)
        else:
            prev_live_payments.append(p)
    prev_effective_payments = prev_live_payments if len(prev_live_payments) > 0 else prev_sb_payments

    prev_gross_revenue = Decimal("0.00")
    prev_net_revenue = Decimal("0.00")
    prev_gateway_fees = Decimal("0.00")
    prev_platform_fees = Decimal("0.00")
    prev_refunds_total = Decimal("0.00")
    prev_paid_tx = 0
    for p in prev_effective_payments:
        if court_id and (not p.booking or p.booking.court_id != court_id):
            continue
        if sport_type and (not p.booking or (p.booking.sport_type != sport_type and (not p.booking.court or p.booking.court.sport_type != sport_type))):
            continue
        if payment_method and p.payment_method != payment_method:
            continue
        if p.status == "PAID":
            prev_gross_revenue += p.amount
            prev_net_revenue += (p.net_venue_amount or p.amount)
            prev_gateway_fees += (p.gateway_fee or Decimal("0.00"))
            prev_platform_fees += (p.platform_fee or Decimal("0.00"))
            prev_paid_tx += 1
        elif p.status == "REFUNDED":
            prev_refunds_total += (p.refunded_amount if p.refunded_amount and p.refunded_amount > Decimal("0.00") else p.amount)

    prev_bookings_stmt = (
        select(Booking)
        .join(Court, Booking.court_id == Court.id)
        .where(
            Court.venue_id == venue.id,
            Booking.start_time >= prev_start_wall,
            Booking.start_time <= prev_end_wall,
        )
    )
    if court_id:
        prev_bookings_stmt = prev_bookings_stmt.where(Booking.court_id == court_id)
    if sport_type:
        prev_bookings_stmt = prev_bookings_stmt.where(or_(Booking.sport_type == sport_type, Court.sport_type == sport_type))
    if payment_method:
        prev_bookings_stmt = prev_bookings_stmt.where(Booking.payment_method == payment_method)
    prev_bookings_res = await db.execute(prev_bookings_stmt)
    prev_period_bookings = prev_bookings_res.scalars().all()
    prev_confirmed_bookings = [b for b in prev_period_bookings if b.status == "CONFIRMED"]
    prev_pending_bookings = [b for b in prev_period_bookings if b.status == "PENDING"]
    prev_cancelled_bookings = [b for b in prev_period_bookings if b.status == "CANCELLED"]
    prev_confirmed_count = len(prev_confirmed_bookings)
    prev_avg_ticket = round(float(prev_gross_revenue) / prev_paid_tx, 2) if prev_paid_tx > 0 else 0.0

    # --- CÁLCULO DE KPIS ---
    gross_revenue = Decimal("0.00")
    net_revenue = Decimal("0.00")
    gateway_fees = Decimal("0.00")
    platform_fees = Decimal("0.00")
    refunds_total = Decimal("0.00")
    count_paid_tx = 0

    for p in effective_payments:
        # Se houver filtro de quadra/modalidade, aplica via booking
        if court_id and (not p.booking or p.booking.court_id != court_id):
            continue
        if sport_type and (not p.booking or (p.booking.sport_type != sport_type and (not p.booking.court or p.booking.court.sport_type != sport_type))):
            continue
        if payment_method and p.payment_method != payment_method:
            continue

        if p.status == "PAID":
            gross_revenue += p.amount
            net_revenue += (p.net_venue_amount or p.amount)
            gateway_fees += (p.gateway_fee or Decimal("0.00"))
            platform_fees += (p.platform_fee or Decimal("0.00"))
            count_paid_tx += 1
        elif p.status == "REFUNDED":
            refunds_total += (p.refunded_amount if p.refunded_amount and p.refunded_amount > Decimal("0.00") else p.amount)

    confirmed_bookings = [b for b in period_bookings if b.status == "CONFIRMED"]
    pending_bookings = [b for b in period_bookings if b.status == "PENDING"]
    cancelled_bookings = [b for b in period_bookings if b.status == "CANCELLED"]

    # Taxa de ocupação: horas reservadas confirmadas / horas operacionais totais
    total_booked_seconds = sum(
        max(0, (_as_utc(b.end_time) - _as_utc(b.start_time)).total_seconds())
        for b in confirmed_bookings
    )
    total_booked_hours = round(total_booked_seconds / 3600.0, 1)

    prev_booked_seconds = sum(
        max(0, (_as_utc(b.end_time) - _as_utc(b.start_time)).total_seconds())
        for b in prev_confirmed_bookings
    )
    prev_booked_hours = round(prev_booked_seconds / 3600.0, 1)

    # Calcular total de horas operacionais disponíveis no intervalo
    target_court_count = 1 if court_id else active_courts_count
    total_operational_hours = 0.0
    cur_d = p_start_local.date()
    end_d = p_end_local.date()
    while cur_d <= end_d:
        day_slots = generate_operational_hourly_slots(get_venue_day_operating_hours(operating_hours, cur_d), cur_d)
        total_operational_hours += len(day_slots) * target_court_count
        cur_d += timedelta(days=1)

    occupancy_rate = min(100.0, round((total_booked_hours / max(1.0, total_operational_hours)) * 100.0, 1))
    prev_occupancy_rate = min(100.0, round((prev_booked_hours / max(1.0, total_operational_hours)) * 100.0, 1))

    # Ticket médio
    average_ticket = round(float(gross_revenue) / count_paid_tx, 2) if count_paid_tx > 0 else 0.0

    # Clientes novos vs recorrentes
    distinct_user_ids = list(set(b.user_id for b in confirmed_bookings if b.user_id))
    new_customers_count = 0
    recurring_customers_count = 0
    if distinct_user_ids:
        prior_res = await db.execute(
            select(Booking.user_id)
            .where(
                Booking.user_id.in_(distinct_user_ids),
                Booking.status == "CONFIRMED",
                Booking.start_time < p_start_wall
            )
            .distinct()
        )
        prior_users = set(prior_res.scalars().all())
        for uid in distinct_user_ids:
            if uid in prior_users:
                recurring_customers_count += 1
            else:
                new_customers_count += 1

    def _calc_growth(curr: float, prev: float) -> float:
        if prev > 0:
            return round(((curr - prev) / prev) * 100.0, 1)
        return 100.0 if curr > 0 else 0.0

    def _fmt_brl(val: float) -> str:
        formatted = f"{val:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
        return f"R$ {formatted}"

    def _kpi_money(curr: Decimal | float, prev: Decimal | float) -> dict:
        c_val = round(float(curr), 2)
        p_val = round(float(prev), 2)
        return {
            "value": c_val,
            "previous_value": p_val,
            "growth_percentage": _calc_growth(c_val, p_val),
            "formatted_value": _fmt_brl(c_val),
        }

    def _kpi_num(curr: float | int, prev: float | int, suffix: str = "") -> dict:
        return {
            "value": curr,
            "previous_value": prev,
            "growth_percentage": _calc_growth(float(curr), float(prev)),
            "formatted_value": f"{curr}{suffix}",
        }

    gross_growth = _calc_growth(float(gross_revenue), float(prev_gross_revenue))

    # --- CÁLCULO DOS GRÁFICOS ---
    # 1. Evolução do faturamento e 2. Reservas por período (agrupados por dia)
    daily_revenue_map = {}
    daily_bookings_map = {}

    cur_d = p_start_local.date()
    while cur_d <= end_d:
        iso_str = cur_d.isoformat()
        d_label = cur_d.strftime("%d/%m")
        daily_revenue_map[iso_str] = {"date": iso_str, "label": d_label, "gross": 0.0, "net": 0.0, "refunds": 0.0}
        daily_bookings_map[iso_str] = {"date": iso_str, "label": d_label, "confirmed": 0, "cancelled": 0, "pending": 0}
        cur_d += timedelta(days=1)

    refunded_tx_count = 0
    for p in effective_payments:
        if court_id and (not p.booking or p.booking.court_id != court_id):
            continue
        if sport_type and (not p.booking or (p.booking.sport_type != sport_type and (not p.booking.court or p.booking.court.sport_type != sport_type))):
            continue
        if payment_method and p.payment_method != payment_method:
            continue
        if p.created_at and p.status == "PAID":
            p_iso = _as_utc(p.created_at).astimezone(tz).date().isoformat()
            if p_iso in daily_revenue_map:
                daily_revenue_map[p_iso]["gross"] += float(p.amount)
                daily_revenue_map[p_iso]["net"] += float(p.net_venue_amount or p.amount)
        elif p.created_at and p.status == "REFUNDED":
            refunded_tx_count += 1
            p_iso = _as_utc(p.created_at).astimezone(tz).date().isoformat()
            ref_amt = float(p.refunded_amount) if (p.refunded_amount and p.refunded_amount > Decimal("0.00")) else float(p.amount)
            if p_iso in daily_revenue_map:
                daily_revenue_map[p_iso]["refunds"] += ref_amt

    for b in period_bookings:
        if b.start_time:
            b_iso = _as_utc(b.start_time).date().isoformat()
            if b_iso in daily_bookings_map:
                if b.status == "CONFIRMED":
                    daily_bookings_map[b_iso]["confirmed"] += 1
                elif b.status == "PENDING":
                    daily_bookings_map[b_iso]["pending"] += 1
                elif b.status == "CANCELLED":
                    daily_bookings_map[b_iso]["cancelled"] += 1

    revenue_evolution = list(daily_revenue_map.values())
    bookings_by_period = list(daily_bookings_map.values())

    # 3. Receita por quadra & Ranking de quadras
    court_stats_map = {
        c.id: {"court_id": c.id, "court_name": c.name, "revenue": 0.0, "bookings_count": 0, "hours_used": 0.0}
        for c in active_courts
    }
    for b in confirmed_bookings:
        cid = b.court_id
        if cid not in court_stats_map and b.court:
            court_stats_map[cid] = {"court_id": cid, "court_name": b.court.name, "revenue": 0.0, "bookings_count": 0, "hours_used": 0.0}
        if cid in court_stats_map:
            court_stats_map[cid]["bookings_count"] += 1
            dur = max(0.0, (_as_utc(b.end_time) - _as_utc(b.start_time)).total_seconds() / 3600.0)
            court_stats_map[cid]["hours_used"] = round(court_stats_map[cid]["hours_used"] + dur, 1)
            court_stats_map[cid]["revenue"] += float(b.total_amount)

    court_ranking = sorted(list(court_stats_map.values()), key=lambda x: (x["revenue"], x["hours_used"]), reverse=True)
    total_court_rev = sum(cs["revenue"] for cs in court_ranking)
    revenue_by_court = [
        {
            "court_id": cs["court_id"],
            "court_name": cs["court_name"],
            "revenue": round(cs["revenue"], 2),
            "percentage": round((cs["revenue"] / total_court_rev) * 100.0, 1) if total_court_rev > 0 else 0.0,
        }
        for cs in court_ranking
    ]

    # 4. Modalidades mais reservadas
    sports_map = {}
    for b in confirmed_bookings:
        sport_key = b.sport_type or (b.court.sport_type if b.court else "FOOTBALL")
        if sport_key not in sports_map:
            sports_map[sport_key] = {
                "sport": sport_key,
                "label": SPORT_TRANSLATIONS.get(sport_key, sport_key),
                "bookings_count": 0,
            }
        sports_map[sport_key]["bookings_count"] += 1
    total_sport_bookings = sum(s["bookings_count"] for s in sports_map.values())
    most_booked_sports = sorted(
        [
            {
                **s,
                "percentage": round((s["bookings_count"] / total_sport_bookings) * 100.0, 1) if total_sport_bookings > 0 else 0.0,
            }
            for s in sports_map.values()
        ],
        key=lambda x: x["bookings_count"],
        reverse=True,
    )

    # 5. Distribuição por forma de pagamento
    pay_methods_map = {
        "PIX": {"method": "PIX", "label": "PIX", "total_amount": 0.0, "count": 0},
        "CREDIT_CARD": {"method": "CREDIT_CARD", "label": "Cartão de Crédito", "total_amount": 0.0, "count": 0},
        "CASH_AT_VENUE": {"method": "CASH_AT_VENUE", "label": "Dinheiro / Balcão", "total_amount": 0.0, "count": 0},
    }
    for p in effective_payments:
        if p.status == "PAID":
            m_key = p.payment_method or "PIX"
            if m_key not in pay_methods_map:
                pay_methods_map[m_key] = {"method": m_key, "label": m_key, "total_amount": 0.0, "count": 0}
            pay_methods_map[m_key]["count"] += 1
            pay_methods_map[m_key]["total_amount"] += float(p.amount)
    total_pm_amount = sum(pm["total_amount"] for pm in pay_methods_map.values())
    payment_methods = [
        {
            **pm,
            "total_amount": round(pm["total_amount"], 2),
            "percentage": round((pm["total_amount"] / total_pm_amount) * 100.0, 1) if total_pm_amount > 0 else 0.0,
        }
        for pm in pay_methods_map.values()
    ]

    # 6. Mapa de calor (dias da semana x horários)
    day_names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]
    heatmap_matrix = []
    for dow in range(7):
        for h in range(7, 24):
            heatmap_matrix.append({
                "day_of_week": dow,
                "day_name": day_names[dow],
                "hour": h,
                "hour_label": f"{h:02d}:00",
                "bookings_count": 0,
                "intensity": 0.0,
            })

    heatmap_index = {(c["day_of_week"], c["hour"]): idx for idx, c in enumerate(heatmap_matrix)}
    for b in confirmed_bookings:
        if b.start_time and b.end_time:
            b_local_start = _as_utc(b.start_time)
            b_local_end = _as_utc(b.end_time)
            py_w = b_local_start.weekday()
            dow = 0 if py_w == 6 else (py_w + 1)
            start_h = b_local_start.hour
            end_h = b_local_end.hour if b_local_end.minute == 0 else b_local_end.hour + 1
            for h in range(start_h, min(24, end_h)):
                key = (dow, h)
                if key in heatmap_index:
                    heatmap_matrix[heatmap_index[key]]["bookings_count"] += 1

    max_heat_count = max([c["bookings_count"] for c in heatmap_matrix] or [1]) or 1
    for cell in heatmap_matrix:
        cell["intensity"] = round(cell["bookings_count"] / max_heat_count, 2) if cell["bookings_count"] > 0 else 0.0

    total_bookings_count = len(period_bookings)
    cancellation_rate = round((len(cancelled_bookings) / total_bookings_count) * 100.0, 1) if total_bookings_count > 0 else 0.0

    return {
        "period": period,
        "start_date": p_start_local.date().isoformat(),
        "end_date": p_end_local.date().isoformat(),
        "comparison_start_date": prev_start_local.date().isoformat(),
        "comparison_end_date": prev_end_local.date().isoformat(),
        "venue_id": venue.id,
        "venue_name": venue.name,
        "environment": "SANDBOX" if settings.MERCADOPAGO_SANDBOX else "LIVE",
        "includes_test_payments": not live_payments and bool(sb_payments),
        "timezone": tz.key if hasattr(tz, "key") else "America/Sao_Paulo",
        "filters_applied": {
            "court_id": court_id,
            "sport_type": sport_type,
            "payment_method": payment_method,
        },
        "kpis": {
            "gross_revenue": _kpi_money(gross_revenue, prev_gross_revenue),
            "net_revenue": _kpi_money(net_revenue, prev_net_revenue),
            "mercadopago_fees": _kpi_money(gateway_fees, prev_gateway_fees),
            "arenago_commissions": _kpi_money(platform_fees, prev_platform_fees),
            "refunds_total": _kpi_money(refunds_total, prev_refunds_total),
            "confirmed_bookings": _kpi_num(len(confirmed_bookings), prev_confirmed_count),
            "pending_bookings": _kpi_num(len(pending_bookings), len(prev_pending_bookings)),
            "cancelled_bookings": _kpi_num(len(cancelled_bookings), len(prev_cancelled_bookings)),
            "occupancy_rate": _kpi_num(occupancy_rate, prev_occupancy_rate, "%"),
            "average_ticket": _kpi_money(average_ticket, prev_avg_ticket),
            "new_customers": _kpi_num(new_customers_count, 0),
            "recurring_customers": _kpi_num(recurring_customers_count, 0),
        },
        "charts": {
            "revenue_evolution": revenue_evolution,
            "bookings_by_period": bookings_by_period,
            "revenue_by_court": revenue_by_court,
            "most_booked_sports": most_booked_sports,
            "payment_methods": payment_methods,
            "demand_heatmap": heatmap_matrix,
            "period_comparison": {
                "current_gross": round(float(gross_revenue), 2),
                "previous_gross": round(float(prev_gross_revenue), 2),
                "current_bookings": len(confirmed_bookings),
                "previous_bookings": prev_confirmed_count,
                "growth_rate": gross_growth,
            },
            "cancellations_refunds": {
                "cancelled_count": len(cancelled_bookings),
                "refunded_count": refunded_tx_count,
                "refunded_amount": round(float(refunds_total), 2),
                "cancellation_rate": cancellation_rate,
            },
            "court_ranking": court_ranking,
        },
    }



