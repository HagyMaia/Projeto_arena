from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy import and_, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.redis_client import DistributedLock
from app.models.booking import Booking, CourtBlock
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog
from app.models.subscription import Plan, Subscription
from app.models.venue import Court, Venue
from app.schemas.booking import BookingCreate
from app.services.mercadopago_service import MercadoPagoService, decrypt_token
from app.services.operating_hours_service import is_within_operating_hours
from app.services.realtime_service import RealtimeBroadcaster
from app.services.venue_time import venue_now_wall

# Tipos que confirmam a quadra sem pagamento online: exclusivos da equipe da arena.
COUNTER_BOOKING_TYPES = {"BALCAO_SINGLE", "OFFLINE_MANUAL", "IN_PERSON"}
MONTHLY_BOOKING_TYPES = {"MONTHLY_RECURRING", "RECURRING_MONTHLY"}
OPERATOR_BOOKING_TYPES = COUNTER_BOOKING_TYPES | MONTHLY_BOOKING_TYPES


async def enforce_booking_privileges(db: AsyncSession, payload: dict, data: BookingCreate) -> None:
    """
    Impede que um jogador confirme ou quite a própria reserva pelo corpo da requisição.
    Reservas de balcão, mensalistas e marcação de "pago" exigem vínculo com a arena da quadra.
    """
    wants_operator = (
        data.booking_type in OPERATOR_BOOKING_TYPES
        or bool(data.is_paid)
        or bool(data.is_covered_by_monthly_contract)
    )
    if not wants_operator or payload.get("role") == "SUPERADMIN":
        return
    if payload.get("role") in ("MANAGER", "EMPLOYEE"):
        member = await db.execute(
            select(OrganizationMember.id)
            .join(Venue, Venue.organization_id == OrganizationMember.organization_id)
            .join(Court, Court.venue_id == Venue.id)
            .where(Court.id == data.court_id, OrganizationMember.user_id == payload.get("sub"))
        )
        if member.first():
            return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Reservas de balcão, mensalistas e registro de pagamento são exclusivos da equipe da arena.",
    )


async def commission_rate(db: AsyncSession, organization_id: str) -> Decimal:
    """Comissão ArenaGo vigente (fração), conforme contrato customizado ou plano da organização."""
    sub = (await db.execute(
        select(Subscription).where(Subscription.organization_id == organization_id).options(selectinload(Subscription.plan))
    )).scalar_one_or_none()
    if not sub:
        return Decimal("0")
    if sub.is_custom_contract and sub.custom_commission_percentage is not None:
        pct = sub.custom_commission_percentage
    else:
        pct = sub.plan.commission_percentage if sub.plan and sub.plan.commission_percentage is not None else 0
    return Decimal(str(pct)) / Decimal("100")


async def expire_unpaid_bookings(db: AsyncSession) -> int:
    """
    Identifica reservas pendentes que ultrapassaram a janela de hold (ex: 10 minutos)
    e as marca como canceladas/expiradas, liberando o horário no calendário.
    """
    now = datetime.now(timezone.utc)
    stmt = (
        select(Booking)
        .where(
            Booking.status == "PENDING",
            Booking.expires_at.is_not(None),
            Booking.expires_at < now
        )
        .with_for_update(skip_locked=True)
        .options(
            selectinload(Booking.court)
            .selectinload(Court.venue)
            .selectinload(Venue.payment_account)
        )
    )
    result = await db.execute(stmt)
    expired_bookings = result.scalars().all()
    
    count = 0
    for b in expired_bookings:
        b.status = "CANCELLED"
        b.payment_status = "EXPIRED"
        
        # Se houver pagamento associado, marcar como expirado e invalidar no gateway
        pay_res = await db.execute(select(Payment).where(Payment.booking_id == b.id))
        payment = pay_res.scalar_one_or_none()
        if payment and payment.status == "PENDING":
            payment.status = "EXPIRED"
            if payment.mp_payment_id:
                venue_token = None
                if b.court and b.court.venue and b.court.venue.payment_account:
                    venue_token = decrypt_token(b.court.venue.payment_account.encrypted_access_token)
                try:
                    await MercadoPagoService.cancel_payment_on_gateway(payment.mp_payment_id, access_token=venue_token)
                except Exception:
                    pass
        
        # Registrar log de auditoria
        log = PaymentEventLog(
            booking_id=b.id,
            payment_id=payment.id if payment else None,
            event_type="BOOKING_EXPIRED_HOLD_RELEASED",
            payload=f"Reserva {b.id} expirou hold temporário de pagamento às {now.isoformat()}",
            status="SUCCESS"
        )
        db.add(log)
        count += 1

    if count > 0:
        await db.commit()
        for b in expired_bookings:
            venue_id = b.court.venue_id if b.court else None
            try:
                await RealtimeBroadcaster.broadcast(
                    "BOOKING_EXPIRED",
                    {
                        "booking_id": b.id,
                        "venue_id": venue_id,
                        "court_id": b.court_id,
                        "status": "AVAILABLE"
                    }
                )
            except Exception:
                pass

    return count


async def acquire_court_advisory_lock(db: AsyncSession, court_id: str) -> None:
    """
    Executa advisory lock transacional por quadra no PostgreSQL para serializar atomicamente
    concorrência de reservas e bloqueios. Em testes locais com SQLite, ignora ausência da função hashtext.
    """
    if not court_id:
        return
    try:
        await db.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:lock_key));"),
            {"lock_key": f"court_occupancy_{court_id}"}
        )
    except Exception as e:
        if "hashtext" in str(e).lower() or "no such function" in str(e).lower():
            pass
        else:
            raise


async def create_booking_with_lock(
    db: AsyncSession,
    user_id: str,
    data: BookingCreate
) -> Booking:
    """
    Cria uma reserva com segurança de concorrência:
    1. Executa expiração preventiva de holds antigos
    2. Obtém Lock Distribuído via Redis (evita race conditions)
    3. Valida se já existe reserva confirmada ou pendente válida
    4. Calcula o valor exato no backend (nunca confia no frontend)
    5. Registra a reserva e inicia o hold temporário de pagamento (10 minutos)
    """
    if data.start_time.tzinfo is None:
        data.start_time = data.start_time.replace(tzinfo=timezone.utc)
    if data.end_time.tzinfo is None:
        data.end_time = data.end_time.replace(tzinfo=timezone.utc)
    if data.start_time >= data.end_time:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O horário de início deve ser anterior ao de término."
        )

    # Expiração preventiva para liberar horários de holds vencidos
    await expire_unpaid_bookings(db)

    # 1. Advisory Lock Transacional compartilhado por quadra no PostgreSQL
    # Garante serialização atômica entre reservas, bloqueios, mensalistas e balcão em múltiplos workers
    await acquire_court_advisory_lock(db, data.court_id)

    # Lock Distribuído auxiliar via Redis (se disponível)
    lock_key = f"court:{data.court_id}:slot:{data.start_time.isoformat()}"
    async with DistributedLock(lock_key, ttl_seconds=15) as lock_acquired:
        if not lock_acquired:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Este horário está sendo reservado por outro usuário no momento. Tente novamente em alguns segundos."
            )

        # 2. Verificar se a quadra existe e está ativa
        result = await db.execute(
            select(Court)
            .where(Court.id == data.court_id, Court.is_active.is_(True))
            .options(
                selectinload(Court.venue)
                .selectinload(Venue.organization)
                .selectinload(Organization.subscription)
                .selectinload(Subscription.plan),
                selectinload(Court.venue).selectinload(Venue.operating_hours),
            )
        )
        court = result.scalar_one_or_none()
        if not court:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quadra não encontrada ou inativa.")

        # Reservas online: a arena precisa estar publicada, e o horário ser futuro e de funcionamento.
        # A equipe da arena pode lançar horários retroativos ou excepcionais no balcão.
        if data.booking_type not in OPERATOR_BOOKING_TYPES and court.venue:
            venue = court.venue
            if not venue.is_active or not venue.is_published or venue.is_deleted:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Esta arena não está recebendo reservas online no momento."
                )
            if data.start_time <= venue_now_wall(venue):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Este horário já passou. Escolha um horário futuro."
                )
            if not is_within_operating_hours(venue.operating_hours, data.start_time, data.end_time):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="O horário escolhido está fora do funcionamento da arena."
                )

        # 3. Verificar sobreposição no banco de dados (ACID check)
        # Ignora reservas canceladas ou pendentes cujo tempo de hold expirou
        now = datetime.now(timezone.utc)
        overlap_query = select(Booking).where(
            Booking.court_id == data.court_id,
            or_(
                Booking.status == "CONFIRMED",
                and_(
                    Booking.status == "PENDING",
                    or_(Booking.expires_at.is_(None), Booking.expires_at > now)
                )
            ),
            or_(
                and_(Booking.start_time <= data.start_time, Booking.end_time > data.start_time),
                and_(Booking.start_time < data.end_time, Booking.end_time >= data.end_time),
                and_(Booking.start_time >= data.start_time, Booking.end_time <= data.end_time)
            )
        )
        existing_result = await db.execute(overlap_query)
        if existing_result.scalars().first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A quadra selecionada já possui uma reserva confirmada ou em andamento neste horário."
            )

        # 3.1. Verificar bloqueios administrativos de quadra (manutenção / eventos)
        block_query = select(CourtBlock).where(
            CourtBlock.court_id == data.court_id,
            or_(
                and_(CourtBlock.start_time <= data.start_time, CourtBlock.end_time > data.start_time),
                and_(CourtBlock.start_time < data.end_time, CourtBlock.end_time >= data.end_time),
                and_(CourtBlock.start_time >= data.start_time, CourtBlock.end_time <= data.end_time)
            )
        )
        block_result = await db.execute(block_query)
        existing_block = block_result.scalars().first()
        if existing_block:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A quadra está bloqueada para manutenção ou evento: {existing_block.reason or 'Bloqueio administrativo'}."
            )

        # 4. Calcular valor total seguro pelo backend com descontos oficiais
        duration_hours = Decimal((data.end_time - data.start_time).total_seconds() / 3600.0)
        base_rate = court.default_hourly_rate
        discount_pct = court.discount_percentage or Decimal("0.00")
        effective_rate = base_rate * (Decimal("1.00") - (discount_pct / Decimal("100.00")))
        total_amount = round(effective_rate * duration_hours, 2)

        # 5. Separação rigorosa dos ciclos de vida da reserva e do pagamento:
        # - Reserva presencial de balcão é confirmada para a quadra, mas payment_status só é PAID se o operador efetivamente registrou o pagamento.
        # - Mensalistas têm horário confirmado, mas cobrança vinculada ao ciclo do contrato mensal (sem duplicidade).
        # - Reservas online têm hold de 10 min e só são PAID após webhook oficial do gateway.
        booking_type = data.booking_type or "ONLINE_SINGLE"
        is_counter = booking_type in COUNTER_BOOKING_TYPES
        is_monthly = booking_type in MONTHLY_BOOKING_TYPES
        is_covered_by_plan = bool(getattr(data, "is_covered_by_monthly_contract", False))
        is_explicitly_paid = bool(getattr(data, "is_paid", False))

        if is_counter:
            booking_status = "CONFIRMED"
            expires_at = None
            if is_explicitly_paid:
                payment_status = "PAID"
                paid_at = datetime.now(timezone.utc)
            else:
                payment_status = "PENDING"
                paid_at = None
        elif is_monthly:
            booking_status = "CONFIRMED"
            expires_at = None
            if is_explicitly_paid or is_covered_by_plan:
                payment_status = "PAID"
                paid_at = datetime.now(timezone.utc)
            else:
                payment_status = "PENDING"
                paid_at = None
        else:
            booking_status = "PENDING"
            payment_status = "PENDING"
            expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
            paid_at = None

        new_booking = Booking(
            court_id=data.court_id,
            user_id=user_id,
            booking_type=booking_type,
            start_time=data.start_time,
            end_time=data.end_time,
            total_amount=total_amount,
            status=booking_status,
            payment_method=data.payment_method or ("CASH_AT_VENUE" if is_counter else "PIX"),
            payment_status=payment_status,
            sport_type=getattr(data, "sport_type", None) or court.sport_type,
            notes=data.notes,
            customer_name=((data.customer_name or "").strip() or None) if booking_type in OPERATOR_BOOKING_TYPES else None,
            customer_phone=((data.customer_phone or "").strip() or None) if booking_type in OPERATOR_BOOKING_TYPES else None,
            expires_at=expires_at
        )
        db.add(new_booking)
        try:
            await db.flush()
        except IntegrityError:
            # Última linha de defesa: restrição GiST de exclusão no PostgreSQL
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A quadra selecionada já possui uma reserva confirmada ou em andamento neste horário."
            )

        # 6. Criar registro financeiro correspondente com taxa de comissão dinâmica
        # Evita duplicidade de comissões/receita quando a reserva é coberta por plano mensalista já contratado
        fee_rate = Decimal("0.00")
        if is_covered_by_plan:
            fee_rate = Decimal("0.00")
        else:
            # Consultar comissão comercial do plano ou contrato customizado da arena
            org = court.venue.organization if (court.venue and court.venue.organization) else None
            sub = org.subscription if org else None

            if sub and sub.is_custom_contract and sub.custom_commission_percentage is not None:
                fee_rate = Decimal(str(sub.custom_commission_percentage)) / Decimal("100")
            elif sub and sub.plan and sub.plan.commission_percentage is not None:
                fee_rate = Decimal(str(sub.plan.commission_percentage)) / Decimal("100")
            else:
                fee_rate = Decimal("0.00")

        # Se comissão for 0% (Planos START, PRO, PREMIUM, FUNDADOR), a taxa da plataforma é estritamente R$ 0,00
        if fee_rate <= Decimal("0.00"):
            platform_fee = Decimal("0.00")
        else:
            platform_fee = round(total_amount * fee_rate, 2)

        net_amount = total_amount - platform_fee
        payment = Payment(
            booking_id=new_booking.id,
            venue_id=court.venue_id,
            amount=total_amount,
            platform_fee=platform_fee,
            gateway_fee=Decimal("0.00"),
            net_venue_amount=net_amount,
            payment_method=new_booking.payment_method,
            status=payment_status,
            paid_at=paid_at,
            expires_at=expires_at
        )
        db.add(payment)
        
        # Log de auditoria
        event_name = (
            "BOOKING_CREATED_CONFIRMED_PAID" if payment_status == "PAID"
            else ("BOOKING_CREATED_CONFIRMED_UNPAID" if is_counter or is_monthly else "BOOKING_CREATED_PENDING_HOLD")
        )
        event_payload = (
            f"Reserva confirmada e paga para {court.name} - R${total_amount} ({booking_type})"
            if payment_status == "PAID"
            else (
                f"Reserva confirmada com pagamento pendente para {court.name} - R${total_amount} ({booking_type})"
                if is_counter or is_monthly
                else f"Hold temporário criado para {court.name} - R${total_amount} até {expires_at.isoformat()}"
            )
        )
        log = PaymentEventLog(
            booking_id=new_booking.id,
            payment_id=payment.id,
            event_type=event_name,
            payload=event_payload,
            status="SUCCESS"
        )
        db.add(log)

        await db.commit()
        await db.refresh(new_booking)

        return new_booking
