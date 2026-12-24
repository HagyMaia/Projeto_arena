"""Mensalidade ArenaGo: faturas e contrato para o gestor, baixa e dispensa para o SuperAdmin, exportação dos dados."""
import csv
import io
import zipfile
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.manager import get_manager_venue
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit
from app.core.security import require_roles
from app.models.booking import Booking
from app.models.organization import Organization, OrganizationMember
from app.models.subscription import SubscriptionContract, SubscriptionInvoice
from app.models.user import User
from app.models.venue import Court, Venue
from app.services import billing_service as billing
from app.services.plan_service import GRACE_DAYS, billing_mode, get_subscription, is_suspended

router = APIRouter(tags=["Mensalidade ArenaGo"])
MINE = "/manager/venues/current"
viewer = require_roles("MANAGER", "SUPERADMIN")


async def _venue(venue_id: Optional[str] = Query(None), payload: dict = Depends(viewer), db: AsyncSession = Depends(get_db)) -> Venue:
    return await get_manager_venue(payload, db, venue_id)


async def _administrator(venue: Venue = Depends(_venue), payload: dict = Depends(require_roles("MANAGER")), db: AsyncSession = Depends(get_db)) -> User:
    """Só o gestor da arena paga ou autoriza cobrança em nome dela."""
    user = await db.scalar(select(User).join(OrganizationMember, OrganizationMember.user_id == User.id).where(
        OrganizationMember.organization_id == venue.organization_id, OrganizationMember.role == "MANAGER", User.id == payload["sub"]))
    if not user:
        raise HTTPException(403, "Somente o gestor da arena pode fazer isso.")
    return user


def invoice_view(i: SubscriptionInvoice, with_pix: bool = False) -> dict:
    iso = lambda v: billing._utc(v).isoformat() if v else None
    live = bool(with_pix and i.status == "OPEN" and i.pix_code and i.pix_expires_at and billing._utc(i.pix_expires_at) > datetime.now(timezone.utc))
    return {
        "id": i.id, "number": billing.number(i), "plan_name": i.plan_name, "amount": float(i.amount), "status": i.status,
        "period_start": i.period_start.isoformat(), "period_end": i.period_end.isoformat(), "due_date": i.due_date.isoformat(),
        "overdue": i.status == "OPEN" and billing.today_local() > i.due_date, "paid_at": iso(i.paid_at), "payment_method": i.payment_method,
        "pix_code": i.pix_code if live else None, "pix_qr_code": i.pix_qr_code if live else None, "pix_expires_at": iso(i.pix_expires_at) if live else None,
    }


@router.get(f"{MINE}/invoices")
async def my_invoices(venue: Venue = Depends(_venue), db: AsyncSession = Depends(get_db)):
    sub = await get_subscription(db, venue.organization_id)
    rows = (await db.execute(select(SubscriptionInvoice).where(SubscriptionInvoice.organization_id == venue.organization_id)
                             .order_by(SubscriptionInvoice.due_date.desc()).limit(60))).scalars().all()
    active = billing_mode() != "off"
    return {
        "active": active, "suspended": is_suspended(sub), "grace_days": GRACE_DAYS, "due_day": (sub.due_day or 10) if sub else None,
        "recurring": {"available": active and settings.SUBSCRIPTION_RECURRING_ENABLED, "status": sub.recurring_status if sub else None},
        "invoices": [invoice_view(i, True) for i in rows],
        "commission": await billing.commission_statement(db, venue.organization_id),
    }


@router.post(MINE + "/invoices/{invoice_id}/pix", dependencies=[Depends(rate_limit("invoice-pix", 10, 600))])
async def pay_invoice(invoice_id: str, venue: Venue = Depends(_venue), user: User = Depends(_administrator), db: AsyncSession = Depends(get_db)):
    invoice = await billing.create_pix(db, venue.organization_id, invoice_id, user)
    await db.commit()
    return invoice_view(invoice, True)


@router.post(MINE + "/invoices/{invoice_id}/refresh", dependencies=[Depends(rate_limit("invoice-refresh", 60, 600))])
async def refresh_invoice(invoice_id: str, venue: Venue = Depends(_venue), db: AsyncSession = Depends(get_db)):
    """Confere o pagamento no Mercado Pago, sem esperar o aviso automático."""
    sub, invoice = await billing.lock_invoice(db, venue.organization_id, invoice_id)
    if invoice.status == "OPEN" and billing_mode() != "off":
        try:
            await billing.reconcile(db, invoice, sub)
        except billing.GatewayUnavailable as exc:
            raise HTTPException(502, "O Mercado Pago não respondeu. Tente de novo em alguns minutos.") from exc
    await db.commit()
    return invoice_view(invoice, True)


@router.post(f"{MINE}/recurring", dependencies=[Depends(rate_limit("recurring", 5, 600))])
async def enable_recurring(venue: Venue = Depends(_venue), user: User = Depends(_administrator), db: AsyncSession = Depends(get_db)):
    url = await billing.start_recurring(db, venue.organization_id, user)
    await db.commit()
    return {"url": url}


@router.delete(f"{MINE}/recurring")
async def disable_recurring(venue: Venue = Depends(_venue), user: User = Depends(_administrator), db: AsyncSession = Depends(get_db)):
    await billing.stop_recurring(db, await get_subscription(db, venue.organization_id, lock=True))
    await db.commit()
    return {"status": "cancelled"}


@router.get(MINE + "/contracts/{contract_id}/receipt", response_class=HTMLResponse)
async def contract_receipt(contract_id: str, venue: Venue = Depends(_venue), db: AsyncSession = Depends(get_db)):
    contract = await db.scalar(select(SubscriptionContract).where(
        SubscriptionContract.id == contract_id, SubscriptionContract.organization_id == venue.organization_id, SubscriptionContract.accepted_at.is_not(None)))
    if not contract:
        raise HTTPException(404, "Comprovante não encontrado.")
    return HTMLResponse(await billing.receipt_html(db, contract))


def _csv(header: list, rows: list) -> bytes:
    def safe(v):  # texto digitado por terceiros não pode virar fórmula na planilha
        v = "" if v is None else v
        return f"'{v}" if isinstance(v, str) and v[:1] in "=+-@\t\r" and v[:1] else v
    out = io.StringIO()
    writer = csv.writer(out, delimiter=";")
    writer.writerow(header)
    writer.writerows([[safe(v) for v in row] for row in rows])
    return out.getvalue().encode("utf-8-sig")


@router.get(f"{MINE}/export", dependencies=[Depends(rate_limit("export", 10, 600))])
async def export_data(venue: Venue = Depends(_venue), db: AsyncSession = Depends(get_db)):
    """Reservas com cliente e pagamento, quadras e faturas da arena. Continua disponível durante o bloqueio."""
    bookings = (await db.execute(
        select(Booking, User, Court.name).join(Court, Court.id == Booking.court_id).join(User, User.id == Booking.user_id)
        .where(Court.venue_id == venue.id).options(selectinload(Booking.payment)).order_by(Booking.start_time))).all()
    courts = (await db.execute(select(Court).where(Court.venue_id == venue.id).order_by(Court.name))).scalars().all()
    invoices = (await db.execute(select(SubscriptionInvoice).where(SubscriptionInvoice.organization_id == venue.organization_id)
                                 .order_by(SubscriptionInvoice.due_date))).scalars().all()
    money = lambda v: f"{v:.2f}".replace(".", ",") if v is not None else ""
    counter = lambda b, u: (b.customer_name, b.customer_phone or "", "") if b.customer_name else (u.full_name, u.phone or "", u.email)
    files = {
        "reservas.csv": _csv(
            ["Código", "Quadra", "Data", "Início", "Fim", "Cliente", "Telefone", "E-mail", "Origem", "Situação", "Pagamento", "Forma", "Valor", "Comissão registrada", "Observações"],
            [[b.id, court, f"{b.start_time:%d/%m/%Y}", f"{b.start_time:%H:%M}", f"{b.end_time:%H:%M}", *counter(b, u), b.booking_type, b.status, b.payment_status,
              b.payment_method, money(b.total_amount), money(b.payment.platform_fee if b.payment else None), b.notes] for b, u, court in bookings]),
        "quadras.csv": _csv(["Quadra", "Modalidade", "Piso", "Valor por hora", "Ativa"],
                            [[c.name, c.sport_type, c.surface, money(c.default_hourly_rate), "Sim" if c.is_active else "Não"] for c in courts]),
        "mensalidades.csv": _csv(["Fatura", "Plano", "Vencimento", "Valor", "Situação", "Paga em"],
                                 [[billing.number(i), i.plan_name, f"{i.due_date:%d/%m/%Y}", money(i.amount), i.status, f"{i.paid_at:%d/%m/%Y}" if i.paid_at else ""] for i in invoices]),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        for name, content in files.items():
            z.writestr(name, content)
    return Response(buffer.getvalue(), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="arenago-dados.zip"', "Cache-Control": "no-store"})


@router.get("/admin/invoices")
async def list_invoices(status: Optional[str] = Query(None), payload: dict = Depends(require_roles("SUPERADMIN")), db: AsyncSession = Depends(get_db)):
    query = select(SubscriptionInvoice, Organization.name).join(Organization, Organization.id == SubscriptionInvoice.organization_id)
    if status:
        query = query.where(SubscriptionInvoice.status == status.upper())
    rows = (await db.execute(query.order_by(SubscriptionInvoice.due_date.desc()).limit(200))).all()
    return {"mode": billing_mode(), "invoices": [{**invoice_view(i), "organization_name": name, "note": i.note} for i, name in rows]}


class InvoiceClosing(BaseModel):
    action: Literal["settle", "waive"]
    note: str = Field(min_length=5, max_length=500)  # referência do pagamento ou motivo da dispensa


@router.post("/admin/invoices/{invoice_id}/close")
async def close_invoice(invoice_id: str, data: InvoiceClosing, payload: dict = Depends(require_roles("SUPERADMIN")), db: AsyncSession = Depends(get_db)):
    invoice = await billing.close_manually(db, invoice_id, data.action, data.note.strip(), payload["sub"])
    await db.commit()
    return invoice_view(invoice)
