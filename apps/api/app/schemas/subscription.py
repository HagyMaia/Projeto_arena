from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class PlanBase(BaseModel):
    tier: str
    name: str
    description: Optional[str] = None
    commercial_modality: str = "FIXED"  # FIXED, COMMISSION, HYBRID, CUSTOM
    monthly_price: Decimal = Decimal("0.00")
    max_courts: int = 2
    commission_percentage: Decimal = Decimal("0.00")
    setup_fee: Decimal = Decimal("0.00")
    trial_days: int = 14
    promo_months: int = 0
    features: Optional[str] = None
    is_active: bool = True


class PlanCreate(PlanBase):
    pass


class PlanUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    commercial_modality: Optional[str] = None
    monthly_price: Optional[Decimal] = None
    max_courts: Optional[int] = None
    commission_percentage: Optional[Decimal] = None
    setup_fee: Optional[Decimal] = None
    trial_days: Optional[int] = None
    promo_months: Optional[int] = None
    features: Optional[str] = None
    is_active: Optional[bool] = None


class PlanResponse(PlanBase):
    id: str
    model_config = ConfigDict(from_attributes=True)


class CustomContractUpdate(BaseModel):
    is_custom_contract: bool = True
    custom_monthly_price: Optional[Decimal] = None
    custom_commission_percentage: Optional[Decimal] = None
    custom_max_courts: Optional[int] = None
    setup_fee: Optional[Decimal] = None
    trial_end_date: Optional[datetime] = None
    due_day: Optional[int] = Field(default=10, ge=1, le=31)
    status: Optional[str] = None  # ACTIVE, TRIAL, PAST_DUE, CANCELLED
    plan_id: Optional[str] = None
