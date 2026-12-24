"""
Regressões V6: privilégios, estorno, relógio da arena, persistência de Minha Arena e concorrência.
"""
import asyncio
import os
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text

from app.core.config import Settings, settings
from app.core.database import AsyncSessionLocal, engine
from app.core.security import create_access_token, get_password_hash, verify_password
from app.main import app
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog, VenuePaymentAccount
from app.models.user import User
from app.models.venue import Court, OperatingHour, Venue, WhatsAppContact
from app.services.mercadopago_service import MercadoPagoService, encrypt_token
from app.services.operating_hours_service import is_within_operating_hours
from app.services.venue_time import resolve_timezone_name, venue_now_wall

API = "/api/v1"
postgres_only = pytest.mark.skipif(
    engine.url.get_backend_name() == "sqlite", reason="exige PostgreSQL real"
)


class Arena:
    """Arena completa e isolada, com dono próprio."""


async def make_user(role="PLAYER", **kw) -> User:
    async with AsyncSessionLocal() as db:
        user = User(
            email=kw.pop("email", f"{uuid.uuid4().hex[:10]}@test.com"),
            hashed_password=kw.pop("hashed_password", "x"), full_name=kw.pop("full_name", "Pessoa Teste"), role=role, **kw,
        )
        db.add(user)
        await db.commit()
        return user


async def make_arena(open_time=time(7), close_time=time(23), **venue_kw) -> Arena:
    owner = await make_user("MANAGER")
    async with AsyncSessionLocal() as db:
        org = Organization(name=f"Org {uuid.uuid4().hex[:6]}")
        db.add(org)
        await db.flush()
        db.add(OrganizationMember(organization_id=org.id, user_id=owner.id, role="MANAGER"))
        venue = Venue(**{**dict(
            organization_id=org.id, name="Arena V6", slug=f"arena-v6-{uuid.uuid4().hex[:8]}",
            phone="(11) 98888-7777", address_street="Rua A", address_number="1", neighborhood="Centro",
            city="Manaus", state="AM", postal_code="69000-000", is_published=True,
        ), **venue_kw})
        db.add(venue)
        await db.flush()
        for dow in range(7):
            db.add(OperatingHour(venue_id=venue.id, day_of_week=dow, open_time=open_time, close_time=close_time))
        court = Court(venue_id=venue.id, name="Quadra 1", sport_type="FOOTBALL", surface="SAND",
                      default_hourly_rate=Decimal("100.00"))
        db.add(court)
        db.add(VenuePaymentAccount(venue_id=venue.id, status="CONNECTED", mp_user_id="123",
                                   encrypted_access_token=encrypt_token("TEST-arena-token")))
        await db.commit()
        arena = Arena()
        arena.owner, arena.org_id, arena.venue, arena.court = owner, org.id, venue, court
        return arena


def auth(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def slot(venue, days=3, hour=10, hours=1):
    start = datetime.combine(venue_now_wall(venue).date() + timedelta(days=days), time(hour), tzinfo=timezone.utc)
    return start, start + timedelta(hours=hours)


def body(court, start, end, **extra):
    return {"court_id": court.id, "start_time": start.isoformat(), "end_time": end.isoformat(), **extra}


# ------------------------------------------------------------------ privilégios

@pytest.mark.parametrize("extra", [
    {"booking_type": "BALCAO_SINGLE", "is_paid": True},
    {"booking_type": "MONTHLY_RECURRING", "is_covered_by_monthly_contract": True},
    {"booking_type": "OFFLINE_MANUAL"},
    {"booking_type": "ONLINE_SINGLE", "is_paid": True},
])
async def test_player_cannot_confirm_or_pay_own_booking(extra):
    arena, player = await make_arena(), await make_user()
    async with client() as c:
        r = await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, *slot(arena.venue), **extra))
    assert r.status_code == 403
    async with AsyncSessionLocal() as db:
        assert (await db.execute(select(func.count(Booking.id)).where(Booking.court_id == arena.court.id))).scalar() == 0


async def test_manager_cannot_book_counter_in_another_arena():
    a, b = await make_arena(), await make_arena()
    async with client() as c:
        r = await c.post(f"{API}/bookings", headers=auth(a.owner),
                         json=body(b.court, *slot(b.venue), booking_type="BALCAO_SINGLE", is_paid=True))
    assert r.status_code == 403


async def test_online_charge_never_confirms_before_payment():
    arena, player = await make_arena(), await make_user()
    async with client() as c:
        r = await c.post(f"{API}/payments/create-intent", headers=auth(player),
                         json=body(arena.court, *slot(arena.venue), booking_type="BALCAO_SINGLE", payment_method="PIX"))
    async with AsyncSessionLocal() as db:
        for b in (await db.execute(select(Booking).where(Booking.court_id == arena.court.id))).scalars():
            assert b.status != "CONFIRMED" and b.booking_type == "ONLINE_SINGLE", r.text


async def test_manager_cannot_create_superadmin():
    arena = await make_arena()
    email = f"{uuid.uuid4().hex[:8]}@test.com"
    async with client() as c:
        r = await c.post(f"{API}/manager/venues/current/employees", headers=auth(arena.owner),
                         json={"email": email, "full_name": "X", "role": "SUPERADMIN"})
    assert r.status_code == 422
    async with AsyncSessionLocal() as db:
        assert (await db.execute(select(User).where(User.email == email))).first() is None


async def test_role_and_status_come_from_database_not_token():
    user = await make_user("SUPERADMIN")
    headers = auth(user)
    async with client() as c:
        assert (await c.get(f"{API}/admin/metrics", headers=headers)).status_code == 200
        async with AsyncSessionLocal() as db:
            (await db.get(User, user.id)).role = "PLAYER"
            await db.commit()
        assert (await c.get(f"{API}/admin/metrics", headers=headers)).status_code == 403
        async with AsyncSessionLocal() as db:
            (await db.get(User, user.id)).is_active = False
            await db.commit()
        assert (await c.get(f"{API}/auth/me", headers=headers)).status_code == 401


async def test_employee_operates_counter_but_not_settings():
    arena, employee = await make_arena(), await make_user("EMPLOYEE")
    async with AsyncSessionLocal() as db:
        db.add(OrganizationMember(organization_id=arena.org_id, user_id=employee.id, role="EMPLOYEE"))
        await db.commit()
    async with client() as c:
        h = auth(employee)
        assert (await c.get(f"{API}/manager/timeline", headers=h, params={"venue_id": arena.venue.id})).status_code == 200
        r = await c.post(f"{API}/bookings", headers=h,
                         json=body(arena.court, *slot(arena.venue), booking_type="BALCAO_SINGLE"))
        assert r.status_code == 201 and r.json()["status"] == "CONFIRMED"
        paid = await c.post(f"{API}/manager/bookings/{r.json()['id']}/record-payment", headers=h, json={})
        assert paid.status_code == 200
        assert (await c.put(f"{API}/manager/venues/current", headers=h, json={"name": "Z"})).status_code == 403


async def test_owner_with_two_organizations_sees_both_arenas():
    a, b = await make_arena(), await make_arena()
    async with AsyncSessionLocal() as db:
        db.add(OrganizationMember(organization_id=b.org_id, user_id=a.owner.id, role="MANAGER"))
        await db.commit()
    async with client() as c:
        r = await c.get(f"{API}/manager/venues", headers=auth(a.owner))
        assert {v["id"] for v in r.json()} == {a.venue.id, b.venue.id}
        assert (await c.get(f"{API}/manager/timeline", headers=auth(a.owner))).status_code == 200
        assert (await c.get(f"{API}/payments/manager/financial-overview", headers=auth(a.owner))).status_code == 200


# ------------------------------------------------------------------ Minha Arena

async def test_general_data_persists_and_reaches_public_contact():
    arena, other = await make_arena(), await make_arena()
    data = {
        "name": "Arena Renomeada", "phone": "(92) 3333-1000", "whatsapp": "(92) 99111-2222",
        "description": "Nova descrição", "address_street": "Rua Nova", "address_number": "55",
        "neighborhood": "Aleixo", "city": "Manaus", "state": "AM", "postal_code": "69060-000",
        "logo_url": "/api/v1/media/logo", "cover_image_url": "/api/v1/media/capa",
        "amenities": "Vestiário, Bar", "cancellation_rules": "Cancelamento até 24h antes.",
    }
    async with client() as c:
        assert (await c.put(f"{API}/manager/venues/current", headers=auth(arena.owner), json=data)).status_code == 200
        # nova sessão, novo token
        again = (await c.get(f"{API}/manager/venues/current", headers=auth(arena.owner))).json()
        assert {k: again[k] for k in data} == data
        public = (await c.get(f"{API}/venues/{arena.venue.slug}")).json()
        assert public["phone"] == data["phone"] and public["name"] == data["name"]
        contacts = (await c.get(f"{API}/venues/{arena.venue.slug}/whatsapp-contacts")).json()
        assert [x["phone_number"] for x in contacts] == [data["whatsapp"]]
        # isolamento
        r = await c.put(f"{API}/manager/venues/current", params={"venue_id": arena.venue.id},
                        headers=auth(other.owner), json={"phone": "0"})
        assert r.status_code == 403
        assert (await c.get(f"{API}/manager/venues/current", headers=auth(other.owner))).json()["phone"] == "(11) 98888-7777"


# ------------------------------------------------------------------ relógio da arena

def test_timezone_resolution():
    assert resolve_timezone_name("America/Sao_Paulo", "AM") == "America/Manaus"
    assert resolve_timezone_name("America/Sao_Paulo", "SP") == "America/Sao_Paulo"
    assert resolve_timezone_name("America/Recife", "PE") == "America/Recife"
    assert resolve_timezone_name("invalido", None) == "America/Sao_Paulo"


async def test_past_and_out_of_hours_slots_are_refused():
    arena, player = await make_arena(), await make_user()
    now = venue_now_wall(arena.venue).replace(minute=0, second=0, microsecond=0)
    night = datetime.combine(now.date() + timedelta(days=2), time(3), tzinfo=timezone.utc)
    async with client() as c:
        past = await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, now - timedelta(hours=1), now))
        closed = await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, night, night + timedelta(hours=1)))
        yesterday = (now.date() - timedelta(days=1)).isoformat()
        sched = (await c.get(f"{API}/venues/{arena.venue.slug}/schedule", params={"target_date": yesterday})).json()
    assert past.status_code == 400 and "passou" in past.json()["detail"]
    assert closed.status_code == 400 and "funcionamento" in closed.json()["detail"]
    slots = sched["courts"][0]["slots"]
    assert slots and all(s["is_past"] and not s["is_available"] for s in slots)


async def test_after_midnight_booking_blocks_previous_day_grid():
    arena, player = await make_arena(open_time=time(16), close_time=time(2)), await make_user()
    day = venue_now_wall(arena.venue).date() + timedelta(days=4)
    start = datetime.combine(day + timedelta(days=1), time(1), tzinfo=timezone.utc)
    async with client() as c:
        r = await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, start, start + timedelta(hours=1)))
        assert r.status_code == 201, r.text
        sched = (await c.get(f"{API}/venues/{arena.venue.slug}/schedule", params={"target_date": day.isoformat()})).json()
        timeline = (await c.get(f"{API}/manager/timeline", headers=auth(arena.owner),
                                params={"target_date": day.isoformat()})).json()
    by_hour = {s["hour"]: s for s in sched["courts"][0]["slots"]}
    assert by_hour[1]["is_booked"] and by_hour[0]["is_available"] and by_hour[23]["is_available"]
    status = {s["hour"]: s["status"] for s in timeline["timeline"][0]["courts"][0]["slots"]}
    assert status["01:00"] == "HOLD" and status["00:00"] == "AVAILABLE"


async def test_analytics_uses_wall_clock_and_ignores_closed_days():
    arena, player = await make_arena(), await make_user()
    day = venue_now_wall(arena.venue).date() - timedelta(days=1)
    start = datetime.combine(day, time(20), tzinfo=timezone.utc)
    async with AsyncSessionLocal() as db:
        for oh in (await db.execute(select(OperatingHour).where(OperatingHour.venue_id == arena.venue.id))).scalars():
            oh.is_closed = oh.day_of_week != (day.weekday() + 1) % 7
        db.add(Booking(court_id=arena.court.id, user_id=player.id, start_time=start, end_time=start + timedelta(hours=1),
                       total_amount=Decimal("100"), status="CONFIRMED", payment_status="PENDING"))
        await db.commit()
    async with client() as c:
        d = (await c.get(f"{API}/manager/analytics", headers=auth(arena.owner), params={"period": "week"})).json()
    busy = [(x["hour"], x["bookings_count"]) for x in d["charts"]["demand_heatmap"] if x["bookings_count"]]
    assert busy == [(20, 1)]
    assert d["timezone"] == "America/Manaus"
    assert d["kpis"]["occupancy_rate"]["value"] == round(100 / 17, 1)


def test_multi_hour_interval_must_fit_operating_hours():
    hours = [OperatingHour(day_of_week=i, open_time=time(8), close_time=time(22), is_closed=False) for i in range(7)]
    day = datetime(2027, 3, 10, tzinfo=timezone.utc)
    assert is_within_operating_hours(hours, day.replace(hour=20), day.replace(hour=22))
    assert not is_within_operating_hours(hours, day.replace(hour=21), day.replace(hour=23))


async def test_long_booking_over_two_existing_returns_conflict_not_500():
    arena, player = await make_arena(), await make_user()
    s1, e1 = slot(arena.venue, hour=10)
    async with client() as c:
        for shift in (0, 1):
            d = timedelta(hours=shift)
            assert (await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, s1 + d, e1 + d))).status_code == 201
        r = await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, s1, s1 + timedelta(hours=2)))
    assert r.status_code == 409


# ------------------------------------------------------------------ financeiro

async def paid_booking(arena, player, mp_id="999", status="PAID") -> tuple[str, str]:
    start, end = slot(arena.venue, days=5)
    async with AsyncSessionLocal() as db:
        b = Booking(court_id=arena.court.id, user_id=player.id, start_time=start, end_time=end,
                    total_amount=Decimal("100.00"), status="CONFIRMED", payment_status="PAID")
        db.add(b)
        await db.flush()
        p = Payment(booking_id=b.id, venue_id=arena.venue.id, mp_payment_id=mp_id, amount=Decimal("100.00"),
                    platform_fee=Decimal("6.00"), net_venue_amount=Decimal("94.00"), payment_method="PIX", status=status)
        db.add(p)
        await db.commit()
        return b.id, p.id


@pytest.mark.parametrize("route,status", [("booking", "PAID"), ("reconcile", "PENDING_RECONCILIATION")])
async def test_refused_refund_is_never_recorded_as_refunded(monkeypatch, route, status):
    arena, player = await make_arena(), await make_user()
    bid, pid = await paid_booking(arena, player, uuid.uuid4().hex[:12], status)

    async def refuse(*a, **k):
        raise RuntimeError("gateway recusou")
    monkeypatch.setattr(MercadoPagoService, "refund_payment", refuse)
    url = f"{API}/payments/{bid}/refund" if route == "booking" else f"{API}/payments/{pid}/reconcile-refund"
    async with client() as c:
        r = await c.post(url, headers=auth(arena.owner))
    assert r.status_code == 502
    async with AsyncSessionLocal() as db:
        p = await db.get(Payment, pid)
        assert p.status == status and not p.refunded_amount
        log = await db.execute(select(PaymentEventLog).where(PaymentEventLog.payment_id == pid, PaymentEventLog.event_type == "REFUND_FAILED"))
        assert log.scalars().first() is not None


async def test_refund_uses_arena_token_and_idempotency_key(monkeypatch):
    arena, player = await make_arena(), await make_user()
    _, pid = await paid_booking(arena, player, uuid.uuid4().hex[:12], "PENDING_RECONCILIATION")
    seen = {}

    async def accept(mp_id, **kw):
        seen.update(kw)
        return {"status": "approved"}
    monkeypatch.setattr(MercadoPagoService, "refund_payment", accept)
    async with client() as c:
        first = await c.post(f"{API}/payments/{pid}/reconcile-refund", headers=auth(arena.owner))
        second = await c.post(f"{API}/payments/{pid}/reconcile-refund", headers=auth(arena.owner))
    assert (first.status_code, second.status_code) == (200, 400)
    assert seen["access_token"] == "TEST-arena-token" and seen["idempotency_key"] == f"refund-{pid}"


def gateway(monkeypatch, **info):
    async def fetch(*a, **k):
        return {"transaction_amount": 100.0, "currency_id": "BRL", "collector_id": "123", "live_mode": False, **info}
    monkeypatch.setattr(MercadoPagoService, "fetch_payment_from_gateway", fetch)


async def pending_booking(arena, player) -> tuple[str, str, str]:
    bid, pid = await paid_booking(arena, player, uuid.uuid4().hex[:12], "PENDING")
    async with AsyncSessionLocal() as db:
        b = await db.get(Booking, bid)
        b.status = b.payment_status = "PENDING"
        b.expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
        p = await db.get(Payment, pid)
        await db.commit()
        return bid, pid, p.mp_payment_id


async def test_polling_confirms_with_official_fee(monkeypatch):
    arena, player = await make_arena(), await make_user()
    bid, pid, _ = await pending_booking(arena, player)
    gateway(monkeypatch, status="approved", fee_details=[{"amount": 0.99}])
    async with client() as c:
        assert (await c.get(f"{API}/payments/status/{bid}")).json()["is_confirmed"]
    async with AsyncSessionLocal() as db:
        p = await db.get(Payment, pid)
        assert (p.gateway_fee, p.platform_fee, p.net_venue_amount) == (Decimal("0.99"), Decimal("6.00"), Decimal("93.01"))


async def test_polling_refuses_payment_of_another_receiver(monkeypatch):
    arena, player = await make_arena(), await make_user()
    bid, _, _ = await pending_booking(arena, player)
    gateway(monkeypatch, status="approved", collector_id="outro")
    async with client() as c:
        assert not (await c.get(f"{API}/payments/status/{bid}")).json()["is_confirmed"]


async def test_webhook_syncs_external_refund_once(monkeypatch):
    arena, player = await make_arena(), await make_user()
    mp_id = uuid.uuid4().hex[:12]
    bid, pid = await paid_booking(arena, player, mp_id)
    gateway(monkeypatch, status="approved")
    async with client() as c:
        async def notify():
            return (await c.post(f"{API}/payments/webhook", json={"data": {"id": mp_id}})).json()["status"]
        assert await notify() == "already_approved"
        gateway(monkeypatch, status="refunded", transaction_amount_refunded=100)
        assert await notify() == "refunded"
        assert await notify() == "already_refunded"
    async with AsyncSessionLocal() as db:
        assert (await db.get(Booking, bid)).status == "CANCELLED"
        assert (await db.get(Payment, pid)).refunded_amount == Decimal("100.00")


async def test_cancelling_paid_booking_flags_refund_review():
    arena, player = await make_arena(), await make_user()
    bid, pid = await paid_booking(arena, player, uuid.uuid4().hex[:12])
    async with client() as c:
        r = await c.post(f"{API}/bookings/{bid}/cancel", headers=auth(player))
    assert r.json()["status"] == "CANCELLED"
    async with AsyncSessionLocal() as db:
        assert (await db.get(Payment, pid)).status == "PAID"  # sem estorno automático
        q = select(PaymentEventLog).where(PaymentEventLog.booking_id == bid)
        assert [x.event_type for x in (await db.execute(q)).scalars()] == ["PAID_BOOKING_CANCELLED_REFUND_REVIEW"]


# ------------------------------------------------------------------ contas e privacidade

async def test_password_reset_is_single_use(monkeypatch):
    sent = {}

    async def capture(to, subject, html):
        sent["html"] = html
        return True
    monkeypatch.setattr("app.api.v1.endpoints.auth.send_html_email", capture)
    user = await make_user()
    async with client() as c:
        assert (await c.post(f"{API}/auth/forgot-password", json={"email": user.email.upper()})).status_code == 200
        token = sent["html"].split("token=")[1].split('"')[0]
        assert (await c.post(f"{API}/auth/reset-password", json={"token": token, "password": "curta"})).status_code == 422
        assert (await c.post(f"{API}/auth/reset-password", json={"token": token, "password": "nova-senha-1"})).status_code == 200
        assert (await c.post(f"{API}/auth/reset-password", json={"token": token, "password": "nova-senha-2"})).status_code == 400
    async with AsyncSessionLocal() as db:
        assert verify_password("nova-senha-1", (await db.get(User, user.id)).hashed_password)


async def test_login_is_rate_limited():
    app.state.enforce_rate_limit = True
    try:
        async with client() as c:
            codes = [(await c.post(f"{API}/auth/login", data={"username": "x@x.com", "password": "x"})).status_code for _ in range(12)]
    finally:
        app.state.enforce_rate_limit = False
    assert codes[:10] == [401] * 10 and codes[10:] == [429] * 2


async def test_booking_email_preview_and_event_stream_are_not_public():
    arena, player, stranger = await make_arena(), await make_user(), await make_user()
    bid, _ = await paid_booking(arena, player)
    async with client() as c:
        url = f"{API}/bookings/{bid}/email-preview"
        assert (await c.get(url)).status_code == 401
        assert (await c.get(url, headers=auth(stranger))).status_code == 403
        assert (await c.get(url, headers=auth(player))).status_code == 200
        assert (await c.get(f"{API}/realtime/events")).status_code == 400


def test_production_refuses_insecure_configuration():
    good = dict(ENVIRONMENT="production", DATABASE_URL="postgresql://h/db", SECRET_KEY="k" * 40, ENCRYPTION_KEY="e" * 40)
    Settings(**good).validate_production_security()
    for bad in ({"DATABASE_URL": ""}, {"DATABASE_URL": "sqlite:///x"},
                {"SECRET_KEY": "arenago_super_jwt_secret_key_change_in_production"}):
        with pytest.raises(RuntimeError):
            Settings(**{**good, **bad}).validate_production_security()


# ------------------------------------------------------------------ PostgreSQL real

@postgres_only
async def test_pg_only_one_of_many_simultaneous_bookings_wins():
    arena = await make_arena()
    players = [await make_user() for _ in range(8)]
    start, end = slot(arena.venue)
    async with client() as c:
        rs = await asyncio.gather(*(c.post(f"{API}/bookings", headers=auth(p), json=body(arena.court, start, end)) for p in players))
    assert sorted(r.status_code for r in rs) == [201] + [409] * 7


@postgres_only
async def test_pg_booking_and_block_compete_for_same_slot():
    arena, player = await make_arena(), await make_user()
    for i in range(4):
        start, end = slot(arena.venue, hour=9 + i)
        async with client() as c:
            rs = await asyncio.gather(
                c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, start, end)),
                c.post(f"{API}/manager/venues/{arena.venue.id}/courts/{arena.court.id}/blocks", headers=auth(arena.owner),
                       json={"start_time": start.isoformat(), "end_time": end.isoformat(), "reason": "Manutenção"}),
            )
        assert sorted(r.status_code for r in rs) == [201, 409]


@postgres_only
async def test_pg_gist_rejects_overlap_even_without_application_checks():
    from sqlalchemy.exc import IntegrityError
    arena, player = await make_arena(), await make_user()
    start, end = slot(arena.venue)
    for model, kw in ((Booking, dict(user_id=player.id, total_amount=1, status="CONFIRMED")), (CourtBlock, {})):
        with pytest.raises(IntegrityError):
            async with AsyncSessionLocal() as db:
                for d in (timedelta(0), timedelta(minutes=30)):
                    db.add(model(court_id=arena.court.id, start_time=start + d, end_time=end + d, **kw))
                await db.commit()


@postgres_only
async def test_pg_simultaneous_refunds_reach_gateway_once(monkeypatch):
    arena, player = await make_arena(), await make_user()
    bid, _ = await paid_booking(arena, player, uuid.uuid4().hex[:12])
    calls = []

    async def slow(*a, **k):
        calls.append(1)
        await asyncio.sleep(0.2)
        return {"status": "approved"}
    monkeypatch.setattr(MercadoPagoService, "refund_payment", slow)
    async with client() as c:
        rs = await asyncio.gather(*(c.post(f"{API}/payments/{bid}/refund", headers=auth(arena.owner)) for _ in range(3)))
    assert sorted(r.status_code for r in rs) == [200, 400, 400] and len(calls) == 1


@postgres_only
async def test_pg_simultaneous_webhooks_approve_once(monkeypatch):
    arena, player = await make_arena(), await make_user()
    _, pid, mp_id = await pending_booking(arena, player)
    gateway(monkeypatch, status="approved")
    async with client() as c:
        rs = await asyncio.gather(*(c.post(f"{API}/payments/webhook", json={"data": {"id": mp_id}}) for _ in range(4)))
    assert sorted(r.json()["status"] for r in rs) == ["already_approved"] * 3 + ["confirmed"]
    async with AsyncSessionLocal() as db:
        n = select(func.count(PaymentEventLog.id)).where(PaymentEventLog.payment_id == pid, PaymentEventLog.event_type == "PAYMENT_APPROVED")
        assert (await db.execute(n)).scalar() == 1


@postgres_only
async def test_pg_migration_rollbacks_and_reapplies():
    from tests.conftest import MIGRATIONS
    async with engine.connect() as conn:
        raw = (await conn.get_raw_connection()).driver_connection
        q = "SELECT count(*) FROM pg_constraint WHERE conname LIKE 'prevent_overlapping%'"
        for name, expected in (("001_rollback_concurrency_and_block_constraints.sql", 0),
                               ("001_concurrency_and_block_constraints.sql", 2)):
            await raw.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
            assert await raw.fetchval(q) == expected


# ------------------------------------------------------------------ operação da arena

async def test_recurring_series_is_all_or_nothing_and_keeps_paid_dates():
    arena, other, player = await make_arena(), await make_arena(), await make_user()
    s, e = slot(arena.venue, days=2, hour=19)
    data = body(arena.court, s, e, weeks=4, customer_name="Turma de Quarta", customer_phone="(92) 90000-0000")
    url = f"{API}/manager/recurring-bookings"
    async with client() as c:
        assert (await c.post(url, headers=auth(player), json=data)).status_code == 403
        assert (await c.post(url, headers=auth(other.owner), json=data)).status_code == 403
        week3 = timedelta(weeks=2)
        block = await c.post(f"{API}/manager/venues/{arena.venue.id}/courts/{arena.court.id}/blocks", headers=auth(arena.owner),
                             json={"start_time": (s + week3).isoformat(), "end_time": (e + week3).isoformat()})
        clash = await c.post(url, headers=auth(arena.owner), json=data)
        assert clash.status_code == 409 and (s + week3).strftime("%d/%m/%Y") in clash.json()["detail"]
        listing = lambda: c.get(f"{API}/manager/bookings", headers=auth(arena.owner), params={"recurring": True})
        assert (await listing()).json()["total"] == 0
        await c.delete(f"{API}/manager/venues/{arena.venue.id}/courts/{arena.court.id}/blocks/{block.json()['id']}", headers=auth(arena.owner))
        made = await c.post(url, headers=auth(arena.owner), json=data)
        assert made.status_code == 201 and made.json()["created"] == 4
        items = (await listing()).json()["items"]
        assert len(items) == 4 and items[0]["customer_name"] == "Turma de Quarta"
        await c.post(f"{API}/manager/bookings/{items[-1]['id']}/record-payment", headers=auth(arena.owner), json={})
        r = await c.post(f"{url}/{made.json()['recurrence_id']}/cancel", headers=auth(arena.owner))
        assert r.json()["cancelled"] == 3
        customers = (await c.get(f"{API}/manager/customers", headers=auth(arena.owner))).json()
        assert [(x["name"], x["bookings_count"], x["paid_total"]) for x in customers] == [("Turma de Quarta", 1, 100.0)]
        assert (await c.get(f"{API}/manager/customers", headers=auth(other.owner))).json() == []


async def test_counter_booking_shows_customer_instead_of_operator():
    arena = await make_arena()
    s, e = slot(arena.venue)
    async with client() as c:
        await c.post(f"{API}/bookings", headers=auth(arena.owner),
                     json=body(arena.court, s, e, booking_type="BALCAO_SINGLE", customer_name="Cliente Balcão Real"))
        t = (await c.get(f"{API}/manager/timeline", headers=auth(arena.owner), params={"target_date": s.date().isoformat()})).json()
        found = (await c.get(f"{API}/manager/bookings", headers=auth(arena.owner), params={"q": "balcão real"})).json()
    booked = [x for x in t["timeline"][0]["courts"][0]["slots"] if x["status"] == "BOOKED"]
    assert [x["customer_name"] for x in booked] == ["Cliente Balcão Real"] and booked[0]["is_paid"] is False
    assert found["total"] == 1


async def test_public_payment_options_hide_card_until_enabled():
    arena = await make_arena()
    async with client() as c:
        assert (await c.get(f"{API}/payments/venues/{arena.venue.id}/options")).json() == {"pix": True, "card": False, "public_key": None}
        plans = (await c.get(f"{API}/venues/platform/plans")).json()
    assert {"START", "PRO", "FLEX"} <= {p["tier"] for p in plans}


async def test_physical_purge_is_blocked_outside_development(monkeypatch):
    arena, admin = await make_arena(), await make_user("SUPERADMIN")
    s, e = slot(arena.venue)
    async with client() as c:
        await c.post(f"{API}/bookings", headers=auth(arena.owner), json=body(arena.court, s, e, booking_type="BALCAO_SINGLE", customer_name="Real"))
        monkeypatch.setattr(settings, "ENVIRONMENT", "production")
        for path in ("/admin/purge-all-test-bookings", f"/admin/venues/{arena.venue.id}/purge-test-bookings"):
            assert (await c.post(API + path, headers=auth(admin))).status_code == 403
        monkeypatch.setattr(settings, "ENVIRONMENT", "testing")
        assert (await c.get(f"{API}/manager/bookings", headers=auth(arena.owner))).json()["total"] == 1
        venue = next(v for v in (await c.get(f"{API}/admin/venues", headers=auth(admin))).json() if v["id"] == arena.venue.id)
        assert venue["payment_connected"] is True
        assert (await c.get(f"{API}/admin/audit", headers=auth(arena.owner))).status_code == 403
        assert (await c.get(f"{API}/admin/audit", headers=auth(admin))).status_code == 200


async def test_arena_request_without_document_is_accepted():
    data = {"arena_name": "Arena Nova", "responsible_name": "Pessoa", "whatsapp": "92999990000", "email": "nova@test.com", "city": "Manaus", "state": "AM", "court_count": 1, "sports_modalities": ["FUTEVOLEI"]}
    async with client() as c:
        r = await c.post(f"{API}/arena-requests", json=data)
    assert r.status_code == 201
    assert r.json()["request_number"].startswith("REQ-") and r.json()["whatsapp_url"].startswith("https://wa.me/")


async def test_player_edits_profile_and_password_change_ends_other_sessions():
    player = await make_user("PLAYER", hashed_password=get_password_hash("senha-antiga-1"))
    async with client() as c:
        login = await c.post(f"{API}/auth/login", data={"username": player.email, "password": "senha-antiga-1"})
        old = {"Authorization": f"Bearer {login.json()['access_token']}"}
        r = await c.put(f"{API}/auth/me", headers=old, json={"full_name": "  Novo Nome ", "phone": "(92) 99999-0000", "role": "SUPERADMIN"})
        assert r.status_code == 200 and r.json()["full_name"] == "Novo Nome" and r.json()["role"] == "PLAYER"
        assert (await c.put(f"{API}/auth/me", headers=old, json={"full_name": "Nome", "phone": "123"})).status_code == 422
        wrong = {"current_password": "errada", "new_password": "senha-nova-22"}
        assert (await c.post(f"{API}/auth/change-password", headers=old, json=wrong)).status_code == 400
        ok = await c.post(f"{API}/auth/change-password", headers=old, json={**wrong, "current_password": "senha-antiga-1"})
        assert ok.status_code == 200
        assert (await c.get(f"{API}/auth/me", headers=old)).status_code == 401
        assert (await c.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {ok.json()['access_token']}"})).status_code == 200


async def test_closure_blocks_every_court_without_touching_bookings():
    arena, other = await make_arena(), await make_arena()
    s, e = slot(arena.venue)
    url = f"{API}/manager/venues/{arena.venue.id}/closures"
    day = s.date().isoformat()
    data = {"start_date": day, "end_date": day, "reason": "Feriado"}
    counter = body(arena.court, s, e, booking_type="BALCAO_SINGLE", customer_name="Cliente")
    async with client() as c:
        assert (await c.post(url, headers=auth(other.owner), json=data)).status_code == 403
        booking = await c.post(f"{API}/bookings", headers=auth(arena.owner), json=counter)
        assert booking.status_code == 201
        assert (await c.post(url, headers=auth(arena.owner), json=data)).status_code == 409
        assert (await c.post(f"{API}/bookings/{booking.json()['id']}/cancel", headers=auth(arena.owner))).status_code == 200
        assert (await c.post(url, headers=auth(arena.owner), json=data)).status_code == 201
        assert (await c.post(url, headers=auth(arena.owner), json=data)).status_code == 409
        assert (await c.post(f"{API}/bookings", headers=auth(arena.owner), json=counter)).status_code == 409
        assert (await c.get(url, headers=auth(arena.owner))).json() == [{**data, "courts": 1}]
        assert (await c.delete(url, headers=auth(arena.owner), params={"start_date": day, "end_date": day})).status_code == 200
        assert (await c.post(f"{API}/bookings", headers=auth(arena.owner), json=counter)).status_code == 201


async def test_cancellation_notice_goes_to_athlete_only(monkeypatch):
    from app.services import email_service
    sent = []

    async def fake(to, subject, html):
        sent.append((to, subject, html))
        return True

    monkeypatch.setattr(email_service, "smtp_configured", lambda: True)
    monkeypatch.setattr(email_service, "send_html_email", fake)
    arena, player = await make_arena(), await make_user("PLAYER", full_name="<b>Atleta</b>")
    s, e = slot(arena.venue)
    async with client() as c:
        b = (await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, s, e))).json()
        assert (await c.post(f"{API}/bookings/{b['id']}/cancel", headers=auth(player))).status_code == 200
        b = (await c.post(f"{API}/bookings", headers=auth(arena.owner), json=body(arena.court, s, e, booking_type="BALCAO_SINGLE", customer_name="Balcão"))).json()
        await c.post(f"{API}/bookings/{b['id']}/cancel", headers=auth(arena.owner))
    assert [x[0] for x in sent] == [player.email]
    assert "<b>Atleta" not in sent[0][2]


async def test_logo_cover_and_court_images_persist_and_are_isolated():
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (2400, 1600), "green").save(buf, "PNG")
    png = buf.getvalue()
    arena, other, player = await make_arena(), await make_arena(), await make_user()
    async with AsyncSessionLocal() as db:  # gestor da outra arena é só funcionário nesta
        db.add(OrganizationMember(organization_id=arena.org_id, user_id=other.owner.id, role="EMPLOYEE"))
        await db.commit()

    async with client() as c:
        async def send(user, kind, content=png, mime="image/png", **extra):
            return await c.post(f"{API}/media/upload", headers=auth(user), files={"file": ("a.png", content, mime)},
                                data={"asset_type": kind, "venue_id": arena.venue.id, **extra})

        assert (await send(player, "LOGO")).status_code == 403
        assert (await send(other.owner, "LOGO")).status_code == 403
        assert (await send(arena.owner, "LOGO", b"nao e imagem")).status_code == 400
        assert (await send(arena.owner, "LOGO", mime="image/svg+xml")).status_code == 400
        assert (await send(arena.owner, "LOGO", b"0" * (5 * 1024 * 1024 + 1))).status_code == 400
        assert (await send(arena.owner, "COURT", court_id=other.court.id)).status_code == 404

        logo, cover = await send(arena.owner, "LOGO"), await send(arena.owner, "COVER")
        photos = [await send(arena.owner, "COURT", court_id=arena.court.id) for _ in range(2)]
        assert [r.status_code for r in (logo, cover, *photos)] == [200] * 4

        public = (await c.get(f"{API}/venues/{arena.venue.slug}")).json()
        assert public["logo_url"] == logo.json()["url"] and public["cover_image_url"] == cover.json()["url"]
        served = await c.get(cover.json()["url"])
        assert served.headers["content-type"] == "image/webp"
        assert Image.open(io.BytesIO(served.content)).width <= 1920

        images = f"{API}/media/courts/{arena.court.id}/images"
        listed = (await c.get(images)).json()
        assert [i["is_primary"] for i in listed] == [True, False]
        second = listed[1]["id"]
        assert (await c.put(f"{images}/{second}/primary", headers=auth(other.owner))).status_code == 403
        assert (await c.put(f"{images}/{second}/primary", headers=auth(arena.owner))).status_code == 200
        assert (await c.get(images)).json()[0]["id"] == second
        assert (await c.delete(f"{images}/{second}", headers=auth(arena.owner))).status_code == 200
        left = (await c.get(images)).json()
        assert len(left) == 1 and left[0]["is_primary"]


async def test_readiness_and_client_ip_behind_proxy(monkeypatch):
    from starlette.requests import Request
    from app.core.config import default_secret_key, settings
    from app.core.rate_limit import client_ip

    async with client() as c:
        ready = await c.get(f"{API}/health/ready")
    assert ready.status_code == 200 and ready.json() == {"status": "ready"}

    def ip(**headers):
        raw = [(k.replace("_", "-").encode(), v.encode()) for k, v in headers.items()]
        return client_ip(Request({"type": "http", "headers": raw, "client": ("10.0.0.1", 1)}))

    monkeypatch.setattr(settings, "API_PROXY_SECRET", "s" * 32)
    spoof = dict(x_real_ip="76.76.21.21", x_arenago_client_ip="200.1.1.1")
    assert ip(**spoof) == "76.76.21.21"
    assert ip(**spoof, x_arenago_proxy="errado") == "76.76.21.21"
    assert ip(**spoof, x_arenago_proxy="s" * 32) == "200.1.1.1"
    monkeypatch.setattr(settings, "API_PROXY_SECRET", "")
    assert ip(**spoof, x_arenago_proxy="") == "76.76.21.21"

    monkeypatch.setenv("ENVIRONMENT", "production")
    assert default_secret_key() == ""


async def test_superadmin_generates_temporary_password_for_arena_team_only():
    arena, other = await make_arena(), await make_arena()
    boss = await make_user("SUPERADMIN")
    async with AsyncSessionLocal() as db:
        db.add(OrganizationMember(organization_id=arena.org_id, user_id=boss.id, role="MANAGER"))
        await db.commit()
    url = f"{API}/admin/venues/{arena.venue.id}/member-password"
    async with client() as c:
        login = lambda pwd: c.post(f"{API}/auth/login", data={"username": arena.owner.email, "password": pwd})
        assert (await c.post(url, headers=auth(arena.owner), json={"email": arena.owner.email})).status_code == 403
        for email in (other.owner.email, boss.email):
            assert (await c.post(url, headers=auth(boss), json={"email": email})).status_code == 404
        first = (await c.post(url, headers=auth(boss), json={"email": arena.owner.email.upper()})).json()["password"]
        session = (await login(first)).json()["access_token"]
        second = (await c.post(url, headers=auth(boss), json={"email": arena.owner.email})).json()["password"]
        assert (await login(first)).status_code == 401
        assert (await login(second)).status_code == 200
        assert (await c.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {session}"})).status_code == 401
