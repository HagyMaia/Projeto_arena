from datetime import datetime
from decimal import Decimal
from typing import Any, List, Optional
from pydantic import BaseModel, ConfigDict, model_validator


def parse_court_sport_types(sport_type: Optional[str], sport_types_raw: Any) -> List[str]:
    """Normaliza a lista de modalidades da quadra preservando registros históricos."""
    if isinstance(sport_types_raw, list):
        parsed = [str(s).strip() for s in sport_types_raw if str(s).strip()]
    elif isinstance(sport_types_raw, str):
        parsed = [s.strip() for s in sport_types_raw.split(",") if s.strip()]
    else:
        parsed = []

    # Preserva sport_type histórico quando sport_types contém apenas o DEFAULT 'FOOTBALL' da migração
    if sport_type and (not parsed or (parsed == ["FOOTBALL"] and sport_type.upper() != "FOOTBALL")):
        return [sport_type]
    return parsed or ([sport_type] if sport_type else ["FOOTBALL"])


class CourtBase(BaseModel):
    name: str
    sport_type: str
    sport_types: Optional[List[str]] = None
    surface: str
    is_indoor: bool = False
    default_hourly_rate: Decimal
    discount_percentage: Optional[Decimal] = Decimal("0.00")
    promo_badge: Optional[str] = None
    promo_subtext: Optional[str] = None


class CourtCreatePayload(CourtBase):
    image_url: Optional[str] = None


class CourtPricingUpdate(BaseModel):
    default_hourly_rate: Decimal
    discount_percentage: Optional[Decimal] = Decimal("0.00")
    promo_badge: Optional[str] = None
    promo_subtext: Optional[str] = None
    image_url: Optional[str] = None


class CourtResponse(CourtBase):
    id: str
    venue_id: str
    is_active: bool
    image_url: Optional[str] = None
    primary_image_url: Optional[str] = None
    images: List[str] = []

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="before")
    @classmethod
    def normalize_orm_court(cls, data: Any) -> Any:
        if isinstance(data, dict):
            normalized = dict(data)
            normalized["sport_types"] = parse_court_sport_types(
                normalized.get("sport_type"), normalized.get("sport_types")
            )
            return normalized

        # Objeto ORM SQLAlchemy Court: extrai atributos carregados sem disparar lazy-load em async
        from sqlalchemy import inspect as sa_inspect
        from sqlalchemy.exc import NoInspectionAvailable

        unloaded = set()
        try:
            unloaded = sa_inspect(data).unloaded
        except NoInspectionAvailable:
            pass

        raw_images = [] if "images" in unloaded else (getattr(data, "images", None) or [])
        sorted_imgs = sorted(
            raw_images,
            key=lambda img: (
                not bool(getattr(img, "is_primary", False)),
                getattr(img, "sort_order", 0) or 0,
            ),
        )
        img_urls = [
            img if isinstance(img, str) else getattr(img, "image_url", "")
            for img in sorted_imgs
        ]
        img_urls = [u for u in img_urls if u]

        primary_url = getattr(data, "primary_image_url", None) or (img_urls[0] if img_urls else None)
        image_url = getattr(data, "image_url", None) or primary_url

        return {
            "id": data.id,
            "venue_id": data.venue_id,
            "name": data.name,
            "sport_type": data.sport_type,
            "sport_types": parse_court_sport_types(
                data.sport_type, getattr(data, "sport_types", None)
            ),
            "surface": data.surface,
            "is_indoor": data.is_indoor,
            "default_hourly_rate": data.default_hourly_rate,
            "discount_percentage": data.discount_percentage,
            "promo_badge": data.promo_badge,
            "promo_subtext": data.promo_subtext,
            "is_active": data.is_active,
            "image_url": image_url,
            "primary_image_url": primary_url,
            "images": img_urls,
        }


class VenueBase(BaseModel):
    name: str
    description: Optional[str] = None
    phone: Optional[str] = None
    address_street: str
    address_number: str
    address_complement: Optional[str] = None
    neighborhood: str
    city: str
    state: str
    postal_code: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    cover_image_url: Optional[str] = None
    logo_url: Optional[str] = None
    timezone: Optional[str] = "America/Sao_Paulo"
    amenities: Optional[str] = None
    cancellation_rules: Optional[str] = None


class VenueCreate(VenueBase):
    organization_id: str


class VenueResponse(VenueBase):
    id: str
    organization_id: str
    slug: str
    rating_average: float
    rating_count: int
    is_active: bool
    is_published: bool = True
    courts: List[CourtResponse] = []

    model_config = ConfigDict(from_attributes=True)


class VenueWithOwnerCreate(BaseModel):
    name: str
    slug: Optional[str] = None
    description: Optional[str] = None
    phone: Optional[str] = None
    address_street: str
    address_number: str
    address_complement: Optional[str] = None
    neighborhood: str
    city: str
    state: str
    postal_code: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    cover_image_url: Optional[str] = None
    logo_url: Optional[str] = None
    amenities: Optional[str] = None
    cancellation_rules: Optional[str] = None

    owner_name: str
    owner_email: str
    owner_password: Optional[str] = None
    owner_phone: Optional[str] = None
    # Quadras iniciais
    courts: Optional[List[CourtCreatePayload]] = []


class VenueUpdatePayload(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    address_street: Optional[str] = None
    address_number: Optional[str] = None
    address_complement: Optional[str] = None
    neighborhood: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    postal_code: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    cover_image_url: Optional[str] = None
    logo_url: Optional[str] = None
    timezone: Optional[str] = None
    amenities: Optional[str] = None
    cancellation_rules: Optional[str] = None


class VenueAdminResponse(VenueResponse):
    owner_name: Optional[str] = None
    owner_email: Optional[str] = None
    owner_phone: Optional[str] = None
    organization_name: Optional[str] = None
    subscription_plan: Optional[str] = None
    subscription_status: Optional[str] = None


class CourtScheduleSlot(BaseModel):
    hour: int
    start_time: datetime
    end_time: datetime
    time_label: str
    is_available: bool
    is_booked: bool
    is_past: bool = False
    is_blocked: bool = False
    hourly_rate: Decimal
    original_rate: Decimal
    badge: Optional[str] = None
    has_discount: bool = False


class CourtSchedule(BaseModel):
    court_id: str
    court_name: str
    sport_type: str
    sport_types: Optional[List[str]] = None
    surface: str
    is_indoor: bool
    default_hourly_rate: Decimal
    image_url: Optional[str] = None
    images: List[str] = []
    address: str
    promo_badge: Optional[str] = None
    promo_subtext: Optional[str] = None
    slots: List[CourtScheduleSlot]


class VenueScheduleResponse(BaseModel):
    venue_id: str
    venue_name: str
    venue_slug: str
    address_full: str
    city: str
    state: str
    rating_average: float
    rating_count: int
    target_date: str
    courts: List[CourtSchedule]


class WhatsAppContactBase(BaseModel):
    department: str = "Reservas"
    label: Optional[str] = None
    phone_number: str
    custom_message: Optional[str] = None
    is_primary: bool = False
    is_active: bool = True


class WhatsAppContactCreate(WhatsAppContactBase):
    venue_id: Optional[str] = None


class WhatsAppContactUpdate(BaseModel):
    department: Optional[str] = None
    label: Optional[str] = None
    phone_number: Optional[str] = None
    custom_message: Optional[str] = None
    is_primary: Optional[bool] = None
    is_active: Optional[bool] = None


class WhatsAppContactResponse(WhatsAppContactBase):
    id: str
    venue_id: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CourtImageItem(BaseModel):
    id: str
    court_id: str
    image_url: str
    sort_order: int = 0
    is_primary: bool = False

    model_config = ConfigDict(from_attributes=True)


class CourtManagerCreate(BaseModel):
    name: str
    sport_type: str = "FOOTBALL"
    sport_types: Optional[List[str]] = ["FOOTBALL"]
    surface: str = "SYNTHETIC_GRASS"
    is_indoor: bool = False
    description: Optional[str] = None
    dimensions: Optional[str] = None
    capacity: Optional[int] = None
    rules: Optional[str] = None
    default_hourly_rate: Decimal = Decimal("0.00")
    discount_percentage: Optional[Decimal] = Decimal("0.00")
    promo_badge: Optional[str] = None
    promo_subtext: Optional[str] = None
    is_active: bool = True


class CourtManagerUpdate(BaseModel):
    name: Optional[str] = None
    sport_type: Optional[str] = None
    sport_types: Optional[List[str]] = None
    surface: Optional[str] = None
    is_indoor: Optional[bool] = None
    description: Optional[str] = None
    dimensions: Optional[str] = None
    capacity: Optional[int] = None
    rules: Optional[str] = None
    default_hourly_rate: Optional[Decimal] = None
    discount_percentage: Optional[Decimal] = None
    promo_badge: Optional[str] = None
    promo_subtext: Optional[str] = None
    is_active: Optional[bool] = None


class CourtDetailResponse(BaseModel):
    id: str
    venue_id: str
    name: str
    sport_type: str
    surface: str
    is_indoor: bool
    description: Optional[str] = None
    dimensions: Optional[str] = None
    capacity: Optional[int] = None
    rules: Optional[str] = None
    default_hourly_rate: Decimal
    discount_percentage: Optional[Decimal] = Decimal("0.00")
    promo_badge: Optional[str] = None
    promo_subtext: Optional[str] = None
    is_active: bool
    sport_types: List[str] = []
    primary_image_url: Optional[str] = None
    images: List[str] = []
    court_images: List[CourtImageItem] = []

    model_config = ConfigDict(from_attributes=True)


class OperatingHourItem(BaseModel):
    day_of_week: int
    open_time: str
    close_time: str
    is_closed: bool = False


class OperatingHoursUpdatePayload(BaseModel):
    hours: List[OperatingHourItem]


class ChecklistItem(BaseModel):
    id: str
    title: str
    description: str
    completed: bool
    action_tab: str
    required: bool = True


class PublicationChecklistResponse(BaseModel):
    is_ready: bool
    is_published: bool
    items: List[ChecklistItem]


class ManagerProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None



