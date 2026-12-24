import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, text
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
    sale_starts_on = Column(Date, nullable=True)  # janela de venda, inclusive nas duas pontas
    sale_ends_on = Column(Date, nullable=True)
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

    # Cobrança da mensalidade (ver billing_service)
    suspended_at = Column(DateTime(timezone=True), nullable=True)  # bloqueio por atraso, desfeito pelo pagamento
    mp_preapproval_id = Column(String(100), nullable=True)
    recurring_status = Column(String(30), nullable=True)  # PENDING, AUTHORIZED, PAUSED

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
    terms_sha256 = Column(String(64), nullable=True)
    accepted_by_name = Column(String(255), nullable=True)
    accepted_by_email = Column(String(255), nullable=True)
    accepted_ip = Column(String(50), nullable=True)
    previous_end_reason = Column(String(30), nullable=True)  # motivo do fim do contrato anterior, dito na proposta
    commitment_start = Column(DateTime(timezone=True), nullable=True)
    commitment_end = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    ended_by_user_id = Column(String(36), nullable=True)
    end_reason = Column(String(30), nullable=True)  # CUSTOMER_REQUEST, PLATFORM_FAULT, UPGRADE
    termination_estimate = Column(Numeric(10, 2), nullable=True)  # estimativa, nunca cobrada
    created_by_user_id = Column(String(36), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = tuple(
        Index(f"uq_contract_{s.lower()}", "subscription_id", unique=True,
              postgresql_where=text(f"status = '{s}'"), sqlite_where=text(f"status = '{s}'"))
        for s in ("PENDING", "ACTIVE")
    )


class SubscriptionInvoice(Base):
    """Fatura da mensalidade ArenaGo. Não se mistura com payments, que são recebimentos da arena."""
    __tablename__ = "subscription_invoices"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="RESTRICT"), nullable=False)
    subscription_id = Column(String(36), ForeignKey("subscriptions.id", ondelete="RESTRICT"), nullable=False)
    contract_id = Column(String(36), ForeignKey("subscription_contracts.id", ondelete="RESTRICT"), nullable=False)
    plan_name = Column(String(100), nullable=False)
    period_start = Column(Date, nullable=False)
    period_end = Column(Date, nullable=False)
    due_date = Column(Date, nullable=False)
    amount = Column(Numeric(10, 2), nullable=False)
    # OPEN, PAID, REFUNDED, WAIVED (dispensada pelo SuperAdmin), CANCELLED (contrato mudou; o período pode ser refaturado)
    status = Column(String(20), default="OPEN", nullable=False)
    paid_at = Column(DateTime(timezone=True), nullable=True)
    payment_method = Column(String(30), nullable=True)  # PIX, RECURRING, MANUAL
    mp_payment_id = Column(String(100), nullable=True)
    pix_code = Column(Text, nullable=True)
    pix_qr_code = Column(Text, nullable=True)
    pix_expires_at = Column(DateTime(timezone=True), nullable=True)
    attempts = Column(Integer, default=0, server_default="0", nullable=False)
    note = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        Index("uq_invoice_period", "subscription_id", "period_start", unique=True,
              postgresql_where=text("status <> 'CANCELLED'"), sqlite_where=text("status <> 'CANCELLED'")),
        Index("uq_invoice_payment", "mp_payment_id", unique=True,
              postgresql_where=text("status = 'PAID'"), sqlite_where=text("status = 'PAID'")),
        Index("ix_invoice_status_due", "status", "due_date"),
    )


class SubscriptionNotice(Base):
    """Cada aviso sai uma vez por destinatário. O bloqueio exige o último aviso entregue ao servidor de e-mail."""
    __tablename__ = "subscription_notices"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    subject_id = Column(String(36), nullable=False)  # fatura ou contrato
    kind = Column(String(30), nullable=False)
    recipient = Column(String(255), nullable=False)
    status = Column(String(20), nullable=False)  # PENDING, SENT, FAILED
    attempted_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    sent_at = Column(DateTime(timezone=True), nullable=True)

    __table_args__ = (UniqueConstraint("subject_id", "kind", "recipient", name="uq_notice"),)
