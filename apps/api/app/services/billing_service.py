"""
Mensalidades ArenaGo: fatura, avisos, conciliação, bloqueio e desbloqueio.

Só fatura quem aceitou o contrato online (contract.accepted_at). Assinaturas antigas nunca entram aqui sozinhas.
Os recebimentos das arenas (payments) e a comissão Flex ficam fora: nada deste módulo os cobra ou altera.
"""
import logging
from calendar import monthrange
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from html import escape
from typing import Optional

import httpx
from fastapi import HTTPException
from sqlalchemy import case, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal, engine
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.subscription import Plan, Subscription, SubscriptionContract, SubscriptionInvoice, SubscriptionNotice
from app.models.user import User
from app.models.venue import Venue
from app.services.email_service import send_html_email, smtp_configured
from app.services.mercadopago_service import MercadoPagoService, format_mercadopago_expiration
from app.services.plan_service import (
    GRACE_DAYS, TZ, _brl, _offer, _utc, add_months, billing_mode, effective_terms, get_contract, get_subscription, is_suspended, on_sale,
    today_local,
)

logger = logging.getLogger("arenago.billing")
ISSUE_DAYS = 5  # antecedência da fatura
LAST_WARNING_DAY = GRACE_DAYS - 1  # aviso final, na véspera do último dia de tolerância
OPEN_HOUR = 8  # sem avisos nem bloqueios de madrugada


class GatewayUnavailable(Exception):
    """Sem resposta confiável do Mercado Pago: ninguém é bloqueado com base nisso."""


# ---------------------------------------------------------------- Mercado Pago

async def gateway(method: str, path: str, *, params=None, json=None, key: Optional[str] = None) -> dict:
    headers = {"Authorization": f"Bearer {settings.BILLING_MP_ACCESS_TOKEN}"}
    if key:
        headers["X-Idempotency-Key"] = key
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.request(method, f"{MercadoPagoService.BASE_URL}{path}", params=params, json=json, headers=headers)
    except httpx.HTTPError as exc:
        raise GatewayUnavailable(type(exc).__name__) from exc
    if r.status_code == 404:
        return {}
    if r.status_code >= 300:
        logger.warning("Mercado Pago %s %s: HTTP %s", method, path.split("/")[1], r.status_code)
        raise GatewayUnavailable(f"HTTP {r.status_code}")
    return r.json()


def _log(db: AsyncSession, event: str, invoice: Optional[SubscriptionInvoice], detail: str, provider_id: Optional[str] = None) -> None:
    prefix = f"Fatura {number(invoice)}, " if invoice else ""
    db.add(PaymentEventLog(event_type=event, provider_event_id=provider_id, payload=prefix + detail, status="SUCCESS"))


async def _log_once(db: AsyncSession, event: str, invoice, detail: str, provider_id: str) -> None:
    if not await db.scalar(select(PaymentEventLog.id).where(PaymentEventLog.event_type == event, PaymentEventLog.provider_event_id == provider_id).limit(1)):
        _log(db, event, invoice, detail, provider_id)


def number(invoice: SubscriptionInvoice) -> str:
    return f"FAT-{invoice.id[:8].upper()}"


# ---------------------------------------------------------------- vencimentos

def _month_day(year: int, month: int, day: int) -> date:
    return date(year, month, min(day, monthrange(year, month)[1]))


def due_on_or_after(start: date, day: int) -> date:
    due = _month_day(start.year, start.month, day)
    return due if due >= start else next_month(start, day)


def next_month(d: date, day: int) -> date:
    return _month_day(d.year + d.month // 12, d.month % 12 + 1, day)


async def next_due(db: AsyncSession, sub: Subscription, contract: SubscriptionContract, today: date) -> date:
    """
    Próximo vencimento ainda não faturado. Nunca é retroativo: se a rotina ficou parada, meses passados não são cobrados.
    """
    count, covered = (await db.execute(select(
        func.count(SubscriptionInvoice.id),
        func.max(case((SubscriptionInvoice.status != "CANCELLED", SubscriptionInvoice.period_end))),
    ).where(SubscriptionInvoice.subscription_id == sub.id))).one()
    accepted = today_local(_utc(contract.accepted_at))
    start = max(today, accepted if count else accepted + timedelta(days=ISSUE_DAYS))
    if sub.trial_end_date:
        start = max(start, today_local(_utc(sub.trial_end_date)))
    if covered:
        start = max(start, covered)
    return due_on_or_after(start, sub.due_day or 10)


async def issue_invoice(db: AsyncSession, sub: Subscription, contract: SubscriptionContract, today: date) -> Optional[SubscriptionInvoice]:
    amount = effective_terms(sub).monthly_price
    if amount <= 0 or sub.suspended_at:
        return None
    due = await next_due(db, sub, contract, today)
    if due > today + timedelta(days=ISSUE_DAYS):
        return None
    invoice = SubscriptionInvoice(
        organization_id=sub.organization_id, subscription_id=sub.id, contract_id=contract.id, plan_name=sub.plan.name,
        period_start=due, period_end=next_month(due, sub.due_day or 10), due_date=due, amount=amount, status="OPEN")
    db.add(invoice)
    await db.flush()
    _log(db, "INVOICE_ISSUED", invoice, f"{_brl(amount)}, vencimento {due:%d/%m/%Y}")
    return invoice


async def _open_invoices(db: AsyncSession, sub_id: str) -> list[SubscriptionInvoice]:
    return list((await db.execute(select(SubscriptionInvoice).where(
        SubscriptionInvoice.subscription_id == sub_id, SubscriptionInvoice.status == "OPEN")
        .order_by(SubscriptionInvoice.due_date))).scalars())


async def refresh_status(db: AsyncSession, sub: Subscription, today: Optional[date] = None) -> None:
    """Em dia, em atraso ou desbloqueada, a partir das faturas em aberto. O bloqueio em si só acontece em _suspend."""
    today = today or today_local()
    if sub.status == "CANCELLED":
        return
    await db.flush()
    dues = [i.due_date for i in await _open_invoices(db, sub.id)]
    if sub.suspended_at and not any(today > d + timedelta(days=GRACE_DAYS) for d in dues):
        sub.suspended_at = None
        _log(db, "SUBSCRIPTION_RELEASED", None, f"Assinatura {sub.id} desbloqueada após regularização")
    if any(today > d for d in dues):
        sub.status = "PAST_DUE"
    elif sub.status == "PAST_DUE":
        sub.status = "ACTIVE"


async def cancel_future_invoices(db: AsyncSession, sub: Subscription, reason: str) -> None:
    """Contrato ou preço mudou: a fatura que ainda não venceu é refeita. As vencidas continuam devidas."""
    today = today_local()
    for invoice in await _open_invoices(db, sub.id):
        if invoice.due_date > today:
            if invoice.mp_payment_id and billing_mode() != "off":
                await MercadoPagoService.cancel_payment_on_gateway(invoice.mp_payment_id, settings.BILLING_MP_ACCESS_TOKEN)
            invoice.status, invoice.note = "CANCELLED", reason
            _log(db, "INVOICE_CANCELLED", invoice, reason)
    await refresh_status(db, sub)


# ---------------------------------------------------------------- pagamento

async def _mark_paid(db: AsyncSession, sub: Subscription, invoice: SubscriptionInvoice, method: str, when: datetime, provider_id: Optional[str], detail: str) -> None:
    invoice.status, invoice.paid_at, invoice.payment_method = "PAID", when, method
    if provider_id:
        invoice.mp_payment_id = provider_id
    contract = await db.get(SubscriptionContract, invoice.contract_id)
    if contract.commitment_months and not contract.commitment_start and contract.status == "ACTIVE":
        start = datetime.combine(invoice.period_start, time(0), tzinfo=TZ)
        contract.commitment_start = start.astimezone(timezone.utc)
        contract.commitment_end = add_months(start, contract.commitment_months).astimezone(timezone.utc)
    sub.current_period_start = datetime.combine(invoice.period_start, time(0), tzinfo=TZ).astimezone(timezone.utc)
    sub.current_period_end = datetime.combine(invoice.period_end, time(0), tzinfo=TZ).astimezone(timezone.utc)
    _log(db, "INVOICE_PAID", invoice, detail, provider_id)
    await refresh_status(db, sub)


async def settle_from_gateway(db: AsyncSession, info: dict) -> Optional[str]:
    """
    Aplica um pagamento lido na API do Mercado Pago, nunca do corpo do webhook. Repetir não tem efeito.
    Valor, moeda, ambiente ou recebedor divergente não quita: fica registrado para conciliação manual.
    """
    ref, pid, status = str(info.get("external_reference") or ""), str(info.get("id") or ""), info.get("status")
    if not pid or not ref.startswith(("INV-", "SUB-")):
        return None
    if ref.startswith("INV-"):
        sub_id = await db.scalar(select(SubscriptionInvoice.subscription_id).where(SubscriptionInvoice.id == ref[4:]))
    else:
        sub_id = ref[4:]
    org_id = await db.scalar(select(Subscription.organization_id).where(Subscription.id == sub_id))
    if not org_id:
        return None
    # A trava da assinatura serializa webhook, consulta do gestor e rotina.
    sub = await get_subscription(db, org_id, lock=True)
    known = select(SubscriptionInvoice).execution_options(populate_existing=True)
    invoice = await db.scalar(known.where(SubscriptionInvoice.mp_payment_id == pid, SubscriptionInvoice.status.in_(("PAID", "REFUNDED"))))
    if status in ("refunded", "charged_back"):
        if invoice and invoice.status == "PAID":
            invoice.status, invoice.note = "REFUNDED", "Devolvida pelo Mercado Pago: conferir com a arena"
            _log(db, "INVOICE_REFUNDED", invoice, f"Mercado Pago informou {status}. Exige conferência manual", pid)
        return "refunded"
    if status not in ("approved", "accredited"):
        return "pending"
    if invoice:
        return "already_paid"
    if ref.startswith("INV-"):
        invoice = await db.scalar(known.where(SubscriptionInvoice.id == ref[4:]))
    else:
        invoice = await db.scalar(known.where(SubscriptionInvoice.subscription_id == sub.id, SubscriptionInvoice.status == "OPEN")
                                  .order_by(SubscriptionInvoice.due_date).limit(1))
    if not invoice or invoice.status != "OPEN":
        await _log_once(db, "INVOICE_PAYMENT_TO_RECONCILE", invoice, "pagamento recebido sem fatura em aberto: possível duplicidade, conferir devolução", pid)
        return "to_reconcile"
    owner = settings.BILLING_MP_ACCESS_TOKEN.rsplit("-", 1)[-1]
    problem = (
        "valor" if round(Decimal(str(info.get("transaction_amount") or 0)) * 100) != round(invoice.amount * 100)
        else "moeda" if info.get("currency_id") != "BRL"
        else "ambiente" if bool(info.get("live_mode")) != (billing_mode() == "live")
        else "recebedor" if owner.isdigit() and str(info.get("collector_id")) != owner else None)
    if problem:
        await _log_once(db, "INVOICE_PAYMENT_MISMATCH", invoice, f"{problem} do pagamento não confere: não foi quitada", pid)
        return "mismatch"
    try:
        when = _utc(datetime.fromisoformat(str(info.get("date_approved")).replace("Z", "+00:00")))
    except ValueError:
        when = datetime.now(timezone.utc)
    await _mark_paid(db, sub, invoice, "PIX" if ref.startswith("INV-") else "RECURRING", when, pid, "confirmada pelo Mercado Pago")
    return "paid"


async def reconcile(db: AsyncSession, invoice: SubscriptionInvoice, sub: Subscription) -> None:
    """Consulta o Mercado Pago. Se não houver resposta confiável, levanta GatewayUnavailable."""
    refs = [f"INV-{invoice.id}"] if invoice.attempts else []
    if sub.mp_preapproval_id:
        refs.append(f"SUB-{sub.id}")
    for ref in refs:
        found = await gateway("GET", "/v1/payments/search", params={"external_reference": ref, "sort": "date_created", "criteria": "desc"})
        for info in found.get("results", []):
            if str(info.get("external_reference")) == ref:
                await settle_from_gateway(db, info)


async def handle_webhook(db: AsyncSession, topic: str, resource_id: str) -> Optional[dict]:
    """None quando o aviso não é de mensalidade. Erro 503 faz o Mercado Pago reenviar."""
    if billing_mode() == "off" or not resource_id.isalnum():
        return None
    subscription_topic = topic.startswith("subscription_")
    try:
        if topic == "subscription_preapproval":
            await sync_recurring(db, await gateway("GET", f"/preapproval/{resource_id}"))
            await db.commit()
            return {"status": "recurring_synced"}
        if topic == "subscription_authorized_payment":
            charge = await gateway("GET", f"/authorized_payments/{resource_id}")
            resource_id = str((charge.get("payment") or {}).get("id") or "")
            if not resource_id:
                return {"status": "pending"}
        elif subscription_topic:
            return {"status": "ignored"}
        result = await settle_from_gateway(db, await gateway("GET", f"/v1/payments/{resource_id}"))
        await db.commit()
        return {"status": result} if result else None
    except GatewayUnavailable as exc:
        await db.rollback()
        if subscription_topic:
            raise HTTPException(503, "Consulta indisponível. Reenvie.") from exc
        return None  # a rotina concilia as faturas em aberto


async def lock_invoice(db: AsyncSession, organization_id: str, invoice_id: str) -> tuple[Subscription, SubscriptionInvoice]:
    sub = await get_subscription(db, organization_id, lock=True)
    invoice = await db.scalar(select(SubscriptionInvoice).where(
        SubscriptionInvoice.id == invoice_id, SubscriptionInvoice.organization_id == organization_id).execution_options(populate_existing=True))
    if not sub or not invoice:
        raise HTTPException(404, "Fatura não encontrada.")
    return sub, invoice


def _require_billing() -> None:
    if billing_mode() == "off":
        raise HTTPException(409, "O pagamento online da mensalidade ainda não está ativo. Fale com a ArenaGo.")


async def create_pix(db: AsyncSession, organization_id: str, invoice_id: str, user: User) -> SubscriptionInvoice:
    _require_billing()
    sub, invoice = await lock_invoice(db, organization_id, invoice_id)
    if invoice.status != "OPEN":
        raise HTTPException(409, "Esta fatura não está em aberto.")
    if sub.recurring_status == "AUTHORIZED":
        raise HTTPException(409, "A cobrança automática está ativa. Para pagar por Pix sem risco de cobrança dupla, cancele-a antes.")
    now = datetime.now(timezone.utc)
    if invoice.pix_code and invoice.pix_expires_at and _utc(invoice.pix_expires_at) > now + timedelta(minutes=5):
        return invoice
    try:
        await reconcile(db, invoice, sub)  # o Pix anterior pode ter sido pago sem aviso
        if invoice.status != "OPEN":
            return invoice
        expires = now + timedelta(hours=24)
        result = await MercadoPagoService.create_pix_payment(
            access_token=settings.BILLING_MP_ACCESS_TOKEN, amount=invoice.amount, booking_id=f"INV-{invoice.id}",
            description=f"ArenaGo, plano {invoice.plan_name}, {number(invoice)}", payer_email=user.email, payer_name=user.full_name,
            expires_at_iso=expires.isoformat(), idempotency_key=f"inv-{invoice.id}-{invoice.attempts + 1}")
    except (GatewayUnavailable, httpx.HTTPError, RuntimeError, ValueError) as exc:
        logger.warning("Pix da mensalidade não gerado: %s", type(exc).__name__)
        raise HTTPException(502, "O Mercado Pago não gerou o Pix agora. Tente de novo em alguns minutos.") from exc
    invoice.attempts += 1
    invoice.mp_payment_id, invoice.pix_code, invoice.pix_qr_code, invoice.pix_expires_at = result["mp_payment_id"], result["pix_code"], result["pix_qr_code"], expires
    _log(db, "INVOICE_PIX_CREATED", invoice, f"tentativa {invoice.attempts}", result["mp_payment_id"])
    return invoice


async def close_manually(db: AsyncSession, invoice_id: str, action: str, note: str, actor: str) -> SubscriptionInvoice:
    """SuperAdmin: baixa de pagamento recebido por fora (com referência) ou dispensa da fatura. Fica auditado."""
    organization_id = await db.scalar(select(SubscriptionInvoice.organization_id).where(SubscriptionInvoice.id == invoice_id))
    if not organization_id:
        raise HTTPException(404, "Fatura não encontrada.")
    sub, invoice = await lock_invoice(db, organization_id, invoice_id)
    if invoice.status != "OPEN":
        raise HTTPException(409, "Esta fatura não está em aberto.")
    if invoice.attempts or sub.mp_preapproval_id:
        _require_billing()
        try:
            await reconcile(db, invoice, sub)
        except GatewayUnavailable as exc:
            raise HTTPException(502, "Não foi possível conferir a fatura no Mercado Pago. Tente de novo antes de dar baixa.") from exc
        if invoice.status != "OPEN":
            return invoice
        if invoice.mp_payment_id:
            await MercadoPagoService.cancel_payment_on_gateway(invoice.mp_payment_id, settings.BILLING_MP_ACCESS_TOKEN)
    invoice.note = note
    if action == "settle":
        await _mark_paid(db, sub, invoice, "MANUAL", datetime.now(timezone.utc), None, f"baixa manual por {actor}: {note}")
    else:
        invoice.status = "WAIVED"
        _log(db, "INVOICE_WAIVED", invoice, f"dispensada por {actor}: {note}")
        await refresh_status(db, sub)
    return invoice


# ---------------------------------------------------------------- cobrança automática

async def sync_recurring(db: AsyncSession, info: dict) -> None:
    ref = str(info.get("external_reference") or "")
    sub = await db.get(Subscription, ref[4:]) if ref.startswith("SUB-") else None
    if not sub or sub.mp_preapproval_id != str(info.get("id")):
        return
    status = str(info.get("status") or "").upper()
    if status == "CANCELLED":
        sub.mp_preapproval_id = sub.recurring_status = None
        _log(db, "RECURRING_CANCELLED", None, f"Assinatura {sub.id}")
    elif status in ("PENDING", "AUTHORIZED", "PAUSED") and status != sub.recurring_status:
        sub.recurring_status = status
        _log(db, f"RECURRING_{status}", None, f"Assinatura {sub.id}")


async def start_recurring(db: AsyncSession, organization_id: str, user: User) -> str:
    """Devolve o endereço do Mercado Pago onde o gestor autoriza a cobrança mensal. Nenhum cartão passa pela ArenaGo."""
    _require_billing()
    if not settings.SUBSCRIPTION_RECURRING_ENABLED:
        raise HTTPException(409, "A cobrança automática ainda não está disponível. Use o Pix da fatura.")
    sub = await get_subscription(db, organization_id, lock=True)
    contract = await get_contract(db, sub, "ACTIVE")
    amount = effective_terms(sub).monthly_price
    if not contract or not contract.accepted_at or amount <= 0:
        raise HTTPException(409, "Aceite o contrato de um plano com mensalidade antes de ativar a cobrança automática.")
    today = today_local()
    opened = await _open_invoices(db, sub.id)
    if opened and opened[0].due_date <= today:
        raise HTTPException(409, "Pague a fatura em aberto antes de ativar a cobrança automática.")
    try:
        if sub.mp_preapproval_id:
            current = await gateway("GET", f"/preapproval/{sub.mp_preapproval_id}")
            await sync_recurring(db, current)
            if sub.recurring_status == "AUTHORIZED":
                raise HTTPException(409, "A cobrança automática já está ativa.")
            await stop_recurring(db, sub)
        due = opened[0].due_date if opened else await next_due(db, sub, contract, today)
        starts = datetime.combine(max(due, today + timedelta(days=1)), time(12), tzinfo=TZ)
        info = await gateway("POST", "/preapproval", key=f"sub-{sub.id}-{datetime.now(timezone.utc):%Y%m%d%H%M}", json={
            "reason": f"ArenaGo, plano {sub.plan.name}"[:60], "external_reference": f"SUB-{sub.id}", "payer_email": user.email,
            "back_url": f"{settings.PUBLIC_BASE_URL}/manager?tab=integrations&plano=1", "status": "pending",
            "auto_recurring": {"frequency": 1, "frequency_type": "months", "transaction_amount": float(amount), "currency_id": "BRL",
                               "start_date": format_mercadopago_expiration(starts.isoformat())}})
    except GatewayUnavailable as exc:
        raise HTTPException(502, "O Mercado Pago não respondeu. Tente de novo em alguns minutos.") from exc
    url = str(info.get("init_point") or "")
    if not info.get("id") or not url.startswith("https://www.mercadopago.com"):
        raise HTTPException(502, "O Mercado Pago não devolveu o endereço de autorização.")
    sub.mp_preapproval_id, sub.recurring_status = str(info["id"]), "PENDING"
    _log(db, "RECURRING_REQUESTED", None, f"Assinatura {sub.id}, {_brl(amount)} por mês")
    return url


async def stop_recurring(db: AsyncSession, sub: Subscription) -> None:
    """Sem a confirmação do cancelamento no Mercado Pago, a mudança que depende dele não prossegue."""
    if not sub.mp_preapproval_id:
        return
    _require_billing()
    try:
        await gateway("PUT", f"/preapproval/{sub.mp_preapproval_id}", json={"status": "cancelled"})
    except GatewayUnavailable as exc:
        raise HTTPException(502, "Não foi possível cancelar a cobrança automática no Mercado Pago. Nada foi alterado; tente de novo.") from exc
    sub.mp_preapproval_id = sub.recurring_status = None
    _log(db, "RECURRING_CANCELLED", None, f"Assinatura {sub.id}")


# ---------------------------------------------------------------- avisos

def _page(title: str, paragraphs: list[str], link: Optional[str] = None, label: str = "") -> str:
    body = "".join(f'<p style="line-height:1.5">{p}</p>' for p in paragraphs)
    button = f'<p><a href="{escape(link)}" style="background:#047857;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">{escape(label)}</a></p>' if link else ""
    return f'<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0f172a"><h2>{escape(title)}</h2>{body}{button}</div>'


async def managers(db: AsyncSession, organization_id: str) -> list[str]:
    return list((await db.execute(select(User.email).join(OrganizationMember, OrganizationMember.user_id == User.id).where(
        OrganizationMember.organization_id == organization_id, OrganizationMember.role == "MANAGER", User.is_active.is_(True)).distinct())).scalars())


async def notify(organization_id: str, subject_id: str, kind: str, subject: str, html: str) -> None:
    """
    Grava antes de enviar: duas rotinas não mandam o mesmo aviso. Falha é tentada de novo na próxima execução.
    Sessão própria: um conflito aqui não desfaz nem invalida o trabalho de quem chamou.
    """
    if not smtp_configured():
        return
    async with AsyncSessionLocal() as db:
        for email in await managers(db, organization_id):
            now = datetime.now(timezone.utc)
            notice = await db.scalar(select(SubscriptionNotice).where(
                SubscriptionNotice.subject_id == subject_id, SubscriptionNotice.kind == kind, SubscriptionNotice.recipient == email)
                .with_for_update(skip_locked=True).execution_options(populate_existing=True))
            if notice and (notice.status == "SENT" or (notice.status == "PENDING" and _utc(notice.attempted_at) > now - timedelta(minutes=30))):
                await db.commit()
                continue
            if notice:
                notice.status, notice.attempted_at = "PENDING", now
            else:
                notice = SubscriptionNotice(subject_id=subject_id, kind=kind, recipient=email, status="PENDING", attempted_at=now)
                db.add(notice)
            try:
                await db.commit()
            except IntegrityError:
                await db.rollback()
                continue
            sent = await send_html_email(email, subject, html)
            notice.status, notice.sent_at = ("SENT", datetime.now(timezone.utc)) if sent else ("FAILED", None)
            await db.commit()


def block_date(invoice: SubscriptionInvoice, today: date) -> date:
    return max(invoice.due_date + timedelta(days=GRACE_DAYS + 1), today + timedelta(days=1))


def notice_kind(invoice: SubscriptionInvoice, today: date, suspended: bool) -> Optional[str]:
    late = (today - invoice.due_date).days
    if suspended and late > GRACE_DAYS:
        return "SUSPENDED"
    if late >= LAST_WARNING_DAY:
        return "FINAL"
    if late >= 3:
        return "GRACE"
    return "DUE" if late == 0 else "ISSUED" if late < 0 else None


async def notify_invoice(invoice: SubscriptionInvoice, kind: str, today: date) -> None:
    n, value, due = number(invoice), _brl(invoice.amount), f"{invoice.due_date:%d/%m/%Y}"
    kept = "Seus dados, as reservas existentes e a exportação continuam disponíveis."
    blocks = f"{block_date(invoice, today):%d/%m/%Y}"
    title, extra = {
        "ISSUED": (f"Sua fatura vence em {due}", []),
        "DUE": ("Sua fatura vence hoje", [f"Você tem {GRACE_DAYS} dias corridos de tolerância após o vencimento."]),
        "GRACE": ("Sua fatura está vencida", [f"Sem o pagamento, novas reservas e novos cadastros serão suspensos em {blocks}.", kept]),
        "FINAL": (f"Último aviso: suspensão em {blocks}", [f"Novas reservas e novos cadastros serão suspensos em {blocks} se o pagamento não for confirmado.", kept]),
        "SUSPENDED": ("Novas reservas suspensas", ["A liberação é automática assim que o pagamento for confirmado.", kept]),
        "PAID": ("Pagamento confirmado", []),
    }[kind]
    details = [f"Fatura {n}, plano {escape(invoice.plan_name)}<br>Valor: <strong>{value}</strong><br>Vencimento: {due}"]
    link = f"{settings.PUBLIC_BASE_URL}/manager?tab=integrations&fatura={invoice.id}"
    await notify(invoice.organization_id, invoice.id, kind, f"{title} - {n}",
                 _page(title, details + extra + ["Por segurança, a fatura só abre com o login de gestor da arena."], link, "Ver fatura"))


async def notify_acceptance(db: AsyncSession, contract: SubscriptionContract) -> None:
    await notify(contract.organization_id, contract.id, "ACCEPTED", f"Comprovante do aceite: plano {contract.plan_name}", await receipt_html(db, contract))


async def receipt_html(db: AsyncSession, contract: SubscriptionContract) -> str:
    org = await db.get(Organization, contract.organization_id)
    when = _utc(contract.accepted_at).astimezone(TZ)
    commitment = (f"{_utc(contract.commitment_start).astimezone(TZ):%d/%m/%Y} a {_utc(contract.commitment_end).astimezone(TZ):%d/%m/%Y}" if contract.commitment_end
                  else f"{contract.commitment_months} meses a partir do início do primeiro mês pago" if contract.commitment_months else "Sem fidelidade")
    rows = [("Contratante", f"{org.name}{f', documento {org.document_number}' if org.document_number else ''}"),
            ("Aceito por", f"{contract.accepted_by_name} ({contract.accepted_by_email})"),
            ("Data e hora", f"{when:%d/%m/%Y %H:%M:%S} (horário de Brasília)"), ("Plano", contract.plan_name),
            ("Mensalidade", _brl(contract.monthly_price)), ("Vigência", f"A partir de {when:%d/%m/%Y}"), ("Fidelidade", commitment),
            ("Versão", contract.terms_version), ("Contrato", contract.id), ("SHA-256 do texto", contract.terms_sha256)]
    table = "".join(f'<tr><td style="padding:4px 12px 4px 0;color:#475569;vertical-align:top">{escape(k)}</td><td style="word-break:break-word">{escape(str(v))}</td></tr>' for k, v in rows)
    text = escape(contract.terms_text or "").replace("\n", "<br>")
    return f'<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comprovante de aceite ArenaGo</title></head><body>{_page("Comprovante de aceite", [f"<table>{table}</table>", text])}</body></html>'


# ---------------------------------------------------------------- comissão Flex (somente informativo)

async def commission_statement(db: AsyncSession, organization_id: str) -> dict:
    """Comissão registrada no mês, separada por origem. A ArenaGo ainda não a cobra por nenhum meio."""
    first = datetime.combine(today_local().replace(day=1), time(0), tzinfo=TZ).astimezone(timezone.utc)
    online = Payment.mp_payment_id.is_not(None)
    totals = (await db.execute(select(
        func.coalesce(func.sum(case((online, Payment.platform_fee), else_=0)), 0),
        func.coalesce(func.sum(case((online, 0), else_=Payment.platform_fee)), 0),
    ).join(Venue, Venue.id == Payment.venue_id).where(
        Venue.organization_id == organization_id, Payment.status == "PAID", Payment.paid_at >= first))).one()
    return {"online": float(totals[0]), "counter": float(totals[1]), "charged": False}


# ---------------------------------------------------------------- rotina

async def _suspend(db: AsyncSession, organization_id: str, invoice_id: str, today: date) -> bool:
    """Bloqueia só com prazo vencido, aviso final entregue em dia anterior e Mercado Pago conferido agora."""
    sub, invoice = await lock_invoice(db, organization_id, invoice_id)
    if invoice.status != "OPEN" or sub.suspended_at or sub.status == "CANCELLED" or today <= invoice.due_date + timedelta(days=GRACE_DAYS):
        return False
    warned = await db.scalar(select(func.min(SubscriptionNotice.sent_at)).where(
        SubscriptionNotice.subject_id == invoice.id, SubscriptionNotice.kind == "FINAL", SubscriptionNotice.status == "SENT"))
    if not warned or today_local(_utc(warned)) >= today:
        return False
    await reconcile(db, invoice, sub)
    if invoice.status != "OPEN":
        return False
    sub.suspended_at = datetime.now(timezone.utc)
    _log(db, "SUBSCRIPTION_SUSPENDED", invoice, f"em aberto após {GRACE_DAYS} dias de tolerância")
    return True


async def _offer_after_commitment(db: AsyncSession, sub: Subscription, contract: SubscriptionContract) -> None:
    """Fim da fidelidade: oferece o Pro vigente uma única vez. Sem aceite, preço e plano ficam como estão."""
    if not contract.commitment_end or _utc(contract.commitment_end) > datetime.now(timezone.utc) or await get_contract(db, sub, "PENDING"):
        return
    pro = await db.scalar(select(Plan).where(Plan.tier == "PRO"))
    already = await db.scalar(select(SubscriptionContract.id).where(
        SubscriptionContract.subscription_id == sub.id, SubscriptionContract.plan_tier == "PRO",
        SubscriptionContract.created_at >= contract.commitment_end).limit(1))
    if already or not pro or not on_sale(pro):
        return
    offer = await _offer(db, sub, pro, 0, None)
    await db.commit()
    await notify(sub.organization_id, offer.id, "COMMITMENT_ENDED", "Sua fidelidade terminou: conheça o plano Pro", _page(
        "Sua fidelidade terminou", [f"O plano Pro está disponível por {_brl(offer.monthly_price)} por mês. Nada muda no seu plano ou preço sem o seu aceite."],
        f"{settings.PUBLIC_BASE_URL}/manager?tab=integrations&plano=1", "Ver proposta"))


async def process_subscription(organization_id: str, now: datetime) -> None:
    today, daytime = today_local(now), now.astimezone(TZ).hour >= OPEN_HOUR
    async with AsyncSessionLocal() as db:
        sub = await get_subscription(db, organization_id, lock=True)
        contract = await get_contract(db, sub, "ACTIVE")
        if not contract or not contract.accepted_at or sub.status == "CANCELLED":
            return
        await issue_invoice(db, sub, contract, today)
        await refresh_status(db, sub, today)
        await db.commit()

        for invoice_id in [i.id for i in await _open_invoices(db, sub.id)]:
            try:
                sub, invoice = await lock_invoice(db, organization_id, invoice_id)
                if invoice.status == "OPEN":
                    await reconcile(db, invoice, sub)
                await db.commit()
                if invoice.status == "OPEN" and daytime:
                    await _suspend(db, organization_id, invoice_id, today)
                    await db.commit()
            except GatewayUnavailable:
                await db.rollback()
                logger.warning("Conciliação indisponível: fatura %s segue sem bloqueio novo", invoice_id)
        if not daytime:
            return
        sub = await get_subscription(db, organization_id)
        recent = await db.execute(select(SubscriptionInvoice).where(
            SubscriptionInvoice.subscription_id == sub.id, SubscriptionInvoice.status == "PAID", SubscriptionInvoice.paid_at >= now - timedelta(days=3)))
        for invoice in recent.scalars().all():
            await notify_invoice(invoice, "PAID", today)
        for invoice in await _open_invoices(db, sub.id):
            kind = notice_kind(invoice, today, is_suspended(sub))
            if kind:
                await notify_invoice(invoice, kind, today)
        contract = await get_contract(db, sub, "ACTIVE")
        if contract and contract.commitment_months:
            await _offer_after_commitment(db, sub, contract)


async def run_billing(now: Optional[datetime] = None) -> dict:
    """Execução horária. Uma assinatura com erro não impede as demais."""
    if billing_mode() == "off":
        return {"mode": "off", "processed": 0, "errors": 0}
    now, done, errors = now or datetime.now(timezone.utc), 0, 0
    async with engine.connect() as lock:
        postgres = engine.url.get_backend_name() == "postgresql"
        if postgres and not await lock.scalar(text("SELECT pg_try_advisory_lock(hashtext('arenago_billing'))")):
            return {"mode": billing_mode(), "processed": 0, "errors": 0, "busy": True}
        try:
            async with AsyncSessionLocal() as db:
                ids = (await db.execute(select(SubscriptionContract.organization_id).where(
                    SubscriptionContract.status == "ACTIVE", SubscriptionContract.accepted_at.is_not(None)).distinct())).scalars().all()
            for organization_id in ids:
                try:
                    await process_subscription(organization_id, now)
                    done += 1
                except Exception:
                    errors += 1
                    logger.exception("Falha na cobrança da organização %s", organization_id)
        finally:
            if postgres:
                await lock.execute(text("SELECT pg_advisory_unlock(hashtext('arenago_billing'))"))
    return {"mode": billing_mode(), "processed": done, "errors": errors}
