from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import get_current_user_payload, require_roles
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.user import User
from app.models.venue import Court, OperatingHour, Venue, WhatsAppContact
from app.services.operating_hours_service import (
    generate_operational_hourly_slots,
    get_venue_day_operating_hours,
)
from app.schemas.venue import (
    WhatsAppContactCreate,
    WhatsAppContactResponse,
    WhatsAppContactUpdate,
)

router = APIRouter(prefix="/manager", tags=["Painel do Gestor da Arena"])


async def verify_venue_manager_access(venue_id: str, payload: dict, db: AsyncSession) -> Venue:
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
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

    # Buscar arenas e quadras da organização
    venue_query = select(Venue).options(
        selectinload(Venue.courts),
        selectinload(Venue.operating_hours)
    )
    if org_id:
        venue_query = venue_query.where(Venue.organization_id == org_id)

    venues_res = await db.execute(venue_query)
    venues = venues_res.scalars().all()

    if not venues:
        return {"date": target_date.isoformat(), "venues": []}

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
                    slots.append({
                        "hour": slot_time,
                        "end_hour": slot_end,
                        "status": "BOOKED",
                        "color": "#0F172A",  # Azul-marinho oficial
                        "booking_id": booking.id,
                        "customer_name": booking.user.full_name if booking.user else "Cliente Balcão",
                        "booking_type": booking.booking_type,
                        "label": f"{slot_time} - {slot_end} • {court.name} -- {'avulsa' if booking.booking_type == 'ONLINE_SINGLE' else 'mensalista'}",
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
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    today = datetime.now(timezone.utc).date()
    day_start = datetime.combine(today, time(0, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(today, time(23, 59, 59), tzinfo=timezone.utc)

    user_id = payload.get("sub")
    is_superadmin = payload.get("role") == "SUPERADMIN"

    # Filtrar quadras pertencentes à organização do gestor
    court_ids = []
    active_courts_count = 0
    if not is_superadmin:
        org_res = await db.execute(
            select(OrganizationMember.organization_id).where(OrganizationMember.user_id == user_id)
        )
        org_id = org_res.scalar_one_or_none()
        if org_id:
            c_res = await db.execute(
                select(Court.id).join(Venue, Court.venue_id == Venue.id).where(Venue.organization_id == org_id)
            )
            court_ids = c_res.scalars().all()
            active_courts_count = len(court_ids)
    else:
        c_res = await db.execute(select(Court.id))
        court_ids = c_res.scalars().all()
        active_courts_count = len(court_ids)

    if not court_ids and not is_superadmin:
        return {
            "today": today.isoformat(),
            "total_bookings_today": 0,
            "revenue_today": 0.0,
            "occupancy_rate_percentage": 0.0,
            "active_courts_count": 0
        }

    # Contagem de reservas de hoje
    booking_query = select(func.count(Booking.id)).where(
        Booking.start_time >= day_start,
        Booking.start_time <= day_end,
        Booking.status.in_(["PENDING", "CONFIRMED"])
    )
    if court_ids:
        booking_query = booking_query.where(Booking.court_id.in_(court_ids))

    res_count = await db.execute(booking_query)
    total_bookings_today = res_count.scalar() or 0

    # Receita confirmada de hoje
    rev_query = select(func.sum(Booking.total_amount)).where(
        Booking.start_time >= day_start,
        Booking.start_time <= day_end,
        Booking.payment_status == "PAID"
    )
    if court_ids:
        rev_query = rev_query.where(Booking.court_id.in_(court_ids))

    revenue_res = await db.execute(rev_query)
    today_revenue = revenue_res.scalar() or Decimal("0.00")

    # Cálculo dinâmico da capacidade operacional de slots com base no horário de funcionamento real
    venue_q = select(Venue).options(selectinload(Venue.courts), selectinload(Venue.operating_hours))
    if org_id:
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

    query = select(Venue).options(
        selectinload(Venue.courts),
        selectinload(Venue.whatsapp_contacts)
    ).order_by(Venue.name.asc())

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
    lock_key = f"court_occupancy_{court_id}"
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:lock_key));"), {"lock_key": lock_key})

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

