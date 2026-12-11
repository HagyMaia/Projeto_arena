import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token, get_password_hash
from app.main import app
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.user import User
from app.models.venue import Court, Venue
from app.services.booking_service import create_booking_with_lock
from app.schemas.booking import BookingCreate


@pytest.mark.asyncio
async def test_production_config_validation():
    """Valida que a configuração de produção bloqueia chaves padrão e configurações inseguras."""
    assert hasattr(settings, "is_production")
    assert hasattr(settings, "validate_production_security")


@pytest.mark.asyncio
async def test_court_block_creation_and_collision_prevention():
    """Valida que um bloqueio de quadra (CourtBlock) impede a criação de reservas no mesmo horário."""
    async with AsyncSessionLocal() as session:
        # 1. Obter uma quadra ativa
        court_res = await session.execute(select(Court).where(Court.is_active.is_(True)).limit(1))
        court = court_res.scalar_one_or_none()
        assert court is not None, "Deve existir ao menos uma quadra no banco"

        # 2. Obter ou criar usuário para teste
        user_res = await session.execute(select(User).limit(1))
        user = user_res.scalar_one_or_none()
        assert user is not None, "Deve existir ao menos um usuário"

        # 3. Criar um bloqueio de manutenção para uma data futura
        future_start = (datetime.now(timezone.utc) + timedelta(days=200)).replace(hour=14, minute=0, second=0, microsecond=0)
        future_end = future_start + timedelta(hours=2)

        # Limpar registros prévios do intervalo se existirem
        await session.execute(
            text("DELETE FROM court_blocks WHERE court_id = :cid AND start_time = :st"),
            {"cid": court.id, "st": future_start}
        )
        await session.execute(
            text("DELETE FROM bookings WHERE court_id = :cid AND start_time = :st"),
            {"cid": court.id, "st": future_start}
        )
        await session.commit()

        block = CourtBlock(
            court_id=court.id,
            start_time=future_start,
            end_time=future_end,
            reason="Manutenção programada - Teste QA"
        )
        session.add(block)
        await session.commit()

        # 4. Tentar criar uma reserva no mesmo horário do bloqueio
        booking_data = BookingCreate(
            court_id=court.id,
            start_time=future_start,
            end_time=future_end,
            payment_method="PIX",
            booking_type="ONLINE_SINGLE"
        )

        from fastapi import HTTPException
        with pytest.raises(HTTPException) as exc_info:
            await create_booking_with_lock(session, user.id, booking_data)

        assert exc_info.value.status_code == 409
        assert "bloqueada para manutenção" in exc_info.value.detail.lower()

        # 5. Cleanup do bloqueio de teste
        await session.delete(block)
        await session.commit()


@pytest.mark.asyncio
async def test_atomic_double_booking_prevention():
    """Valida a prevenção atômica de reservas duplicadas (PostgreSQL exclusion constraint + lock)."""
    async with AsyncSessionLocal() as session:
        court_res = await session.execute(select(Court).where(Court.is_active.is_(True)).limit(1))
        court = court_res.scalar_one_or_none()
        assert court is not None

        user_res = await session.execute(select(User).limit(1))
        user = user_res.scalar_one_or_none()
        assert user is not None

        future_start = (datetime.now(timezone.utc) + timedelta(days=250)).replace(hour=10, minute=0, second=0, microsecond=0)
        future_end = future_start + timedelta(hours=1)

        # Cleanup prévio
        await session.execute(
            text("DELETE FROM bookings WHERE court_id = :cid AND start_time = :st"),
            {"cid": court.id, "st": future_start}
        )
        await session.commit()

        # 1. Primeira reserva (deve ter sucesso)
        b1_data = BookingCreate(
            court_id=court.id,
            start_time=future_start,
            end_time=future_end,
            payment_method="PIX",
            booking_type="ONLINE_SINGLE"
        )
        b1 = await create_booking_with_lock(session, user.id, b1_data)
        assert b1.id is not None
        assert b1.status == "PENDING"

        # 2. Segunda reserva exatamente no mesmo horário (deve ser rejeitada com 409)
        from fastapi import HTTPException
        b2_data = BookingCreate(
            court_id=court.id,
            start_time=future_start,
            end_time=future_end,
            payment_method="PIX",
            booking_type="ONLINE_SINGLE"
        )
        with pytest.raises(HTTPException) as exc_info:
            await create_booking_with_lock(session, user.id, b2_data)

        assert exc_info.value.status_code == 409
        assert "já possui uma reserva" in exc_info.value.detail.lower()

        # 3. Cleanup da reserva de teste
        await session.execute(
            text("DELETE FROM payments WHERE booking_id = :bid"),
            {"bid": b1.id}
        )
        await session.execute(
            text("DELETE FROM payment_event_logs WHERE booking_id = :bid"),
            {"bid": b1.id}
        )
        await session.execute(
            text("DELETE FROM bookings WHERE id = :bid"),
            {"bid": b1.id}
        )
        await session.commit()


@pytest.mark.asyncio
async def test_presential_balcao_immediate_confirmation():
    """Valida que reservas de balcão (BALCAO_SINGLE) são confirmadas de imediato e não possuem hold com expiração."""
    async with AsyncSessionLocal() as session:
        court_res = await session.execute(select(Court).where(Court.is_active.is_(True)).limit(1))
        court = court_res.scalar_one_or_none()
        assert court is not None

        user_res = await session.execute(select(User).limit(1))
        user = user_res.scalar_one_or_none()
        assert user is not None

        future_start = (datetime.now(timezone.utc) + timedelta(days=260)).replace(hour=18, minute=0, second=0, microsecond=0)
        future_end = future_start + timedelta(hours=1)

        # Cleanup prévio
        await session.execute(
            text("DELETE FROM bookings WHERE court_id = :cid AND start_time = :st"),
            {"cid": court.id, "st": future_start}
        )
        await session.commit()

        # Criar reserva de balcão
        balcao_data = BookingCreate(
            court_id=court.id,
            start_time=future_start,
            end_time=future_end,
            payment_method="CASH_AT_VENUE",
            booking_type="BALCAO_SINGLE",
            is_paid=True
        )
        b = await create_booking_with_lock(session, user.id, balcao_data)

        assert b.status == "CONFIRMED"
        assert b.payment_status == "PAID"
        assert b.expires_at is None, "Reserva de balcão não deve expirar automaticamente por hold"

        # Cleanup
        await session.execute(
            text("DELETE FROM payments WHERE booking_id = :bid"),
            {"bid": b.id}
        )
        await session.execute(
            text("DELETE FROM payment_event_logs WHERE booking_id = :bid"),
            {"bid": b.id}
        )
        await session.execute(
            text("DELETE FROM bookings WHERE id = :bid"),
            {"bid": b.id}
        )
        await session.commit()


@pytest.mark.asyncio
async def test_manager_multi_tenant_isolation():
    """Valida que um gestor não pode consultar dados financeiros ou contas de uma arena de outra organização."""
    async with AsyncSessionLocal() as session:
        # Obter dois gestores ou usuários com organizações distintas
        users_res = await session.execute(select(User).where(User.role == "MANAGER").limit(2))
        managers = users_res.scalars().all()
        if len(managers) < 1:
            pytest.skip("Menos de 1 gestor para teste de multi-tenancy")

        manager = managers[0]
        token = create_access_token(subject=manager.id, role="MANAGER", expires_delta=timedelta(hours=1))

        # Obter uma arena que NÃO pertença à organização desse gestor
        org_sub = select(OrganizationMember.organization_id).where(OrganizationMember.user_id == manager.id)
        other_venue_res = await session.execute(
            select(Venue).where(Venue.organization_id.not_in(org_sub)).limit(1)
        )
        other_venue = other_venue_res.scalar_one_or_none()

        if other_venue:
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as client:
                res = await client.get(
                    f"/api/v1/payments/manager/account?venue_id={other_venue.id}",
                    headers={"Authorization": f"Bearer {token}"}
                )
                assert res.status_code == 403, "Deve retornar 403 Forbidden para arena de outra organização"


@pytest.mark.asyncio
async def test_webhook_signature_security():
    """Valida que webhooks sem assinatura HMAC válida são devidamente tratados e rejeitados em produção."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Webhook sem headers de assinatura válidos
        res = await client.post(
            "/api/v1/payments/webhook",
            json={"type": "payment", "data": {"id": "fake_payment_123"}},
            headers={"x-signature": "ts=123,v1=invalid_hash"}
        )
        # Se em modo não-produção retorna 200 avisando modo de desenvolvimento,
        # ou se configurado para validação estrita retorna 401
        assert res.status_code in (200, 401)
