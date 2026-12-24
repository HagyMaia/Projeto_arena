from datetime import datetime
from decimal import Decimal
from typing import Any, List, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


class ArenaRequestCreate(BaseModel):
    responsible_name: str = Field(..., min_length=2, max_length=255, description="Nome do responsável pela arena")
    email: EmailStr = Field(..., description="E-mail de contato")
    whatsapp: str = Field(..., min_length=8, max_length=30, description="WhatsApp com DDD")
    document_type: Optional[str] = Field("CNPJ", description="Tipo do documento: CNPJ ou CPF")
    document_number: Optional[str] = Field(None, max_length=30, description="Número do CPF ou CNPJ (opcional na solicitação inicial)")
    
    arena_name: str = Field(..., min_length=2, max_length=255, description="Nome comercial da arena")
    description: Optional[str] = Field(None, description="Descrição ou diferenciais da arena")
    postal_code: Optional[str] = Field(None, description="CEP")
    address_street: Optional[str] = Field(None, description="Rua / Avenida")
    address_number: Optional[str] = Field(None, description="Número")
    address_complement: Optional[str] = Field(None, description="Complemento")
    neighborhood: Optional[str] = Field(None, description="Bairro")
    city: str = Field("Manaus", description="Cidade")
    state: str = Field("AM", description="Estado/UF")

    sports_modalities: List[str] = Field(default_factory=list, description="Lista de esportes oferecidos")
    court_count: int = Field(1, ge=1, le=50, description="Quantidade de quadras disponíveis")
    operating_hours_info: Optional[str] = Field(None, description="Horário de funcionamento")
    operating_hours_description: Optional[str] = Field(None, description="Horário de funcionamento (alias)")
    additional_notes: Optional[str] = Field(None, description="Informações adicionais")
    requested_plan_tier: Optional[str] = Field(None, max_length=50, description="Plano de interesse, sem contratação")

    @model_validator(mode="before")
    @classmethod
    def sync_operating_hours(cls, data: Any) -> Any:
        if isinstance(data, dict):
            op_info = data.get("operating_hours_info")
            op_desc = data.get("operating_hours_description")
            if not op_info and op_desc:
                data["operating_hours_info"] = op_desc
            elif not op_desc and op_info:
                data["operating_hours_description"] = op_info
        return data


class ArenaRequestDecisionPayload(BaseModel):
    plan_tier: Optional[str] = Field("PRO", description="Plano comercial: START, PRO, PREMIUM, FLEX, FUNDADOR")
    trial_days: Optional[int] = Field(None, ge=0, le=365, description="Dias de período gratuito (trial)")
    custom_monthly_price: Optional[Decimal] = Field(None, ge=0, description="Preço mensal personalizado")
    custom_commission_percentage: Optional[Decimal] = Field(None, ge=0, le=100, description="Comissão personalizada")
    decision_notes: Optional[str] = Field(None, description="Justificativa ou anotação da decisão")
    manager_password: Optional[str] = Field(None, description="Senha temporária opcional para acesso do gestor")
    courts_hourly_rate: Optional[Decimal] = Field(None, description="Valor padrão opcional da hora")


class ArenaRequestRejectPayload(BaseModel):
    rejection_reason: str = Field(..., min_length=3, description="Motivo da rejeição da solicitação")


class ArenaRequestUpdate(BaseModel):
    responsible_name: Optional[str] = None
    email: Optional[EmailStr] = None
    whatsapp: Optional[str] = None
    document_type: Optional[str] = None
    document_number: Optional[str] = None
    arena_name: Optional[str] = None
    description: Optional[str] = None
    postal_code: Optional[str] = None
    address_street: Optional[str] = None
    address_number: Optional[str] = None
    address_complement: Optional[str] = None
    neighborhood: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    sports_modalities: Optional[List[str]] = None
    court_count: Optional[int] = None
    additional_notes: Optional[str] = None


class ArenaRequestResponse(BaseModel):
    id: str
    request_number: str
    status: str
    responsible_name: str
    email: str
    whatsapp: str
    document_type: Optional[str] = None
    document_number: Optional[str] = None
    arena_name: str
    description: Optional[str] = None
    postal_code: Optional[str] = None
    address_street: Optional[str] = None
    address_number: Optional[str] = None
    address_complement: Optional[str] = None
    neighborhood: Optional[str] = None
    city: str
    state: str
    sports_modalities: List[str] = []
    court_count: int
    operating_hours_info: Optional[str] = None
    additional_notes: Optional[str] = None
    requested_plan_tier: Optional[str] = None
    decision_notes: Optional[str] = None
    decided_at: Optional[datetime] = None
    decided_by_user_id: Optional[str] = None
    converted_venue_id: Optional[str] = None
    whatsapp_message: Optional[str] = None
    whatsapp_url: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
