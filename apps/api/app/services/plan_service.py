"""
Fonte única das regras comerciais: catálogo, condições contratadas, limite de quadras, troca de plano e fidelidade.

O que vale para uma arena é o que ela contratou (contracted_*), nunca o preço atual do catálogo.
Nenhuma função daqui cobra, estorna ou apaga registros.
"""
import calendar
import hashlib
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.models.subscription import Plan, Subscription, SubscriptionContract
from app.models.venue import Court, Venue

UNLIMITED = 999
DEFAULT_MAX_COURTS = 2  # arena sem assinatura
TERMS_VERSION = "assinatura-v1"
FOUNDER_VERSION = "fundador-v2"
GRACE_DAYS = 7  # dias corridos de tolerância após o vencimento
TZ = ZoneInfo("America/Sao_Paulo")  # datas comerciais: vencimento e janela de venda
# Multa de encerramento antecipado: calculada só como estimativa. Cobrar depende de aprovação jurídica
# e de uma nova versão contratual aceita pela arena.
PENALTY_RATE = Decimal("0.10")
PENALTY_CAP = Decimal("159.90")
END_REASONS = {"CUSTOMER_REQUEST", "PLATFORM_FAULT"}


def _plan(tier, name, price, commission, courts, trial, commitment, description, features, sale=(None, None)):
    return {
        "tier": tier, "name": name, "description": description,
        "commercial_modality": "COMMISSION" if Decimal(commission) > 0 else "FIXED",
        "monthly_price": Decimal(price), "commission_percentage": Decimal(commission), "max_courts": courts,
        "setup_fee": Decimal("0.00"), "trial_days": trial, "promo_months": 0, "commitment_months": commitment,
        "features": features, "is_active": True, "sale_starts_on": sale[0], "sale_ends_on": sale[1],
    }


# Catálogo oficial. As migrations 006 e 007 gravam os mesmos valores (há teste comparando os dois).
CATALOG = [
    _plan("FLEX", "Flex", "0.00", "6.00", UNLIMITED, 0, 0,
          "Sem mensalidade, com 6% de comissão ArenaGo por reserva.",
          "Quadras ilimitadas,6% de comissão ArenaGo,Sem fidelidade"),
    _plan("START", "Start", "99.90", "0.00", 2, 14, 0,
          "Para arenas com até 2 quadras, sem comissão ArenaGo.",
          "Até 2 quadras,Sem comissão ArenaGo,Sem fidelidade"),
    _plan("PRO", "Pro", "199.90", "0.00", 5, 14, 0,
          "Para arenas com até 5 quadras, sem comissão ArenaGo.",
          "Até 5 quadras,Sem comissão ArenaGo,Sem fidelidade"),
    _plan("PREMIUM", "Premium", "299.90", "0.00", UNLIMITED, 14, 0,
          "Quadras ilimitadas, sem comissão ArenaGo.",
          "Quadras ilimitadas,Sem comissão ArenaGo,Sem fidelidade"),
    _plan("FUNDADOR", "Fundador", "159.90", "0.00", 5, 30, 12,
          "Oferta de lançamento: mesmos recursos do Pro, com fidelidade de 12 meses.",
          "Até 5 quadras,Mesmos recursos do Pro,Sem comissão ArenaGo,Fidelidade de 12 meses",
          sale=(date(2027, 1, 1), date(2027, 6, 30))),
]
RETIRED_TIERS = ("STARTER", "BUSINESS", "ENTERPRISE")


@dataclass(frozen=True)
class Terms:
    monthly_price: Decimal
    commission_percentage: Decimal
    max_courts: int

    @property
    def unlimited(self) -> bool:
        return self.max_courts >= UNLIMITED


def billing_mode() -> str:
    """
    Fecha em "off" se algo não bater. Sandbox nunca vale na API publicada: ali há clientes reais, que receberiam
    avisos e bloqueios de teste. Desligar a cobrança também libera quem estiver bloqueado.
    """
    test_token = settings.BILLING_MP_ACCESS_TOKEN.startswith("TEST-")
    if settings.SUBSCRIPTION_BILLING == "live" and settings.BILLING_MP_ACCESS_TOKEN and not test_token:
        return "live"
    if settings.SUBSCRIPTION_BILLING == "sandbox" and test_token and not settings.is_production:
        return "sandbox"
    return "off"


def is_suspended(sub: Optional[Subscription]) -> bool:
    return bool(sub and sub.suspended_at and billing_mode() != "off")


async def ensure_operational(db: AsyncSession, organization_id: str) -> None:
    """Assinatura bloqueada por atraso não cria nada novo. Consulta, cancelamento, pagamento e exportação continuam."""
    suspended = await db.scalar(select(Subscription).where(Subscription.organization_id == organization_id))
    if is_suspended(suspended):
        raise HTTPException(402, "Novas reservas e cadastros estão suspensos por mensalidade em atraso. Regularize em Mercado Pago e plano; as reservas existentes continuam valendo.")


def today_local(now: Optional[datetime] = None) -> date:
    return (now or datetime.now(timezone.utc)).astimezone(TZ).date()


def on_sale(plan: Plan, day: Optional[date] = None) -> bool:
    day = day or today_local()
    return bool(plan.is_active and (not plan.sale_starts_on or plan.sale_starts_on <= day) and (not plan.sale_ends_on or day <= plan.sale_ends_on))


def _first(*values):
    return next((v for v in values if v is not None), None)


def effective_terms(sub: Optional[Subscription]) -> Terms:
    """Condições em vigor: contrato especial, depois o contratado, depois o plano (assinatura anterior à 006)."""
    if not sub:
        return Terms(Decimal("0"), Decimal("0"), DEFAULT_MAX_COURTS)
    custom, plan = bool(sub.is_custom_contract), sub.plan
    return Terms(
        Decimal(str(_first(sub.custom_monthly_price if custom else None, sub.contracted_monthly_price, sub.mrr_amount, 0))),
        Decimal(str(_first(sub.custom_commission_percentage if custom else None, sub.contracted_commission_percentage,
                           plan.commission_percentage if plan else None, 0))),
        int(sub.custom_max_courts or sub.contracted_max_courts or (plan.max_courts if plan else None) or DEFAULT_MAX_COURTS),
    )


def platform_fee(amount: Decimal, sub: Optional[Subscription]) -> Decimal:
    """Comissão ArenaGo. Não inclui a tarifa do meio de pagamento, que é cobrada pelo Mercado Pago."""
    rate = effective_terms(sub).commission_percentage
    return round(amount * rate / Decimal("100"), 2) if rate > 0 else Decimal("0.00")


def add_months(moment: datetime, months: int) -> datetime:
    index = moment.month - 1 + months
    year, month = moment.year + index // 12, index % 12 + 1
    return moment.replace(year=year, month=month, day=min(moment.day, calendar.monthrange(year, month)[1]))


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def is_committed(contract: Optional[SubscriptionContract], at: Optional[datetime] = None) -> bool:
    """A fidelidade termina sozinha na data final. Nada a renova."""
    return bool(contract and contract.status == "ACTIVE" and contract.commitment_end
                and _utc(contract.commitment_end) > (at or datetime.now(timezone.utc)))


def termination_estimate(contract: Optional[SubscriptionContract], reason: str = "CUSTOMER_REQUEST",
                         at: Optional[datetime] = None) -> dict:
    """
    10% das mensalidades ainda não iniciadas, limitado a R$ 159,90. Zero após a vigência ou quando a falha é
    da plataforma. É apenas informativo: charge_enabled é sempre falso.
    """
    at = at or datetime.now(timezone.utc)
    remaining = 0
    if is_committed(contract, at):
        start, started = _utc(contract.commitment_start), 1
        while started < contract.commitment_months and add_months(start, started) <= at:
            started += 1
        remaining = contract.commitment_months - started
    balance = remaining * Decimal(str(contract.monthly_price)) if contract else Decimal("0")
    exempt = reason == "PLATFORM_FAULT"
    amount = Decimal("0.00") if exempt else min(round(balance * PENALTY_RATE, 2), PENALTY_CAP)
    return {"remaining_months": remaining, "remaining_balance": float(balance), "estimated_amount": float(amount),
            "exempt": exempt, "charge_enabled": False}


def _brl(value) -> str:
    return "R$ " + f"{Decimal(str(value)):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def contract_terms(plan: Plan, price: Decimal, commission: Decimal, due_day: int, trial_until: Optional[date]) -> str:
    """Texto lido e aceito pela arena. Mudou o texto, mude a versão: contratos aceitos guardam o seu."""
    courts = "quadras ativas ilimitadas" if plan.max_courts >= UNLIMITED else f"até {plan.max_courts} quadras ativas por arena"
    rate = f"{Decimal(str(commission)).normalize():f}".replace(".", ",")
    founder = plan.commitment_months > 0
    items = [
        f"Plano {plan.name}, {courts}, mensalidade de {_brl(price)}." + (" Mesmos recursos do Plano Pro." if founder else ""),
        "Sem comissão ArenaGo por reserva." if commission <= 0 else
        f"Comissão ArenaGo de {rate}% sobre reservas pagas online. Reservas registradas no balcão não geram cobrança nesta versão; incluí-las exige novo aceite.",
        "As tarifas do Mercado Pago são cobradas por ele e não são comissão ArenaGo.",
        f"Vigência a partir deste aceite, com fidelidade de {plan.commitment_months} meses contada do início do primeiro mês pago. A fidelidade não é renovada automaticamente." if founder else
        "Vigência mensal a partir deste aceite, por prazo indeterminado e sem fidelidade.",
    ]
    if founder:
        items.append("Ao fim da fidelidade, a ArenaGo oferecerá o Plano Pro vigente, com aviso. O preço só muda se a arena aceitar.")
    if price > 0:
        trial = f" O período de teste vai até {trial_until:%d/%m/%Y} e não é cobrado." if trial_until else ""
        items += [
            f"A fatura mensal é enviada por e-mail e vence no dia {due_day}, ou no último dia dos meses mais curtos.{trial}",
            f"Após o vencimento há {GRACE_DAYS} dias corridos de tolerância, com avisos por e-mail. Depois disso, novas reservas e novos cadastros ficam suspensos até a confirmação do pagamento. Dados, reservas existentes, pagamento da fatura e exportação continuam disponíveis.",
        ]
    items += [
        "Mudar para um plano superior não gera multa.",
        "Nesta versão não há multa por cancelamento. Uma eventual multa só valerá em nova versão, com novo aceite.",
    ]
    version = FOUNDER_VERSION if founder else TERMS_VERSION
    return f"Contrato de assinatura ArenaGo, versão {version}.\n" + "\n".join(f"{i}. {t}" for i, t in enumerate(items, 1))


async def get_subscription(db: AsyncSession, organization_id: str, lock: bool = False) -> Optional[Subscription]:
    query = select(Subscription).where(Subscription.organization_id == organization_id).options(selectinload(Subscription.plan))
    if lock:
        query = query.with_for_update(of=Subscription).execution_options(populate_existing=True)
    return (await db.execute(query)).scalar_one_or_none()


async def get_contract(db: AsyncSession, sub: Optional[Subscription], status: str) -> Optional[SubscriptionContract]:
    if not sub or not sub.id:
        return None
    return (await db.execute(select(SubscriptionContract).where(
        SubscriptionContract.subscription_id == sub.id, SubscriptionContract.status == status))).scalar_one_or_none()


async def ensure_court_capacity(db: AsyncSession, venue: Venue, adding: int = 1) -> None:
    """Limite de quadras ativas por arena. Trava a assinatura para que cadastros simultâneos não o ultrapassem."""
    sub = await get_subscription(db, venue.organization_id, lock=True)
    await ensure_operational(db, venue.organization_id)
    limit = effective_terms(sub).max_courts
    if limit >= UNLIMITED:
        return
    active = (await db.execute(select(func.count(Court.id)).where(
        Court.venue_id == venue.id, Court.is_active.is_(True)))).scalar() or 0
    if active + adding > limit:
        raise HTTPException(403, f"O plano contratado permite até {limit} quadras ativas. Desative uma quadra ou mude de plano para ativar outra.")


async def _ensure_fits(db: AsyncSession, organization_id: str, limit: int) -> None:
    """Redução só passa se a arena já couber no novo limite: nenhuma quadra ou reserva é alterada pela troca."""
    if limit >= UNLIMITED:
        return
    rows = await db.execute(
        select(Venue.name, func.count(Court.id)).join(Court, Court.venue_id == Venue.id)
        .where(Venue.organization_id == organization_id, Venue.is_deleted.is_(False), Court.is_active.is_(True))
        .group_by(Venue.id, Venue.name).having(func.count(Court.id) > limit))
    over = rows.first()
    if over:
        raise HTTPException(409, f"{over[0]} tem {over[1]} quadras ativas e o novo limite é {limit}. Desative quadras antes da mudança; as reservas são preservadas.")


def _window_message(plan: Plan) -> str:
    return f"O plano {plan.name} só pode ser contratado de {plan.sale_starts_on:%d/%m/%Y} a {plan.sale_ends_on:%d/%m/%Y}."


async def get_plan_for_sale(db: AsyncSession, tier: str, current_plan_id: Optional[str] = None) -> Plan:
    plan = (await db.execute(select(Plan).where(Plan.tier == tier.strip().upper()))).scalar_one_or_none()
    if not plan:
        raise HTTPException(404, f"Plano '{tier}' não encontrado.")
    if not plan.is_active and plan.id != current_plan_id:
        raise HTTPException(409, f"O plano {plan.name} não está disponível para novas contratações.")
    if not on_sale(plan) and plan.id != current_plan_id:
        raise HTTPException(409, _window_message(plan))
    return plan


def _apply(sub: Subscription, plan: Plan) -> None:
    sub.plan, sub.plan_id = plan, plan.id
    sub.contracted_monthly_price = sub.mrr_amount = plan.monthly_price
    sub.contracted_commission_percentage = plan.commission_percentage
    sub.contracted_max_courts = plan.max_courts
    sub.is_custom_contract = False
    sub.custom_monthly_price = sub.custom_commission_percentage = sub.custom_max_courts = None


def set_custom(sub: Subscription, price: Optional[Decimal], commission: Optional[Decimal]) -> None:
    """Condição especial informada na contratação. Sem valores, valem as do plano."""
    if price is None and commission is None:
        return
    sub.is_custom_contract = True
    if price is not None:
        sub.custom_monthly_price = sub.mrr_amount = price
    if commission is not None:
        sub.custom_commission_percentage = commission


def _record(sub: Subscription, status: str, **extra) -> SubscriptionContract:
    terms = effective_terms(sub)
    return SubscriptionContract(
        organization_id=sub.organization_id, subscription_id=sub.id, status=status,
        plan_tier=sub.plan.tier, plan_name=sub.plan.name, monthly_price=terms.monthly_price,
        commission_percentage=terms.commission_percentage, max_courts=terms.max_courts, **extra)


async def _close_offer(db: AsyncSession, sub: Subscription, status: str = "SUPERSEDED") -> None:
    offer = await get_contract(db, sub, "PENDING")
    if offer:
        offer.status, offer.ended_at = status, datetime.now(timezone.utc)
        await db.flush()


def _require_reason(contract: Optional[SubscriptionContract], reason: Optional[str]) -> None:
    if is_committed(contract) and reason not in END_REASONS:
        raise HTTPException(409, f"Há fidelidade em vigor até {_utc(contract.commitment_end):%d/%m/%Y}. Informe o motivo do encerramento: pedido da arena ou falha da plataforma.")


def is_upgrade(contract: Optional[SubscriptionContract], price: Decimal, max_courts: int) -> bool:
    return bool(contract and price > contract.monthly_price and max_courts >= contract.max_courts)


async def end_contract(db: AsyncSession, sub: Subscription, reason: Optional[str], actor_id: Optional[str]) -> None:
    """Encerra o contrato em vigor e guarda as condições no histórico, com a estimativa de multa sem cobrança."""
    contract = await get_contract(db, sub, "ACTIVE")
    if is_committed(contract) and reason != "UPGRADE":
        _require_reason(contract, reason)
        contract.termination_estimate = Decimal(str(termination_estimate(contract, reason)["estimated_amount"]))
    if not contract:  # assinatura anterior ao histórico: registra as condições que deixam de valer
        contract = _record(sub, "ENDED")
        db.add(contract)
    contract.status, contract.ended_at = "ENDED", datetime.now(timezone.utc)
    contract.end_reason, contract.ended_by_user_id = reason, actor_id
    await db.flush()


async def _offer(db: AsyncSession, sub: Subscription, plan: Plan, trial_days: Optional[int], actor_id: Optional[str],
                 price: Optional[Decimal] = None, commission: Optional[Decimal] = None,
                 end_reason: Optional[str] = None) -> SubscriptionContract:
    """Proposta com o texto completo. Nada muda no plano nem é cobrado até o aceite do gestor."""
    if plan.commitment_months and (price is not None or commission is not None):
        raise HTTPException(400, "Planos com fidelidade não aceitam condições especiais.")
    await _close_offer(db, sub)
    price = Decimal(str(plan.monthly_price if price is None else price))
    commission = Decimal(str(plan.commission_percentage if commission is None else commission))
    now = datetime.now(timezone.utc)
    trial_end = now + timedelta(days=trial_days) if trial_days else (_utc(sub.trial_end_date) if sub.trial_end_date else None)
    text = contract_terms(plan, price, commission, sub.due_day or 10, today_local(trial_end) if trial_end and trial_end > now else None)
    offer = SubscriptionContract(
        organization_id=sub.organization_id, subscription_id=sub.id, status="PENDING", plan_tier=plan.tier, plan_name=plan.name,
        monthly_price=price, commission_percentage=commission, max_courts=plan.max_courts, commitment_months=plan.commitment_months or 0,
        terms_version=FOUNDER_VERSION if plan.commitment_months else TERMS_VERSION, terms_text=text,
        terms_sha256=hashlib.sha256(text.encode()).hexdigest(), trial_days=trial_days or 0, created_by_user_id=actor_id,
        previous_end_reason=end_reason)
    db.add(offer)
    await db.flush()
    return offer


async def start_subscription(db: AsyncSession, organization_id: str, tier: str, trial_days: Optional[int] = None,
                             price: Optional[Decimal] = None, commission: Optional[Decimal] = None,
                             actor_id: Optional[str] = None) -> tuple[Subscription, SubscriptionContract]:
    """
    Primeira assinatura da organização. A arena já opera com o plano escolhido e recebe o contrato para aceitar:
    sem aceite não há fatura. No plano com fidelidade, funciona com o Pro até aceitar, com os mesmos recursos.
    """
    plan = await get_plan_for_sale(db, tier)
    base = await get_plan_for_sale(db, "PRO") if plan.commitment_months else plan
    now = datetime.now(timezone.utc)
    days = trial_days if trial_days is not None else (plan.trial_days or 0)
    trial_end = now + timedelta(days=days) if days > 0 else None
    sub = Subscription(organization_id=organization_id, status="ACTIVE", billing_cycle="MONTHLY", current_period_start=now,
                       current_period_end=trial_end or now + timedelta(days=30), trial_end_date=trial_end, due_day=10)
    _apply(sub, base)
    if not plan.commitment_months:
        set_custom(sub, price, commission)
    db.add(sub)
    await db.flush()
    db.add(_record(sub, "ACTIVE", created_by_user_id=actor_id))
    await db.flush()
    return sub, await _offer(db, sub, plan, 0, actor_id, price, commission)


async def change_plan(db: AsyncSession, organization_id: str, tier: str, price: Optional[Decimal] = None,
                      commission: Optional[Decimal] = None, trial_days: Optional[int] = None,
                      end_reason: Optional[str] = None, actor_id: Optional[str] = None) -> tuple[Subscription, Optional[SubscriptionContract]]:
    """
    Toda troca de plano ou de preço vira proposta e só vale com o aceite do gestor. Quem chama faz o commit.
    No mesmo plano e sem novos valores, muda apenas o período de teste.
    """
    sub = await get_subscription(db, organization_id, lock=True)
    if not sub:
        return await start_subscription(db, organization_id, tier, trial_days or 0, price, commission, actor_id)
    plan = await get_plan_for_sale(db, tier, sub.plan_id)
    contract = await get_contract(db, sub, "ACTIVE")
    if plan.id == sub.plan_id and price is None and commission is None and (
            (contract and contract.accepted_at and sub.status != "CANCELLED") or not on_sale(plan)):
        await _close_offer(db, sub)
        _start_trial(sub, trial_days)
        return sub, None
    await _ensure_fits(db, organization_id, plan.max_courts)
    new_price = Decimal(str(plan.monthly_price if price is None else price))
    if is_upgrade(contract, new_price, plan.max_courts):
        end_reason = "UPGRADE"
    else:
        _require_reason(contract, end_reason)
    return sub, await _offer(db, sub, plan, trial_days, actor_id, price, commission, end_reason)


def _start_trial(sub: Subscription, days: Optional[int]) -> None:
    if days:
        sub.trial_end_date, sub.status = datetime.now(timezone.utc) + timedelta(days=days), "TRIAL"


async def answer_offer(db: AsyncSession, organization_id: str, offer_id: str, accept: bool, version: str, user_id: str,
                       name: str = "", email: str = "", ip: str = "") -> SubscriptionContract:
    """Aceite explícito do gestor, com a prova de quem aceitou. A fidelidade só começa no primeiro mês pago."""
    sub = await get_subscription(db, organization_id, lock=True)
    offer = await get_contract(db, sub, "PENDING")
    if not offer or offer.id != offer_id:
        raise HTTPException(409, "Esta proposta não está mais disponível. Atualize a página.")
    now = datetime.now(timezone.utc)
    if not accept:
        offer.status, offer.ended_at, offer.ended_by_user_id = "DECLINED", now, user_id
        return offer
    if version != offer.terms_version:
        raise HTTPException(409, "As condições mudaram. Atualize a página e leia a versão atual.")
    plan = (await db.execute(select(Plan).where(Plan.tier == offer.plan_tier))).scalar_one()
    if not on_sale(plan) and plan.id != sub.plan_id:
        raise HTTPException(409, _window_message(plan) if plan.is_active and plan.sale_ends_on else f"O plano {plan.name} não está mais disponível. Fale com a ArenaGo.")
    await _ensure_fits(db, organization_id, offer.max_courts)
    await end_contract(db, sub, offer.previous_end_reason or "CUSTOMER_REQUEST", user_id)
    _apply(sub, plan)
    # Vale o que foi lido e aceito, mesmo que o catálogo tenha mudado depois da proposta.
    sub.contracted_monthly_price = sub.mrr_amount = offer.monthly_price
    sub.contracted_commission_percentage, sub.contracted_max_courts = offer.commission_percentage, offer.max_courts
    if sub.status == "CANCELLED":
        sub.status = "ACTIVE"
    _start_trial(sub, offer.trial_days)
    offer.status, offer.accepted_at, offer.accepted_by_user_id = "ACTIVE", now, user_id
    offer.accepted_by_name, offer.accepted_by_email, offer.accepted_ip = name[:255], email[:255], ip[:50]
    await db.flush()
    return offer


async def update_contract(db: AsyncSession, sub: Subscription, data, actor_id: Optional[str]) -> None:
    """Condições especiais e situação da assinatura. Campo enviado vazio volta ao contratado."""
    sent, before = data.model_fields_set, effective_terms(sub)
    contract = await get_contract(db, sub, "ACTIVE")
    status = (data.status or sub.status).upper()
    if status == "CANCELLED" and sub.status != "CANCELLED":
        await end_contract(db, sub, data.end_reason, actor_id)
        await _close_offer(db, sub)
    elif sub.status == "CANCELLED" and status != "CANCELLED" and sub.plan.commitment_months and not contract:
        raise HTTPException(409, "O contrato com fidelidade foi encerrado. Para reativar, escolha um plano e registre novo aceite.")
    sub.status = status
    sub.is_custom_contract = data.is_custom_contract
    for field in ("custom_monthly_price", "custom_commission_percentage", "custom_max_courts"):
        if field in sent:
            setattr(sub, field, getattr(data, field))
    if not sub.is_custom_contract:
        sub.custom_monthly_price = sub.custom_commission_percentage = sub.custom_max_courts = None
    after = effective_terms(sub)
    sub.mrr_amount = after.monthly_price
    if after.max_courts < before.max_courts:
        await _ensure_fits(db, sub.organization_id, after.max_courts)
    agreed = contract if contract and contract.accepted_at else before
    if status != "CANCELLED" and (after.monthly_price > agreed.monthly_price or after.commission_percentage > agreed.commission_percentage
                                  or after.max_courts < agreed.max_courts):
        raise HTTPException(409, "Condições piores que as atuais exigem aceite da arena. Envie uma proposta em Alterar plano.")
    for field in ("setup_fee", "trial_end_date", "due_day"):
        if getattr(data, field) is not None and field in sent:
            setattr(sub, field, getattr(data, field))
    if after != before and not (contract and contract.accepted_at) and status != "CANCELLED":
        if contract:
            contract.status, contract.ended_at, contract.ended_by_user_id = "ENDED", datetime.now(timezone.utc), actor_id
            await db.flush()
        db.add(_record(sub, "ACTIVE", created_by_user_id=actor_id))


def contract_view(contract: Optional[SubscriptionContract]) -> Optional[dict]:
    if not contract:
        return None
    iso = lambda v: _utc(v).isoformat() if v else None
    return {
        "id": contract.id, "status": contract.status, "plan_tier": contract.plan_tier, "plan_name": contract.plan_name,
        "monthly_price": float(contract.monthly_price), "commission_percentage": float(contract.commission_percentage),
        "max_courts": contract.max_courts, "commitment_months": contract.commitment_months or 0,
        "terms_version": contract.terms_version, "terms_text": contract.terms_text,
        "terms_sha256": contract.terms_sha256, "accepted_by_name": contract.accepted_by_name,
        "accepted_at": iso(contract.accepted_at), "commitment_start": iso(contract.commitment_start),
        "commitment_end": iso(contract.commitment_end), "committed": is_committed(contract),
        "created_at": iso(contract.created_at), "ended_at": iso(contract.ended_at), "end_reason": contract.end_reason,
        "termination_estimate": float(contract.termination_estimate) if contract.termination_estimate is not None else None,
    }
