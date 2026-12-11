from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
import logging
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import get_password_hash
from app.models.booking import Booking
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment
from app.models.subscription import Plan, Subscription
from app.models.user import User
from app.models.venue import Court, CourtImage, OperatingHour, Venue, WhatsAppContact

logger = logging.getLogger(__name__)


COMMERCIAL_PLANS_V4 = [
    {
        "tier": "START",
        "name": "Plano Start",
        "description": "Ideal para arenas iniciantes com até 2 quadras e isenção total de comissão por reserva.",
        "commercial_modality": "FIXED",
        "monthly_price": Decimal("99.90"),
        "max_courts": 2,
        "commission_percentage": Decimal("0.00"),
        "setup_fee": Decimal("0.00"),
        "trial_days": 14,
        "promo_months": 0,
        "features": "Até 2 quadras, 0% de comissão por reserva, Suporte WhatsApp, Painel financeiro, 14 dias grátis",
        "is_active": True
    },
    {
        "tier": "PRO",
        "name": "Plano Pro (Mais Popular)",
        "description": "Para centros esportivos consolidados com até 5 quadras e isenção total de comissão.",
        "commercial_modality": "FIXED",
        "monthly_price": Decimal("179.90"),
        "max_courts": 5,
        "commission_percentage": Decimal("0.00"),
        "setup_fee": Decimal("0.00"),
        "trial_days": 14,
        "promo_months": 0,
        "features": "Até 5 quadras, 0% de comissão por reserva, Gestão de mensalistas, Split Mercado Pago, Múltiplos operadores",
        "is_active": True
    },
    {
        "tier": "PREMIUM",
        "name": "Plano Premium",
        "description": "Para grandes complexos esportivos com quadras ilimitadas, relatórios DRE e 0% comissão.",
        "commercial_modality": "FIXED",
        "monthly_price": Decimal("299.90"),
        "max_courts": 999,
        "commission_percentage": Decimal("0.00"),
        "setup_fee": Decimal("0.00"),
        "trial_days": 14,
        "promo_months": 0,
        "features": "Quadras ilimitadas, 0% de comissão por reserva, Relatórios executivos e DRE, Suporte VIP prioritário",
        "is_active": True
    },
    {
        "tier": "FLEX",
        "name": "Plano Flex (Performance)",
        "description": "Mensalidade zero e comissão de 6% aplicada apenas sobre reservas realizadas.",
        "commercial_modality": "COMMISSION",
        "monthly_price": Decimal("0.00"),
        "max_courts": 999,
        "commission_percentage": Decimal("6.00"),
        "setup_fee": Decimal("0.00"),
        "trial_days": 0,
        "promo_months": 0,
        "features": "R$ 0 mensalidade fixa, Quadras ilimitadas, 6% de comissão sobre agendamentos pagos, Sem fidelidade",
        "is_active": True
    },
    {
        "tier": "FUNDADOR",
        "name": "Plano Fundador (Promocional)",
        "description": "Edição limitada: 30 dias grátis, até 4 quadras e 0% comissão com desconto de lançamento.",
        "commercial_modality": "FIXED",
        "monthly_price": Decimal("129.90"),
        "max_courts": 4,
        "commission_percentage": Decimal("0.00"),
        "setup_fee": Decimal("0.00"),
        "trial_days": 30,
        "promo_months": 6,
        "features": "Até 4 quadras, 0% de comissão, 30 dias de teste grátis, Condição garantida por 12 meses",
        "is_active": True
    }
]


async def ensure_flexible_commercial_plans(db: AsyncSession):
    for plan_info in COMMERCIAL_PLANS_V4:
        res = await db.execute(select(Plan).where(Plan.tier == plan_info["tier"]))
        existing = res.scalar_one_or_none()
        if not existing:
            new_plan = Plan(**plan_info)
            db.add(new_plan)
        else:
            existing.name = plan_info["name"]
            existing.description = plan_info["description"]
            existing.commercial_modality = plan_info["commercial_modality"]
            existing.monthly_price = plan_info["monthly_price"]
            existing.max_courts = plan_info["max_courts"]
            existing.commission_percentage = plan_info["commission_percentage"]
            existing.setup_fee = plan_info["setup_fee"]
            existing.trial_days = plan_info["trial_days"]
            existing.promo_months = plan_info["promo_months"]
            existing.features = plan_info["features"]
            existing.is_active = plan_info["is_active"]
    await db.commit()


async def seed_initial_data(db: AsyncSession):
    await ensure_flexible_commercial_plans(db)

    if settings.is_production:
        logger.info("Ambiente de produção: seeding de dados e usuários demonstrativos ignorado.")
        return

    # Verificar se já existem dados
    result = await db.execute(select(User).limit(1))
    if result.scalar_one_or_none():
        return

    logger.info("Populando dados iniciais do ArenaGo...")

    # 1. Usuários de Demonstração
    admin_user = User(
        email="admin@arenago.com.br",
        hashed_password=get_password_hash("admin123"),
        full_name="Administrador ArenaGo",
        phone="(11) 99999-0001",
        role="SUPERADMIN"
    )
    manager_user = User(
        email="gestor@beacharena.com.br",
        hashed_password=get_password_hash("arena123"),
        full_name="Carlos Gestor (Beach Arena)",
        phone="(11) 98888-0002",
        role="MANAGER"
    )
    player_user = User(
        email="jogador@arenago.com.br",
        hashed_password=get_password_hash("player123"),
        full_name="Lucas Silva",
        phone="(11) 97777-0003",
        role="PLAYER"
    )
    db.add_all([admin_user, manager_user, player_user])
    await db.flush()

    # 2. Planos SaaS
    plan_starter = Plan(tier="STARTER", name="Starter", monthly_price=Decimal("99.00"), max_courts=2, commission_percentage=Decimal("7.0"))
    plan_pro = Plan(tier="PRO", name="Professional", monthly_price=Decimal("199.00"), max_courts=5, commission_percentage=Decimal("5.0"))
    plan_business = Plan(tier="BUSINESS", name="Business", monthly_price=Decimal("349.00"), max_courts=12, commission_percentage=Decimal("4.0"))
    plan_enterprise = Plan(tier="ENTERPRISE", name="Enterprise", monthly_price=Decimal("699.00"), max_courts=50, commission_percentage=Decimal("2.5"))
    db.add_all([plan_starter, plan_pro, plan_business, plan_enterprise])
    await db.flush()

    # 3. Organização e Assinatura (Beach Arena Sports)
    org_beach = Organization(
        name="Beach Arena Sports Club",
        legal_name="Beach Arena Entretenimento Esportivo Ltda",
        document_number="12.345.678/0001-90",
        phone="(11) 3333-4444",
        email="contato@beacharena.com.br"
    )
    db.add(org_beach)
    await db.flush()

    membership = OrganizationMember(
        organization_id=org_beach.id,
        user_id=manager_user.id,
        role="MANAGER"
    )
    sub = Subscription(
        organization_id=org_beach.id,
        plan_id=plan_pro.id,
        status="ACTIVE",
        billing_cycle="MONTHLY",
        current_period_end=datetime.now(timezone.utc) + timedelta(days=30),
        mrr_amount=Decimal("199.00")
    )
    db.add_all([membership, sub])

    # 4. Venues & Courts
    # Arena 1: Beach Arena Itaim
    venue_beach = Venue(
        organization_id=org_beach.id,
        name="Beach Arena Itaim",
        slug="beach-arena-itaim",
        description="Complexo premium com quadras de areia aquecida, vestiários climatizados, bar gastronômico e estacionamento gratuito.",
        phone="(11) 98888-0002",
        address_street="Rua Clodomiro Amazonas",
        address_number="1150",
        neighborhood="Itaim Bibi",
        city="São Paulo",
        state="SP",
        postal_code="04537-002",
        latitude=-23.5855,
        longitude=-46.6800,
        cover_image_url="https://images.unsplash.com/photo-1592656094267-764a45160876?auto=format&fit=crop&w=800&q=80",
        rating_average=4.9,
        rating_count=128
    )
    db.add(venue_beach)
    await db.flush()

    # Horários de funcionamento
    for day in range(7):
        db.add(OperatingHour(venue_id=venue_beach.id, day_of_week=day, open_time=time(7, 0), close_time=time(23, 0)))

    court_1 = Court(
        venue_id=venue_beach.id,
        name="Quadra 1 — Beach Tennis Coberta",
        sport_type="BEACH_TENNIS",
        surface="SAND",
        is_indoor=True,
        default_hourly_rate=Decimal("120.00")
    )
    court_2 = Court(
        venue_id=venue_beach.id,
        name="Quadra 2 — Beach Tennis Externa",
        sport_type="BEACH_TENNIS",
        surface="SAND",
        is_indoor=False,
        default_hourly_rate=Decimal("100.00")
    )
    court_3 = Court(
        venue_id=venue_beach.id,
        name="Quadra 3 — Futevôlei Pro",
        sport_type="BEACH_TENNIS",
        surface="SAND",
        is_indoor=False,
        default_hourly_rate=Decimal("110.00")
    )
    db.add_all([court_1, court_2, court_3])
    await db.flush()

    contact_beach = WhatsAppContact(
        venue_id=venue_beach.id,
        department="Reservas & Recepção",
        label="Atendimento Beach Arena",
        phone_number="(11) 98888-0002",
        custom_message="Olá! Gostaria de informações sobre horários na Beach Arena Itaim.",
        is_primary=True,
        is_active=True
    )
    db.add(contact_beach)
    await db.flush()

    # Arena 2: Galaxy Sports Hub
    org_galaxy = Organization(
        name="Galaxy Sports Complex",
        document_number="98.765.432/0001-11",
        email="contato@galaxysports.com.br"
    )
    db.add(org_galaxy)
    await db.flush()

    venue_galaxy = Venue(
        organization_id=org_galaxy.id,
        name="Galaxy Futsal & Society Park",
        slug="galaxy-futsal-society",
        description="Melhor estrutura para futsal em parquet profissional e futebol society 7 society com grama padrão FIFA.",
        phone="(11) 3222-1111",
        address_street="Av. das Nações Unidas",
        address_number="4500",
        neighborhood="Pinheiros",
        city="São Paulo",
        state="SP",
        postal_code="05425-070",
        latitude=-23.5670,
        longitude=-46.6990,
        cover_image_url="https://images.unsplash.com/photo-1574629810360-7efbbe195018?auto=format&fit=crop&w=800&q=80",
        rating_average=4.8,
        rating_count=94
    )
    db.add(venue_galaxy)
    await db.flush()

    court_galaxy_futsal = Court(
        venue_id=venue_galaxy.id,
        name="Quadra Principal — Futsal Parquet",
        sport_type="FUTSAL",
        surface="PARQUET_WOOD",
        is_indoor=True,
        default_hourly_rate=Decimal("150.00")
    )
    court_galaxy_society = Court(
        venue_id=venue_galaxy.id,
        name="Campo Society 1 — Grama Sintética",
        sport_type="FOOTBALL",
        surface="SYNTHETIC_GRASS",
        is_indoor=False,
        default_hourly_rate=Decimal("180.00")
    )
    db.add_all([court_galaxy_futsal, court_galaxy_society])
    await db.flush()

    # 5. Reservas de Demonstração para hoje (reproduzindo o painel do gestor)
    today = datetime.now(timezone.utc).date()
    now_utc = datetime.now(timezone.utc)

    # 09:00 - 10:00 Quadra 2 (Beach Tennis)
    b1_start = datetime.combine(today, time(9, 0), tzinfo=timezone.utc)
    b1_end = datetime.combine(today, time(10, 0), tzinfo=timezone.utc)
    b1 = Booking(
        court_id=court_2.id,
        user_id=player_user.id,
        booking_type="ONLINE_SINGLE",
        start_time=b1_start,
        end_time=b1_end,
        total_amount=Decimal("100.00"),
        status="CONFIRMED",
        payment_method="PIX",
        payment_status="PAID",
        notes="Reserva avulsa confirmada via Pix"
    )

    # 11:00 - 12:00 Quadra 1
    b2_start = datetime.combine(today, time(11, 0), tzinfo=timezone.utc)
    b2_end = datetime.combine(today, time(12, 0), tzinfo=timezone.utc)
    b2 = Booking(
        court_id=court_1.id,
        user_id=player_user.id,
        booking_type="ONLINE_SINGLE",
        start_time=b2_start,
        end_time=b2_end,
        total_amount=Decimal("120.00"),
        status="CONFIRMED",
        payment_method="CREDIT_CARD",
        payment_status="PAID"
    )

    # 18:00 - 20:00 Quadra 1 (Mensalista)
    b3_start = datetime.combine(today, time(18, 0), tzinfo=timezone.utc)
    b3_end = datetime.combine(today, time(20, 0), tzinfo=timezone.utc)
    b3 = Booking(
        court_id=court_1.id,
        user_id=player_user.id,
        booking_type="MONTHLY_RECURRING",
        start_time=b3_start,
        end_time=b3_end,
        total_amount=Decimal("240.00"),
        status="CONFIRMED",
        payment_method="PIX",
        payment_status="PAID",
        notes="Turma Mensalista das Quintas"
    )

    db.add_all([b1, b2, b3])
    await db.commit()
    logger.info("Dados de demonstração do ArenaGo inseridos com sucesso!")

    # Garantir contato oficial da plataforma
    await seed_platform_contacts(db)


async def seed_platform_contacts(db: AsyncSession):
    """
    Garante que o contato oficial da Central de Atendimento do ArenaGo (+55 92 98492-3316)
    esteja cadastrado e ativo como canal geral da plataforma (venue_id=None).
    """
    try:
        stmt = select(WhatsAppContact).where(WhatsAppContact.venue_id.is_(None))
        result = await db.execute(stmt)
        existing = result.scalars().first()

        if not existing:
            logger.info("Criando contato oficial da Central de Atendimento ArenaGo (+55 92 98492-3316)...")
            platform_contact = WhatsAppContact(
                venue_id=None,
                department="Central de Atendimento",
                label="Suporte Oficial ArenaGo",
                phone_number="+55 92 98492-3316",
                custom_message="Olá, preciso de ajuda com o ArenaGo.",
                is_primary=True,
                is_active=True
            )
            db.add(platform_contact)
            await db.commit()
            logger.info("Central de Atendimento oficial registrada com sucesso!")
        elif "999998888" in existing.phone_number:
            logger.info("Atualizando contato provisório da plataforma para o número oficial (+55 92 98492-3316)...")
            existing.phone_number = "+55 92 98492-3316"
            existing.department = "Central de Atendimento"
            existing.label = "Suporte Oficial ArenaGo"
            existing.custom_message = "Olá, preciso de ajuda com o ArenaGo."
            existing.is_primary = True
            existing.is_active = True
            await db.commit()
            logger.info("Central de Atendimento atualizada com sucesso para +55 92 98492-3316!")
        else:
            logger.info(f"Contato oficial da plataforma já existe: {existing.phone_number} ({existing.department})")

    except Exception as e:
        logger.warning(f"Erro ao sincronizar contato oficial de WhatsApp: {e}")
        await db.rollback()


async def seed_venues_catalog(db: AsyncSession):
    """
    Garante que as arenas de Manaus (ARENA SHOW e ARENA EDGOL) estejam no banco,
    atendendo perfeitamente à experiência demonstrada nas referências.
    """
    try:
        # 1. Checa ou cria organização para Manaus
        stmt = select(Organization).where(Organization.name == "Arenas Manaus Sports")
        res = await db.execute(stmt)
        org = res.scalars().first()
        if not org:
            org = Organization(
                name="Arenas Manaus Sports",
                legal_name="Arenas Manaus Esportes e Eventos Ltda",
                document_number="34.567.890/0001-23",
                phone="+55 92 98492-3316",
                email="contato@arenasmanaus.com.br"
            )
            db.add(org)
            await db.flush()

        # 2. Arena Show
        stmt_show = select(Venue).where(Venue.slug == "arena-show")
        res_show = await db.execute(stmt_show)
        show = res_show.scalars().first()
        if not show:
            logger.info("Sincronizando ARENA SHOW (Manaus/AM)...")
            show = Venue(
                organization_id=org.id,
                name="ARENA SHOW",
                slug="arena-show",
                description="Arena Esportiva com campo society sintético e quadras de vôlei e Praça de Alimentação...",
                phone="+55 92 98492-3316",
                address_street="Avenida Natan Xavier",
                address_number="1685",
                neighborhood="Novo Aleixo",
                city="Manaus",
                state="AM",
                postal_code="69098-000",
                latitude=-3.0558,
                longitude=-59.9868,
                cover_image_url="https://images.unsplash.com/photo-1529900748604-07564a03e7a6?auto=format&fit=crop&w=800&q=80",
                rating_average=5.0,
                rating_count=3,
                is_active=True
            )
            db.add(show)
            await db.flush()

            for day in range(7):
                db.add(OperatingHour(venue_id=show.id, day_of_week=day, open_time=time(7, 0), close_time=time(23, 0)))

            c1 = Court(
                venue_id=show.id,
                name="Campo Rei Pelé - Society Coberto",
                sport_type="FOOTBALL",
                surface="SYNTHETIC_GRASS",
                is_indoor=True,
                default_hourly_rate=Decimal("120.00"),
                is_active=True
            )
            c2 = Court(
                venue_id=show.id,
                name="Quadra de Areia 1 - 8 x 16 m de jogo (Areia Coberta)",
                sport_type="BEACH_TENNIS",
                surface="SAND",
                is_indoor=True,
                default_hourly_rate=Decimal("60.00"),
                is_active=True
            )
            c3 = Court(
                venue_id=show.id,
                name="Quadra de Areia 2 - Beach Tennis e Futevôlei",
                sport_type="BEACH_TENNIS",
                surface="SAND",
                is_indoor=True,
                default_hourly_rate=Decimal("60.00"),
                is_active=True
            )
            db.add_all([c1, c2, c3])

            db.add(WhatsAppContact(
                venue_id=show.id,
                department="Reservas & Recepção",
                label="Atendimento Arena Show",
                phone_number="+55 92 98492-3316",
                custom_message="Olá! Vim pelo ArenaGo e quero agendar na ARENA SHOW.",
                is_primary=True,
                is_active=True
            ))

        # 3. Arena Edgol
        stmt_edgol = select(Venue).where(Venue.slug == "arena-edgol")
        res_edgol = await db.execute(stmt_edgol)
        edgol = res_edgol.scalars().first()
        if not edgol:
            logger.info("Sincronizando ARENA EDGOL (Manaus/AM)...")
            edgol = Venue(
                organization_id=org.id,
                name="ARENA EDGOL",
                slug="arena-edgol",
                description="Campo sintético e estrutura completa para eventos esportivos e confraternizações.",
                phone="+55 92 98492-3316",
                address_street="Rua Rita Gama Barros",
                address_number="10",
                neighborhood="Alvorada",
                city="Manaus",
                state="AM",
                postal_code="69040-000",
                latitude=-3.0800,
                longitude=-60.0350,
                cover_image_url="https://images.unsplash.com/photo-1574629810360-7efbbe195018?auto=format&fit=crop&w=800&q=80",
                rating_average=5.0,
                rating_count=7,
                is_active=True
            )
            db.add(edgol)
            await db.flush()

            for day in range(7):
                db.add(OperatingHour(venue_id=edgol.id, day_of_week=day, open_time=time(7, 0), close_time=time(23, 0)))

            ec1 = Court(
                venue_id=edgol.id,
                name="Campo Society 1",
                sport_type="FOOTBALL",
                surface="SYNTHETIC_GRASS",
                is_indoor=False,
                default_hourly_rate=Decimal("130.00"),
                is_active=True
            )
            ec2 = Court(
                venue_id=edgol.id,
                name="Campo Society 2",
                sport_type="FOOTBALL",
                surface="SYNTHETIC_GRASS",
                is_indoor=False,
                default_hourly_rate=Decimal("130.00"),
                is_active=True
            )
            db.add_all([ec1, ec2])

            db.add(WhatsAppContact(
                venue_id=edgol.id,
                department="Reservas",
                label="Atendimento Arena Edgol",
                phone_number="+55 92 98492-3316",
                custom_message="Olá! Vim pelo ArenaGo e quero agendar na ARENA EDGOL.",
                is_primary=True,
                is_active=True
            ))

        await db.commit()
    except Exception as e:
        logger.warning(f"Erro ao sincronizar catálogo de arenas: {e}")
        await db.rollback()


