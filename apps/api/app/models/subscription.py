import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship

from app.core.database import Base


class Plan(Base):
    __tablename__ = "plans"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    tier = Column(String(50), unique=True, nullable=False) # START, PRO, PREMIUM, FLEX, FUNDADOR, ENTERPRISE, CUSTOM
    name = Column(String(100), nullable=False)
    description = Column(String(255), nullable=True)
    commercial_modality = Column(String(30), default="FIXED", nullable=False) # FIXED, COMMISSION, HYBRID, CUSTOM
    monthly_price = Column(Numeric(10, 2), nullable=False, default=0.00)
    max_courts = Column(Integer, default=2) # e.g. 2, 5, 9999 (unlimited)
    commission_percentage = Column(Numeric(5, 2), default=0.00) # 0.00 (isento), 6.00 (flex), etc.
    setup_fee = Column(Numeric(10, 2), default=0.00)
    trial_days = Column(Integer, default=14)
    promo_months = Column(Integer, default=0)
    features = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)

    subscriptions = relationship("Subscription", back_populates="plan")


class Subscription(Base):
    __tablename__ = "subscriptions"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=False, unique=True)
    plan_id = Column(String(36), ForeignKey("plans.id", ondelete="RESTRICT"), nullable=False)
    status = Column(String(30), default="ACTIVE", nullable=False) # TRIAL, ACTIVE, PAST_DUE, CANCELLED
    billing_cycle = Column(String(20), default="MONTHLY") # MONTHLY, QUARTERLY, ANNUAL
    current_period_start = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    current_period_end = Column(DateTime(timezone=True), nullable=False)
    mrr_amount = Column(Numeric(10, 2), nullable=False)
    
    # Customizações e contratos especiais por organização
    is_custom_contract = Column(Boolean, default=False, nullable=False)
    custom_monthly_price = Column(Numeric(10, 2), nullable=True)
    custom_commission_percentage = Column(Numeric(5, 2), nullable=True)
    custom_max_courts = Column(Integer, nullable=True)
    setup_fee = Column(Numeric(10, 2), default=0.00)
    trial_end_date = Column(DateTime(timezone=True), nullable=True)
    due_day = Column(Integer, default=10)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    organization = relationship("Organization", back_populates="subscription")
    plan = relationship("Plan", back_populates="subscriptions")
