from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class PlanBase(BaseModel):
    tier: str
    name: str
    description: Optional[str] = None
    commercial_modality: str = "FIXED"  # FIXED, COMMISSION, HYBRID, CUSTOM
    monthly_price: Decimal = Field(default=Decimal("0.00"), ge=0)
    max_courts: int = Field(default=2, ge=1)
    commission_percentage: Decimal = Field(default=Decimal("0.00"), ge=0, le=100)
    setup_fee: Decimal = Field(default=Decimal("0.00"), ge=0)
    trial_days: int = Field(default=14, ge=0)
    promo_months: int = 0
    features: Optional[str] = None
    is_active: bool = True


class PlanCreate(PlanBase):
    pass


class PlanUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    commercial_modality: Optional[str] = None
    monthly_price: Optional[Decimal] = Field(default=None, ge=0)
    max_courts: Optional[int] = Field(default=None, ge=1)
    commission_percentage: Optional[Decimal] = Field(default=None, ge=0, le=100)
    setup_fee: Optional[Decimal] = Field(default=None, ge=0)
    trial_days: Optional[int] = Field(default=None, ge=0)
    promo_months: Optional[int] = None
    features: Optional[str] = None
    is_active: Optional[bool] = None


class PlanResponse(PlanBase):
    id: str
    commitment_months: int = 0
    sale_starts_on: Optional[date] = None
    sale_ends_on: Optional[date] = None
    # Número no JSON, como nas demais rotas: Decimal sairia como texto e quebrava o painel.
    monthly_price: float
    commission_percentage: float
    setup_fee: float = 0
    model_config = ConfigDict(from_attributes=True)


class CustomContractUpdate(BaseModel):
    is_custom_contract: bool = True
    custom_monthly_price: Optional[Decimal] = Field(default=None, ge=0)
    custom_commission_percentage: Optional[Decimal] = Field(default=None, ge=0, le=100)
    custom_max_courts: Optional[int] = Field(default=None, ge=1)
    setup_fee: Optional[Decimal] = None
    trial_end_date: Optional[datetime] = None
    due_day: Optional[int] = Field(default=10, ge=1, le=31)
    status: Optional[Literal["ACTIVE", "TRIAL", "PAST_DUE", "CANCELLED"]] = None
    end_reason: Optional[Literal["CUSTOMER_REQUEST", "PLATFORM_FAULT"]] = None  # exigido se houver fidelidade
    plan_id: Optional[str] = None
