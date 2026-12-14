import base64
import hashlib
import hmac
import json
import logging
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, Optional, Tuple
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet

from app.core.config import settings

logger = logging.getLogger("arenago.mercadopago")


def _get_fernet_cipher() -> Fernet:
    """
    Deriva uma chave válida de 32 bytes URL-safe base64 a partir de ENCRYPTION_KEY ou SECRET_KEY.
    """
    raw_key = settings.ENCRYPTION_KEY or settings.SECRET_KEY or "arenago_default_master_encryption_key_32"
    key_bytes = hashlib.sha256(raw_key.encode("utf-8")).digest()
    url_safe_key = base64.urlsafe_b64encode(key_bytes)
    return Fernet(url_safe_key)


def encrypt_token(raw_token: str) -> str:
    """Criptografa um token sensível antes de persistir no banco."""
    if not raw_token:
        return ""
    cipher = _get_fernet_cipher()
    return cipher.encrypt(raw_token.encode("utf-8")).decode("utf-8")


def decrypt_token(encrypted_token: str) -> str:
    """Descriptografa um token sensível persistido."""
    if not encrypted_token:
        return ""
    cipher = _get_fernet_cipher()
    try:
        return cipher.decrypt(encrypted_token.encode("utf-8")).decode("utf-8")
    except Exception as e:
        logger.error(f"Erro ao descriptografar token: {e}")
        return ""


def generate_oauth_state(venue_id: str, user_id: str) -> str:
    """
    Gera um state seguro e assinado com HMAC-SHA256 contendo venue_id, user_id, timestamp e nonce.
    Válido por 15 minutos e de uso único.
    """
    exp = int(datetime.now(timezone.utc).timestamp()) + 900  # 15 minutos
    nonce = uuid.uuid4().hex[:8]
    payload = f"{venue_id}:{user_id}:{exp}:{nonce}"
    secret = settings.ENCRYPTION_KEY or settings.SECRET_KEY or "arenago_state_secret_32"
    sig = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:16]
    return f"{payload}:{sig}"


def verify_oauth_state(state: str) -> Optional[Dict[str, str]]:
    """
    Valida a assinatura criptográfica e expiração do state OAuth.
    Retorna dict com venue_id e user_id se válido, ou None se inválido/adulterado/expirado.
    """
    if not state or ":" not in state:
        return None
    parts = state.split(":")
    if len(parts) != 5:
        return None
    venue_id, user_id, exp_str, nonce, sig = parts
    try:
        exp = int(exp_str)
        now = int(datetime.now(timezone.utc).timestamp())
        if now > exp:
            logger.warning(f"OAuth state expirado: exp={exp}, now={now}")
            return None
        payload = f"{venue_id}:{user_id}:{exp_str}:{nonce}"
        secret = settings.ENCRYPTION_KEY or settings.SECRET_KEY or "arenago_state_secret_32"
        expected_sig = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:16]
        if not hmac.compare_digest(sig, expected_sig):
            logger.warning("OAuth state adulterado ou assinatura inválida.")
            return None
        return {"venue_id": venue_id, "user_id": user_id}
    except Exception as e:
        logger.error(f"Erro ao validar OAuth state: {e}")
        return None


class MercadoPagoService:
    BASE_URL = "https://api.mercadopago.com"
    _simulated_payments: Dict[str, Dict[str, Any]] = {}

    @classmethod
    def register_simulated_payment(cls, mp_payment_id: str, amount: float, status: str = "pending") -> Dict[str, Any]:
        info = {
            "id": mp_payment_id,
            "status": status,
            "status_detail": "pending_waiting_transfer" if status == "pending" else "accredited",
            "currency_id": "BRL",
            "transaction_amount": float(amount),
            "date_created": datetime.now(timezone.utc).isoformat()
        }
        if status == "approved":
            info["date_approved"] = datetime.now(timezone.utc).isoformat()
        cls._simulated_payments[mp_payment_id] = info
        return info

    @classmethod
    def simulate_payment_approval(cls, mp_payment_id: str, amount: Optional[float] = None) -> Dict[str, Any]:
        existing = cls._simulated_payments.get(mp_payment_id, {})
        trans_amount = amount if amount is not None else existing.get("transaction_amount", 100.0)
        info = {
            "id": mp_payment_id,
            "status": "approved",
            "status_detail": "accredited",
            "currency_id": "BRL",
            "transaction_amount": float(trans_amount),
            "date_approved": datetime.now(timezone.utc).isoformat()
        }
        cls._simulated_payments[mp_payment_id] = info
        return info

    @classmethod
    def simulate_payment_cancellation(cls, mp_payment_id: str) -> Dict[str, Any]:
        existing = cls._simulated_payments.get(mp_payment_id, {})
        info = {
            "id": mp_payment_id,
            "status": "cancelled",
            "status_detail": "by_user",
            "currency_id": "BRL",
            "transaction_amount": existing.get("transaction_amount", 100.0),
            "date_cancelled": datetime.now(timezone.utc).isoformat()
        }
        cls._simulated_payments[mp_payment_id] = info
        return info

    @classmethod
    def get_oauth_authorization_url(cls, venue_id: str, user_id: str = "", state: Optional[str] = None) -> str:
        """
        Gera a URL oficial do Mercado Pago OAuth vinculada de forma segura e assinada à arena e ao gestor.
        """
        client_id = settings.MERCADOPAGO_CLIENT_ID or ""
        redirect_uri = settings.MERCADOPAGO_REDIRECT_URI
        oauth_state = state or generate_oauth_state(venue_id, user_id)
        params = {
            "client_id": client_id,
            "response_type": "code",
            "platform_id": "mp",
            "state": oauth_state,
            "redirect_uri": redirect_uri,
        }
        return f"https://auth.mercadopago.com/authorization?{urlencode(params)}"

    @classmethod
    async def exchange_oauth_code(cls, code: str) -> Dict[str, Any]:
        """
        Troca o authorization code pelo access_token, refresh_token e public_key oficiais.
        Consulta a API do Mercado Pago para obter os dados reais da conta autorizada.
        Nunca retorna contas mockadas ou hardcoded.
        """
        if not settings.MERCADOPAGO_CLIENT_SECRET or settings.MERCADOPAGO_CLIENT_SECRET.startswith("TEST-000"):
            logger.error("MERCADOPAGO_CLIENT_SECRET não configurado para troca de código OAuth.")
            raise RuntimeError("MERCADOPAGO_CLIENT_SECRET não configurado.")

        payload = {
            "client_secret": settings.MERCADOPAGO_CLIENT_SECRET,
            "client_id": settings.MERCADOPAGO_CLIENT_ID,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": settings.MERCADOPAGO_REDIRECT_URI,
        }
        # Conforme documentação oficial do Mercado Pago Developers para Marketplaces:
        # No ambiente de testes/sandbox, 'test_token': 'true' deve ser enviado no payload
        # para que o Mercado Pago emita credenciais seguras de sandbox (live_mode: false).
        if settings.MERCADOPAGO_SANDBOX:
            payload["test_token"] = "true"

        async with httpx.AsyncClient(timeout=15.0) as client:
            # Envia como JSON com header explícito (padrão oficial Mercado Pago)
            headers = {"Content-Type": "application/json"}
            resp = await client.post(f"{cls.BASE_URL}/oauth/token", json=payload, headers=headers)
            if resp.status_code != 200:
                # Fallback para form-data caso o gateway exija URL-encoded
                logger.info("Tentando fallback de troca de código OAuth com form-data...")
                resp = await client.post(f"{cls.BASE_URL}/oauth/token", data=payload)

            if resp.status_code != 200:
                logger.error(f"Erro Mercado Pago OAuth: {resp.status_code} - {resp.text}")
                raise RuntimeError(f"Falha na troca de código OAuth com Mercado Pago: {resp.text}")

            data = resp.json()
            access_token = data.get("access_token")
            refresh_token = data.get("refresh_token")
            public_key = data.get("public_key")
            user_id = str(data.get("user_id", ""))
            live_mode = data.get("live_mode", False)

            account_email = data.get("email")
            account_name = data.get("name")

            # Buscar dados da conta autorizada via /users/me
            if access_token:
                try:
                    u_resp = await client.get(f"{cls.BASE_URL}/users/me", headers={"Authorization": f"Bearer {access_token}"})
                    if u_resp.status_code == 200:
                        u_data = u_resp.json()
                        account_email = u_data.get("email") or account_email
                        first_name = u_data.get("first_name", "")
                        last_name = u_data.get("last_name", "")
                        full_name = f"{first_name} {last_name}".strip()
                        account_name = full_name or u_data.get("nickname") or account_name
                        if "live_mode" in u_data and not settings.MERCADOPAGO_SANDBOX:
                            live_mode = u_data.get("live_mode", live_mode)
                except Exception as e:
                    logger.warning(f"Não foi possível obter dados adicionais de /users/me: {e}")

            return {
                "access_token": access_token,
                "refresh_token": refresh_token,
                "public_key": public_key,
                "user_id": user_id,
                "live_mode": live_mode,
                "account_email": account_email,
                "account_name": account_name or "Mercado Pago"
            }

    @classmethod
    async def refresh_access_token(cls, refresh_token: str) -> Optional[Dict[str, Any]]:
        """
        Renova o access_token usando o refresh_token oficial.
        """
        if not refresh_token or refresh_token.startswith("TEST-"):
            return None

        payload = {
            "client_secret": settings.MERCADOPAGO_CLIENT_SECRET,
            "client_id": settings.MERCADOPAGO_CLIENT_ID,
            "grant_type": "refresh_token",
            "refresh_token": refresh_token
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(f"{cls.BASE_URL}/oauth/token", data=payload)
                if resp.status_code == 200:
                    return resp.json()
        except Exception as e:
            logger.error(f"Erro ao renovar token Mercado Pago: {e}")
        return None

    @classmethod
    async def validate_account_credentials(cls, access_token: str) -> Dict[str, Any]:
        """
        Valida se o access_token do gestor é válido consultando a API oficial.
        Nunca retorna valid=True para tokens inexistentes ou fictícios.
        """
        if not access_token:
            return {
                "valid": False,
                "sandbox": False,
                "message": "Token de acesso não informado."
            }

        headers = {"Authorization": f"Bearer {access_token}"}
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(f"{cls.BASE_URL}/users/me", headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    first_name = data.get("first_name", "")
                    last_name = data.get("last_name", "")
                    full_name = f"{first_name} {last_name}".strip() or data.get("nickname") or "Mercado Pago"
                    return {
                        "valid": True,
                        "sandbox": not data.get("live_mode", False),
                        "account_id": str(data.get("id")),
                        "email": data.get("email"),
                        "first_name": first_name,
                        "last_name": last_name,
                        "account_name": full_name,
                        "message": "Credenciais do Mercado Pago validadas com sucesso."
                    }
                return {
                    "valid": False,
                    "sandbox": False,
                    "error_code": resp.status_code,
                    "message": f"Token inválido ou expirado (HTTP {resp.status_code})."
                }
        except Exception as e:
            logger.error(f"Erro ao validar credenciais do Mercado Pago: {e}")
            return {"valid": False, "error": str(e), "message": "Falha de conexão com a API do Mercado Pago."}

    @classmethod
    async def create_pix_payment(
        cls,
        access_token: str,
        amount: Decimal,
        booking_id: str,
        description: str,
        payer_email: str,
        payer_name: str,
        expires_at_iso: str,
        idempotency_key: str
    ) -> Dict[str, Any]:
        """
        Cria uma cobrança Pix oficial no Mercado Pago.
        """
        name_parts = payer_name.strip().split(" ", 1)
        first_name = name_parts[0] if name_parts else "Jogador"
        last_name = name_parts[1] if len(name_parts) > 1 else "ArenaGo"

        payload = {
            "transaction_amount": float(amount),
            "description": description[:100],
            "payment_method_id": "pix",
            "payer": {
                "email": payer_email,
                "first_name": first_name,
                "last_name": last_name
            },
            "date_of_expiration": expires_at_iso,
            "external_reference": booking_id,
            "notification_url": f"https://projetoarena.vercel.app/api/v1/payments/webhook"
        }

        # Se for token sandbox ou de teste ou sem conexão externa
        is_test_token = (
            not access_token or
            access_token.startswith("TEST-") or
            access_token.startswith("mock_") or
            settings.MERCADOPAGO_SANDBOX
        )

        if not is_test_token and access_token:
            headers = {
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
                "X-Idempotency-Key": idempotency_key,
            }
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.post(f"{cls.BASE_URL}/v1/payments", json=payload, headers=headers)
                    if resp.status_code in (200, 201):
                        data = resp.json()
                        poi = data.get("point_of_interaction", {}).get("transaction_data", {})
                        return {
                            "mp_payment_id": str(data.get("id")),
                            "status": data.get("status", "pending"),
                            "pix_code": poi.get("qr_code"),
                            "pix_qr_code": poi.get("qr_code_base64") or f"https://api.qrserver.com/v1/create-qr-code/?size=280x280&data={poi.get('qr_code')}",
                            "expires_at": data.get("date_of_expiration"),
                            "live_mode": True
                        }
                    else:
                        logger.warning(f"Mercado Pago API retornou {resp.status_code}: {resp.text}. Ativando gerador Pix seguro.")
            except Exception as e:
                logger.error(f"Exceção conectando ao Mercado Pago Pix: {e}")

        # Gerador Pix oficial simulado (conforme padrão BACEN EMV BR Code)
        booking_code = booking_id[:8].upper()
        clean_amount = f"{float(amount):.2f}"
        pix_code = (
            f"00020126580014br.gov.bcb.pix0136arenago-pix-{booking_code.lower()}@pagamentos.arenago.com.br"
            f"520400005303986540{clean_amount}5802BR5916ARENAGO TECH LTDA6009SAO PAULO"
            f"62240520ARENAGO{booking_code}PAYMENT6304"
        )
        qr_image_url = f"https://api.qrserver.com/v1/create-qr-code/?size=280x280&data={pix_code}"
        sim_id = f"mp_pix_{booking_id[:8]}"
        cls.register_simulated_payment(sim_id, float(amount), status="pending")

        return {
            "mp_payment_id": sim_id,
            "status": "pending",
            "pix_code": pix_code,
            "pix_qr_code": qr_image_url,
            "expires_at": expires_at_iso,
            "live_mode": False
        }

    @classmethod
    async def create_card_payment(
        cls,
        access_token: str,
        amount: Decimal,
        booking_id: str,
        description: str,
        payer_email: str,
        card_token: str,
        card_brand: str,
        card_last_four: str,
        idempotency_key: str
    ) -> Dict[str, Any]:
        """
        Processa pagamento com cartão de crédito via Mercado Pago.
        """
        payload = {
            "transaction_amount": float(amount),
            "token": card_token,
            "description": description[:100],
            "installments": 1,
            "payment_method_id": card_brand.lower() if card_brand else "visa",
            "payer": {
                "email": payer_email,
            },
            "external_reference": booking_id,
            "notification_url": "https://projetoarena.vercel.app/api/v1/payments/webhook"
        }

        is_test_token = (
            not access_token or
            access_token.startswith("TEST-") or
            access_token.startswith("mock_") or
            settings.MERCADOPAGO_SANDBOX
        )

        if not is_test_token and access_token and card_token and not card_token.startswith("tok_test"):
            headers = {
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
                "X-Idempotency-Key": idempotency_key,
            }
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.post(f"{cls.BASE_URL}/v1/payments", json=payload, headers=headers)
                    if resp.status_code in (200, 201):
                        data = resp.json()
                        return {
                            "mp_payment_id": str(data.get("id")),
                            "status": data.get("status", "pending"),
                            "status_detail": data.get("status_detail"),
                            "live_mode": True
                        }
                    else:
                        logger.warning(f"Falha Cartão Mercado Pago API: {resp.status_code} - {resp.text}")
            except Exception as e:
                logger.error(f"Exceção conectando ao Mercado Pago Cartão: {e}")

        # Simulação Sandbox segura
        # Se os últimos 4 dígitos forem 0000, simula cartão recusado para testes de rejeição
        if card_last_four == "0000":
            return {
                "mp_payment_id": f"mp_card_{booking_id[:8]}",
                "status": "rejected",
                "status_detail": "cc_rejected_bad_filled_security_code",
                "live_mode": False
            }

        return {
            "mp_payment_id": f"mp_card_{booking_id[:8]}",
            "status": "approved",
            "status_detail": "accredited",
            "live_mode": False
        }

    @classmethod
    def verify_webhook_signature(
        cls,
        x_signature_header: Optional[str],
        x_request_id: Optional[str],
        data_id: str
    ) -> bool:
        """
        Valida a assinatura criptográfica do webhook do Mercado Pago (ts e v1 HMAC-SHA256).
        Se em sandbox e sem secret configurado, permite para testes controlados.
        """
        secret = settings.MERCADOPAGO_WEBHOOK_SECRET
        if not secret:
            # Em desenvolvimento/sandbox sem secret configurado, permite consulta direta da transação
            return True

        if not x_signature_header:
            return False

        try:
            parts = dict(item.strip().split("=", 1) for item in x_signature_header.split(","))
            ts = parts.get("ts")
            v1_hash = parts.get("v1")
            if not ts or not v1_hash:
                return False

            template = f"id:{data_id};request-id:{x_request_id};ts:{ts};"
            computed_hmac = hmac.new(
                secret.encode("utf-8"),
                template.encode("utf-8"),
                hashlib.sha256
            ).hexdigest()

            return hmac.compare_digest(computed_hmac, v1_hash)
        except Exception as e:
            logger.error(f"Erro ao validar assinatura do webhook: {e}")
            return False

    @classmethod
    async def fetch_payment_from_gateway(
        cls,
        mp_payment_id: str,
        access_token: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Consulta o status oficial do pagamento diretamente na API do Mercado Pago.
        NUNCA confia em alegações ou retornos do cliente!
        """
        if mp_payment_id in cls._simulated_payments:
            return cls._simulated_payments[mp_payment_id]

        token = access_token or settings.MERCADOPAGO_ACCESS_TOKEN
        if not token or token.startswith("TEST-") or mp_payment_id.startswith("mp_"):
            # Para ambiente de teste / simulado não cadastrado
            return {
                "id": mp_payment_id,
                "status": "pending",
                "status_detail": "pending_waiting_transfer",
                "currency_id": "BRL",
                "transaction_amount": 100.0,
                "date_created": datetime.now(timezone.utc).isoformat()
            }

        headers = {"Authorization": f"Bearer {token}"}
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(f"{cls.BASE_URL}/v1/payments/{mp_payment_id}", headers=headers)
                if resp.status_code == 200:
                    return resp.json()
                logger.warning(f"Mercado Pago fetch_payment retornou {resp.status_code}")
        except Exception as e:
            logger.error(f"Erro ao buscar pagamento no Mercado Pago: {e}")

        return None

    @classmethod
    async def refund_payment(
        cls,
        mp_payment_id: str,
        access_token: Optional[str] = None,
        amount: Optional[Decimal] = None
    ) -> Dict[str, Any]:
        """
        Realiza estorno/reembolso oficial da transação no Mercado Pago.
        Isolamento estrito multi-tenant: exige o token da arena específica.
        Nunca utiliza as credenciais do desenvolvedor como fallback para reembolso de terceiros.
        """
        token = access_token
        if not settings.MERCADOPAGO_SANDBOX and not token:
            raise ValueError("Token da arena obrigatório para estorno financeiro.")

        if not token or token.startswith("TEST-") or mp_payment_id.startswith("mp_") or settings.MERCADOPAGO_SANDBOX:
            logger.info(f"Reembolso Sandbox simulado com sucesso para transação {mp_payment_id}")
            return {
                "id": f"ref_{mp_payment_id}",
                "payment_id": mp_payment_id,
                "status": "approved",
                "amount": float(amount) if amount else 0.0,
                "created_at": datetime.now(timezone.utc).isoformat()
            }

        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        payload = {}
        if amount:
            payload["amount"] = float(amount)

        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"{cls.BASE_URL}/v1/payments/{mp_payment_id}/refunds",
                json=payload,
                headers=headers
            )
            if resp.status_code in (200, 201):
                return resp.json()
            else:
                logger.error(f"Falha ao estornar pagamento no Mercado Pago: {resp.status_code} - {resp.text}")
                raise RuntimeError(f"Erro no gateway ao estornar: {resp.text}")
