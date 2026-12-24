import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, text
from sqlalchemy.orm import selectinload

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token, get_password_hash
from app.main import app
from app.models.booking import Booking
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment
from app.models.subscription import Plan, Subscription
from app.models.user import User
from app.models.venue import Court, Venue
from app.schemas.booking import BookingCreate
from app.services.booking_service import create_booking_with_lock


@pytest.mark.asyncio
async def test_v4_commercial_plans_seeded_and_configured():
    """Valida que todos os planos comerciais flexíveis da V4 estão presentes no banco com as configurações exatas."""
    async with AsyncSessionLocal() as session:
        res = await session.execute(select(Plan))
        plans = {p.tier: p for p in res.scalars().all()}

        # 1. Validar existência dos planos
        for tier in ["START", "PRO", "PREMIUM", "FLEX", "FUNDADOR"]:
            assert tier in plans, f"Plano {tier} deve estar cadastrado"

        # 2. START: R$ 99,90, 0% comissão, até 2 quadras
        start = plans["START"]
        assert Decimal(str(start.monthly_price)) == Decimal("99.90")
        assert Decimal(str(start.commission_percentage)) == Decimal("0.00")
        assert start.max_courts == 2
        assert start.trial_days == 14

        # 3. PRO: R$ 199,90, 0% comissão, até 5 quadras
        pro = plans["PRO"]
        assert Decimal(str(pro.monthly_price)) == Decimal("199.90")
        assert Decimal(str(pro.commission_percentage)) == Decimal("0.00")
        assert pro.max_courts == 5

        # 4. PREMIUM: R$ 299,90, 0% comissão, quadras ilimitadas (>= 900)
        premium = plans["PREMIUM"]
        assert Decimal(str(premium.monthly_price)) == Decimal("299.90")
        assert Decimal(str(premium.commission_percentage)) == Decimal("0.00")
        assert premium.max_courts >= 900

        # 5. FLEX: R$ 0,00 mensalidade, 6% comissão sobre reservas
        flex = plans["FLEX"]
        assert Decimal(str(flex.monthly_price)) == Decimal("0.00")
        assert Decimal(str(flex.commission_percentage)) == Decimal("6.00")
        assert flex.commercial_modality == "COMMISSION"

        # 6. FUNDADOR: R$ 159,90, 0% comissão, 30 dias de trial
        fundador = plans["FUNDADOR"]
        assert Decimal(str(fundador.monthly_price)) == Decimal("159.90")
        assert Decimal(str(fundador.commission_percentage)) == Decimal("0.00")
        assert fundador.trial_days == 30


@pytest.mark.asyncio
async def test_v4_dynamic_commission_calculation_zero_percent():
    """Valida que para arenas em planos com 0% de comissão, a taxa da plataforma é estritamente R$ 0,00."""
    async with AsyncSessionLocal() as session:
        # Obter quadra ativa vinculada a organização com plano 0% (PRO ou START)
        court_res = await session.execute(
            select(Court)
            .where(Court.is_active.is_(True))
            .options(
                selectinload(Court.venue)
                .selectinload(Venue.organization)
                .selectinload(Organization.subscription)
                .selectinload(Subscription.plan)
            )
            .limit(1)
        )
        court = court_res.scalar_one_or_none()
        assert court is not None, "Deve existir ao menos uma quadra ativa"

        # Garantir que a organização do teste esteja em plano com 0% de comissão
        sub = court.venue.organization.subscription
        plan_pro_res = await session.execute(select(Plan).where(Plan.tier == "PRO"))
        plan_pro = plan_pro_res.scalar_one_or_none()
        assert plan_pro is not None

        if sub:
            sub.plan_id = plan_pro.id
            sub.is_custom_contract = False
            sub.custom_commission_percentage = None
            await session.commit()

        # Obter usuário para a reserva
        user_res = await session.execute(select(User).limit(1))
        user = user_res.scalar_one()

        future_start = (datetime.now(timezone.utc) + timedelta(days=210)).replace(hour=10, minute=0, second=0, microsecond=0)
        future_end = future_start + timedelta(hours=1)

        # Limpar reserva prévia se existir
        await session.execute(
            delete(Booking).where(Booking.court_id == court.id, Booking.start_time == future_start)
        )
        await session.commit()

        booking_data = BookingCreate(
            court_id=court.id,
            start_time=future_start,
            end_time=future_end,
            payment_method="PIX",
            notes="Teste V4 Comissão 0%"
        )

        booking = await create_booking_with_lock(session, user.id, booking_data)

        # Buscar o pagamento associado
        pay_res = await session.execute(select(Payment).where(Payment.booking_id == booking.id))
        payment = pay_res.scalar_one()

        # Validação estrita: 0% comissão -> taxa estritamente R$ 0.00
        assert payment.platform_fee == Decimal("0.00"), f"Taxa da plataforma esperada R$ 0.00, obtido: {payment.platform_fee}"
        assert payment.net_venue_amount == payment.amount, "Valor líquido da arena deve ser 100% do total da reserva"


@pytest.mark.asyncio
async def test_v4_dynamic_commission_calculation_flex_plan():
    """Valida que arenas no plano FLEX (6% comissão) pagam taxa proporcional exata."""
    async with AsyncSessionLocal() as session:
        court_res = await session.execute(
            select(Court)
            .where(Court.is_active.is_(True))
            .options(
                selectinload(Court.venue)
                .selectinload(Venue.organization)
                .selectinload(Organization.subscription)
            )
            .limit(1)
        )
        court = court_res.scalar_one()

        # Obter plano FLEX
        flex_res = await session.execute(select(Plan).where(Plan.tier == "FLEX"))
        plan_flex = flex_res.scalar_one()

        sub = court.venue.organization.subscription
        assert sub is not None
        original_plan_id = sub.plan_id
        original_is_custom = sub.is_custom_contract

        try:
            # Alternar temporariamente para FLEX
            sub.plan_id = plan_flex.id
            sub.is_custom_contract = False
            sub.custom_commission_percentage = None
            await session.commit()

            user_res = await session.execute(select(User).limit(1))
            user = user_res.scalar_one()

            future_start = (datetime.now(timezone.utc) + timedelta(days=211)).replace(hour=11, minute=0, second=0, microsecond=0)
            future_end = future_start + timedelta(hours=1)

            await session.execute(
                delete(Booking).where(Booking.court_id == court.id, Booking.start_time == future_start)
            )
            await session.commit()

            booking_data = BookingCreate(
                court_id=court.id,
                start_time=future_start,
                end_time=future_end,
                payment_method="PIX",
                notes="Teste V4 Plano Flex"
            )

            booking = await create_booking_with_lock(session, user.id, booking_data)

            pay_res = await session.execute(select(Payment).where(Payment.booking_id == booking.id))
            payment = pay_res.scalar_one()

            expected_fee = round(payment.amount * Decimal("0.06"), 2)
            assert payment.platform_fee == expected_fee, f"Taxa da plataforma esperada R$ {expected_fee}, obtida: {payment.platform_fee}"
            assert payment.net_venue_amount == (payment.amount - expected_fee)
        finally:
            # Restaurar plano anterior
            sub.plan_id = original_plan_id
            sub.is_custom_contract = original_is_custom
            await session.commit()


@pytest.mark.asyncio
async def test_v4_custom_contract_override():
    """Valida que contratos especiais personalizados sobrepõem as regras gerais do plano da arena."""
    async with AsyncSessionLocal() as session:
        court_res = await session.execute(
            select(Court)
            .where(Court.is_active.is_(True))
            .options(
                selectinload(Court.venue)
                .selectinload(Venue.organization)
                .selectinload(Organization.subscription)
            )
            .limit(1)
        )
        court = court_res.scalar_one()

        sub = court.venue.organization.subscription
        assert sub is not None

        original_is_custom = sub.is_custom_contract
        original_custom_comm = sub.custom_commission_percentage

        try:
            # Configurar contrato especial negociado diretamente com 2.5% de comissão
            sub.is_custom_contract = True
            sub.custom_commission_percentage = Decimal("2.50")
            await session.commit()

            user_res = await session.execute(select(User).limit(1))
            user = user_res.scalar_one()

            future_start = (datetime.now(timezone.utc) + timedelta(days=212)).replace(hour=15, minute=0, second=0, microsecond=0)
            future_end = future_start + timedelta(hours=1)

            await session.execute(
                delete(Booking).where(Booking.court_id == court.id, Booking.start_time == future_start)
            )
            await session.commit()

            booking_data = BookingCreate(
                court_id=court.id,
                start_time=future_start,
                end_time=future_end,
                payment_method="CREDIT_CARD",
                notes="Teste V4 Contrato Personalizado 2.5%"
            )

            booking = await create_booking_with_lock(session, user.id, booking_data)

            pay_res = await session.execute(select(Payment).where(Payment.booking_id == booking.id))
            payment = pay_res.scalar_one()

            expected_fee = round(payment.amount * Decimal("0.025"), 2)
            assert payment.platform_fee == expected_fee, f"Taxa da plataforma esperada R$ {expected_fee}, obtida: {payment.platform_fee}"
            assert payment.net_venue_amount == (payment.amount - expected_fee)
        finally:
            sub.is_custom_contract = original_is_custom
            sub.custom_commission_percentage = original_custom_comm
            await session.commit()


@pytest.mark.asyncio
async def test_v4_registration_strictly_player_role():
    """Valida que novos cadastros públicos recebem obrigatoriamente role PLAYER e rejeitam escalonamento de privilégios."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        unique_email = f"player_v4_security_{datetime.now().timestamp()}@arenago.com.br"
        
        # Tentativa de auto-atribuição de SUPERADMIN
        payload = {
            "email": unique_email,
            "password": "SenhaForteSegura@2026",
            "full_name": "Jogador Segurança V4",
            "phone": "(11) 98765-4321",
            "role": "SUPERADMIN"
        }

        response = await ac.post("/api/v1/auth/register", json=payload)
        assert response.status_code == 201, f"Registro falhou: {response.text}"
        data = response.json()

        # O retorno e o banco devem ter role estritamente PLAYER
        assert data["role"] == "PLAYER", f"Role esperado PLAYER, recebido: {data['role']}"

        async with AsyncSessionLocal() as session:
            user_db = (await session.execute(select(User).where(User.email == unique_email))).scalar_one()
            assert user_db.role == "PLAYER", "Privilégio não deve ter sido escalonado no PostgreSQL"


@pytest.mark.asyncio
async def test_v4_superadmin_plan_and_contract_apis():
    """Valida as rotas do SuperAdmin para listagem de planos e personalização de contratos."""
    # Obter token de SuperAdmin
    async with AsyncSessionLocal() as session:
        admin_res = await session.execute(select(User).where(User.role == "SUPERADMIN").limit(1))
        admin = admin_res.scalar_one_or_none()
        assert admin is not None, "Deve existir ao menos um SuperAdmin no banco"
        admin_token = create_access_token(admin.id, role=admin.role)

        # Obter uma assinatura para teste
        sub_res = await session.execute(select(Subscription).limit(1))
        sub = sub_res.scalar_one_or_none()
        assert sub is not None, "Deve existir ao menos uma assinatura"
        sub_id = sub.id

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        headers = {"Authorization": f"Bearer {admin_token}"}

        # 1. Listar planos
        plans_res = await ac.get("/api/v1/admin/plans", headers=headers)
        assert plans_res.status_code == 200
        plans_data = plans_res.json()
        assert len(plans_data) >= 5
        tiers = [p["tier"] for p in plans_data]
        assert "START" in tiers and "FLEX" in tiers

        # 2. Atualizar contrato da assinatura
        contract_payload = {
            "is_custom_contract": True,
            "custom_monthly_price": 249.90,
            "custom_commission_percentage": 3.0,
            "custom_max_courts": 8,
            "due_day": 15,
            "status": "ACTIVE"
        }
        # Piorar preço ou comissão exige proposta aceita pela arena
        worse = await ac.patch(f"/api/v1/admin/subscriptions/{sub_id}/contract", json=contract_payload, headers=headers)
        assert worse.status_code == 409
        contract_payload.update(custom_monthly_price=149.90, custom_commission_percentage=0)
        update_res = await ac.patch(f"/api/v1/admin/subscriptions/{sub_id}/contract", json=contract_payload, headers=headers)
        assert update_res.status_code == 200
        contract_data = update_res.json()
        assert contract_data["is_custom_contract"] is True
        assert contract_data["custom_monthly_price"] == 149.90
        assert contract_data["custom_commission_percentage"] == 0
        assert contract_data["custom_max_courts"] == 8
        assert contract_data["due_day"] == 15


@pytest.mark.asyncio
async def test_v4_google_auth_cryptographic_verification(monkeypatch):
    """Valida a validação criptográfica do Google OAuth e garantia de papel PLAYER para novos usuários."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # 1. Rejeição de requisição sem credential
        res_empty = await ac.post("/api/v1/auth/google", json={})
        assert res_empty.status_code == 422  # Pydantic validation error

        # 2. Rejeição de token forjado ou inválido
        res_fake = await ac.post("/api/v1/auth/google", json={"credential": "token_forjado_sem_assinatura"})
        assert res_fake.status_code in (400, 401)

        # 3. Simulação de resposta legítima validada pelos servidores do Google
        unique_google_sub = f"google_sub_{int(datetime.now().timestamp())}"
        unique_google_email = f"atleta_google_{int(datetime.now().timestamp())}@arenago.com.br"
        mock_google_claims = {
            "iss": "accounts.google.com",
            "sub": unique_google_sub,
            "email": unique_google_email,
            "email_verified": "true",
            "name": "Atleta Google Teste",
            "picture": "https://lh3.googleusercontent.com/a/test",
            "exp": int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp())
        }

        from app.api.v1.endpoints import auth
        async def mock_verify(credential: str):
            return mock_google_claims

        monkeypatch.setattr(auth, "verify_google_credential", mock_verify)

        # Autenticação com credencial verificada
        res_success = await ac.post("/api/v1/auth/google", json={"credential": "valid_mock_jwt_token.a.b"})
        assert res_success.status_code == 200, f"Falha no login Google: {res_success.text}"
        data = res_success.json()
        assert data["email"] == unique_google_email
        assert data["full_name"] == "Atleta Google Teste"
        assert data["role"] == "PLAYER", "Novo usuário Google deve receber estritamente papel PLAYER"
        assert "access_token" in data

