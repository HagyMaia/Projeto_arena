from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.models.booking import Booking, CourtBlock
from app.models.media import MediaAsset
from app.models.subscription import Plan
from app.models.venue import Court, OperatingHour, Venue, WhatsAppContact
from app.schemas.booking import SlotAvailability
from app.services.venue_time import venue_now_wall, venue_today
from app.services.operating_hours_service import (
    generate_operational_hourly_slots,
    get_venue_day_operating_hours,
)
from app.schemas.venue import (
    CourtResponse,
    CourtSchedule,
    CourtScheduleSlot,
    VenueResponse,
    VenueScheduleResponse,
    WhatsAppContactResponse,
    parse_court_sport_types,
)

from app.services.plan_service import get_subscription, is_suspended, on_sale

router = APIRouter(prefix="/venues", tags=["Marketplace de Arenas & Quadras"])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.get("", response_model=List[VenueResponse])
async def list_venues(
    sport: Optional[str] = Query(None, description="Filtrar por esporte: FOOTBALL, FUTSAL, BEACH_TENNIS, etc."),
    city: Optional[str] = Query(None, description="Filtrar por cidade"),
    surface: Optional[str] = Query(None, description="Tipo de piso"),
    is_indoor: Optional[bool] = Query(None, description="Apenas cobertas ou externas"),
    max_price: Optional[Decimal] = Query(None, description="Preço máximo por hora"),
    db: AsyncSession = Depends(get_db)
):
    query = select(Venue).where(
        Venue.is_active.is_(True),
        Venue.is_published.is_(True),
        Venue.is_deleted.is_(False)
    ).options(
        selectinload(Venue.courts).selectinload(Court.images)
    )

    if city:
        query = query.where(Venue.city.ilike(f"%{city}%"))

    result = await db.execute(query)
    venues = result.scalars().all()

    filtered_venues = []
    for v in venues:
        matched_courts = []
        seen_court_ids = set()
        for c in v.courts:
            if not c.is_active or c.id in seen_court_ids:
                continue
            seen_court_ids.add(c.id)
            if sport:
                c_sports = [s.upper() for s in parse_court_sport_types(c.sport_type, getattr(c, "sport_types", None))]
                if sport.upper() not in c_sports:
                    continue
            if surface and c.surface.upper() != surface.upper():
                continue
            if is_indoor is not None and c.is_indoor != is_indoor:
                continue
            if max_price is not None and c.default_hourly_rate > max_price:
                continue
            matched_courts.append(c)

        if (sport or surface or is_indoor is not None or max_price is not None):
            if matched_courts:
                v.courts = matched_courts
                filtered_venues.append(v)
        else:
            v.courts = matched_courts
            filtered_venues.append(v)

    return filtered_venues


@router.get("/{id_or_slug}/schedule", response_model=VenueScheduleResponse)
async def get_venue_schedule(
    id_or_slug: str,
    target_date: Optional[date] = Query(None, description="Data no formato AAAA-MM-DD (padrão hoje)"),
    date: Optional[date] = Query(None, description="Alias para target_date"),
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna a grade horária completa da arena e de todas as suas quadras
    para a data informada, sincronizada em tempo real com o banco de dados.
    """
    target_date = target_date or date

    query = select(Venue).where(
        (Venue.id == id_or_slug) | (Venue.slug == id_or_slug)
    ).options(
        selectinload(Venue.courts).selectinload(Court.images),
        selectinload(Venue.operating_hours)
    )
    
    result = await db.execute(query)
    venue = result.scalar_one_or_none()
    if not venue or not venue.is_active or venue.is_deleted:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")
    if not venue.is_published:
        raise HTTPException(status_code=404, detail="Esta arena está em modo rascunho e não está publicada no marketplace.")

    target_date = target_date or venue_today(venue)
    now_wall = venue_now_wall(venue)
    now_utc = datetime.now(timezone.utc)
    day_start = datetime.combine(target_date, time(0, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(target_date + timedelta(days=1), time(23, 59, 59), tzinfo=timezone.utc)

    # Buscar reservas e bloqueios ativos de todas as quadras da arena para o dia
    court_ids = [c.id for c in venue.courts if c.is_active]
    all_bookings = []
    all_blocks = []
    if court_ids:
        bookings_res = await db.execute(
            select(Booking).where(
                Booking.court_id.in_(court_ids),
                Booking.status.in_(["PENDING", "CONFIRMED"]),
                or_(Booking.status == "CONFIRMED", Booking.expires_at.is_(None), Booking.expires_at > now_utc),
                Booking.start_time <= day_end,
                Booking.end_time >= day_start
            )
        )
        all_bookings = bookings_res.scalars().all()

        blocks_res = await db.execute(
            select(CourtBlock).where(
                CourtBlock.court_id.in_(court_ids),
                CourtBlock.start_time <= day_end,
                CourtBlock.end_time >= day_start
            )
        )
        all_blocks = blocks_res.scalars().all()

    suspended = is_suspended(await get_subscription(db, venue.organization_id))
    courts_schedule = []
    address_str = f"{venue.address_street}, n. {venue.address_number}, {venue.neighborhood}, {venue.city} - {venue.state}"

    # Obter slots dinâmicos a partir do horário de funcionamento real da arena para o dia
    op_hour = get_venue_day_operating_hours(venue.operating_hours, target_date)
    operational_slots = generate_operational_hourly_slots(op_hour, target_date)

    for court in venue.courts:
        if not court.is_active:
            continue

        court_bookings = [b for b in all_bookings if b.court_id == court.id]
        court_blocks = [bk for bk in all_blocks if bk.court_id == court.id]

        slots = []
        base_rate = court.default_hourly_rate
        discount_pct = court.discount_percentage or Decimal("0.00")
        has_custom_discount = discount_pct > Decimal("0.00")
        custom_rate = round(base_rate * (Decimal(1) - (discount_pct / Decimal(100))), 2) if has_custom_discount else base_rate

        for slot_info in operational_slots:
            hour = slot_info["hour"]
            slot_start = slot_info["start_time"]
            slot_end = slot_info["end_time"]
            time_label = slot_info["time_label"]

            # Checagem real de sobreposição de intervalo para reservas e bloqueios
            is_booked = any(_as_utc(b.start_time) < slot_end and _as_utc(b.end_time) > slot_start for b in court_bookings)
            is_blocked = any(_as_utc(bk.start_time) < slot_end and _as_utc(bk.end_time) > slot_start for bk in court_blocks)
            is_past = slot_start <= now_wall
            is_unavailable = is_booked or is_blocked or is_past or suspended

            # Dinâmica de preços: aplica desconto personalizado do admin se houver, ou regras padrão
            current_rate = base_rate
            original_rate = base_rate
            badge = None
            has_discount = False

            if is_blocked:
                badge = "Bloqueado"
            elif has_custom_discount:
                current_rate = custom_rate
                has_discount = True
                badge = court.promo_badge or f"-{int(discount_pct)}%"

            slots.append(
                CourtScheduleSlot(
                    hour=hour,
                    start_time=slot_start,
                    end_time=slot_end,
                    time_label=time_label,
                    is_available=not is_unavailable,
                    is_booked=is_booked or is_blocked,
                    is_past=is_past,
                    is_blocked=is_blocked,
                    hourly_rate=current_rate,
                    original_rate=original_rate,
                    badge=badge,
                    has_discount=has_discount
                )
            )

        sorted_court_imgs = sorted(
            court.images or [],
            key=lambda x: (not bool(getattr(x, "is_primary", False)), getattr(x, "sort_order", 0))
        )
        all_court_img_urls = [img.image_url for img in sorted_court_imgs]
        court_img = sorted_court_imgs[0].image_url if sorted_court_imgs else venue.cover_image_url

        badge_text = court.promo_badge
        if not badge_text and has_custom_discount:
            badge_text = f"PROMO -{int(discount_pct)}% OFF"

        sub_text = court.promo_subtext if (court.promo_badge or has_custom_discount) else None

        c_sport_types = parse_court_sport_types(court.sport_type, getattr(court, "sport_types", None))

        courts_schedule.append(
            CourtSchedule(
                court_id=court.id,
                court_name=court.name,
                sport_type=court.sport_type,
                sport_types=c_sport_types,
                surface=court.surface,
                is_indoor=court.is_indoor,
                default_hourly_rate=court.default_hourly_rate,
                image_url=court_img,
                images=all_court_img_urls,
                address=address_str,
                promo_badge=badge_text,
                promo_subtext=sub_text,
                slots=slots
            )
        )

    return VenueScheduleResponse(
        venue_id=venue.id,
        venue_name=venue.name,
        venue_slug=venue.slug,
        address_full=address_str,
        city=venue.city,
        state=venue.state,
        rating_average=venue.rating_average,
        rating_count=venue.rating_count,
        target_date=target_date.isoformat(),
        courts=courts_schedule
    )


@router.get("/{id_or_slug}", response_model=VenueResponse)
async def get_venue(id_or_slug: str, db: AsyncSession = Depends(get_db)):
    query = select(Venue).where(
        (Venue.id == id_or_slug) | (Venue.slug == id_or_slug)
    ).options(selectinload(Venue.courts).selectinload(Court.images))
    
    result = await db.execute(query)
    venue = result.scalar_one_or_none()
    if not venue or not venue.is_active or venue.is_deleted:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")
    if not venue.is_published:
        raise HTTPException(status_code=404, detail="Esta arena está em modo rascunho e não está publicada no marketplace.")
    
    # Deduplicar quadras ativas
    seen_ids = set()
    unique_courts = []
    for c in venue.courts:
        if c.is_active and c.id not in seen_ids:
            seen_ids.add(c.id)
            unique_courts.append(c)
    venue.courts = unique_courts
    return venue


@router.get("/{id_or_slug}/gallery")
async def get_public_venue_gallery(id_or_slug: str, db: AsyncSession = Depends(get_db)):
    """Retorna a galeria pública de fotos da arena publicada."""
    venue_res = await db.execute(
        select(Venue).where((Venue.id == id_or_slug) | (Venue.slug == id_or_slug))
    )
    venue = venue_res.scalar_one_or_none()
    if not venue or not venue.is_active or venue.is_deleted or not venue.is_published:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")

    assets_res = await db.execute(
        select(MediaAsset)
        .where(MediaAsset.venue_id == venue.id, MediaAsset.asset_type == "GALLERY")
        .order_by(MediaAsset.created_at.desc())
    )
    assets = assets_res.scalars().all()
    return [
        {
            "id": a.id,
            "url": f"/api/v1/media/{a.id}",
            "asset_type": a.asset_type,
            "filename": a.filename,
        }
        for a in assets
    ]


@router.get("/courts/{court_id}/slots", response_model=List[SlotAvailability])
async def get_court_slots(
    court_id: str,
    target_date: Optional[date] = Query(None, description="Data no formato AAAA-MM-DD (padrão hoje)"),
    date: Optional[date] = Query(None, description="Alias para target_date"),
    db: AsyncSession = Depends(get_db)
):
    target_date = target_date or date

    court_res = await db.execute(
        select(Court)
        .where(Court.id == court_id, Court.is_active.is_(True))
        .options(selectinload(Court.venue).selectinload(Venue.operating_hours))
    )
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")

    target_date = target_date or venue_today(court.venue)
    now_wall = venue_now_wall(court.venue)
    now_utc = datetime.now(timezone.utc)
    day_start = datetime.combine(target_date, time(0, 0), tzinfo=timezone.utc)
    day_end = datetime.combine(target_date + timedelta(days=1), time(23, 59, 59), tzinfo=timezone.utc)

    bookings_res = await db.execute(
        select(Booking).where(
            Booking.court_id == court_id,
            Booking.status.in_(["PENDING", "CONFIRMED"]),
            or_(Booking.status == "CONFIRMED", Booking.expires_at.is_(None), Booking.expires_at > now_utc),
            Booking.start_time <= day_end,
            Booking.end_time >= day_start
        )
    )
    booked_slots = bookings_res.scalars().all()

    blocks_res = await db.execute(
        select(CourtBlock).where(
            CourtBlock.court_id == court_id,
            CourtBlock.start_time <= day_end,
            CourtBlock.end_time >= day_start
        )
    )
    court_blocks = blocks_res.scalars().all()

    suspended = is_suspended(await get_subscription(db, court.venue.organization_id))
    op_hour = get_venue_day_operating_hours(court.venue.operating_hours, target_date) if (court.venue and court.venue.operating_hours) else None
    operational_slots = generate_operational_hourly_slots(op_hour, target_date)

    slots = []
    for slot_info in operational_slots:
        slot_start = slot_info["start_time"]
        slot_end = slot_info["end_time"]

        is_booked = any(_as_utc(b.start_time) < slot_end and _as_utc(b.end_time) > slot_start for b in booked_slots)
        is_blocked = any(_as_utc(bk.start_time) < slot_end and _as_utc(bk.end_time) > slot_start for bk in court_blocks)
        is_avail = not (suspended or is_booked or is_blocked or slot_start <= now_wall)

        slots.append(
            SlotAvailability(
                start_time=slot_start,
                end_time=slot_end,
                is_available=is_avail,
                hourly_rate=court.default_hourly_rate
            )
        )

    return slots


@router.get("/platform/plans")
async def list_public_plans(db: AsyncSession = Depends(get_db)):
    """Planos comerciais ativos, exatamente como cadastrados pelo SuperAdmin."""
    rows = await db.execute(select(Plan).where(Plan.is_active.is_(True)).order_by(Plan.monthly_price.asc()))
    return [
        {
            "tier": p.tier,
            "name": p.name,
            "description": p.description,
            "monthly_price": float(p.monthly_price or 0),
            "commission_percentage": float(p.commission_percentage or 0),
            "max_courts": p.max_courts,
            "trial_days": p.trial_days or 0,
            "setup_fee": float(p.setup_fee or 0),
            "commitment_months": p.commitment_months or 0,
            "sale_ends_on": p.sale_ends_on.isoformat() if p.sale_ends_on else None,
        }
        for p in rows.scalars() if on_sale(p)
    ]


@router.get("/platform/whatsapp-contacts", response_model=List[WhatsAppContactResponse])
async def get_platform_whatsapp_contacts(
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna os contatos oficiais de WhatsApp da plataforma ArenaGo.
    """
    res = await db.execute(
        select(WhatsAppContact)
        .where(WhatsAppContact.venue_id.is_(None), WhatsAppContact.is_active.is_(True))
        .order_by(WhatsAppContact.is_primary.desc(), WhatsAppContact.created_at.asc())
    )
    return list(res.scalars().all())


@router.get("/{id_or_slug}/whatsapp-contacts", response_model=List[WhatsAppContactResponse])
async def get_venue_whatsapp_contacts(
    id_or_slug: str,
    db: AsyncSession = Depends(get_db)
):
    """
    Retorna os contatos de WhatsApp configurados para a arena específica,
    identificados por setor (Reservas, Atendimento, Financeiro, etc.).
    Se a arena não tiver contato ativo, retorna o contato geral da plataforma.
    """
    venue_res = await db.execute(
        select(Venue).where((Venue.id == id_or_slug) | (Venue.slug == id_or_slug))
    )
    venue = venue_res.scalar_one_or_none()

    contacts = []
    if venue:
        res = await db.execute(
            select(WhatsAppContact)
            .where(WhatsAppContact.venue_id == venue.id, WhatsAppContact.is_active.is_(True))
            .order_by(WhatsAppContact.is_primary.desc(), WhatsAppContact.created_at.asc())
        )
        contacts = list(res.scalars().all())

    if not contacts:
        # Fallback para contato geral da plataforma
        plat_res = await db.execute(
            select(WhatsAppContact)
            .where(WhatsAppContact.venue_id.is_(None), WhatsAppContact.is_active.is_(True))
            .order_by(WhatsAppContact.is_primary.desc(), WhatsAppContact.created_at.asc())
        )
        contacts = list(plat_res.scalars().all())

    return contacts


