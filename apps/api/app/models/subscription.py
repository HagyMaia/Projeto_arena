import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, text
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
    commitment_months = Column(Integer, default=0, server_default="0", nullable=False)  # fidelidade, exige aceite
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
    
    # Condições contratadas: não mudam quando o catálogo muda (ver plan_service.effective_terms)
    contracted_monthly_price = Column(Numeric(10, 2), nullable=True)
    contracted_commission_percentage = Column(Numeric(5, 2), nullable=True)
    contracted_max_courts = Column(Integer, nullable=True)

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


class SubscriptionContract(Base):
    """Histórico das condições de cada assinatura, com proposta, aceite e fidelidade. Nunca é apagado."""
    __tablename__ = "subscription_contracts"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=False)
    subscription_id = Column(String(36), ForeignKey("subscriptions.id", ondelete="RESTRICT"), nullable=False)
    status = Column(String(20), nullable=False)  # PENDING, ACTIVE, ENDED, DECLINED, SUPERSEDED
    plan_tier = Column(String(50), nullable=False)
    plan_name = Column(String(100), nullable=False)
    monthly_price = Column(Numeric(10, 2), nullable=False)
    commission_percentage = Column(Numeric(5, 2), nullable=False)
    max_courts = Column(Integer, nullable=False)
    trial_days = Column(Integer, default=0, server_default="0", nullable=False)
    commitment_months = Column(Integer, default=0, server_default="0", nullable=False)
    terms_version = Column(String(40), nullable=True)
    terms_text = Column(Text, nullable=True)
    accepted_at = Column(DateTime(timezone=True), nullable=True)
    accepted_by_user_id = Column(String(36), nullable=True)
    commitment_start = Column(DateTime(timezone=True), nullable=True)
    commitment_end = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    ended_by_user_id = Column(String(36), nullable=True)
    end_reason = Column(String(30), nullable=True)  # CUSTOMER_REQUEST, PLATFORM_FAULT
    termination_estimate = Column(Numeric(10, 2), nullable=True)  # estimativa, nunca cobrada
    created_by_user_id = Column(String(36), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = tuple(
        Index(f"uq_contract_{s.lower()}", "subscription_id", unique=True,
              postgresql_where=text(f"status = '{s}'"), sqlite_where=text(f"status = '{s}'"))
        for s in ("PENDING", "ACTIVE")
    )
