import json
import secrets
import re
import string
import urllib.parse
import uuid
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit
from app.core.security import get_password_hash, require_roles
from app.models.arena_request import ArenaRequest
from app.models.organization import Organization, OrganizationMember
from app.models.payment import VenuePaymentAccount
from app.models.subscription import Plan, Subscription
from app.models.user import User
from app.models.venue import Court, OperatingHour, Venue, WhatsAppContact
from app.schemas.arena_request import (
    ArenaRequestCreate,
    ArenaRequestDecisionPayload,
    ArenaRequestRejectPayload,
    ArenaRequestResponse,
    ArenaRequestUpdate,
)
from app.services.mercadopago_service import encrypt_token

router = APIRouter(prefix="/arena-requests", tags=["Solicitações de Cadastro de Arenas"])

SUPPORT_PHONE_RAW = "+55 92 98492-3316"
SUPPORT_PHONE_CLEAN = "5592984923316"


def generate_request_number() -> str:
    """Gera um número de protocolo amigável e único: REQ-2026-XXXX"""
    digits = "".join(secrets.choice(string.digits) for _ in range(6))
    return f"REQ-{datetime.now(timezone.utc).year}-{digits}"


def generate_whatsapp_message_and_url(req: ArenaRequest, modalities: List[str]) -> tuple[str, str]:
    modalities_text = ", ".join(modalities) if modalities else "Geral / Poliesportiva"
    
    address_parts = []
    if req.address_street:
        part = req.address_street
        if req.address_number:
            part += f", {req.address_number}"
        address_parts.append(part)
    if req.neighborhood:
        address_parts.append(req.neighborhood)
    address_parts.append(f"{req.city} - {req.state}")
    full_address = " | ".join(address_parts)

    msg = (
        "Olá! Gostaria de cadastrar minha arena no ArenaGo 🏟️\n\n"
        f"📋 *Protocolo:* {req.request_number}\n"
        f"🏢 *Arena:* {req.arena_name}\n"
        f"👤 *Responsável:* {req.responsible_name}\n"
        f"📱 *WhatsApp:* {req.whatsapp}\n"
        f"✉️ *E-mail:* {req.email}\n"
        f"📄 *Documento:* {req.document_type} {req.document_number}\n"
        f"📍 *Localização:* {full_address}\n"
        f"⚽ *Modalidades:* {modalities_text}\n"
        f"🏟️ *Quantidade de Quadras:* {req.court_count}\n"
        f"⏰ *Horários:* {req.operating_hours_info or 'Segunda a Domingo (07h às 23h)'}\n"
    )
    if req.additional_notes:
        msg += f"💬 *Observações:* {req.additional_notes}\n"
    
    msg += "\nAguardo a análise e liberação do acesso à plataforma!"

    encoded = urllib.parse.quote(msg)
    url = f"https://wa.me/{SUPPORT_PHONE_CLEAN}?text={encoded}"
    return msg, url


def map_to_response(req: ArenaRequest) -> ArenaRequestResponse:
    try:
        modalities = json.loads(req.sports_modalities) if req.sports_modalities else []
        if isinstance(modalities, str):
            modalities = [modalities]
    except Exception:
        modalities = [s.strip() for s in (req.sports_modalities or "").split(",") if s.strip()]

    msg, wa_url = generate_whatsapp_message_and_url(req, modalities)

    return ArenaRequestResponse(
        id=req.id,
        request_number=req.request_number,
        status=req.status,
        responsible_name=req.responsible_name,
        email=req.email,
        whatsapp=req.whatsapp,
        document_type=req.document_type,
        document_number=req.document_number,
        arena_name=req.arena_name,
        description=req.description,
        postal_code=req.postal_code,
        address_street=req.address_street,
        address_number=req.address_number,
        address_complement=req.address_complement,
        neighborhood=req.neighborhood,
        city=req.city,
        state=req.state,
        sports_modalities=modalities,
        court_count=req.court_count,
        operating_hours_info=req.operating_hours_info,
        additional_notes=req.additional_notes,
        decision_notes=req.decision_notes,
        decided_at=req.decided_at,
        decided_by_user_id=req.decided_by_user_id,
        converted_venue_id=req.converted_venue_id,
        whatsapp_message=msg,
        whatsapp_url=wa_url,
        created_at=req.created_at,
        updated_at=req.updated_at,
    )


@router.post(
    "",
    response_model=ArenaRequestResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("arena-request", 5, 3600))],
)
async def submit_arena_request(
    data: ArenaRequestCreate,
    db: AsyncSession = Depends(get_db)
):
    """
    Público: Registra uma nova solicitação de cadastro de arena por um gestor/dono.
    Armazena os dados com status PENDENTE no PostgreSQL e retorna os detalhes com link wa.me.
    """
    # Gerar número de protocolo único
    req_number = generate_request_number()
    for _ in range(5):
        existing = await db.execute(select(ArenaRequest).where(ArenaRequest.request_number == req_number))
        if not existing.scalar_one_or_none():
            break
        req_number = generate_request_number()

    modalities_json = json.dumps(data.sports_modalities, ensure_ascii=False)

    new_request = ArenaRequest(
        request_number=req_number,
        status="PENDING",
        responsible_name=data.responsible_name.strip(),
        email=data.email.strip().lower(),
        whatsapp=re.sub(r"[^\d+]", "", data.whatsapp.strip()),
        document_type=data.document_type.upper().strip() if data.document_type else "CNPJ",
        document_number=re.sub(r"[^\d]", "", data.document_number.strip()) if data.document_number else None,
        arena_name=data.arena_name.strip(),
        description=data.description.strip() if data.description else None,
        postal_code=data.postal_code.strip() if data.postal_code else None,
        address_street=data.address_street.strip() if data.address_street else None,
        address_number=data.address_number.strip() if data.address_number else None,
        address_complement=data.address_complement.strip() if data.address_complement else None,
        neighborhood=data.neighborhood.strip() if data.neighborhood else None,
        city=data.city.strip() if data.city else "Manaus",
        state=data.state.strip().upper() if data.state else "AM",
        sports_modalities=modalities_json,
        court_count=data.court_count,
        operating_hours_info=(data.operating_hours_info or data.operating_hours_description or "").strip() or None,
        additional_notes=data.additional_notes.strip() if data.additional_notes else None,
    )

    db.add(new_request)
    await db.commit()
    await db.refresh(new_request)

    return map_to_response(new_request)


@router.get("", response_model=List[ArenaRequestResponse])
async def list_arena_requests(
    status_filter: Optional[str] = Query(None, description="Filtrar por status: PENDING, APPROVED, REJECTED ou ALL"),
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Lista todas as solicitações de cadastro recebidas.
    """
    query = select(ArenaRequest).order_by(ArenaRequest.created_at.desc())
    if status_filter and status_filter.upper() != "ALL":
        query = query.where(ArenaRequest.status == status_filter.upper())

    result = await db.execute(query)
    requests = result.scalars().all()
    return [map_to_response(r) for r in requests]


@router.get("/{request_id}", response_model=ArenaRequestResponse)
async def get_arena_request(
    request_id: str,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Obtém dados detalhados de uma solicitação de cadastro específica.
    """
    result = await db.execute(select(ArenaRequest).where(ArenaRequest.id == request_id))
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada.")
    return map_to_response(req)


@router.put("/{request_id}", response_model=ArenaRequestResponse)
async def update_arena_request(
    request_id: str,
    data: ArenaRequestUpdate,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Edita os dados de uma solicitação de cadastro antes ou após aprovação.
    """
    result = await db.execute(select(ArenaRequest).where(ArenaRequest.id == request_id))
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada.")

    update_dict = data.model_dump(exclude_unset=True)
    if "sports_modalities" in update_dict and update_dict["sports_modalities"] is not None:
        req.sports_modalities = json.dumps(update_dict["sports_modalities"], ensure_ascii=False)
        del update_dict["sports_modalities"]

    for k, v in update_dict.items():
        if hasattr(req, k):
            setattr(req, k, v)

    req.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(req)
    return map_to_response(req)


@router.post("/{request_id}/approve")
async def approve_arena_request(
    request_id: str,
    data: ArenaRequestDecisionPayload,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Aprova a solicitação e converte em uma Arena oficial e usuário Gestor.
    A arena é criada como ativa e publicada no Marketplace, sem duplicidades.
    """
    result = await db.execute(select(ArenaRequest).where(ArenaRequest.id == request_id))
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada.")

    if req.status == "APPROVED" and req.converted_venue_id:
        # Já convertida previamente
        v_check = await db.execute(select(Venue).where(Venue.id == req.converted_venue_id))
        existing_v = v_check.scalar_one_or_none()
        if existing_v:
            return {
                "success": True,
                "message": f"Esta solicitação já foi aprovada anteriormente. Arena: '{existing_v.name}'.",
                "venue_id": existing_v.id,
                "arena_name": existing_v.name,
                "already_approved": True
            }

    # 1. Gerar slug único
    clean_name = re.sub(r"[^a-z0-9]+", "-", req.arena_name.lower()).strip("-")
    base_slug = clean_name or f"arena-{uuid.uuid4().hex[:6]}"
    slug_check = await db.execute(select(Venue).where(Venue.slug == base_slug))
    if slug_check.scalar_one_or_none():
        base_slug = f"{base_slug}-{uuid.uuid4().hex[:4]}"

    # 2. Criar ou Recuperar Organização
    org = None
    if req.document_number:
        org_check = await db.execute(select(Organization).where(Organization.document_number == req.document_number))
        org = org_check.scalar_one_or_none()
    
    # Um documento já cadastrado não dá acesso à organização existente: só quem já é membro prossegue.
    already_member = False
    if org:
        member_check = await db.execute(
            select(OrganizationMember.id)
            .join(User, User.id == OrganizationMember.user_id)
            .where(OrganizationMember.organization_id == org.id, User.email == req.email)
        )
        already_member = member_check.first() is not None
        if not already_member:
            raise HTTPException(
                status_code=409,
                detail=f"O documento informado já pertence à organização '{org.name}'. Confirme a titularidade antes de aprovar."
            )

    if not org:
        org = Organization(
            name=f"{req.arena_name} Gestão Esportiva",
            document_number=req.document_number,
            phone=req.whatsapp,
            email=req.email
        )
        db.add(org)
        await db.flush()

    # 3. Criar ou Atualizar Usuário Gestor
    user_res = await db.execute(select(User).where(User.email == req.email))
    owner_user = user_res.scalar_one_or_none()
    
    generated_password = data.manager_password or secrets.token_urlsafe(12)
    is_new_user = False

    if owner_user:
        if owner_user.role == "PLAYER":
            owner_user.role = "MANAGER"
        if not owner_user.phone:
            owner_user.phone = req.whatsapp
    else:
        is_new_user = True
        owner_user = User(
            email=req.email,
            full_name=req.responsible_name,
            phone=req.whatsapp,
            hashed_password=get_password_hash(generated_password),
            role="MANAGER",
            is_active=True
        )
        db.add(owner_user)
        await db.flush()

    # Vincular na Organização (o mesmo dono pode aprovar uma segunda arena)
    if not already_member:
        db.add(OrganizationMember(organization_id=org.id, user_id=owner_user.id, role="MANAGER"))

    # 4. Assinatura SaaS Inicial com plano e condições contratuais selecionadas
    selected_tier = (data.plan_tier or "PRO").upper()
    plan_res = await db.execute(select(Plan).where(Plan.tier == selected_tier).limit(1))
    plan = plan_res.scalar_one_or_none()
    if not plan:
        plan_res = await db.execute(select(Plan).where(Plan.tier == "PRO").limit(1))
        plan = plan_res.scalar_one_or_none()

    if plan:
        now_dt = datetime.now(timezone.utc)
        trial_days = data.trial_days if data.trial_days is not None else (plan.trial_days or 0)
        trial_end = now_dt + timedelta(days=trial_days) if trial_days > 0 else None
        period_end = trial_end if trial_end else (now_dt + timedelta(days=30))
        mrr = data.custom_monthly_price if data.custom_monthly_price is not None else plan.monthly_price
        is_custom = (data.custom_monthly_price is not None) or (data.custom_commission_percentage is not None)

        # Evitar duplicidade de assinatura para a mesma organização
        sub_check = await db.execute(select(Subscription).where(Subscription.organization_id == org.id))
        sub = sub_check.scalar_one_or_none()
        if not sub:
            sub = Subscription(
                organization_id=org.id,
                plan_id=plan.id,
                status="ACTIVE",
                billing_cycle="MONTHLY",
                current_period_start=now_dt,
                current_period_end=period_end,
                trial_end_date=trial_end,
                mrr_amount=mrr,
                is_custom_contract=is_custom,
                custom_monthly_price=data.custom_monthly_price,
                custom_commission_percentage=data.custom_commission_percentage,
                custom_max_courts=None
            )
            db.add(sub)

    # 5. Criar a Arena no catálogo (Ativa, porém em Rascunho / DRAFT antes de publicação)
    venue = Venue(
        organization_id=org.id,
        name=req.arena_name,
        slug=base_slug,
        description=req.description,
        phone=req.whatsapp,
        address_street=req.address_street or "",
        address_number=req.address_number or "",
        address_complement=req.address_complement,
        neighborhood=req.neighborhood or "",
        city=req.city,
        state=req.state,
        postal_code=req.postal_code or "",
        cover_image_url=None,
        logo_url=None,
        amenities=None,
        cancellation_rules=None,
        rating_average=0,
        rating_count=0,
        is_active=True,
        is_published=False,  # DRAFT: Requer configuração e publicação pelo proprietário via checklist
        is_deleted=False
    )
    db.add(venue)
    await db.flush()

    # 6. Criar Horários de Funcionamento Padrão (07h às 23h, 60min para todos os dias)
    for day in range(7):
        db.add(OperatingHour(
            venue_id=venue.id,
            day_of_week=day,
            open_time=time(7, 0),
            close_time=time(23, 0),
            is_closed=False
        ))

    # 7. Criar Contato Oficial de WhatsApp da Arena
    db.add(WhatsAppContact(
        venue_id=venue.id,
        department="Reservas & Atendimento",
        label="WhatsApp Oficial da Arena",
        phone_number=req.whatsapp,
        custom_message=f"Olá! Gostaria de informações sobre horários na {req.arena_name}.",
        is_primary=True,
        is_active=True
    ))

    # 8. Criar Quadra Inicial Padrão em Rascunho ("Quadra 01", DRAFT)
    # Conforme V5: 1 quadra em rascunho sem informações fictícias, aguardando configuração real do proprietário.
    initial_court = Court(
        venue_id=venue.id,
        name="Quadra 01",
        sport_type="FOOTBALL",
        sport_types="FOOTBALL",
        surface="SYNTHETIC_GRASS",
        is_indoor=False,
        default_hourly_rate=Decimal("0.00"),
        discount_percentage=Decimal("0.00"),
        is_active=False  # DRAFT: Requer ativação do gestor após preencher preços e modalidades
    )
    db.add(initial_court)

    # 9. Inicializar Conta de Pagamento (Mercado Pago) da Arena (obrigatoriamente DISCONNECTED)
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

    # 10. Atualizar Status da Solicitação
    admin_id = payload.get("sub") if payload else None
    req.status = "APPROVED"
    req.converted_venue_id = venue.id
    req.decided_at = datetime.now(timezone.utc)
    req.decided_by_user_id = admin_id
    req.decision_notes = data.decision_notes or "Solicitação aprovada e arena ativada no SaaS."

    await db.commit()

    return {
        "success": True,
        "message": f"Solicitação aprovada com sucesso! A arena '{venue.name}' foi criada em rascunho (DRAFT) e vinculada ao gestor.",
        "venue_id": venue.id,
        "venue_slug": venue.slug,
        "arena_name": venue.name,
        "manager_email": owner_user.email,
        "manager_name": owner_user.full_name,
        "plan_tier": plan.tier if plan else "PRO",
        "temporary_password": generated_password if is_new_user else None,
        "is_published": False,
        "courts_created": 1
    }


@router.post("/{request_id}/reject")
async def reject_arena_request(
    request_id: str,
    data: ArenaRequestDecisionPayload,
    payload: dict = Depends(require_roles("SUPERADMIN")),
    db: AsyncSession = Depends(get_db)
):
    """
    SuperAdmin: Rejeita a solicitação de cadastro com justificativa.
    """
    result = await db.execute(select(ArenaRequest).where(ArenaRequest.id == request_id))
    req = result.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Solicitação não encontrada.")

    admin_id = payload.get("sub") if payload else None
    req.status = "REJECTED"
    req.decided_at = datetime.now(timezone.utc)
    req.decided_by_user_id = admin_id
    req.decision_notes = data.decision_notes or "Solicitação não atendeu aos critérios cadastrais da plataforma."

    await db.commit()

    return {
        "success": True,
        "message": f"A solicitação do protocolo {req.request_number} foi marcada como REJEITADA.",
        "status": "REJECTED",
        "decision_notes": req.decision_notes
    }
