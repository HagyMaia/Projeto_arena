"""Operação diária da arena: lista de reservas, clientes e séries recorrentes (mensalistas)."""
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.manager import get_manager_venue, verify_venue_manager_access
from app.core.database import get_db
from app.core.security import require_roles
from app.models.booking import Booking, CourtBlock
from app.models.payment import Payment, PaymentEventLog
from app.models.user import User
from app.models.venue import Court
from app.services.booking_service import acquire_court_advisory_lock, expire_unpaid_bookings
from app.services.plan_service import ensure_operational, get_subscription, platform_fee
from app.services.venue_time import venue_now_wall

router = APIRouter(prefix="/manager", tags=["Operação da Arena"])
staff = require_roles("MANAGER", "SUPERADMIN", "EMPLOYEE")


def serialize(b: Booking) -> dict:
    return {
        "id": b.id,
        "code": f"AG-{b.id[:8].upper()}",
        "court_id": b.court_id,
        "court_name": b.court.name,
        "customer_name": b.customer_name or (b.user.full_name if b.user else None),
        "customer_contact": b.customer_phone or (None if b.customer_name else (b.user.phone or b.user.email if b.user else None)),
        "start_time": b.start_time,
        "end_time": b.end_time,
        "sport_type": b.sport_type,
        "booking_type": b.booking_type,
        "recurrence_id": b.recurrence_id,
        "status": b.status,
        "payment_status": b.payment_status,
        "payment_method": b.payment_method,
        "total_amount": float(b.total_amount),
        "notes": b.notes,
    }


@router.get("/bookings")
async def list_venue_bookings(
    venue_id: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    status: Optional[str] = Query(None),
    recurring: bool = Query(False),
    q: Optional[str] = Query(None, max_length=100),
    limit: int = Query(100, ge=1, le=300),
    offset: int = Query(0, ge=0),
    payload: dict = Depends(staff),
    db: AsyncSession = Depends(get_db),
):
    venue = await get_manager_venue(payload, db, venue_id)
    await expire_unpaid_bookings(db)
    where = [Court.venue_id == venue.id]
    if start_date:
        where.append(Booking.start_time >= datetime.combine(start_date, time(0), tzinfo=timezone.utc))
    if end_date:
        where.append(Booking.start_time < datetime.combine(end_date + timedelta(days=1), time(0), tzinfo=timezone.utc))
    if status:
        where.append(Booking.status == status.upper())
    if recurring:
        where.append(Booking.recurrence_id.is_not(None))
    if q:
        term = f"%{q.strip()}%"
        where.append(or_(Booking.customer_name.ilike(term), User.full_name.ilike(term), User.email.ilike(term),
                         Booking.customer_phone.ilike(term), Booking.id.ilike(f"{q.strip().removeprefix('AG-')}%")))
    base = select(Booking).join(Court, Court.id == Booking.court_id).join(User, User.id == Booking.user_id).where(*where)
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar()
    rows = await db.execute(
        base.options(selectinload(Booking.court), selectinload(Booking.user))
        .order_by(Booking.start_time.desc()).limit(limit).offset(offset)
    )
    return {"total": total, "items": [serialize(b) for b in rows.scalars()]}


@router.get("/customers")
async def list_venue_customers(
    venue_id: Optional[str] = Query(None),
    payload: dict = Depends(staff),
    db: AsyncSession = Depends(get_db),
):
    """Clientes com reserva confirmada na arena. Balcão é agrupado pelo nome e telefone informados."""
    venue = await get_manager_venue(payload, db, venue_id)
    rows = await db.execute(
        select(
            Booking.customer_name, Booking.customer_phone, User.full_name, User.email, User.phone, Booking.user_id,
            Booking.start_time, Booking.total_amount, Booking.payment_status,
        )
        .join(Court, Court.id == Booking.court_id)
        .join(User, User.id == Booking.user_id)
        .where(Court.venue_id == venue.id, Booking.status.in_(["CONFIRMED", "COMPLETED"]))
    )
    customers: dict = {}
    for r in rows:
        counter = bool(r.customer_name)
        key = f"{r.customer_name.strip().lower()}|{r.customer_phone or ''}" if counter else r.user_id
        c = customers.setdefault(key, {
            "id": key, "name": r.customer_name if counter else r.full_name,
            "email": None if counter else r.email,
            "phone": r.customer_phone if counter else r.phone,
            "origin": "COUNTER" if counter else "ONLINE",
            "bookings_count": 0, "paid_total": 0.0, "last_booking": r.start_time,
        })
        c["bookings_count"] += 1
        if r.payment_status == "PAID":
            c["paid_total"] = round(c["paid_total"] + float(r.total_amount), 2)
        c["last_booking"] = max(c["last_booking"], r.start_time)
    return sorted(customers.values(), key=lambda c: c["last_booking"], reverse=True)


class RecurringBookingCreate(BaseModel):
    court_id: str
    start_time: datetime
    end_time: datetime
    weeks: int = Field(ge=2, le=26)
    customer_name: str = Field(min_length=2, max_length=255)
    customer_phone: Optional[str] = Field(None, max_length=30)
    sport_type: Optional[str] = None
    notes: Optional[str] = Field(None, max_length=500)


@router.post("/recurring-bookings", status_code=201)
async def create_recurring_bookings(
    data: RecurringBookingCreate,
    payload: dict = Depends(staff),
    db: AsyncSession = Depends(get_db),
):
    """
    Reserva o mesmo horário em semanas consecutivas, com tudo ou nada: se qualquer data
    estiver ocupada, nenhuma é criada e as datas em conflito são informadas.
    """
    court = (await db.execute(
        select(Court).where(Court.id == data.court_id, Court.is_active.is_(True)).options(selectinload(Court.venue))
    )).scalar_one_or_none()
    if not court:
        raise HTTPException(404, "Quadra não encontrada ou inativa.")
    venue = await verify_venue_manager_access(court.venue_id, payload, db)
    await ensure_operational(db, venue.organization_id)
    start = data.start_time if data.start_time.tzinfo else data.start_time.replace(tzinfo=timezone.utc)
    end = data.end_time if data.end_time.tzinfo else data.end_time.replace(tzinfo=timezone.utc)
    if not start < end <= start + timedelta(hours=12):
        raise HTTPException(400, "Intervalo de horário inválido.")
    if start <= venue_now_wall(venue):
        raise HTTPException(400, "A série deve começar em um horário futuro.")

    await expire_unpaid_bookings(db)
    await acquire_court_advisory_lock(db, court.id)
    slots = [(start + timedelta(weeks=i), end + timedelta(weeks=i)) for i in range(data.weeks)]
    conflicts = set()
    for model, extra in ((Booking, [Booking.status.in_(["PENDING", "CONFIRMED"])]), (CourtBlock, [])):
        rows = (await db.execute(select(model.start_time, model.end_time).where(
            model.court_id == court.id, model.start_time < slots[-1][1], model.end_time > start, *extra
        ))).all()
        for busy_start, busy_end in rows:
            bs = busy_start if busy_start.tzinfo else busy_start.replace(tzinfo=timezone.utc)
            be = busy_end if busy_end.tzinfo else busy_end.replace(tzinfo=timezone.utc)
            conflicts.update(s for s, e in slots if bs < e and be > s)
    if conflicts:
        days = ", ".join(s.strftime("%d/%m/%Y") for s in sorted(conflicts))
        raise HTTPException(409, f"Horário ocupado em: {days}. Nenhuma reserva foi criada.")

    hours = Decimal((end - start).total_seconds()) / Decimal(3600)
    rate = court.default_hourly_rate * (1 - (court.discount_percentage or Decimal(0)) / Decimal(100))
    amount = round(rate * hours, 2)
    fee = platform_fee(amount, await get_subscription(db, venue.organization_id))
    series = str(uuid.uuid4())
    for s, e in slots:
        booking = Booking(
            court_id=court.id, user_id=payload["sub"], booking_type="MONTHLY_RECURRING", start_time=s, end_time=e,
            total_amount=amount, status="CONFIRMED", payment_status="PENDING", payment_method="CASH_AT_VENUE",
            sport_type=data.sport_type or court.sport_type, notes=data.notes, customer_name=data.customer_name.strip(),
            customer_phone=(data.customer_phone or "").strip() or None, recurrence_id=series,
        )
        db.add(booking)
        await db.flush()
        db.add(Payment(booking_id=booking.id, venue_id=venue.id, amount=amount, platform_fee=fee,
                       net_venue_amount=amount - fee, payment_method="CASH_AT_VENUE", status="PENDING"))
    db.add(PaymentEventLog(event_type="RECURRING_SERIES_CREATED", status="SUCCESS",
                           payload=f"Série {series}: {data.weeks} semanas por {payload['sub']}"))
    await db.commit()
    return {"recurrence_id": series, "created": len(slots), "amount_per_booking": float(amount)}


@router.post("/recurring-bookings/{recurrence_id}/cancel")
async def cancel_recurring_bookings(
    recurrence_id: str,
    payload: dict = Depends(staff),
    db: AsyncSession = Depends(get_db),
):
    """Cancela as próximas datas não pagas da série. Datas passadas ou pagas são preservadas."""
    items: List[Booking] = list((await db.execute(
        select(Booking).where(Booking.recurrence_id == recurrence_id)
        .options(selectinload(Booking.court), selectinload(Booking.payment))
    )).scalars())
    if not items:
        raise HTTPException(404, "Série não encontrada.")
    venue = await verify_venue_manager_access(items[0].court.venue_id, payload, db)
    now = venue_now_wall(venue)
    count = 0
    for b in items:
        start = b.start_time if b.start_time.tzinfo else b.start_time.replace(tzinfo=timezone.utc)
        if b.status == "CONFIRMED" and b.payment_status != "PAID" and start > now:
            b.status = b.payment_status = "CANCELLED"
            if b.payment:
                b.payment.status = "CANCELLED"
            count += 1
    await db.commit()
    return {"success": True, "cancelled": count}
