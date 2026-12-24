import re
import secrets
import uuid
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_password_hash, require_roles
from app.models.booking import Booking, CourtBlock
from app.models.media import MediaAsset
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog, VenuePaymentAccount
from app.models.subscription import Plan, Subscription
from app.models.user import User
from app.models.venue import Court, CourtImage, OperatingHour, Venue, WhatsAppContact
from app.schemas.subscription import (
    CustomContractUpdate,
    PlanCreate,
    PlanResponse,
    PlanUpdate,
)
from app.schemas.venue import (
    CourtPricingUpdate,
    VenueWithOwnerCreate,
    VenueUpdatePayload,
    WhatsAppContactCreate,
    WhatsAppContactResponse,
    WhatsAppContactUpdate,
)
from app.services.mercadopago_service import encrypt_token

router = APIRouter(prefix="/admin", tags=["Super Admin SaaS"])


@router.get("/metrics")
async def get_saas_metrics(
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna métricas SaaS inspiradas no dashboard da referência Motiff.
    """
    total_sub_res = await db.execute(select(func.count(Subscription.id)))
    total_subscriptions = total_sub_res.scalar() or 0

    active_sub_res = await db.execute(
        select(func.count(Subscription.id)).where(Subscription.status == "ACTIVE")
    )
    active_subscriptions = active_sub_res.scalar() or 0

    cancelled_sub_res = await db.execute(
        select(func.count(Subscription.id)).where(Subscription.status == "CANCELLED")
    )
    cancelled_subscriptions = cancelled_sub_res.scalar() or 0

    mrr_res = await db.execute(
        select(func.sum(Subscription.mrr_amount)).where(Subscription.status == "ACTIVE")
    )
    total_mrr = mrr_res.scalar() or Decimal("0.00")

    churn_rate = round((cancelled_subscriptions / total_subscriptions * 100), 1) if total_subscriptions > 0 else 0.0

    # Crescimento de MRR exige histórico mensal, que ainda não é armazenado: não é estimado.
    mrr_growth = None

    return {
        "total_subscriptions": total_subscriptions,
        "active_subscriptions": active_subscriptions,
        "monthly_recurring_revenue": float(total_mrr),
        "churn_rate_percentage": churn_rate,
        "mrr_growth_percentage": mrr_growth
    }


@router.get("/subscriptions")
async def list_subscriptions(
    status: Optional[str] = Query(None, description="Filtrar por status: ACTIVE, TRIAL, CANCELLED, PAST_DUE"),
    plan_tier: Optional[str] = Query(None, description="Filtrar por plano: STARTER, PRO, BUSINESS, ENTERPRISE, START, PREMIUM, FLEX, FUNDADOR"),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    query = select(Subscription).options(
        selectinload(Subscription.organization),
        selectinload(Subscription.plan)
    )

    if status:
        query = query.where(Subscription.status == status.upper())

    result = await db.execute(query)
    subs = result.scalars().all()

    items = []
    for s in subs:
        effective_commission = (
            float(s.custom_commission_percentage)
            if (s.is_custom_contract and s.custom_commission_percentage is not None)
            else float(s.plan.commission_percentage if s.plan else 0.0)
        )
        effective_price = (
            float(s.custom_monthly_price)
            if (s.is_custom_contract and s.custom_monthly_price is not None)
            else float(s.mrr_amount)
        )

        items.append({
            "id": s.id,
            "organization_id": s.organization_id,
            "organization_name": s.organization.name if s.organization else "Organização",
            "document_number": s.organization.document_number if s.organization else None,
            "plan_id": s.plan_id,
            "plan_name": s.plan.name if s.plan else "Plano",
            "plan_tier": s.plan.tier if s.plan else "PRO",
            "status": s.status,
            "billing_cycle": s.billing_cycle,
            "current_period_end": s.current_period_end.isoformat(),
            "mrr_amount": float(s.mrr_amount),
            "is_custom_contract": bool(s.is_custom_contract),
            "custom_monthly_price": float(s.custom_monthly_price) if s.custom_monthly_price is not None else None,
            "custom_commission_percentage": float(s.custom_commission_percentage) if s.custom_commission_percentage is not None else None,
            "custom_max_courts": s.custom_max_courts,
            "setup_fee": float(s.setup_fee) if s.setup_fee is not None else 0.0,
            "trial_end_date": s.trial_end_date.isoformat() if s.trial_end_date else None,
            "due_day": s.due_day or 10,
            "effective_commission_percentage": effective_commission,
            "effective_monthly_price": effective_price
        })

    return items


@router.get("/plans", response_model=List[PlanResponse])
async def list_admin_plans(
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Lista todos os planos comerciais do SaaS.
    """
    query = select(Plan).order_by(Plan.monthly_price.asc())
    res = await db.execute(query)
    return res.scalars().all()


@router.post("/plans", response_model=PlanResponse, status_code=status.HTTP_201_CREATED)
async def create_admin_plan(
    data: PlanCreate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Cria um novo plano comercial no SaaS.
    """
    existing = await db.execute(select(Plan).where(Plan.tier == data.tier.upper()))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail=f"Já existe um plano com o tier '{data.tier}'.")

    plan = Plan(
        tier=data.tier.upper(),
        name=data.name,
        description=data.description,
        commercial_modality=data.commercial_modality.upper(),
        monthly_price=data.monthly_price,
        max_courts=data.max_courts,
        commission_percentage=data.commission_percentage,
        setup_fee=data.setup_fee,
        trial_days=data.trial_days,
        promo_months=data.promo_months,
        features=data.features,
        is_active=data.is_active
    )
    db.add(plan)
    await db.commit()
    await db.refresh(plan)
    return plan


@router.put("/plans/{plan_id}", response_model=PlanResponse)
async def update_admin_plan(
    plan_id: str,
    data: PlanUpdate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Edita as regras comerciais de um plano existente.
    """
    res = await db.execute(select(Plan).where(Plan.id == plan_id))
    plan = res.scalar_one_or_none()
    if not plan:
        raise HTTPException(status_code=404, detail="Plano não encontrado.")

    update_dict = data.model_dump(exclude_unset=True)
    for field, value in update_dict.items():
        if field == "commercial_modality" and value:
            value = value.upper()
        setattr(plan, field, value)

    await db.commit()
    await db.refresh(plan)
    return plan


@router.patch("/plans/{plan_id}/status")
async def toggle_plan_status(
    plan_id: str,
    is_active: bool = Query(..., description="Ativar ou desativar plano"),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Ativa ou desativa um plano comercial.
    """
    res = await db.execute(select(Plan).where(Plan.id == plan_id))
    plan = res.scalar_one_or_none()
    if not plan:
        raise HTTPException(status_code=404, detail="Plano não encontrado.")

    plan.is_active = is_active
    await db.commit()
    return {"id": plan.id, "name": plan.name, "is_active": plan.is_active}


@router.patch("/subscriptions/{subscription_id}/contract")
async def update_subscription_contract(
    subscription_id: str,
    data: CustomContractUpdate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Personaliza o contrato de uma arena/organização específica (comissão customizada, mensalidade, vencimento, limite de quadras).
    """
    res = await db.execute(
        select(Subscription)
        .where(Subscription.id == subscription_id)
        .options(selectinload(Subscription.plan), selectinload(Subscription.organization))
    )
    sub = res.scalar_one_or_none()
    if not sub:
        raise HTTPException(status_code=404, detail="Assinatura não encontrada.")

    sub.is_custom_contract = data.is_custom_contract
    if data.custom_monthly_price is not None:
        sub.custom_monthly_price = data.custom_monthly_price
        sub.mrr_amount = data.custom_monthly_price
    if data.custom_commission_percentage is not None:
        sub.custom_commission_percentage = data.custom_commission_percentage
    if data.custom_max_courts is not None:
        sub.custom_max_courts = data.custom_max_courts
    if data.setup_fee is not None:
        sub.setup_fee = data.setup_fee
    if data.trial_end_date is not None:
        sub.trial_end_date = data.trial_end_date
    if data.due_day is not None:
        sub.due_day = data.due_day
    if data.status is not None:
        sub.status = data.status.upper()
    if data.plan_id:
        plan_check = await db.execute(select(Plan).where(Plan.id == data.plan_id))
        new_plan = plan_check.scalar_one_or_none()
        if new_plan:
            sub.plan_id = new_plan.id
            if not sub.is_custom_contract or sub.custom_monthly_price is None:
                sub.mrr_amount = new_plan.monthly_price

    await db.commit()
    await db.refresh(sub)
    return {
        "id": sub.id,
        "organization_name": sub.organization.name if sub.organization else None,
        "is_custom_contract": sub.is_custom_contract,
        "custom_monthly_price": float(sub.custom_monthly_price) if sub.custom_monthly_price is not None else None,
        "custom_commission_percentage": float(sub.custom_commission_percentage) if sub.custom_commission_percentage is not None else None,
        "custom_max_courts": sub.custom_max_courts,
        "due_day": sub.due_day,
        "mrr_amount": float(sub.mrr_amount),
        "status": sub.status,
        "message": "Contrato customizado atualizado com sucesso!"
    }


@router.get("/audit")
async def list_financial_audit(
    limit: int = Query(100, ge=1, le=300),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    """Eventos financeiros recentes. Payloads brutos de webhook não são expostos, pois podem conter dados pessoais."""
    rows = await db.execute(select(PaymentEventLog).order_by(PaymentEventLog.created_at.desc()).limit(limit))
    return [
        {
            "id": e.id,
            "event_type": e.event_type,
            "status": e.status,
            "detail": None if (e.payload or "").lstrip().startswith(("{", "[")) else (e.payload or None),
            "booking_id": e.booking_id,
            "created_at": e.created_at,
        }
        for e in rows.scalars()
    ]


@router.get("/venues")
async def list_admin_venues(
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Lista todas as arenas cadastradas, incluindo proprietários,
    quadras, preços, descontos, fotos e status da assinatura.
    """
    query = select(Venue).options(
        selectinload(Venue.organization).selectinload(Organization.members).selectinload(OrganizationMember.user),
        selectinload(Venue.organization).selectinload(Organization.subscription).selectinload(Subscription.plan),
        selectinload(Venue.courts).selectinload(Court.images),
        selectinload(Venue.payment_account),
    ).order_by(Venue.created_at.desc())

    result = await db.execute(query)
    venues = result.scalars().all()

    items = []
    for v in venues:
        # Dono / Gestor da Arena
        owner_name = None
        owner_email = None
        owner_phone = None
        if v.organization and v.organization.members:
            for m in v.organization.members:
                if m.user and m.user.role in ["MANAGER", "SUPERADMIN"]:
                    owner_name = m.user.full_name
                    owner_email = m.user.email
                    owner_phone = m.user.phone
                    break

        sub_plan = None
        sub_status = None
        if v.organization and v.organization.subscription:
            sub = v.organization.subscription
            sub_status = sub.status
            if sub.plan:
                sub_plan = sub.plan.name

        courts_data = []
        for c in v.courts:
            img = c.images[0].image_url if c.images and len(c.images) > 0 else None
            disc_pct = float(c.discount_percentage or 0)
            base_rate = float(c.default_hourly_rate)
            final_rate = round(base_rate * (1.0 - (disc_pct / 100.0)), 2) if disc_pct > 0 else base_rate

            courts_data.append({
                "id": c.id,
                "venue_id": c.venue_id,
                "name": c.name,
                "sport_type": c.sport_type,
                "surface": c.surface,
                "is_indoor": c.is_indoor,
                "default_hourly_rate": base_rate,
                "discount_percentage": disc_pct,
                "final_rate": final_rate,
                "promo_badge": c.promo_badge or (f"-{int(disc_pct)}%" if disc_pct > 0 else None),
                "promo_subtext": c.promo_subtext,
                "is_active": c.is_active,
                "image_url": img or v.cover_image_url
            })

        items.append({
            "id": v.id,
            "organization_id": v.organization_id,
            "name": v.name,
            "slug": v.slug,
            "payment_connected": bool(
                v.payment_account and v.payment_account.status == "CONNECTED" and v.payment_account.encrypted_access_token
            ),
            "description": v.description,
            "phone": v.phone,
            "address_street": v.address_street,
            "address_number": v.address_number,
            "address_complement": v.address_complement,
            "neighborhood": v.neighborhood,
            "city": v.city,
            "state": v.state,
            "postal_code": v.postal_code,
            "latitude": v.latitude,
            "longitude": v.longitude,
            "cover_image_url": v.cover_image_url,
            "rating_average": v.rating_average,
            "rating_count": v.rating_count,
            "is_active": v.is_active,
            "is_published": getattr(v, "is_published", True),
            "is_deleted": getattr(v, "is_deleted", False),
            "owner_name": owner_name or "",
            "owner_email": owner_email or "",
            "owner_phone": owner_phone or v.phone,
            "organization_name": v.organization.name if v.organization else "Organização Arena",
            "subscription_plan": sub_plan,
            "subscription_status": sub_status,
            "courts": courts_data
        })

    return items


from pydantic import BaseModel

class VenueStatusUpdate(BaseModel):
    is_active: Optional[bool] = None
    is_published: Optional[bool] = None


@router.patch("/venues/{venue_id}/status")
async def update_venue_status(
    venue_id: str,
    data: VenueStatusUpdate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Ativa/suspende ou publica/despublica uma arena no marketplace.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    if data.is_active is not None:
        venue.is_active = data.is_active
    if data.is_published is not None:
        venue.is_published = data.is_published

    await db.commit()
    return {
        "id": venue.id,
        "name": venue.name,
        "is_active": venue.is_active,
        "is_published": venue.is_published,
        "message": f"Status da arena '{venue.name}' atualizado com sucesso."
    }


# ==============================================================================
# AUDITORIA DE DEPENDÊNCIAS, SALVAGUARDAS E EXCLUSÃO SEGURA DE ARENAS
# ==============================================================================

@router.get("/venues/{venue_id}/audit-impact")
async def get_venue_audit_impact(
    venue_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Audita integralmente todas as dependências antes de qualquer ação destrutiva:
    quadras, agendamentos, pagamentos confirmados e membros de equipe.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    # 1. Contar quadras
    courts_res = await db.execute(select(func.count(Court.id)).where(Court.venue_id == venue_id))
    courts_count = courts_res.scalar() or 0

    # 2. Contar reservas
    court_ids_res = await db.execute(select(Court.id).where(Court.venue_id == venue_id))
    court_ids = [c[0] for c in court_ids_res.all()]

    bookings_count = 0
    if court_ids:
        b_res = await db.execute(select(func.count(Booking.id)).where(Booking.court_id.in_(court_ids)))
        bookings_count = b_res.scalar() or 0

    # 3. Contar pagamentos
    payments_res = await db.execute(select(func.count(Payment.id)).where(Payment.venue_id == venue_id))
    payments_count = payments_res.scalar() or 0

    # 4. Membros da organização
    mem_res = await db.execute(select(func.count(OrganizationMember.id)).where(OrganizationMember.organization_id == venue.organization_id))
    members_count = mem_res.scalar() or 0

    has_financial_history = bookings_count > 0 or payments_count > 0
    can_permanent_delete = not has_financial_history

    return {
        "venue_id": venue.id,
        "venue_name": venue.name,
        "slug": venue.slug,
        "is_active": venue.is_active,
        "is_published": venue.is_published,
        "is_deleted": venue.is_deleted,
        "courts_count": courts_count,
        "bookings_count": bookings_count,
        "payments_count": payments_count,
        "members_count": members_count,
        "has_financial_history": has_financial_history,
        "can_permanent_delete": can_permanent_delete,
        "recommended_action": "ARCHIVE" if has_financial_history else "PERMANENT_DELETE",
        "explanation": (
            f"A arena possui {bookings_count} reservas e {payments_count} registros de pagamentos. "
            "Por conformidade fiscal e auditoria, apenas o arquivamento (soft delete) é permitido."
            if has_financial_history else
            "Esta arena não possui reservas ou movimentações financeiras. Pode ser excluída permanentemente com segurança."
        )
    }


@router.post("/venues/{venue_id}/suspend")
async def suspend_venue(
    venue_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Suspende a arena imediatamente, bloqueando agendamentos e visibilidade no marketplace.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    venue.is_active = False
    venue.is_published = False
    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"success": True, "message": f"Arena '{venue.name}' suspensa com sucesso."}


@router.post("/venues/{venue_id}/reactivate")
async def reactivate_venue(
    venue_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Reativa a arena e restaura seu acesso operacional.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    venue.is_active = True
    venue.is_deleted = False
    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"success": True, "message": f"Arena '{venue.name}' reativada com sucesso."}


@router.post("/venues/{venue_id}/archive")
async def archive_venue(
    venue_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Arquiva a arena (soft delete), preservando todo o histórico contábil, reservas e pagamentos.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    venue.is_deleted = True
    venue.is_active = False
    venue.is_published = False
    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"success": True, "message": f"Arena '{venue.name}' arquivada com sucesso. Histórico preservado."}


@router.delete("/venues/{venue_id}")
async def delete_venue_logical(
    venue_id: str,
    permanent: bool = Query(False, description="Exclusão física permanente (apenas se sem histórico)"),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Exclusão lógica com salvaguardas ou exclusão física atômica de arenas de teste.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    if permanent:
        # 1. Auditoria rigorosa de dependências financeiras
        court_ids_res = await db.execute(select(Court.id).where(Court.venue_id == venue_id))
        court_ids = [c[0] for c in court_ids_res.all()]

        bookings_count = 0
        if court_ids:
            b_res = await db.execute(select(func.count(Booking.id)).where(Booking.court_id.in_(court_ids)))
            bookings_count = b_res.scalar() or 0

        p_res = await db.execute(select(func.count(Payment.id)).where(Payment.venue_id == venue_id))
        payments_count = p_res.scalar() or 0

        if bookings_count > 0 or payments_count > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Salvaguarda contábil ativada: Esta arena possui {bookings_count} reservas e {payments_count} pagamentos vinculados. A exclusão permanente é estritamente proibida para preservar auditoria e compliance fiscal. Utilize a ação de arquivamento (soft delete)."
            )

        # 2. Exclusão física segura em cascata controlada
        org_id = venue.organization_id

        # Limpar mídia
        media_assets = await db.execute(select(MediaAsset).where(MediaAsset.venue_id == venue_id))
        for m in media_assets.scalars().all():
            await db.delete(m)

        # Limpar court images, blocks e courts
        for cid in court_ids:
            c_imgs = await db.execute(select(CourtImage).where(CourtImage.court_id == cid))
            for ci in c_imgs.scalars().all():
                await db.delete(ci)
            c_blocks = await db.execute(select(CourtBlock).where(CourtBlock.court_id == cid))
            for cb in c_blocks.scalars().all():
                await db.delete(cb)

        courts = await db.execute(select(Court).where(Court.venue_id == venue_id))
        for c in courts.scalars().all():
            await db.delete(c)

        # Limpar horários de funcionamento e contatos whatsapp
        ohs = await db.execute(select(OperatingHour).where(OperatingHour.venue_id == venue_id))
        for oh in ohs.scalars().all():
            await db.delete(oh)

        waps = await db.execute(select(WhatsAppContact).where(WhatsAppContact.venue_id == venue_id))
        for wap in waps.scalars().all():
            await db.delete(wap)

        # Limpar payment account
        pas = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == venue_id))
        for pa in pas.scalars().all():
            await db.delete(pa)

        # Deletar venue
        await db.delete(venue)

        # Se organização não possuir outras arenas, limpar organização e assinatura
        other_venues = await db.execute(select(func.count(Venue.id)).where(Venue.organization_id == org_id, Venue.id != venue_id))
        if (other_venues.scalar() or 0) == 0:
            subs = await db.execute(select(Subscription).where(Subscription.organization_id == org_id))
            for s in subs.scalars().all():
                await db.delete(s)
            mems = await db.execute(select(OrganizationMember).where(OrganizationMember.organization_id == org_id))
            for m in mems.scalars().all():
                await db.delete(m)
            org = await db.execute(select(Organization).where(Organization.id == org_id))
            org_obj = org.scalar_one_or_none()
            if org_obj:
                await db.delete(org_obj)

        await db.commit()
        return {
            "id": venue_id,
            "permanent": True,
            "message": f"Arena '{venue.name}' e registros vinculados foram excluídos permanentemente com segurança."
        }

    # Soft delete (padrão)
    venue.is_deleted = True
    venue.is_active = False
    venue.is_published = False
    venue.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {
        "id": venue.id,
        "name": venue.name,
        "is_deleted": True,
        "is_active": False,
        "is_published": False,
        "message": f"Arena '{venue.name}' arquivada com sucesso (soft delete). Histórico financeiro preservado."
    }


def forbid_physical_purge() -> None:
    """Estas rotinas apagam reservas e pagamentos sem distinguir teste de real: nunca em produção."""
    if settings.ENVIRONMENT not in ("development", "testing") or settings.is_production:
        raise HTTPException(403, "Exclusão física de reservas e pagamentos não é permitida neste ambiente. Use o arquivamento.")


@router.post("/venues/{venue_id}/purge-test-bookings", dependencies=[Depends(forbid_physical_purge)])
async def purge_venue_test_bookings(
    venue_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Remove agendamentos e transações de teste vinculadas a uma arena específica,
    zerando suas reservas e pagamentos de teste para auditoria limpa e destravando a exclusão definitiva caso desejado.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    court_ids_res = await db.execute(select(Court.id).where(Court.venue_id == venue_id))
    court_ids = [c[0] for c in court_ids_res.all()]

    deleted_bookings = 0
    deleted_payments = 0

    if court_ids:
        b_res = await db.execute(select(Booking.id).where(Booking.court_id.in_(court_ids)))
        booking_ids = [b[0] for b in b_res.all()]

        if booking_ids:
            await db.execute(
                delete(PaymentEventLog).where(PaymentEventLog.booking_id.in_(booking_ids))
            )
            p_del = await db.execute(
                delete(Payment).where(
                    (Payment.booking_id.in_(booking_ids)) | (Payment.venue_id == venue_id)
                )
            )
            deleted_payments = p_del.rowcount or 0

            b_del = await db.execute(
                delete(Booking).where(Booking.id.in_(booking_ids))
            )
            deleted_bookings = b_del.rowcount or 0
    else:
        p_del = await db.execute(
            delete(Payment).where(Payment.venue_id == venue_id)
        )
        deleted_payments = p_del.rowcount or 0

    await db.commit()
    return {
        "success": True,
        "venue_id": venue_id,
        "venue_name": venue.name,
        "deleted_bookings": deleted_bookings,
        "deleted_payments": deleted_payments,
        "message": f"Agendamentos de teste da arena '{venue.name}' foram removidos com sucesso ({deleted_bookings} reservas, {deleted_payments} pagamentos eliminados)."
    }


@router.post("/purge-all-test-bookings", dependencies=[Depends(forbid_physical_purge)])
async def purge_all_test_bookings(
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Remove todos os agendamentos e transações financeiras de teste de todas as arenas,
    zerando o histórico de reservas do sistema conforme solicitado pela administração.
    """
    await db.execute(delete(PaymentEventLog))
    p_del = await db.execute(delete(Payment))
    deleted_payments = p_del.rowcount or 0

    b_del = await db.execute(delete(Booking))
    deleted_bookings = b_del.rowcount or 0

    await db.commit()
    return {
        "success": True,
        "deleted_bookings": deleted_bookings,
        "deleted_payments": deleted_payments,
        "message": f"Todos os agendamentos de teste ({deleted_bookings} reservas e {deleted_payments} pagamentos) foram removidos de todas as arenas."
    }


class ChangeVenueOwnerRequest(BaseModel):
    new_owner_email: str


@router.put("/venues/{venue_id}/owner")
async def change_venue_owner(
    venue_id: str,
    data: ChangeVenueOwnerRequest,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Permite ao SuperAdmin alterar o proprietário/gestor da organização.
    Preserva credenciais e conta existente do usuário.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    clean_email = data.new_owner_email.strip().lower()
    user_res = await db.execute(select(User).where(User.email == clean_email))
    new_user = user_res.scalar_one_or_none()
    if not new_user:
        raise HTTPException(
            status_code=404,
            detail=f"Usuário com e-mail '{clean_email}' não encontrado no sistema. Ele precisa ter cadastro prévio (ou login com Google)."
        )

    if new_user.role == "PLAYER":
        new_user.role = "MANAGER"

    mem_res = await db.execute(
        select(OrganizationMember).where(
            OrganizationMember.organization_id == venue.organization_id,
            OrganizationMember.user_id == new_user.id
        )
    )
    membership = mem_res.scalar_one_or_none()
    if not membership:
        membership = OrganizationMember(
            organization_id=venue.organization_id,
            user_id=new_user.id,
            role="MANAGER"
        )
        db.add(membership)
    else:
        membership.role = "MANAGER"

    await db.commit()
    return {
        "success": True,
        "message": f"Proprietário da arena alterado para '{new_user.full_name}' ({new_user.email}) com sucesso."
    }


class ChangeVenuePlanRequest(BaseModel):
    plan_tier: str
    custom_monthly_price: Optional[Decimal] = None
    custom_commission_percentage: Optional[Decimal] = None
    trial_days: Optional[int] = None


@router.put("/venues/{venue_id}/commercial-plan")
async def change_venue_commercial_plan(
    venue_id: str,
    data: ChangeVenuePlanRequest,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    Permite ao SuperAdmin alterar o plano comercial e condições contratuais da arena.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    plan_res = await db.execute(select(Plan).where(Plan.tier == data.plan_tier.upper()))
    plan = plan_res.scalar_one_or_none()
    if not plan:
        raise HTTPException(status_code=404, detail=f"Plano '{data.plan_tier}' não encontrado.")

    sub_res = await db.execute(select(Subscription).where(Subscription.organization_id == venue.organization_id))
    subscription = sub_res.scalar_one_or_none()

    now = datetime.now(timezone.utc)
    if not subscription:
        subscription = Subscription(
            organization_id=venue.organization_id,
            plan_id=plan.id,
            status="ACTIVE",
            billing_cycle="MONTHLY",
            current_period_start=now,
            current_period_end=now + timedelta(days=30),
            mrr_amount=data.custom_monthly_price if data.custom_monthly_price is not None else plan.monthly_price,
            custom_monthly_price=data.custom_monthly_price,
            custom_commission_percentage=data.custom_commission_percentage,
            trial_end_date=now + timedelta(days=data.trial_days) if data.trial_days else None,
        )
        db.add(subscription)
    else:
        subscription.plan_id = plan.id
        if data.custom_monthly_price is not None:
            subscription.custom_monthly_price = data.custom_monthly_price
            subscription.mrr_amount = data.custom_monthly_price
        else:
            subscription.mrr_amount = plan.monthly_price
        if data.custom_commission_percentage is not None:
            subscription.custom_commission_percentage = data.custom_commission_percentage
        if data.trial_days is not None:
            subscription.trial_end_date = now + timedelta(days=data.trial_days)
            subscription.status = "TRIAL"

    await db.commit()
    return {
        "success": True,
        "message": f"Condições contratuais da arena alteradas para o plano {plan.name} com sucesso."
    }




@router.post("/venues", status_code=status.HTTP_201_CREATED)
@router.post("/venues-with-owner", status_code=status.HTTP_201_CREATED, include_in_schema=False)
async def create_venue_with_owner(
    data: VenueWithOwnerCreate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Cadastra uma nova arena completa, junto com o dono/gestor,
    foto de capa, fotos das quadras, preços padrão e promoções com descontos.
    """
    # 1. Gerar slug único
    base_slug = data.slug or re.sub(r'[^a-z0-9]+', '-', data.name.lower()).strip('-')
    if not base_slug:
        base_slug = f"arena-{uuid.uuid4().hex[:6]}"
    
    slug_check = await db.execute(select(Venue).where(Venue.slug == base_slug))
    if slug_check.scalar_one_or_none():
        base_slug = f"{base_slug}-{uuid.uuid4().hex[:4]}"

    # 2. Criar Organização
    org = Organization(
        name=f"{data.name} Gestão Esportiva",
        phone=data.owner_phone or data.phone,
        email=data.owner_email
    )
    db.add(org)
    await db.flush()

    # 3. Criar ou Vincular Dono/Gestor
    user_res = await db.execute(select(User).where(User.email == data.owner_email))
    existing_user = user_res.scalar_one_or_none()
    if existing_user:
        owner_user = existing_user
        if owner_user.role == "PLAYER":
            owner_user.role = "MANAGER"
    else:
        owner_user = User(
            email=data.owner_email,
            full_name=data.owner_name,
            phone=data.owner_phone or data.phone,
            hashed_password=get_password_hash(data.owner_password or secrets.token_urlsafe(32)),
            role="MANAGER"
        )
        db.add(owner_user)
        await db.flush()

    membership = OrganizationMember(
        organization_id=org.id,
        user_id=owner_user.id,
        role="MANAGER"
    )
    db.add(membership)

    # 4. Assinatura SaaS inicial (Plano Pro padrão)
    plan_res = await db.execute(select(Plan).where(Plan.tier == "PRO").limit(1))
    plan = plan_res.scalar_one_or_none()
    if plan:
        sub = Subscription(
            organization_id=org.id,
            plan_id=plan.id,
            status="ACTIVE",
            billing_cycle="MONTHLY",
            current_period_end=datetime.now(timezone.utc) + timedelta(days=30),
            mrr_amount=plan.monthly_price
        )
        db.add(sub)

    # 5. Criar Arena (Venue)
    venue = Venue(
        organization_id=org.id,
        name=data.name,
        slug=base_slug,
        description=data.description,
        logo_url=data.logo_url,
        amenities=data.amenities,
        cancellation_rules=data.cancellation_rules,
        latitude=data.latitude,
        longitude=data.longitude,
        phone=data.phone or data.owner_phone,
        address_street=data.address_street,
        address_number=data.address_number,
        address_complement=data.address_complement,
        neighborhood=data.neighborhood,
        city=data.city,
        state=data.state,
        postal_code=data.postal_code,
        cover_image_url=data.cover_image_url,
        rating_average=0,
        rating_count=0,
        is_active=True,
        is_published=True,
        is_deleted=False
    )
    db.add(venue)
    await db.flush()

    # 6. Horários de funcionamento padrão (Seg a Dom 07h às 23h)
    for day in range(7):
        db.add(OperatingHour(venue_id=venue.id, day_of_week=day, open_time=time(7, 0), close_time=time(23, 0)))

    # 7. Contato de WhatsApp da arena, somente se informado
    contact_phone = data.phone or data.owner_phone
    if contact_phone:
        db.add(WhatsAppContact(
            venue_id=venue.id,
            department="Reservas",
            label=f"Atendimento {data.name}",
            phone_number=contact_phone,
            is_primary=True,
            is_active=True
        ))

    # 8. Mapeamento de normalização de esportes e superfícies
    sport_map = {
        "futebol": "FOOTBALL",
        "futebol society": "FOOTBALL",
        "society": "FOOTBALL",
        "football": "FOOTBALL",
        "beach tennis": "BEACH_TENNIS",
        "beach_tennis": "BEACH_TENNIS",
        "padel": "PADEL",
        "tênis": "TENNIS",
        "tenis": "TENNIS",
        "tennis": "TENNIS",
        "futsal": "FUTSAL",
        "vôlei": "SAND_VOLLEYBALL",
        "volei": "SAND_VOLLEYBALL",
        "vôlei de praia": "SAND_VOLLEYBALL",
        "volei de praia": "SAND_VOLLEYBALL",
        "vôlei de areia": "SAND_VOLLEYBALL",
        "volei de areia": "SAND_VOLLEYBALL",
        "volleyball": "VOLLEYBALL",
        "sand_volleyball": "SAND_VOLLEYBALL",
        "futevôlei": "FOOTVOLLEY",
        "futevolei": "FOOTVOLLEY",
        "footvolley": "FOOTVOLLEY",
        "basquete": "BASKETBALL",
        "basketball": "BASKETBALL",
    }
    surface_map = {
        "grama sintética": "SYNTHETIC_GRASS",
        "grama sintetica": "SYNTHETIC_GRASS",
        "grama": "NATURAL_GRASS",
        "areia": "SAND",
        "areia tratada": "SAND",
        "piso duro": "HARD_COURT",
        "rápida": "HARD_COURT",
        "saibro": "CLAY",
        "madeira": "PARQUET_WOOD",
        "vinil": "VINYL",
        "vidro e carpete": "SYNTHETIC_GRASS",
    }

    # 9. Criar quadras iniciais
    created_courts = []
    if data.courts and len(data.courts) > 0:
        for c_data in data.courts:
            clean_sport = sport_map.get(c_data.sport_type.strip().lower(), c_data.sport_type.upper().strip())
            clean_surface = surface_map.get(c_data.surface.strip().lower(), c_data.surface.strip())
            court = Court(
                venue_id=venue.id,
                name=c_data.name,
                sport_type=clean_sport,
                surface=clean_surface,
                is_indoor=c_data.is_indoor,
                default_hourly_rate=c_data.default_hourly_rate,
                discount_percentage=c_data.discount_percentage or Decimal("0.00"),
                promo_badge=c_data.promo_badge,
                promo_subtext=c_data.promo_subtext,
                is_active=True
            )
            db.add(court)
            await db.flush()
            if c_data.image_url:
                db.add(CourtImage(court_id=court.id, image_url=c_data.image_url, sort_order=0))
            created_courts.append(court)
    else:
        # Quadra inicial padrão caso nenhuma seja especificada
        court = Court(
            venue_id=venue.id,
            name="Quadra 1 — Principal",
            sport_type="FOOTBALL",
            sport_types="FOOTBALL",
            surface="SYNTHETIC_GRASS",
            is_indoor=False,
            default_hourly_rate=Decimal("0.00"),
            is_active=False  # rascunho: o gestor define preço e modalidade antes de ativar
        )
        db.add(court)
        await db.flush()
        if venue.cover_image_url:
            db.add(CourtImage(court_id=court.id, image_url=venue.cover_image_url, sort_order=0))
        created_courts.append(court)

    # 10. Inicializar Conta de Pagamento (Mercado Pago) da Arena (obrigatoriamente DISCONNECTED)
    existing_acc = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == venue.id))
    if not existing_acc.scalar_one_or_none():
        payment_account = VenuePaymentAccount(
            venue_id=venue.id,
            provider="MERCADOPAGO",
            status="DISCONNECTED",
            account_email=None,
            account_name=None,
            mp_user_id=None,
            encrypted_access_token=None,
            encrypted_refresh_token=None,
            public_key=None,
            live_mode=False,
            connected_at=None
        )
        db.add(payment_account)

    await db.commit()

    return {
        "id": venue.id,
        "name": venue.name,
        "slug": venue.slug,
        "cover_image_url": venue.cover_image_url,
        "owner_name": owner_user.full_name,
        "owner_email": owner_user.email,
        "courts_count": len(created_courts),
        "venue": {
            "id": venue.id,
            "name": venue.name,
            "slug": venue.slug
        },
        "message": f"Arena '{venue.name}' e dono '{owner_user.full_name}' cadastrados com sucesso!"
    }


@router.put("/venues/{venue_id}")
async def update_venue_details(
    venue_id: str,
    data: VenueUpdatePayload,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Atualiza fotos e dados de endereço/contato da arena.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    if data.name is not None:
        venue.name = data.name
    if data.description is not None:
        venue.description = data.description
    if data.phone is not None:
        venue.phone = data.phone
    if data.address_street is not None:
        venue.address_street = data.address_street
    if data.address_number is not None:
        venue.address_number = data.address_number
    if data.address_complement is not None:
        venue.address_complement = data.address_complement
    if data.neighborhood is not None:
        venue.neighborhood = data.neighborhood
    if data.city is not None:
        venue.city = data.city
    if data.state is not None:
        venue.state = data.state
    if data.postal_code is not None:
        venue.postal_code = data.postal_code
    if data.cover_image_url is not None:
        venue.cover_image_url = data.cover_image_url

    await db.commit()
    return {
        "id": venue.id,
        "name": venue.name,
        "cover_image_url": venue.cover_image_url,
        "message": f"Arena '{venue.name}' atualizada com sucesso!"
    }


@router.put("/courts/{court_id}/pricing")
async def update_court_pricing(
    court_id: str,
    data: CourtPricingUpdate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Altera valor da quadra, percentual de desconto (ex: 10%),
    badge promocional (ex: 'PROMO 10% OFF') e foto da quadra.
    """
    court_res = await db.execute(
        select(Court).where(Court.id == court_id).options(selectinload(Court.images))
    )
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")

    court.default_hourly_rate = data.default_hourly_rate
    court.discount_percentage = data.discount_percentage or Decimal("0.00")
    court.promo_badge = data.promo_badge
    court.promo_subtext = data.promo_subtext

    if data.image_url:
        if court.images and len(court.images) > 0:
            court.images[0].image_url = data.image_url
        else:
            db.add(CourtImage(court_id=court.id, image_url=data.image_url, sort_order=0))

    await db.commit()

    disc = float(court.discount_percentage or 0)
    base = float(court.default_hourly_rate)
    final_price = round(base * (1.0 - (disc / 100.0)), 2) if disc > 0 else base

    return {
        "id": court.id,
        "name": court.name,
        "default_hourly_rate": base,
        "discount_percentage": disc,
        "final_discounted_rate": final_price,
        "promo_badge": court.promo_badge,
        "promo_subtext": court.promo_subtext,
        "image_url": data.image_url or (court.images[0].image_url if court.images else None),
        "message": f"Preço e promoções da quadra '{court.name}' atualizados com sucesso! (Valor: R$ {base:.2f} com {disc:.0f}% OFF = R$ {final_price:.2f})"
    }


@router.post("/venues/{venue_id}/courts", status_code=status.HTTP_201_CREATED)
async def add_court_to_venue(
    venue_id: str,
    data: CourtPricingUpdate,
    name: str = Query("Nova Quadra", description="Nome da quadra"),
    sport_type: str = Query("FOOTBALL", description="Tipo de esporte"),
    surface: str = Query("SYNTHETIC_GRASS", description="Tipo de piso"),
    is_indoor: bool = Query(False, description="Coberta ou aberta"),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Adiciona uma nova quadra a uma arena existente.
    """
    venue_res = await db.execute(select(Venue).where(Venue.id == venue_id))
    venue = venue_res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    court = Court(
        venue_id=venue.id,
        name=name,
        sport_type=sport_type,
        surface=surface,
        is_indoor=is_indoor,
        default_hourly_rate=data.default_hourly_rate,
        discount_percentage=data.discount_percentage or Decimal("0.00"),
        promo_badge=data.promo_badge,
        promo_subtext=data.promo_subtext,
        is_active=True
    )
    db.add(court)
    await db.flush()

    if data.image_url:
        db.add(CourtImage(court_id=court.id, image_url=data.image_url, sort_order=0))

    await db.commit()
    return {
        "id": court.id,
        "name": court.name,
        "venue_id": venue.id,
        "message": f"Quadra '{court.name}' adicionada à arena '{venue.name}' com sucesso!"
    }


@router.get("/whatsapp-contacts", response_model=List[WhatsAppContactResponse])
async def list_admin_whatsapp_contacts(
    venue_id: Optional[str] = Query(None, description="Filtrar por arena específica (ou 'platform' para contatos gerais)"),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Lista todos os números de WhatsApp cadastrados (da plataforma e de arenas).
    """
    query = select(WhatsAppContact).order_by(WhatsAppContact.created_at.desc())
    if venue_id == "platform":
        query = query.where(WhatsAppContact.venue_id.is_(None))
    elif venue_id:
        query = query.where(WhatsAppContact.venue_id == venue_id)

    res = await db.execute(query)
    return res.scalars().all()


@router.post("/whatsapp-contacts", response_model=WhatsAppContactResponse, status_code=status.HTTP_201_CREATED)
async def create_admin_whatsapp_contact(
    data: WhatsAppContactCreate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Cadastra novo WhatsApp geral da plataforma (venue_id=None) ou para qualquer arena.
    """
    if data.is_primary:
        stmt = select(WhatsAppContact)
        if data.venue_id:
            stmt = stmt.where(WhatsAppContact.venue_id == data.venue_id)
        else:
            stmt = stmt.where(WhatsAppContact.venue_id.is_(None))
        res = await db.execute(stmt)
        for c in res.scalars().all():
            c.is_primary = False

    contact = WhatsAppContact(
        venue_id=data.venue_id,
        department=data.department or "Atendimento",
        label=data.label,
        phone_number=data.phone_number,
        custom_message=data.custom_message,
        is_primary=data.is_primary,
        is_active=data.is_active
    )
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return contact


@router.put("/whatsapp-contacts/{contact_id}", response_model=WhatsAppContactResponse)
async def update_admin_whatsapp_contact(
    contact_id: str,
    data: WhatsAppContactUpdate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Atualiza qualquer contato de WhatsApp.
    """
    res = await db.execute(select(WhatsAppContact).where(WhatsAppContact.id == contact_id))
    contact = res.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contato não encontrado.")

    if data.is_primary:
        stmt = select(WhatsAppContact).where(WhatsAppContact.id != contact.id)
        if contact.venue_id:
            stmt = stmt.where(WhatsAppContact.venue_id == contact.venue_id)
        else:
            stmt = stmt.where(WhatsAppContact.venue_id.is_(None))
        existing = await db.execute(stmt)
        for c in existing.scalars().all():
            c.is_primary = False

    update_dict = data.model_dump(exclude_unset=True)
    for field, value in update_dict.items():
        setattr(contact, field, value)

    await db.commit()
    await db.refresh(contact)
    return contact


@router.delete("/whatsapp-contacts/{contact_id}")
async def delete_admin_whatsapp_contact(
    contact_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Remove qualquer contato de WhatsApp.
    """
    res = await db.execute(select(WhatsAppContact).where(WhatsAppContact.id == contact_id))
    contact = res.scalar_one_or_none()
    if not contact:
        raise HTTPException(status_code=404, detail="Contato não encontrado.")

    await db.delete(contact)
    await db.commit()
    return {"success": True, "message": "Contato WhatsApp removido com sucesso."}


