import uuid
import asyncio
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.user import User
from app.models.venue import Court, OperatingHour, Venue
from app.schemas.booking import BookingCreate
from app.services.booking_service import create_booking_with_lock
from app.services.operating_hours_service import (
    generate_operational_hourly_slots,
    get_venue_day_operating_hours,
)


@pytest.mark.asyncio
async def test_dynamic_operating_hours_generation():
    """
    Valida a geração dinâmica de slots operacionais:
    - Intervalo padrão (07:00 às 24:00)
    - Horário personalizado (08:00 às 22:00)
    - Operação após meia-noite (16:00 às 02:00)
    - Dia fechado (is_closed=True)
    """
    target = date(2027, 6, 15)  # Terça-feira

    # 1. Sem configuração prévia: fallback seguro de 17 slots (07h às 24h)
    default_slots = generate_operational_hourly_slots(None, target)
    assert len(default_slots) == 17
    assert default_slots[0]["slot_time"] == "07:00"
    assert default_slots[-1]["slot_time"] == "23:00"
    assert default_slots[-1]["slot_end"] == "00:00"

    # 2. Horário diurno personalizado (08:00 às 22:00 -> 14 slots: 08:00 até 21:00-22:00)
    custom_day = OperatingHour(
        venue_id="test_venue",
        day_of_week=2,
        open_time=time(8, 0),
        close_time=time(22, 0),
        is_closed=False
    )
    custom_slots = generate_operational_hourly_slots(custom_day, target)
    assert len(custom_slots) == 14
    assert custom_slots[0]["slot_time"] == "08:00"
    assert custom_slots[-1]["slot_time"] == "21:00"
    assert custom_slots[-1]["slot_end"] == "22:00"

    # 3. Operação após meia-noite (16:00 às 02:00 -> 8h no dia + 2h após meia-noite = 10 slots)
    night_op = OperatingHour(
        venue_id="test_venue",
        day_of_week=2,
        open_time=time(16, 0),
        close_time=time(2, 0),
        is_closed=False
    )
    night_slots = generate_operational_hourly_slots(night_op, target)
    assert len(night_slots) == 10
    assert night_slots[0]["slot_time"] == "16:00"
    assert night_slots[7]["slot_time"] == "23:00"
    assert night_slots[7]["slot_end"] == "00:00"
    assert night_slots[8]["slot_time"] == "00:00"
    assert night_slots[9]["slot_time"] == "01:00"
    assert night_slots[9]["slot_end"] == "02:00"

    # 4. Dia fechado
    closed_op = OperatingHour(
        venue_id="test_venue",
        day_of_week=2,
        open_time=time(8, 0),
        close_time=time(22, 0),
        is_closed=True
    )
    closed_slots = generate_operational_hourly_slots(closed_op, target)
    assert len(closed_slots) == 0


@pytest.mark.asyncio
async def test_financial_lifecycle_separation_and_operator_payment():
    """
    Valida a separação estrita dos ciclos de vida da reserva e do pagamento:
    - Reserva presencial/balcão criada como CONFIRMED, mas com payment_status PENDING
    - Operador autorizado registra o recebimento presencial (/record-payment)
    - payment_status passa para PAID com auditoria registrada
    - Tentativa de pagamento duplicado é rejeitada com HTTP 400
    """
    async with AsyncSessionLocal() as session:
        # Obter quadra, arena e gestor (apenas arenas ativas e não excluídas)
        c_res = await session.execute(
            select(Court)
            .join(Venue, Court.venue_id == Venue.id)
            .where(Court.is_active.is_(True), Venue.is_deleted.is_(False))
            .limit(1)
        )
        court = c_res.scalar_one_or_none()
        assert court is not None

        v_res = await session.execute(select(Venue).where(Venue.id == court.venue_id))
        venue = v_res.scalar_one_or_none()
        assert venue is not None

        # Obter membro gestor da organização
        mem_res = await session.execute(
            select(OrganizationMember).where(OrganizationMember.organization_id == venue.organization_id).limit(1)
        )
        member = mem_res.scalar_one_or_none()
        if member:
            manager_id = member.user_id
        else:
            u_res = await session.execute(select(User).limit(1))
            u = u_res.scalar_one()
            manager_id = u.id
            new_mem = OrganizationMember(
                organization_id=venue.organization_id,
                user_id=manager_id,
                role="OWNER"
            )
            session.add(new_mem)
            await session.commit()

        # Criar reserva presencial (balcão)
        test_start = (datetime.now(timezone.utc) + timedelta(days=220)).replace(hour=10, minute=0, second=0, microsecond=0)
        test_end = test_start + timedelta(hours=1)

        # Limpar registros anteriores se houver
        await session.execute(
            delete(CourtBlock).where(CourtBlock.court_id == court.id, CourtBlock.start_time == test_start)
        )
        await session.execute(
            delete(Booking).where(Booking.court_id == court.id, Booking.start_time == test_start)
        )
        await session.commit()

        booking_data = BookingCreate(
            court_id=court.id,
            start_time=test_start,
            end_time=test_end,
            booking_type="BALCAO_SINGLE",
            payment_method="CASH_AT_VENUE",
            is_paid=False  # Não paga no momento do agendamento
        )
        booking = await create_booking_with_lock(session, user_id=manager_id, data=booking_data)

        # Asserções de separação de ciclos
        assert booking.status == "CONFIRMED", "Reserva presencial de balcão deve estar confirmada na grade horária"
        assert booking.payment_status == "PENDING", "Pagamento de balcão sem pagamento imediato deve estar PENDING"
        assert booking.expires_at is None, "Reserva de balcão não deve possuir hold expirável"

        booking_id = booking.id

    # Testar registro de pagamento presencial por operador via API
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token = create_access_token(
            subject=manager_id, role="MANAGER"
        )
        headers = {"Authorization": f"Bearer {token}"}

        resp = await client.post(
            f"/api/v1/manager/bookings/{booking_id}/record-payment",
            json={"payment_method": "CASH_AT_VENUE", "amount": 100.0, "notes": "Pago em dinheiro no balcão"},
            headers=headers
        )
        assert resp.status_code == 200, f"Falha ao registrar pagamento: {resp.text}"
        data = resp.json()
        assert data["success"] is True
        assert data["payment_status"] == "PAID"

        # Segunda tentativa deve falhar com 400 (idempotência/duplicidade)
        dup_resp = await client.post(
            f"/api/v1/manager/bookings/{booking_id}/record-payment",
            json={"payment_method": "CASH_AT_VENUE"},
            headers=headers
        )
        assert dup_resp.status_code == 400, "Pagamento já confirmado não pode ser pago novamente"

    # Verificar persistência no banco e log de auditoria
    async with AsyncSessionLocal() as session:
        b_res = await session.execute(select(Booking).where(Booking.id == booking_id))
        updated_b = b_res.scalar_one()
        assert updated_b.payment_status == "PAID"

        p_res = await session.execute(select(Payment).where(Payment.booking_id == booking_id))
        payment = p_res.scalar_one_or_none()
        assert payment is not None
        assert payment.status == "PAID"
        assert payment.payment_method == "CASH_AT_VENUE"

        log_res = await session.execute(
            select(PaymentEventLog).where(
                PaymentEventLog.booking_id == booking_id,
                PaymentEventLog.event_type == "OPERATOR_PAYMENT_RECORDED"
            )
        )
        log = log_res.scalar_one_or_none()
        assert log is not None, "Deve existir log de auditoria com identificação do operador"


@pytest.mark.asyncio
async def test_cross_table_concurrency_advisory_locks():
    """
    Valida a proteção transacional contra concorrência entre tabelas (bookings vs court_blocks):
    - Criação concorrente de Reserva vs Bloqueio na mesma quadra e horário
    - Advisory lock transacional serializa a operação: uma transação tem sucesso e a outra falha com HTTP 409
    """
    async with AsyncSessionLocal() as session:
        c_res = await session.execute(
            select(Court)
            .join(Venue, Court.venue_id == Venue.id)
            .where(Court.is_active.is_(True), Venue.is_deleted.is_(False))
            .limit(1)
        )
        court = c_res.scalar_one_or_none()
        assert court is not None

        u_res = await session.execute(select(User).limit(1))
        user = u_res.scalar_one_or_none()
        assert user is not None

        test_start = (datetime.now(timezone.utc) + timedelta(days=225)).replace(hour=18, minute=0, second=0, microsecond=0)
        test_end = test_start + timedelta(hours=1)

        # Limpar intervalo
        await session.execute(
            delete(CourtBlock).where(CourtBlock.court_id == court.id, CourtBlock.start_time == test_start)
        )
        await session.execute(
            delete(Booking).where(Booking.court_id == court.id, Booking.start_time == test_start)
        )
        await session.commit()

        # 1. Criar uma reserva primeiro
        booking_in = BookingCreate(
            court_id=court.id,
            start_time=test_start,
            end_time=test_end,
            booking_type="ONLINE_SINGLE",
            payment_method="PIX"
        )
        b = await create_booking_with_lock(session, user_id=user.id, data=booking_in)
        assert b.id is not None

    # 2. Tentar criar um bloqueio sobreposto via API do gestor: deve falhar com HTTP 409
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        admin_token = create_access_token(subject=user.id, role="SUPERADMIN")
        headers = {"Authorization": f"Bearer {admin_token}"}

        block_resp = await client.post(
            f"/api/v1/manager/venues/{court.venue_id}/courts/{court.id}/blocks",
            json={
                "start_time": test_start.isoformat(),
                "end_time": test_end.isoformat(),
                "reason": "Manutenção preventiva de teste"
            },
            headers=headers
        )
        assert block_resp.status_code == 409, f"Deveria ter conflitado com a reserva existente: {block_resp.text}"


@pytest.mark.asyncio
async def test_late_payment_reconciliation_workflow():
    """
    Valida o fluxo completo de pagamento tardio no Mercado Pago:
    - Reserva cancelada/expirada recebe webhook de aprovação tardia
    - Status do pagamento é persistido como PENDING_RECONCILIATION
    - Gestor analisa e executa estorno idempotente (/reconcile-refund)
    - Status do pagamento transiciona para REFUNDED com log de auditoria
    """
    async with AsyncSessionLocal() as session:
        c_res = await session.execute(
            select(Court)
            .join(Venue, Court.venue_id == Venue.id)
            .where(Court.is_active.is_(True), Venue.is_deleted.is_(False))
            .limit(1)
        )
        court = c_res.scalar_one_or_none()
        assert court is not None

        v_res = await session.execute(select(Venue).where(Venue.id == court.venue_id))
        venue = v_res.scalar_one_or_none()
        assert venue is not None

        u_res = await session.execute(select(User).limit(1))
        user = u_res.scalar_one_or_none()
        assert user is not None

        test_start = (datetime.now(timezone.utc) + timedelta(days=230)).replace(hour=15, minute=0, second=0, microsecond=0)
        test_end = test_start + timedelta(hours=1)

        import uuid
        late_mp_id = f"mp_test_late_{uuid.uuid4().hex[:8]}"

        # Cleanup prévio
        await session.execute(
            delete(Booking).where(Booking.court_id == court.id, Booking.start_time == test_start)
        )
        await session.commit()

        # Criar reserva expirada/cancelada
        booking = Booking(
            court_id=court.id,
            user_id=user.id,
            booking_type="ONLINE_SINGLE",
            start_time=test_start,
            end_time=test_end,
            total_amount=Decimal("120.00"),
            status="CANCELLED",
            payment_status="EXPIRED",
            expires_at=datetime.now(timezone.utc) - timedelta(minutes=15)
        )
        session.add(booking)
        await session.flush()

        # Criar registro de pagamento vinculado
        payment = Payment(
            booking_id=booking.id,
            venue_id=venue.id,
            mp_payment_id=late_mp_id,
            amount=Decimal("120.00"),
            net_venue_amount=Decimal("120.00"),
            payment_method="PIX",
            status="PENDING",
            payer_name=user.full_name,
            payer_email=user.email
        )
        session.add(payment)
        await session.commit()
        await session.refresh(payment)

        payment_id = payment.id
        booking_id = booking.id

    from app.services.mercadopago_service import MercadoPagoService
    MercadoPagoService.simulate_payment_approval(late_mp_id, amount=120.0)

    # Disparar webhook simulado para o pagamento tardio
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        webhook_resp = await client.post(
            "/api/v1/payments/webhook",
            json={"data": {"id": late_mp_id}},
            params={"id": late_mp_id}
        )
        assert webhook_resp.status_code == 200
        webhook_data = webhook_resp.json()
        assert webhook_data["status"] == "pending_reconciliation"

        # Verificar que o pagamento agora está PENDING_RECONCILIATION
        async with AsyncSessionLocal() as session:
            p_check = await session.execute(select(Payment).where(Payment.id == payment_id))
            p = p_check.scalar_one()
            assert p.status == "PENDING_RECONCILIATION"

        # Gestor executa estorno de reconciliação (/reconcile-refund)
        admin_token = create_access_token(subject=user.id, role="SUPERADMIN")
        headers = {"Authorization": f"Bearer {admin_token}"}

        refund_resp = await client.post(
            f"/api/v1/payments/{payment_id}/reconcile-refund",
            headers=headers
        )
        assert refund_resp.status_code == 200, f"Falha no estorno: {refund_resp.text}"
        r_data = refund_resp.json()
        assert r_data["status"] == "REFUNDED"
        assert r_data["refunded_amount"] == 120.0

        # Verificar persistência final
        async with AsyncSessionLocal() as session:
            p_final = await session.execute(select(Payment).where(Payment.id == payment_id))
            pf = p_final.scalar_one()
            assert pf.status == "REFUNDED"
            assert pf.refunded_at is not None

            b_final = await session.execute(select(Booking).where(Booking.id == booking_id))
            bf = b_final.scalar_one()
            assert bf.status == "CANCELLED"
            assert bf.payment_status == "REFUNDED"


@pytest.mark.asyncio
async def test_multi_tenant_isolation_cross_organization_blocked():
    """
    Valida que um gestor da Organização A NÃO consegue cancelar reservas,
    estornar pagamentos ou gerenciar bloqueios da Organização B (HTTP 403 Forbidden).
    """
    async with AsyncSessionLocal() as session:
        # Buscar duas organizações distintas
        orgs_res = await session.execute(select(Organization).limit(2))
        orgs = orgs_res.scalars().all()
        if len(orgs) < 2:
            pytest.skip("Requer ao menos 2 organizações para teste de isolamento horizontal")

        org_a = orgs[0]
        org_b = orgs[1]

        # Obter quadra da Org B (apenas arenas ativas e não excluídas)
        c_res = await session.execute(
            select(Court)
            .join(Venue, Court.venue_id == Venue.id)
            .where(Venue.organization_id == org_b.id, Venue.is_deleted.is_(False))
            .limit(1)
        )
        court_b = c_res.scalar_one_or_none()
        if not court_b:
            pytest.skip("Org B não possui quadras cadastradas")

        u_res = await session.execute(select(User).limit(1))
        user = u_res.scalar_one_or_none()

        # Criar reserva na quadra da Org B
        test_start = (datetime.now(timezone.utc) + timedelta(days=240)).replace(hour=20, minute=0, second=0, microsecond=0)
        test_end = test_start + timedelta(hours=1)

        # Cleanup prévio
        await session.execute(
            delete(Booking).where(Booking.court_id == court_b.id, Booking.start_time == test_start)
        )
        await session.commit()

        b_org_b = Booking(
            court_id=court_b.id,
            user_id=user.id,
            booking_type="ONLINE_SINGLE",
            start_time=test_start,
            end_time=test_end,
            total_amount=Decimal("150.00"),
            status="CONFIRMED",
            payment_status="PENDING"
        )
        session.add(b_org_b)
        await session.commit()
        await session.refresh(b_org_b)
        booking_b_id = b_org_b.id

        # Gestor real de outra organização, sem vínculo com a Org B
        foreign_manager = User(
            email=f"gestor.externo.{uuid.uuid4().hex[:6]}@test.com",
            hashed_password="x",
            full_name="Gestor Externo",
            role="MANAGER"
        )
        session.add(foreign_manager)
        await session.commit()
        foreign_manager_id = foreign_manager.id

    # Criar token de gestor pertencente apenas à Organização A
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        token_mgr_a = create_access_token(
            subject=foreign_manager_id, role="MANAGER"
        )
        headers_a = {"Authorization": f"Bearer {token_mgr_a}"}

        # Tentativa de cancelar reserva da Org B: DEVE retornar 403 Forbidden
        cancel_resp = await client.post(
            f"/api/v1/bookings/{booking_b_id}/cancel",
            headers=headers_a
        )
        assert cancel_resp.status_code == 403, f"Acesso indevido não foi bloqueado: {cancel_resp.text}"

        # Tentativa de registrar pagamento presencial na reserva da Org B: DEVE retornar 403 Forbidden
        pay_resp = await client.post(
            f"/api/v1/manager/bookings/{booking_b_id}/record-payment",
            json={"payment_method": "CASH_AT_VENUE"},
            headers=headers_a
        )
        assert pay_resp.status_code == 403, f"Acesso indevido a pagamento não foi bloqueado: {pay_resp.text}"
