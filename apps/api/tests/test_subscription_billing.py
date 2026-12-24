"""Mensalidades: vencimento, avisos, tolerância, conciliação antes do bloqueio, desbloqueio, contratos antigos e isolamento."""
import asyncio
import io
import re
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import func, select, update

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.booking import Booking
from app.models.organization import OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.subscription import Plan, Subscription, SubscriptionContract, SubscriptionInvoice, SubscriptionNotice
from app.services import billing_service as bs, plan_service as ps
from app.services.mercadopago_service import MercadoPagoService
from tests.test_commercial_plans import COURT, admin, founder_window_open, hire, legacy, my_plan, scalar, subscribed, switch  # noqa: F401
from tests.test_v6_security_and_integrity import API, auth, body, client, make_arena, make_user, postgres_only, slot

NOW = datetime.now(timezone.utc).replace(hour=15)  # 12h em Brasília
TODAY = ps.today_local(NOW)
day = lambda n: timedelta(days=n)


class Gateway:
    """Mercado Pago simulado: só responde o que o teste registrou."""
    def __init__(self):
        self.payments, self.preapprovals, self.charges, self.down, self.calls = {}, {}, {}, False, []

    async def __call__(self, method, path, *, params=None, json=None, key=None):
        self.calls.append((method, path))
        if self.down:
            raise bs.GatewayUnavailable("fora do ar")
        if path == "/v1/payments/search":
            return {"results": [p for p in self.payments.values() if p["external_reference"] == params["external_reference"]]}
        if path == "/preapproval":
            pid = f"pre{len(self.preapprovals)}"
            self.preapprovals[pid] = {"id": pid, "init_point": "https://www.mercadopago.com.br/subscriptions/checkout?preapproval_id=" + pid, **json}
            return self.preapprovals[pid]
        kind, rid = path.strip("/").rsplit("/", 1)
        if kind == "preapproval":
            if method == "PUT":
                self.preapprovals[rid].update(json)
            return self.preapprovals.get(rid, {})
        return {"v1/payments": self.payments, "authorized_payments": self.charges}[kind].get(rid, {})

    def pay(self, ref, amount, pid=None, status="approved", **kw):
        pid = pid or str(uuid.uuid4().int)[:12]
        self.payments[pid] = {"id": int(pid), "external_reference": ref, "transaction_amount": float(amount), "currency_id": "BRL",
                              "live_mode": False, "status": status, "date_approved": NOW.isoformat(), **kw}
        return pid


@pytest.fixture(autouse=True)
def env(monkeypatch):
    gw, mails = Gateway(), []
    monkeypatch.setattr(settings, "SUBSCRIPTION_BILLING", "sandbox")
    monkeypatch.setattr(settings, "BILLING_MP_ACCESS_TOKEN", "TEST-billing")
    monkeypatch.setattr(settings, "MERCADOPAGO_WEBHOOK_SECRET", "")
    monkeypatch.setattr(bs, "gateway", gw)
    monkeypatch.setattr(bs, "smtp_configured", lambda: True)

    async def send(to, subject, html):
        mails.append((to, subject, html))
        return not gw_mail["down"]

    async def pix(**kw):
        n = str(uuid.uuid4().int)[:12]
        gw.payments[n] = {"id": int(n), "external_reference": kw["booking_id"], "transaction_amount": float(kw["amount"]), "currency_id": "BRL", "live_mode": False, "status": "pending"}
        return {"mp_payment_id": n, "pix_code": "000201", "pix_qr_code": "data:image/png;base64,x", "live_mode": False}

    async def cancel(pid, token=None):
        gw.calls.append(("CANCEL", pid))
        return True
    gw_mail = {"down": False}
    monkeypatch.setattr(bs, "send_html_email", send)
    monkeypatch.setattr(MercadoPagoService, "create_pix_payment", pix)
    monkeypatch.setattr(MercadoPagoService, "cancel_payment_on_gateway", cancel)
    gw.mails, gw.mail_state = mails, gw_mail
    return gw


async def customer(c, admin, tier="PRO", due_in=3, **kw):
    """Arena com contrato aceito e vencimento próximo."""
    arena = await subscribed("START" if tier != "START" else "PRO")
    await hire(c, admin, arena, tier, **kw)
    async with AsyncSessionLocal() as db:
        await db.execute(update(Subscription).where(Subscription.organization_id == arena.org_id).values(due_day=(TODAY + day(due_in)).day, trial_end_date=None))
        await db.execute(update(SubscriptionContract).where(SubscriptionContract.organization_id == arena.org_id, SubscriptionContract.status == "ACTIVE").values(accepted_at=NOW - day(20)))
        await db.commit()
    return arena


async def run(arena, now=NOW):
    await bs.process_subscription(arena.org_id, now)


async def invoices(arena):
    async with AsyncSessionLocal() as db:
        return list((await db.execute(select(SubscriptionInvoice).where(SubscriptionInvoice.organization_id == arena.org_id).order_by(SubscriptionInvoice.created_at))).scalars())


async def set_due(arena, days_ago):
    """Desloca o vencimento da fatura em vez do relógio."""
    async with AsyncSessionLocal() as db:
        await db.execute(update(SubscriptionInvoice).where(SubscriptionInvoice.organization_id == arena.org_id, SubscriptionInvoice.status == "OPEN")
                         .values(due_date=TODAY - day(days_ago), period_start=TODAY - day(days_ago), period_end=TODAY - day(days_ago) + day(30)))
        await db.commit()


async def warned(arena, days_ago=2, status="SENT"):
    inv = (await invoices(arena))[-1]
    async with AsyncSessionLocal() as db:
        db.add(SubscriptionNotice(subject_id=inv.id, kind="FINAL", recipient=arena.owner.email, status=status, sent_at=NOW - day(days_ago) if status == "SENT" else None))
        await db.commit()
    return inv


async def suspended(c, admin):
    arena = await customer(c, admin)
    await run(arena)
    await set_due(arena, 8)
    inv = await warned(arena)
    await run(arena)
    assert (await sub_of(arena)).suspended_at
    return arena, inv


async def sub_of(arena):
    return await scalar(select(Subscription).where(Subscription.organization_id == arena.org_id))


async def webhook(c, topic, rid):
    return await c.post(f"{API}/payments/webhook", json={"type": topic, "data": {"id": rid}})


url = lambda arena, path: f"{API}/manager/venues/current/{path}?venue_id={arena.venue.id}"


def test_due_dates_handle_short_months():
    assert bs.due_on_or_after(date(2027, 1, 31), 31) == date(2027, 1, 31)
    assert bs.next_month(date(2027, 1, 31), 31) == date(2027, 2, 28) and bs.next_month(date(2027, 2, 28), 31) == date(2027, 3, 31)
    assert bs.due_on_or_after(date(2027, 12, 11), 10) == date(2028, 1, 10)


@pytest.mark.parametrize("mode,token,env_name,expected", [
    ("off", "APP_USR-1", "production", "off"), ("live", "", "production", "off"), ("live", "TEST-1", "production", "off"),
    ("live", "APP_USR-1", "production", "live"), ("sandbox", "TEST-1", "production", "off"), ("sandbox", "APP_USR-1", "testing", "off"), ("sandbox", "TEST-1", "testing", "sandbox")])
def test_billing_mode_fails_closed(monkeypatch, mode, token, env_name, expected):
    monkeypatch.setattr(settings, "SUBSCRIPTION_BILLING", mode)
    monkeypatch.setattr(settings, "BILLING_MP_ACCESS_TOKEN", token)
    monkeypatch.setattr(settings, "ENVIRONMENT", env_name)
    assert ps.billing_mode() == expected


async def test_only_accepted_contracts_are_billed_and_only_once(admin, env):
    old, silent = await legacy(), await subscribed("PRO")
    async with client() as c:
        paying, flex = await customer(c, admin), await customer(c, admin, "FLEX")
    for _ in range(3):
        result = await bs.run_billing(NOW)
        assert result["errors"] == 0
    assert [len(await invoices(a)) for a in (old, silent, flex, paying)] == [0, 0, 0, 1]
    inv = (await invoices(paying))[0]
    assert (inv.amount, inv.due_date, inv.status) == (Decimal("199.90"), TODAY + day(3), "OPEN")
    sent = [m for m in env.mails if m[0] == paying.owner.email and "vence em" in m[1]]
    assert len(sent) == 1 and "R$ 199,90" in sent[0][2] and f"fatura={inv.id}" in sent[0][2]
    assert await scalar(select(func.count(Payment.id)).where(Payment.venue_id == paying.venue.id)) == 0  # não se mistura com recebimentos da arena


async def test_no_retroactive_charge_and_trial_respected(admin):
    async with client() as c:
        idle, trial, fresh = await customer(c, admin), await customer(c, admin), await customer(c, admin)
    async with AsyncSessionLocal() as db:
        await db.execute(update(SubscriptionContract).where(SubscriptionContract.organization_id == idle.org_id).values(accepted_at=NOW - day(200)))
        await db.execute(update(Subscription).where(Subscription.organization_id == trial.org_id).values(trial_end_date=NOW + day(14)))
        await db.execute(update(SubscriptionContract).where(SubscriptionContract.organization_id == fresh.org_id).values(accepted_at=NOW))
        await db.commit()
    for a in (idle, trial, fresh):
        await run(a)
    assert [len(await invoices(a)) for a in (idle, trial, fresh)] == [1, 0, 0]


async def test_founder_commitment_starts_on_first_paid_month(admin, env):
    async with client() as c:
        arena = await customer(c, admin, "FUNDADOR")
        await run(arena)
        inv = (await invoices(arena))[0]
        assert (await my_plan(c, arena))["contract"]["commitment_start"] is None
        assert (await webhook(c, "payment", env.pay(f"INV-{inv.id}", "159.90"))).json()["status"] == "paid"
        contract = (await my_plan(c, arena))["contract"]
    start = datetime.fromisoformat(contract["commitment_start"])
    assert contract["committed"] and ps.today_local(start) == inv.period_start
    assert ps.today_local(datetime.fromisoformat(contract["commitment_end"])) == ps.today_local(ps.add_months(start, 12))


def test_notice_calendar():
    inv = SubscriptionInvoice(due_date=TODAY)
    kinds = [bs.notice_kind(inv, TODAY + day(n), False) for n in range(-1, 9)]
    assert kinds == ["ISSUED", "DUE", None, None, "GRACE", "GRACE", "GRACE", "FINAL", "FINAL", "FINAL"]
    assert bs.notice_kind(inv, TODAY + day(8), True) == "SUSPENDED"
    assert bs.block_date(inv, TODAY + day(6)) == TODAY + day(8)


@pytest.mark.parametrize("late,blocked", [(7, False), (8, True)])
async def test_block_only_after_seven_full_days(admin, late, blocked):
    async with client() as c:
        arena = await customer(c, admin)
        await run(arena)
        await set_due(arena, late)
        await warned(arena)
        await run(arena)
    sub = await sub_of(arena)
    assert (sub.suspended_at is not None, sub.status) == (blocked, "PAST_DUE")


@pytest.mark.parametrize("case", ["sem_aviso", "aviso_falhou", "aviso_hoje", "gateway_fora", "madrugada"])
async def test_never_blocks_without_warning_or_reconciliation(admin, env, case):
    async with client() as c:
        arena = await customer(c, admin)
        await run(arena)
        inv = (await invoices(arena))[0]
        await c.post(url(arena, f"invoices/{inv.id}/pix"), headers=auth(arena.owner))
    await set_due(arena, 9)
    if case != "sem_aviso":
        await warned(arena, 0 if case == "aviso_hoje" else 2, "FAILED" if case == "aviso_falhou" else "SENT")
    env.mail_state["down"], env.down = case == "aviso_falhou", case == "gateway_fora"
    await run(arena, NOW.replace(hour=5) if case == "madrugada" else NOW)
    assert (await sub_of(arena)).suspended_at is None


async def test_unnotified_payment_is_found_before_blocking(admin, env):
    async with client() as c:
        arena = await customer(c, admin)
        await run(arena)
        inv = (await invoices(arena))[0]
        await c.post(url(arena, f"invoices/{inv.id}/pix"), headers=auth(arena.owner))
    await set_due(arena, 9)
    await warned(arena)
    env.pay(f"INV-{inv.id}", "199.90")  # pago, mas o webhook nunca chegou
    await run(arena)
    sub = await sub_of(arena)
    assert sub.suspended_at is None and sub.status == "ACTIVE" and (await invoices(arena))[0].status == "PAID"


async def test_suspension_blocks_new_and_keeps_existing(admin, env):
    async with client() as c:
        arena = await customer(c, admin)
        player, (start, end) = await make_user(), slot(arena.venue)
        booked = (await c.post(f"{API}/bookings", headers=auth(arena.owner), json=body(arena.court, start, end, booking_type="BALCAO_SINGLE"))).json()
        await run(arena)
        await set_due(arena, 8)
        inv = await warned(arena)
        await run(arena)
        s2, e2 = slot(arena.venue, days=4)
        h = auth(arena.owner)
        assert (await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, s2, e2))).status_code == 409
        assert (await c.post(f"{API}/bookings", headers=h, json=body(arena.court, s2, e2, booking_type="BALCAO_SINGLE"))).status_code == 402
        assert (await c.post(f"{API}/manager/recurring-bookings", headers=h, json={"court_id": arena.court.id, "start_time": s2.isoformat(), "end_time": e2.isoformat(), "weeks": 2, "customer_name": "Ana"})).status_code == 402
        assert (await c.post(url(arena, "courts"), headers=h, json=COURT)).status_code == 402
        schedule = (await c.get(f"{API}/venues/{arena.venue.slug}/schedule?target_date={s2.date()}")).json()
        assert not any(s["is_available"] for court in schedule["courts"] for s in court["slots"])
        # continua disponível: painel, reserva existente, faturas e exportação
        assert next(v for v in (await c.get(f"{API}/manager/venues", headers=h)).json() if v["id"] == arena.venue.id)["suspended"] is True
        assert (await c.get(f"{API}/manager/bookings?venue_id={arena.venue.id}", headers=h)).status_code == 200
        export = await c.get(url(arena, "export"), headers=h)
        assert export.status_code == 200 and booked["id"] in zipfile.ZipFile(io.BytesIO(export.content)).read("reservas.csv").decode("utf-8-sig")
        assert (await c.post(f"{API}/bookings/{booked['id']}/cancel", headers=h, json={})).status_code == 200
        # regulariza e volta sozinho
        assert (await c.post(url(arena, f"invoices/{inv.id}/pix"), headers=h)).json()["pix_code"] == "000201"
        env.pay(f"INV-{inv.id}", "199.90")
        assert (await c.post(url(arena, f"invoices/{inv.id}/refresh"), headers=h)).json()["status"] == "PAID"
        assert (await c.post(f"{API}/bookings", headers=auth(player), json=body(arena.court, s2, e2))).status_code == 201
    assert (await sub_of(arena)).status == "ACTIVE"
    await run(arena)
    assert any("Pagamento confirmado" in m[1] for m in env.mails if m[0] == arena.owner.email)


async def test_turning_billing_off_releases_everyone(admin, monkeypatch):
    async with client() as c:
        arena, _ = await suspended(c, admin)
        monkeypatch.setattr(settings, "SUBSCRIPTION_BILLING", "off")
        start, end = slot(arena.venue)
        assert (await c.post(f"{API}/bookings", headers=auth(await make_user()), json=body(arena.court, start, end))).status_code == 201
        assert (await bs.run_billing(NOW))["mode"] == "off"


@pytest.mark.parametrize("change", [{"transaction_amount": 1}, {"currency_id": "USD"}, {"live_mode": True}, {"status": "pending"}])
async def test_divergent_payment_does_not_settle_or_release(admin, env, change):
    async with client() as c:
        arena, inv = await suspended(c, admin)
        pid = env.pay(f"INV-{inv.id}", "199.90")
        env.payments[pid].update(change)
        for _ in range(2):
            assert (await webhook(c, "payment", pid)).json()["status"] in ("mismatch", "pending")
    assert (await sub_of(arena)).suspended_at and (await invoices(arena))[0].status == "OPEN"
    logs = await scalar(select(func.count(PaymentEventLog.id)).where(PaymentEventLog.event_type == "INVOICE_PAYMENT_MISMATCH", PaymentEventLog.provider_event_id == pid))
    assert logs == (0 if "status" in change else 1)


async def test_webhook_body_is_never_trusted_and_repeats_are_harmless(admin, env):
    async with client() as c:
        arena = await customer(c, admin)
        await run(arena)
        inv = (await invoices(arena))[0]
        fake = await c.post(f"{API}/payments/webhook", json={"type": "payment", "data": {"id": "999"}, "status": "approved", "external_reference": f"INV-{inv.id}"})
        assert fake.json()["status"] == "not_found" and (await invoices(arena))[0].status == "OPEN"
        pid = env.pay(f"INV-{inv.id}", "199.90")
        assert [(await webhook(c, "payment", pid)).json()["status"] for _ in range(3)] == ["paid", "already_paid", "already_paid"]
        extra = env.pay(f"INV-{inv.id}", "199.90")  # segundo pagamento da mesma fatura
        assert (await webhook(c, "payment", extra)).json()["status"] == "to_reconcile"
        env.payments[pid]["status"] = "refunded"
        await webhook(c, "payment", pid)
    assert (await invoices(arena))[0].status == "REFUNDED"
    assert await scalar(select(func.count(PaymentEventLog.id)).where(PaymentEventLog.event_type == "INVOICE_PAID", PaymentEventLog.provider_event_id == pid)) == 1


async def test_pix_is_reused_and_protected(admin, env):
    async with client() as c:
        arena, other, staff = await customer(c, admin), await customer(c, admin), await make_user("EMPLOYEE")
        async with AsyncSessionLocal() as db:
            db.add(OrganizationMember(organization_id=arena.org_id, user_id=staff.id, role="EMPLOYEE"))
            await db.commit()
        await run(arena)
        inv = (await invoices(arena))[0]
        path = f"invoices/{inv.id}/pix"
        assert (await c.post(url(arena, path))).status_code == 401
        assert (await c.post(url(other, path), headers=auth(other.owner))).status_code == 404
        assert (await c.post(url(arena, path), headers=auth(staff))).status_code == 403
        assert (await c.post(url(arena, path), headers=admin)).status_code == 403
        for _ in range(3):
            assert (await c.post(url(arena, path), headers=auth(arena.owner))).status_code == 200
    assert (await invoices(arena))[0].attempts == 1


async def test_recurring_flow(admin, env, monkeypatch):
    async with client() as c:
        arena = await customer(c, admin)
        h = auth(arena.owner)
        assert (await c.post(url(arena, "recurring"), headers=h)).status_code == 409  # desligada por padrão
        monkeypatch.setattr(settings, "SUBSCRIPTION_RECURRING_ENABLED", True)
        await run(arena)
        inv = (await invoices(arena))[0]
        assert "preapproval_id=" in (await c.post(url(arena, "recurring"), headers=h)).json()["url"]
        sub = await sub_of(arena)
        pre = env.preapprovals[sub.mp_preapproval_id]
        assert pre["status"] == "pending" and pre["auto_recurring"]["transaction_amount"] == 199.9 and pre["external_reference"] == f"SUB-{sub.id}"
        assert re.fullmatch(r"\d{4}-\d\d-\d\dT12:00:00\.000-03:00", pre["auto_recurring"]["start_date"])
        pre["status"] = "authorized"
        await webhook(c, "subscription_preapproval", pre["id"])
        assert (await c.post(url(arena, f"invoices/{inv.id}/pix"), headers=h)).status_code == 409  # evita cobrança dupla
        pid = env.pay(f"SUB-{sub.id}", "199.90")
        env.charges["77"] = {"id": 77, "payment": {"id": int(pid)}}
        assert (await webhook(c, "subscription_authorized_payment", "77")).json()["status"] == "paid"
        assert (await webhook(c, "payment", pid)).json()["status"] == "already_paid"
        assert (await invoices(arena))[0].payment_method == "RECURRING"
        # trocar de plano sem cancelar no Mercado Pago deixaria o valor antigo sendo cobrado
        await switch(c, admin, arena, "PREMIUM")
        offer = (await my_plan(c, arena))["offer"]
        answer = lambda: c.post(url(arena, f"subscription/offers/{offer['id']}"), headers=h, json={"accept": True, "terms_version": offer["terms_version"]})
        env.down = True
        assert (await answer()).status_code == 502 and (await my_plan(c, arena))["tier"] == "PRO"
        assert (await webhook(c, "subscription_preapproval", pre["id"])).status_code == 503  # pede reenvio
        env.down = False
        assert (await answer()).status_code == 200
    assert pre["status"] == "cancelled" and (await sub_of(arena)).mp_preapproval_id is None


async def test_plan_change_reissues_only_undue_invoice(admin, env):
    async with client() as c:
        early, late = await customer(c, admin), await customer(c, admin)
        for a in (early, late):
            await run(a)
        await set_due(late, 2)
        for a in (early, late):
            await hire(c, admin, a, "PREMIUM")
            await run(a)
    assert [(i.status, i.amount) for i in await invoices(early)] == [("CANCELLED", Decimal("199.90")), ("OPEN", Decimal("299.90"))]
    assert [(i.status, i.amount) for i in await invoices(late)] == [("OPEN", Decimal("199.90"))]  # vencida segue devida


async def test_superadmin_settles_or_waives_with_audit(admin):
    async with client() as c:
        a, inv = await suspended(c, admin)
        close = lambda who, i, **kw: c.post(f"{API}/admin/invoices/{i.id}/close", headers=who, json=kw)
        assert (await close(auth(a.owner), inv, action="settle", note="TED 123")).status_code == 403
        assert (await close(admin, inv, action="settle", note="x")).status_code == 422
        assert (await close(admin, inv, action="settle", note="TED 123 de hoje")).status_code == 200
        assert (await sub_of(a)).suspended_at is None
        assert (await close(admin, inv, action="waive", note="outra vez")).status_code == 409
        b = await customer(c, admin)
        await run(b)
        assert (await close(admin, (await invoices(b))[0], action="waive", note="cortesia")).status_code == 200
        await run(b)
        assert [i.status for i in await invoices(b)] == ["WAIVED"]  # não é refaturada
        assert (await c.get(f"{API}/admin/invoices?status=WAIVED", headers=admin)).json()["mode"] == "sandbox"
        assert (await c.get(f"{API}/admin/invoices", headers=auth(b.owner))).status_code == 403


async def test_end_of_commitment_offers_pro_once_and_changes_nothing(admin, env):
    async with client() as c:
        arena = await customer(c, admin, "FUNDADOR")
        async with AsyncSessionLocal() as db:
            await db.execute(update(SubscriptionContract).where(SubscriptionContract.organization_id == arena.org_id, SubscriptionContract.status == "ACTIVE")
                             .values(commitment_start=NOW - day(370), commitment_end=NOW - day(4)))
            await db.commit()
        await run(arena)
        plan = await my_plan(c, arena)
        assert (plan["tier"], plan["monthly_price"], plan["offer"]["plan_tier"], plan["offer"]["monthly_price"]) == ("FUNDADOR", 159.9, "PRO", 199.9)
        await c.post(url(arena, f"subscription/offers/{plan['offer']['id']}"), headers=auth(arena.owner), json={"accept": False, "terms_version": plan["offer"]["terms_version"]})
        await run(arena)
        plan = await my_plan(c, arena)
    assert plan["offer"] is None and plan["monthly_price"] == 159.9 and (await invoices(arena))[0].amount == Decimal("159.90")
    assert len([m for m in env.mails if m[0] == arena.owner.email and "fidelidade terminou" in m[1]]) == 1


async def test_cancelled_subscription_stops_invoices(admin):
    async with client() as c:
        arena = await customer(c, admin)
        await run(arena)
        sub_id = (await my_plan(c, arena))["id"]
        assert (await c.patch(f"{API}/admin/subscriptions/{sub_id}/contract", headers=admin, json={"is_custom_contract": False, "status": "CANCELLED"})).status_code == 200
        await run(arena)
    assert [i.status for i in await invoices(arena)] == ["CANCELLED"]


async def test_commission_statement_separates_online_from_counter(admin):
    arena = await subscribed("FLEX")
    async with AsyncSessionLocal() as db:
        for n, mp in ((2, "1" + uuid.uuid4().hex[:8]), (3, None)):
            s, e = slot(arena.venue, days=n)
            b = Booking(court_id=arena.court.id, user_id=arena.owner.id, start_time=s, end_time=e, total_amount=Decimal(100 * n), status="CONFIRMED", payment_status="PAID", booking_type="ONLINE_SINGLE" if mp else "BALCAO_SINGLE", payment_method="PIX")
            db.add(b)
            await db.flush()
            db.add(Payment(booking_id=b.id, venue_id=arena.venue.id, amount=b.total_amount, platform_fee=Decimal(6 * n), net_venue_amount=Decimal(94 * n), payment_method="PIX", status="PAID", paid_at=datetime.now(timezone.utc), mp_payment_id=mp))
        await db.commit()
    async with client() as c:
        data = (await c.get(url(arena, "invoices"), headers=auth(arena.owner))).json()
    assert data["commission"] == {"online": 12, "counter": 18, "charged": False} and data["invoices"] == []


async def test_export_neutralizes_formulas(admin):
    arena = await subscribed("PRO")
    start, end = slot(arena.venue)
    async with client() as c:
        r = await c.post(f"{API}/bookings", headers=auth(arena.owner), json=body(arena.court, start, end, booking_type="BALCAO_SINGLE", customer_name="=HYPERLINK(1)", notes="=1+1"))
        assert r.status_code == 201, r.text
        z = await c.get(url(arena, "export"), headers=auth(arena.owner))
        assert (await c.get(url(arena, "export"), headers=auth((await make_arena()).owner))).status_code == 403
    assert ";=" not in zipfile.ZipFile(io.BytesIO(z.content)).read("reservas.csv").decode("utf-8-sig")


@postgres_only
async def test_concurrent_runs_and_webhooks(admin, env):
    async with client() as c:
        arena = await customer(c, admin)
        await asyncio.gather(*[run(arena) for _ in range(5)])
        rows = await invoices(arena)
        assert len(rows) == 1 and len([m for m in env.mails if m[0] == arena.owner.email and "vence em" in m[1]]) == 1
        pid = env.pay(f"INV-{rows[0].id}", "199.90")
        res = await asyncio.gather(*[webhook(c, "payment", pid) for _ in range(5)])
    assert sorted(r.json()["status"] for r in res) == ["already_paid"] * 4 + ["paid"]
