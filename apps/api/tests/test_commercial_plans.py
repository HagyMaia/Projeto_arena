"""Planos comerciais: catálogo, contratos preservados, limites, comissão, aceite, fidelidade e migration 006."""
import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import func, select, update

from app.core.database import AsyncSessionLocal, engine
from app.models.booking import Booking
from app.models.organization import OrganizationMember
from app.models.payment import Payment
from app.models.subscription import Plan, Subscription, SubscriptionContract
from app.models.venue import Court
from app.services import plan_service as ps
from tests.test_v6_security_and_integrity import API, auth, body, client, make_arena, make_user, postgres_only, slot

MIGRATIONS = Path(__file__).resolve().parents[3] / "migrations"
OFFICIAL = {  # mensalidade, comissão, quadras, fidelidade
    "FLEX": (0, 6, 999, 0), "START": (99.9, 0, 2, 0), "PRO": (199.9, 0, 5, 0),
    "PREMIUM": (299.9, 0, 999, 0), "FUNDADOR": (159.9, 0, 5, 12),
}


@pytest.fixture
async def admin():
    return auth(await make_user("SUPERADMIN"))


@pytest.fixture(autouse=True)
async def founder_window_open():
    async with AsyncSessionLocal() as db:
        await db.execute(update(Plan).where(Plan.tier == "FUNDADOR").values(sale_starts_on=None, sale_ends_on=None))
        await db.commit()


async def scalar(query):
    async with AsyncSessionLocal() as db:
        return await db.scalar(query)


async def subscribed(tier="PRO", **sub_kw):
    arena = await make_arena()
    async with AsyncSessionLocal() as db:
        arena.sub, _ = await ps.start_subscription(db, arena.org_id, tier)
        for k, v in sub_kw.items():
            setattr(arena.sub, k, v)
        await db.commit()
    return arena


async def legacy(tier="STARTER", price="99.00", commission="7.00", courts=2, mrr=None):
    """Assinatura como a versão anterior gravava, já com as condições congeladas pela 006."""
    arena = await make_arena()
    async with AsyncSessionLocal() as db:
        plan = await db.scalar(select(Plan).where(Plan.tier == tier))
        if not plan:
            plan = Plan(tier=tier, name=tier.title(), monthly_price=Decimal(price), commission_percentage=Decimal(commission), max_courts=courts, is_active=False)
            db.add(plan)
            await db.flush()
        arena.sub = Subscription(
            organization_id=arena.org_id, plan_id=plan.id, status="ACTIVE", mrr_amount=Decimal(mrr or price),
            current_period_end=datetime.now(timezone.utc) + timedelta(days=30), contracted_monthly_price=Decimal(mrr or price),
            contracted_commission_percentage=Decimal(commission), contracted_max_courts=courts)
        db.add(arena.sub)
        await db.commit()
    return arena


async def add_courts(arena, n, active=True):
    async with AsyncSessionLocal() as db:
        db.add_all([Court(venue_id=arena.venue.id, name=f"Q{i}", sport_type="FOOTBALL", surface="SAND",
                          default_hourly_rate=Decimal("100"), is_active=active) for i in range(n)])
        await db.commit()


async def switch(c, admin, arena, tier, **kw):
    return await c.put(f"{API}/admin/venues/{arena.venue.id}/commercial-plan", headers=admin, json={"plan_tier": tier, **kw})


async def my_plan(c, arena):
    return (await c.get(f"{API}/manager/venues/current/subscription?venue_id={arena.venue.id}", headers=auth(arena.owner))).json()


async def answer(c, arena, offer, accept=True, user=None, version=None):
    return await c.post(f"{API}/manager/venues/current/subscription/offers/{offer['id']}?venue_id={arena.venue.id}",
                        headers=auth(user or arena.owner), json={"accept": accept, "terms_version": version or offer["terms_version"]})


async def hire(c, admin, arena, tier, **kw):
    """Proposta do SuperAdmin aceita pelo gestor."""
    r = await switch(c, admin, arena, tier, **kw)
    assert r.status_code == 200 and r.json()["pending_acceptance"] is True, r.text
    r = await answer(c, arena, (await my_plan(c, arena))["offer"])
    assert r.status_code == 200, r.text
    return r.json()


async def founder(c, admin, paid=True):
    arena = await subscribed("START")
    await hire(c, admin, arena, "FUNDADOR")
    if paid:  # a fidelidade começa no primeiro mês pago
        now = datetime.now(timezone.utc)
        async with AsyncSessionLocal() as db:
            await db.execute(update(SubscriptionContract).where(SubscriptionContract.organization_id == arena.org_id, SubscriptionContract.status == "ACTIVE")
                             .values(commitment_start=now, commitment_end=ps.add_months(now, 12)))
            await db.commit()
    return arena


COURT = {"name": "Nova", "sport_type": "FOOTBALL", "surface": "SAND", "default_hourly_rate": 100}


async def test_public_catalog_has_only_the_five_official_plans():
    await legacy()  # garante um plano legado inativo no banco
    async with client() as c:
        plans = (await c.get(f"{API}/venues/platform/plans")).json()
    assert {p["tier"]: (p["monthly_price"], p["commission_percentage"], p["max_courts"], p["commitment_months"]) for p in plans} == OFFICIAL
    price = {p["tier"]: Decimal(str(p["monthly_price"])) for p in plans}
    assert (price["PRO"] - price["FUNDADOR"]) * 12 == 480


async def test_retired_plan_refused_for_new_and_kept_for_existing(admin):
    old, new = await legacy(), await subscribed("PRO")
    async with client() as c:
        assert (await switch(c, admin, new, "STARTER")).status_code == 409
        assert (await switch(c, admin, new, "BRONZE")).status_code == 404
        assert (await switch(c, admin, old, "STARTER")).status_code == 200  # segue no próprio plano
        plan = await my_plan(c, old)
        assert (plan["tier"], plan["monthly_price"], plan["commission_percentage"], plan["max_courts"]) == ("STARTER", 99, 7, 2)
        r = await c.post(f"{API}/arena-requests", json={"responsible_name": "Ana", "email": "a@test.com", "whatsapp": "92999990000", "arena_name": "Arena X", "requested_plan_tier": "STARTER"})
        assert r.status_code == 409


async def test_catalog_edit_never_changes_existing_contract(admin):
    arena = await subscribed("FLEX")
    async with AsyncSessionLocal() as db:
        plan = await db.scalar(select(Plan).where(Plan.tier == "FLEX"))
    async with client() as c:
        try:
            assert (await c.put(f"{API}/admin/plans/{plan.id}", headers=admin, json={"commission_percentage": 9, "monthly_price": 50, "max_courts": 1})).status_code == 200
            now = await my_plan(c, arena)
            assert (now["monthly_price"], now["commission_percentage"], now["max_courts"]) == (0, 6, 999)
        finally:
            await c.put(f"{API}/admin/plans/{plan.id}", headers=admin, json={"commission_percentage": 6, "monthly_price": 0, "max_courts": 999})
        assert (await c.put(f"{API}/admin/plans/{plan.id}", headers=admin, json={"commission_percentage": -1})).status_code == 422


@pytest.mark.parametrize("tier,fee", [("FLEX", "6.00"), ("START", "0.00"), ("PRO", "0.00"), ("PREMIUM", "0.00"), ("STARTER", "7.00")])
async def test_commission_is_computed_by_server(tier, fee):
    arena = await (legacy() if tier == "STARTER" else subscribed(tier))
    start, end = slot(arena.venue)
    async with client() as c:
        r = await c.post(f"{API}/bookings", headers=auth(await make_user()), json=body(arena.court, start, end, platform_fee=0))
    assert r.status_code == 201, r.text
    p = None
    async with AsyncSessionLocal() as db:
        p = await db.scalar(select(Payment).where(Payment.booking_id == r.json()["id"]))
    assert (p.amount, p.platform_fee, p.net_venue_amount) == (Decimal("100"), Decimal(fee), Decimal("100") - Decimal(fee))


async def test_special_terms_from_plan_change_are_really_applied(admin):
    arena = await subscribed("PRO")
    async with client() as c:
        assert (await switch(c, admin, arena, "FLEX", custom_commission_percentage=0, custom_monthly_price=10)).status_code == 200
        plan = await my_plan(c, arena)
        assert plan["tier"] == "PRO" and "R$ 10,00" in plan["offer"]["terms_text"]  # nada muda sem aceite
        await answer(c, arena, plan["offer"])
        plan = await my_plan(c, arena)
        assert (plan["tier"], plan["commission_percentage"], plan["monthly_price"]) == ("FLEX", 0, 10)
        # trocar de plano sem condições especiais não carrega as antigas
        await hire(c, admin, arena, "PRO")
        plan = await my_plan(c, arena)
        assert (plan["commission_percentage"], plan["monthly_price"], plan["is_custom_contract"]) == (0, 199.9, False)


async def test_court_limit_on_create_reactivate_and_superadmin(admin):
    arena = await subscribed("START")  # 2 quadras; já tem 1
    q = f"?venue_id={arena.venue.id}"
    async with client() as c:
        h = auth(arena.owner)
        assert (await c.post(f"{API}/manager/venues/current/courts{q}", headers=h, json=COURT)).status_code == 200
        assert (await c.post(f"{API}/manager/venues/current/courts{q}", headers=h, json=COURT)).status_code == 403
        assert (await c.post(f"{API}/admin/venues/{arena.venue.id}/courts", headers=admin, json={"default_hourly_rate": 100})).status_code == 403
        r = await c.post(f"{API}/manager/venues/current/courts{q}", headers=h, json={**COURT, "is_active": False})
        assert r.status_code == 200
        idle = await scalar(select(Court.id).where(Court.venue_id == arena.venue.id, Court.is_active.is_(False)))
        assert (await c.put(f"{API}/manager/venues/current/courts/{idle}{q}", headers=h, json={"is_active": True})).status_code == 403
        await hire(c, admin, arena, "PREMIUM")
        assert (await c.put(f"{API}/manager/venues/current/courts/{idle}{q}", headers=h, json={"is_active": True})).status_code == 200


@postgres_only
async def test_simultaneous_courts_do_not_exceed_limit():
    arena = await subscribed("START")
    async with client() as c:
        rs = await asyncio.gather(*[c.post(f"{API}/manager/venues/current/courts?venue_id={arena.venue.id}", headers=auth(arena.owner), json=COURT) for _ in range(6)])
    assert sorted(r.status_code for r in rs) == [200] + [403] * 5


async def test_downgrade_blocked_until_it_fits_and_keeps_bookings(admin):
    arena = await subscribed("PREMIUM")
    await add_courts(arena, 3)
    start, end = slot(arena.venue)
    async with client() as c:
        assert (await c.post(f"{API}/bookings", headers=auth(await make_user()), json=body(arena.court, start, end))).status_code == 201
        r = await switch(c, admin, arena, "START")
        assert r.status_code == 409 and "4 quadras ativas" in r.json()["detail"]
        assert (await my_plan(c, arena))["tier"] == "PREMIUM"
        async with AsyncSessionLocal() as db:
            await db.execute(update(Court).where(Court.venue_id == arena.venue.id, Court.id != arena.court.id).values(is_active=False))
            await db.commit()
        await hire(c, admin, arena, "START")
        await hire(c, admin, arena, "PRO")
    assert await scalar(select(func.count(Booking.id)).where(Booking.court_id == arena.court.id)) == 1
    assert await scalar(select(func.count(Court.id)).where(Court.venue_id == arena.venue.id)) == 4
    history = await scalar(select(func.count(SubscriptionContract.id)).where(SubscriptionContract.organization_id == arena.org_id, SubscriptionContract.status == "ENDED"))
    assert history == 2


async def test_founder_needs_explicit_acceptance_by_the_arena(admin):
    arena = await subscribed("START")
    employee, stranger = await make_user("EMPLOYEE"), await make_arena()
    async with AsyncSessionLocal() as db:
        db.add(OrganizationMember(organization_id=arena.org_id, user_id=employee.id, role="EMPLOYEE"))
        await db.commit()
    async with client() as c:
        assert (await switch(c, admin, arena, "FUNDADOR", custom_monthly_price=1)).status_code == 400
        assert (await switch(c, admin, arena, "FUNDADOR")).status_code == 200
        plan = await my_plan(c, arena)
        assert plan["tier"] == "START" and plan["contract"]["committed"] is False  # nada muda antes do aceite
        offer = plan["offer"]
        assert offer["terms_version"] == ps.FOUNDER_VERSION and "fidelidade de 12 meses" in offer["terms_text"]
        assert (await answer(c, arena, offer, version="outra")).status_code == 409
        assert (await answer(c, arena, offer, user=employee)).status_code == 403
        assert (await answer(c, arena, offer, user=stranger.owner)).status_code in (403, 404)
        assert (await c.post(f"{API}/manager/venues/current/subscription/offers/{offer['id']}?venue_id={arena.venue.id}", headers=admin,
                             json={"accept": True, "terms_version": offer["terms_version"]})).status_code == 403
        done = (await answer(c, arena, offer)).json()
        assert done["accepted_at"] and done["terms_version"] == ps.FOUNDER_VERSION and done["accepted_by_name"] == arena.owner.full_name
        assert done["committed"] is False and done["commitment_start"] is None  # só no primeiro mês pago
        receipt = await c.get(f"{API}/manager/venues/current/contracts/{done['id']}/receipt?venue_id={arena.venue.id}", headers=auth(arena.owner))
        assert receipt.status_code == 200 and all(x in receipt.text for x in (arena.owner.email, done["terms_sha256"], "R$ 159,90", ps.FOUNDER_VERSION))
        assert (await c.get(f"{API}/manager/venues/current/contracts/{done['id']}/receipt?venue_id={stranger.venue.id}", headers=auth(stranger.owner))).status_code == 404
        assert (await answer(c, arena, offer)).status_code == 409  # não aceita duas vezes
        plan = await my_plan(c, arena)
        assert (plan["tier"], plan["monthly_price"], plan["max_courts"], plan["commission_percentage"], plan["offer"]) == ("FUNDADOR", 159.9, 5, 0, None)
    row = await scalar(select(SubscriptionContract.accepted_by_user_id).where(SubscriptionContract.id == offer["id"]))
    assert row == arena.owner.id


async def test_founder_only_inside_sale_window(admin):
    today = ps.today_local()
    async def window(start, end):
        async with AsyncSessionLocal() as db:
            await db.execute(update(Plan).where(Plan.tier == "FUNDADOR").values(sale_starts_on=start, sale_ends_on=end))
            await db.commit()
    day, arena = timedelta(days=1), await subscribed("START")
    async with client() as c:
        for start, end, ok in ((today + day, today + 9 * day, False), (today, today, True), (today - 9 * day, today - day, False)):
            await window(start, end)
            tiers = {p["tier"] for p in (await c.get(f"{API}/venues/platform/plans")).json()}
            assert ("FUNDADOR" in tiers) is ok
            assert (await switch(c, admin, arena, "FUNDADOR")).status_code == (200 if ok else 409)
        # proposta feita no prazo não pode ser aceita depois dele
        late = await answer(c, arena, (await my_plan(c, arena))["offer"])
        assert late.status_code == 409 and "só pode ser contratado" in late.json()["detail"]
        await window(None, None)
        kept = await founder(c, admin)
        await window(today - 9 * day, today - day)
        assert (await my_plan(c, kept))["tier"] == "FUNDADOR"


async def test_upgrade_from_founder_has_no_penalty(admin):
    async with client() as c:
        arena = await founder(c, admin)
        await hire(c, admin, arena, "PREMIUM")
        sub_id = (await my_plan(c, arena))["id"]
        rows = (await c.get(f"{API}/admin/subscriptions/{sub_id}/contracts", headers=admin)).json()["contracts"]
        old = next(r for r in rows if r["plan_tier"] == "FUNDADOR")
    assert (old["status"], old["end_reason"], old["termination_estimate"]) == ("ENDED", "UPGRADE", None)


async def test_recurring_series_uses_contracted_commission(admin):
    arena = await subscribed("FLEX")
    async with AsyncSessionLocal() as db:
        await db.execute(update(Plan).where(Plan.tier == "FLEX").values(commission_percentage=9))
        await db.commit()
    try:
        start, end = slot(arena.venue)
        async with client() as c:
            r = await c.post(f"{API}/manager/recurring-bookings", headers=auth(arena.owner), json={
                "court_id": arena.court.id, "start_time": start.isoformat(), "end_time": end.isoformat(), "weeks": 2, "customer_name": "Ana"})
        assert r.status_code == 201, r.text
        assert await scalar(select(func.sum(Payment.platform_fee)).where(Payment.venue_id == arena.venue.id)) == 12
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(update(Plan).where(Plan.tier == "FLEX").values(commission_percentage=6))
            await db.commit()


async def test_declined_offer_keeps_current_plan(admin):
    arena = await subscribed("PRO")
    async with client() as c:
        await switch(c, admin, arena, "FUNDADOR")
        first = (await my_plan(c, arena))["offer"]
        await switch(c, admin, arena, "FUNDADOR")  # nova proposta substitui a anterior
        assert (await answer(c, arena, first)).status_code == 409
        assert (await answer(c, arena, (await my_plan(c, arena))["offer"], accept=False)).json()["status"] == "DECLINED"
        plan = await my_plan(c, arena)
    assert plan["tier"] == "PRO" and plan["offer"] is None


async def test_onboarding_in_founder_starts_on_pro_until_acceptance(admin):
    mail = f"{uuid.uuid4().hex[:8]}@test.com"
    async with client() as c:
        r = await c.post(f"{API}/arena-requests", json={"responsible_name": "Ana", "email": mail, "whatsapp": "92999990000", "arena_name": f"Arena {uuid.uuid4().hex[:6]}",
                                                        "document_number": uuid.uuid4().hex[:14], "requested_plan_tier": "fundador"})
        assert r.status_code in (200, 201), r.text
        rows = (await c.get(f"{API}/arena-requests", headers=admin)).json()
        req = next(x for x in rows if x["email"] == mail)
        assert req["requested_plan_tier"] == "FUNDADOR"
        r = await c.post(f"{API}/arena-requests/{req['id']}/approve", headers=admin, json={"plan_tier": "FUNDADOR"})
        assert r.status_code == 200, r.text
    assert (r.json()["plan_tier"], r.json()["pending_plan_tier"]) == ("PRO", "FUNDADOR")
    async with AsyncSessionLocal() as db:
        sub = await db.scalar(select(Subscription).join(SubscriptionContract).where(SubscriptionContract.status == "PENDING", SubscriptionContract.plan_tier == "FUNDADOR").order_by(Subscription.created_at.desc()))
        days = (ps._utc(sub.trial_end_date) - ps._utc(sub.current_period_start)).days
    assert days == 30  # teste do Fundador preservado


async def test_leaving_commitment_requires_reason_and_never_charges(admin):
    async with client() as c:
        arena, before = await founder(c, admin), await scalar(select(func.count(Payment.id)))
        assert (await switch(c, admin, arena, "START")).status_code == 409
        sub_id = (await my_plan(c, arena))["id"]
        info = (await c.get(f"{API}/admin/subscriptions/{sub_id}/contracts", headers=admin)).json()
        assert info["termination"]["CUSTOMER_REQUEST"] == {"remaining_months": 11, "remaining_balance": 1758.9, "estimated_amount": 159.9, "exempt": False, "charge_enabled": False}
        assert info["termination"]["PLATFORM_FAULT"]["estimated_amount"] == 0
        worse = await c.patch(f"{API}/admin/subscriptions/{sub_id}/contract", headers=admin, json={"is_custom_contract": True, "custom_monthly_price": 500})
        assert worse.status_code == 409
        url = f"{API}/admin/subscriptions/{sub_id}/contract"
        assert (await c.patch(url, headers=admin, json={"is_custom_contract": False, "status": "CANCELLED"})).status_code == 409
        r = await c.patch(url, headers=admin, json={"is_custom_contract": False, "status": "CANCELLED", "end_reason": "PLATFORM_FAULT"})
        assert r.status_code == 200, r.text
        ended = (await c.get(f"{API}/admin/subscriptions/{sub_id}/contracts", headers=admin)).json()
        last = next(x for x in ended["contracts"] if x["plan_tier"] == "FUNDADOR")
        assert (last["status"], last["end_reason"], last["termination_estimate"]) == ("ENDED", "PLATFORM_FAULT", 0) and ended["termination"] is None
        assert (await c.patch(url, headers=admin, json={"is_custom_contract": False, "status": "ACTIVE"})).status_code == 409
        await hire(c, admin, arena, "PRO")
        assert (await my_plan(c, arena))["status"] == "ACTIVE"
    assert await scalar(select(func.count(Payment.id))) == before
    assert await scalar(select(func.count(Court.id)).where(Court.venue_id == arena.venue.id)) == 1


async def test_commitment_expires_without_renewal(admin):
    async with client() as c:
        arena = await founder(c, admin)
        async with AsyncSessionLocal() as db:
            await db.execute(update(SubscriptionContract).where(SubscriptionContract.organization_id == arena.org_id, SubscriptionContract.status == "ACTIVE")
                             .values(commitment_start=datetime.now(timezone.utc) - timedelta(days=400), commitment_end=datetime.now(timezone.utc) - timedelta(days=1)))
            await db.commit()
        plan = await my_plan(c, arena)
        assert plan["contract"]["committed"] is False and plan["monthly_price"] == 159.9
        assert (await switch(c, admin, arena, "START")).status_code == 200


def test_termination_estimate_boundaries():
    start = datetime(2027, 1, 31, tzinfo=timezone.utc)
    contract = SubscriptionContract(status="ACTIVE", monthly_price=Decimal("159.90"), commitment_months=12, commitment_start=start, commitment_end=ps.add_months(start, 12))
    at = lambda m, d=0: ps.termination_estimate(contract, at=ps.add_months(start, m) + timedelta(days=d))
    assert ps.add_months(start, 1).day == 28
    assert (at(0)["remaining_months"], at(0)["estimated_amount"]) == (11, 159.9)  # limite
    assert at(2)["remaining_months"] == 9 and at(2)["estimated_amount"] == 143.91  # 10% de 9 mensalidades
    assert at(11)["estimated_amount"] == 0 and at(12)["estimated_amount"] == 0
    assert ps.termination_estimate(contract, "PLATFORM_FAULT", start)["estimated_amount"] == 0
    assert at(0)["charge_enabled"] is False


async def test_contract_form_clears_special_terms_and_plan_filter_works(admin):
    arena = await subscribed("PREMIUM")
    async with client() as c:
        await hire(c, admin, arena, "PREMIUM")
        sub_id = (await my_plan(c, arena))["id"]
        url = f"{API}/admin/subscriptions/{sub_id}/contract"
        assert (await c.patch(url, headers=admin, json={"is_custom_contract": True, "custom_monthly_price": 250})).json()["mrr_amount"] == 250
        assert (await c.patch(url, headers=admin, json={"is_custom_contract": True, "custom_max_courts": 8})).status_code == 409  # pior que o contratado
        await c.patch(url, headers=admin, json={"is_custom_contract": False})
        plan = await my_plan(c, arena)
        assert (plan["monthly_price"], plan["max_courts"], plan["unlimited_courts"]) == (299.9, 999, True)
        rows = (await c.get(f"{API}/admin/subscriptions?plan_tier=PREMIUM", headers=admin)).json()
        assert rows and {r["plan_tier"] for r in rows} == {"PREMIUM"}
        plans = (await c.get(f"{API}/admin/plans", headers=admin)).json()
        assert all(isinstance(p[k], (int, float)) for p in plans for k in ("monthly_price", "commission_percentage", "setup_fee"))


@postgres_only
async def test_migration_006_preserves_subscriptions_repeats_and_rolls_back():
    up = (MIGRATIONS / "006_commercial_plans.sql").read_text(encoding="utf-8")
    up7 = (MIGRATIONS / "007_subscription_billing.sql").read_text(encoding="utf-8")
    down7 = (MIGRATIONS / "007_rollback_subscription_billing.sql").read_text(encoding="utf-8")
    down = (MIGRATIONS / "006_rollback_commercial_plans.sql").read_text(encoding="utf-8")
    schema = f"m6_{uuid.uuid4().hex[:8]}"
    async with engine.connect() as conn:
        raw = (await conn.get_raw_connection()).driver_connection
        try:
            # esquema anterior à 006, em separado, com clientes sintéticos nos planos antigos
            await raw.execute(f"""CREATE SCHEMA {schema}; SET search_path = {schema};
              CREATE TABLE organizations (id varchar(36) PRIMARY KEY);
              CREATE TABLE arena_requests (id varchar(36) PRIMARY KEY);
              CREATE TABLE plans (id varchar(36) PRIMARY KEY, tier varchar(50) UNIQUE NOT NULL, name varchar(100) NOT NULL, description varchar(255),
                commercial_modality varchar(30), monthly_price numeric(10,2), max_courts int, commission_percentage numeric(5,2), setup_fee numeric(10,2),
                trial_days int, promo_months int, features text, is_active boolean);
              CREATE TABLE subscriptions (id varchar(36) PRIMARY KEY, organization_id varchar(36) REFERENCES organizations(id), plan_id varchar(36) REFERENCES plans(id),
                mrr_amount numeric(10,2), is_custom_contract boolean, custom_monthly_price numeric(10,2));
              INSERT INTO organizations SELECT g::text FROM generate_series(1, 4) g;
              INSERT INTO plans VALUES ('p1','STARTER','Starter',NULL,'FIXED',99,2,7,0,14,0,NULL,true), ('p2','PRO','Plano Pro','x','FIXED',179.9,5,0,0,14,0,'f',true),
                ('p3','FUNDADOR','Plano Fundador','x','FIXED',129.9,4,0,0,30,6,'f',true), ('p4','ENTERPRISE','Enterprise',NULL,'FIXED',699,50,2.5,0,14,0,NULL,true);
              INSERT INTO subscriptions VALUES ('s1','1','p1',99,false,NULL), ('s2','2','p2',179.9,false,NULL), ('s3','3','p3',129.9,false,NULL), ('s4','4','p4',500,true,500);""")
            local = lambda sql: sql.replace("public.plans_backup_006", f"{schema}.plans_backup_006")
            snap = lambda t, cols="*": raw.fetch(f"SELECT {cols} FROM {t} ORDER BY id")
            base = "id, organization_id, plan_id, mrr_amount, is_custom_contract, custom_monthly_price"
            plans0, subs0 = await snap("plans"), await snap("subscriptions")
            await raw.execute(local(up))
            assert await snap("subscriptions", base) == subs0
            frozen = {r["id"]: (r["contracted_monthly_price"], r["contracted_commission_percentage"], r["contracted_max_courts"]) for r in await snap("subscriptions")}
            assert frozen == {"s1": (99, 7, 2), "s2": (Decimal("179.90"), 0, 5), "s3": (Decimal("129.90"), 0, 4), "s4": (699, Decimal("2.50"), 50)}
            before7 = await snap("subscriptions")
            await raw.execute(up7)
            await raw.execute(up7)
            assert await snap("subscriptions", ", ".join(before7[0].keys())) == before7
            # migration e catálogo do código não podem divergir
            active = {r["tier"]: dict(r) for r in await raw.fetch("SELECT * FROM plans WHERE is_active")}
            assert set(active) == {p["tier"] for p in ps.CATALOG}
            for plan in ps.CATALOG:
                assert {k: active[plan["tier"]][k] for k in plan} == plan
            await raw.execute("INSERT INTO subscription_contracts (id, organization_id, subscription_id, status, plan_tier, plan_name, monthly_price, commission_percentage, max_courts, created_at, accepted_at) VALUES ('a','2','s2','ACTIVE','PRO','Pro',1,0,5,now(),now())")
            with pytest.raises(Exception, match="aceites registrados"):
                await raw.execute(down7)
            await raw.execute("DELETE FROM subscription_contracts")
            await raw.execute(down7)
            await raw.execute(down7)
            assert await snap("subscriptions") == before7
            # repetir não desfaz ajuste posterior do SuperAdmin nem recongela contrato
            await raw.execute("UPDATE plans SET monthly_price = 210 WHERE tier = 'PRO'")
            again = await snap("subscriptions")
            await raw.execute(local(up))
            assert await raw.fetchval("SELECT monthly_price FROM plans WHERE tier = 'PRO'") == 210 and await snap("subscriptions") == again
            # contrato registrado impede o rollback
            await raw.execute("INSERT INTO subscription_contracts (id, organization_id, subscription_id, status, plan_tier, plan_name, monthly_price, commission_percentage, max_courts, created_at) VALUES ('c','2','s2','ACTIVE','PRO','Pro',1,0,5,now())")
            with pytest.raises(Exception, match="contratos registrados"):
                await raw.execute(local(down))
            await raw.execute("DELETE FROM subscription_contracts")
            await raw.execute(local(down))
            await raw.execute(local(down))  # repetir é inofensivo
            assert await snap("plans") == plans0 and await snap("subscriptions") == subs0
            await raw.execute(local(up))
            assert await snap("subscriptions") == again
        finally:
            await raw.execute(f"RESET search_path; DROP SCHEMA IF EXISTS {schema} CASCADE")
