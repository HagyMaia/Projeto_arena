import asyncio
import hashlib
import hmac
import json
import os
import sys
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath("."))
os.environ["ENVIRONMENT"] = "testing"

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, delete
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.booking import Booking
from app.models.organization import Organization, OrganizationMember
from app.models.payment import Payment, PaymentEventLog, VenuePaymentAccount
from app.models.user import User
from app.models.venue import Court, OperatingHour, Venue
from app.services.mercadopago_service import (
    MercadoPagoService,
    decrypt_token,
    encrypt_token,
    generate_oauth_state,
    verify_oauth_state,
)


class TestMercadoPagoOAuthP0(unittest.IsolatedAsyncioTestCase):
    """
    Homologação P0: Mercado Pago OAuth e Isolamento Financeiro Multi-Tenant.
    Cobre os cenários T01 a T14 exigidos pelo escopo de auditoria e segurança.
    """

    async def asyncSetUp(self):
        from app.core.database import engine, Base
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        self.transport = ASGITransport(app=app)
        self.client = AsyncClient(transport=self.transport, base_url="http://testserver")

        self.suffix = uuid.uuid4().hex[:6]
        self.superadmin_id = f"super_{self.suffix}"
        self.manager_a_id = f"mgr_a_{self.suffix}"
        self.manager_b_id = f"mgr_b_{self.suffix}"
        self.player_id = f"player_{self.suffix}"

        self.token_superadmin = create_access_token(subject=self.superadmin_id, role="SUPERADMIN")
        self.token_manager_a = create_access_token(subject=self.manager_a_id, role="MANAGER")
        self.token_manager_b = create_access_token(subject=self.manager_b_id, role="MANAGER")
        self.token_player = create_access_token(subject=self.player_id, role="PLAYER")

        self.org_a_id = f"org_a_{self.suffix}"
        self.org_b_id = f"org_b_{self.suffix}"
        self.venue_a_id = f"venue_a_{self.suffix}"
        self.venue_b_id = f"venue_b_{self.suffix}"
        self.court_a_id = f"court_a_{self.suffix}"

        self.created_booking_ids = []

        async with AsyncSessionLocal() as db:
            # 1. Usuários
            users = [
                User(id=self.superadmin_id, email=f"super_{self.suffix}@arenago.test", full_name="Super Admin", hashed_password="pwd", role="SUPERADMIN", is_active=True),
                User(id=self.manager_a_id, email=f"mgr_a_{self.suffix}@arenago.test", full_name="Gestor Arena A", hashed_password="pwd", role="MANAGER", is_active=True),
                User(id=self.manager_b_id, email=f"mgr_b_{self.suffix}@arenago.test", full_name="Gestor Arena B", hashed_password="pwd", role="MANAGER", is_active=True),
                User(id=self.player_id, email=f"player_{self.suffix}@arenago.test", full_name="Atleta Teste", hashed_password="pwd", role="PLAYER", is_active=True),
            ]
            for u in users:
                db.add(u)

            # 2. Organizações
            org_a = Organization(id=self.org_a_id, name=f"Org Arena A {self.suffix}", email=f"orga_{self.suffix}@arenago.test")
            org_b = Organization(id=self.org_b_id, name=f"Org Arena B {self.suffix}", email=f"orgb_{self.suffix}@arenago.test")
            db.add_all([org_a, org_b])

            # 3. Membros das Organizações
            mem_a = OrganizationMember(organization_id=self.org_a_id, user_id=self.manager_a_id, role="MANAGER")
            mem_b = OrganizationMember(organization_id=self.org_b_id, user_id=self.manager_b_id, role="MANAGER")
            db.add_all([mem_a, mem_b])

            # 4. Arenas
            venue_a = Venue(
                id=self.venue_a_id,
                organization_id=self.org_a_id,
                name=f"Arena Alpha {self.suffix}",
                slug=f"arena-alpha-{self.suffix}",
                address_street="Rua dos Esportes",
                address_number="100",
                neighborhood="Centro",
                city="São Paulo",
                state="SP",
                postal_code="01001-000",
                phone="11999990001",
                is_active=True
            )
            venue_b = Venue(
                id=self.venue_b_id,
                organization_id=self.org_b_id,
                name=f"Arena Beta {self.suffix}",
                slug=f"arena-beta-{self.suffix}",
                address_street="Av das Praias",
                address_number="200",
                neighborhood="Jardins",
                city="São Paulo",
                state="SP",
                postal_code="01001-002",
                phone="11999990002",
                is_active=True
            )
            db.add_all([venue_a, venue_b])

            # 5. Contas de pagamento iniciais (estritamente DISCONNECTED)
            acc_a = VenuePaymentAccount(
                venue_id=self.venue_a_id,
                provider="MERCADOPAGO",
                status="DISCONNECTED",
                account_email=None,
                account_name=None,
                encrypted_access_token=None,
                encrypted_refresh_token=None,
                public_key=None,
                live_mode=False
            )
            acc_b = VenuePaymentAccount(
                venue_id=self.venue_b_id,
                provider="MERCADOPAGO",
                status="DISCONNECTED",
                account_email=None,
                account_name=None,
                encrypted_access_token=None,
                encrypted_refresh_token=None,
                public_key=None,
                live_mode=False
            )
            db.add_all([acc_a, acc_b])

            # 6. Quadra na Arena A
            court_a = Court(
                id=self.court_a_id,
                venue_id=self.venue_a_id,
                name=f"Quadra 1 Beach {self.suffix}",
                sport_type="BEACH_TENNIS",
                surface="SAND",
                default_hourly_rate=Decimal("100.00"),
                is_active=True
            )
            db.add(court_a)

            await db.commit()

    async def asyncTearDown(self):
        await self.client.aclose()
        try:
            async with AsyncSessionLocal() as db:
                if self.created_booking_ids:
                    pay_q = await db.execute(select(Payment.id).where(Payment.booking_id.in_(self.created_booking_ids)))
                    pay_ids = pay_q.scalars().all()
                    if pay_ids:
                        await db.execute(delete(PaymentEventLog).where(PaymentEventLog.payment_id.in_(pay_ids)))
                        await db.execute(delete(Payment).where(Payment.id.in_(pay_ids)))
                    await db.execute(delete(Booking).where(Booking.id.in_(self.created_booking_ids)))

                await db.execute(delete(Court).where(Court.venue_id.in_([self.venue_a_id, self.venue_b_id])))
                await db.execute(delete(VenuePaymentAccount).where(VenuePaymentAccount.venue_id.in_([self.venue_a_id, self.venue_b_id])))
                await db.execute(delete(Venue).where(Venue.id.in_([self.venue_a_id, self.venue_b_id])))
                await db.execute(delete(OrganizationMember).where(OrganizationMember.organization_id.in_([self.org_a_id, self.org_b_id])))
                await db.execute(delete(Organization).where(Organization.id.in_([self.org_a_id, self.org_b_id])))
                await db.execute(delete(User).where(User.id.in_([self.superadmin_id, self.manager_a_id, self.manager_b_id, self.player_id])))
                await db.commit()
        except Exception as e:
            print(f"Erro no asyncTearDown: {e}")

    # ==========================================
    # T01: Criação de nova arena -> Mercado Pago inicia desconectado
    # ==========================================
    async def test_t01_new_arena_starts_disconnected(self):
        async with AsyncSessionLocal() as db:
            res_a = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc_a = res_a.scalar_one_or_none()
            self.assertIsNotNone(acc_a)
            self.assertEqual(acc_a.status, "DISCONNECTED")
            self.assertIsNone(acc_a.encrypted_access_token)
            self.assertIsNone(acc_a.encrypted_refresh_token)
            self.assertIsNone(acc_a.account_email)
            self.assertIsNone(acc_a.account_name)
            self.assertIsNone(acc_a.public_key)

    # ==========================================
    # T02: Agendamento online em arena desconectada -> Bloqueado com erro amigável
    # ==========================================
    async def test_t02_online_booking_blocked_when_disconnected(self):
        start = datetime.now(timezone.utc) + timedelta(days=2, hours=10)
        end = start + timedelta(hours=1)
        resp = await self.client.post(
            "/api/v1/payments/create-intent",
            headers={"Authorization": f"Bearer {self.token_player}"},
            json={
                "court_id": self.court_a_id,
                "start_time": start.isoformat(),
                "end_time": end.isoformat(),
                "payment_method": "PIX"
            }
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Esta arena ainda não configurou sua conta de recebimentos do Mercado Pago", resp.json().get("detail", ""))

    # ==========================================
    # T03: Conectar Mercado Pago -> Geração correta da URL OAuth com state assinado
    # ==========================================
    async def test_t03_oauth_url_generation_with_secure_state(self):
        resp = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertFalse(data["connected"])
        self.assertEqual(data["status"], "DISCONNECTED")
        self.assertIsNotNone(data["auth_url"])
        self.assertIn("https://auth.mercadopago.com/authorization", data["auth_url"])
        self.assertIn("state=", data["auth_url"])

        # Extrair state da URL
        import urllib.parse
        parsed = urllib.parse.urlparse(data["auth_url"])
        params = urllib.parse.parse_qs(parsed.query)
        state = params["state"][0]
        verified = verify_oauth_state(state)
        self.assertIsNotNone(verified)
        self.assertEqual(verified["venue_id"], self.venue_a_id)
        self.assertEqual(verified["user_id"], self.manager_a_id)

    # ==========================================
    # T04: Callback com state adulterado ou expirado -> Rejeição
    # ==========================================
    async def test_t04_tampered_or_expired_state_rejected(self):
        # 1. State adulterado
        resp = await self.client.get(
            "/api/v1/payments/oauth/callback?code=fake_code&state=fake_state_123",
            follow_redirects=False
        )
        self.assertEqual(resp.status_code, 302)
        location = resp.headers.get("location", "")
        self.assertIn("error=invalid_or_expired_state", location)

        # 2. State expirado
        expired_state = f"{self.venue_a_id}:{self.manager_a_id}:1600000000:nonce123"
        secret = settings.ENCRYPTION_KEY or settings.SECRET_KEY or "arenago_state_secret_32"
        sig = hmac.new(secret.encode("utf-8"), expired_state.encode("utf-8"), hashlib.sha256).hexdigest()[:16]
        full_expired = f"{expired_state}:{sig}"

        resp_exp = await self.client.get(
            f"/api/v1/payments/oauth/callback?code=fake_code&state={full_expired}",
            follow_redirects=False
        )
        self.assertEqual(resp_exp.status_code, 302)
        self.assertIn("error=invalid_or_expired_state", resp_exp.headers.get("location", ""))

    # ==========================================
    # T05: Callback com gestor de outra arena -> Rejeição por falta de permissão
    # ==========================================
    async def test_t05_unauthorized_user_in_callback_rejected(self):
        # Manager B gerando state para Arena A
        state_unauth = generate_oauth_state(venue_id=self.venue_a_id, user_id=self.manager_b_id)
        resp = await self.client.get(
            f"/api/v1/payments/oauth/callback?code=fake_code&state={state_unauth}",
            follow_redirects=False
        )
        self.assertEqual(resp.status_code, 302)
        self.assertIn("error=unauthorized_venue", resp.headers.get("location", ""))

    # ==========================================
    # T06: Callback válido -> Troca de código, criptografia de tokens e conexão
    # ==========================================
    async def test_t06_valid_callback_connects_and_encrypts(self):
        valid_state = generate_oauth_state(venue_id=self.venue_a_id, user_id=self.manager_a_id)

        mock_exchange = AsyncMock(return_value={
            "access_token": "APP_USR-789012-TEST-TOKEN",
            "refresh_token": "TG-789012-TEST-REFRESH",
            "public_key": "APP_USR-PUBLIC-KEY-123",
            "user_id": 99887766,
            "live_mode": True,
            "account_email": "proprietario_real@alpha.com.br",
            "account_name": "Arena Alpha Real Recebimentos"
        })

        with patch.object(MercadoPagoService, "exchange_oauth_code", mock_exchange):
            resp = await self.client.get(
                f"/api/v1/payments/oauth/callback?code=real_auth_code_123&state={valid_state}",
                follow_redirects=False
            )
            self.assertEqual(resp.status_code, 302)
            location = resp.headers.get("location", "")
            self.assertIn("connected=true", location)
            self.assertIn(f"venue_id={self.venue_a_id}", location)

        # Validar no banco de dados
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            self.assertIsNotNone(acc)
            self.assertEqual(acc.status, "CONNECTED")
            self.assertEqual(acc.account_email, "proprietario_real@alpha.com.br")
            self.assertEqual(acc.account_name, "Arena Alpha Real Recebimentos")
            self.assertTrue(acc.live_mode)
            self.assertNotEqual(acc.encrypted_access_token, "APP_USR-789012-TEST-TOKEN")
            self.assertEqual(decrypt_token(acc.encrypted_access_token), "APP_USR-789012-TEST-TOKEN")
            self.assertEqual(decrypt_token(acc.encrypted_refresh_token), "TG-789012-TEST-REFRESH")

    # ==========================================
    # T07: Conexão da Arena A -> Arena B permanece desconectada (Isolamento Multi-Tenant)
    # ==========================================
    async def test_t07_multi_tenant_isolation(self):
        # Conectar Arena A primeiro
        valid_state = generate_oauth_state(venue_id=self.venue_a_id, user_id=self.manager_a_id)
        mock_exchange = AsyncMock(return_value={
            "access_token": "APP_USR-ARENA-A-TOKEN",
            "refresh_token": "TG-ARENA-A-REFRESH",
            "public_key": "APP_USR-PUB-A",
            "user_id": 111111,
            "live_mode": True,
            "account_email": "alpha@owner.com",
            "account_name": "Arena Alpha"
        })
        with patch.object(MercadoPagoService, "exchange_oauth_code", mock_exchange):
            await self.client.get(
                f"/api/v1/payments/oauth/callback?code=auth_code_a&state={valid_state}",
                follow_redirects=False
            )

        # Consultar Arena B através do Gestor B
        resp_b = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={self.venue_b_id}",
            headers={"Authorization": f"Bearer {self.token_manager_b}"}
        )
        self.assertEqual(resp_b.status_code, 200)
        data_b = resp_b.json()
        self.assertFalse(data_b["connected"])
        self.assertEqual(data_b["status"], "DISCONNECTED")
        self.assertIsNone(data_b["account_email"])
        self.assertIsNone(data_b["account_name"])

    # ==========================================
    # T08: Desconexão da Arena A -> Arena A desconectada, Arena B inalterada
    # ==========================================
    async def test_t08_disconnect_arena_a_leaves_arena_b_unaffected(self):
        # Desconectar Arena A
        resp = await self.client.delete(
            f"/api/v1/payments/manager/disconnect?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(resp.json().get("success"))

        # Validar Arena A no banco
        async with AsyncSessionLocal() as db:
            res_a = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc_a = res_a.scalar_one_or_none()
            self.assertEqual(acc_a.status, "DISCONNECTED")
            self.assertIsNone(acc_a.encrypted_access_token)
            self.assertIsNone(acc_a.account_email)

            res_b = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_b_id))
            acc_b = res_b.scalar_one_or_none()
            self.assertEqual(acc_b.status, "DISCONNECTED")

    # ==========================================
    # T09: Revalidação de conta com credenciais revogadas -> Atualiza para desconectado
    # ==========================================
    async def test_t09_revalidation_with_revoked_credentials_disconnects(self):
        # Definir token inválido na Arena A
        async with AsyncSessionLocal() as db:
            res_a = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc_a = res_a.scalar_one_or_none()
            acc_a.encrypted_access_token = encrypt_token("REVOKED-TOKEN")
            acc_a.status = "CONNECTED"
            await db.commit()

        mock_validate = AsyncMock(return_value={"valid": False, "message": "Token expirado ou revogado."})
        with patch.object(MercadoPagoService, "validate_account_credentials", mock_validate):
            resp = await self.client.post(
                f"/api/v1/payments/manager/reconnect?venue_id={self.venue_a_id}",
                headers={"Authorization": f"Bearer {self.token_manager_a}"}
            )
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertFalse(data["success"])
            self.assertTrue(data.get("requires_reauth"))

        # Verificar se conta passou para DISCONNECTED no banco
        async with AsyncSessionLocal() as db:
            res_a = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc_a = res_a.scalar_one_or_none()
            self.assertEqual(acc_a.status, "DISCONNECTED")
            self.assertIsNone(acc_a.encrypted_access_token)

    # ==========================================
    # T10: Consulta do painel financeiro -> Nenhum dado mockado retornado
    # ==========================================
    async def test_t10_no_mock_data_in_api_responses(self):
        resp_acc = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        content_acc = resp_acc.text
        self.assertNotIn("gestor@arena.com.br", content_acc)
        self.assertNotIn("Arena Parceira Teste", content_acc)
        self.assertNotIn("TEST-ACCESS-TOKEN", content_acc)

        resp_over = await self.client.get(
            f"/api/v1/payments/manager/overview?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        content_over = resp_over.text
        self.assertNotIn("gestor@arena.com.br", content_over)
        self.assertNotIn("Arena Parceira Teste", content_over)

    # ==========================================
    # T11: Tokens descriptografados nunca são expostos no frontend
    # ==========================================
    async def test_t11_private_tokens_never_exposed(self):
        # Conectar com token real
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            acc.encrypted_access_token = encrypt_token("SUPER_SECRET_RAW_TOKEN_999")
            acc.status = "CONNECTED"
            acc.account_email = "owner@alpha.com"
            acc.account_name = "Alpha Arena"
            await db.commit()

        resp = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertNotIn("SUPER_SECRET_RAW_TOKEN_999", json.dumps(data))
        self.assertNotIn("encrypted_access_token", data)
        self.assertNotIn("encrypted_refresh_token", data)

    # ==========================================
    # T12: Distinção entre modo sandbox e modo live
    # ==========================================
    async def test_t12_sandbox_and_live_mode_distinction(self):
        # Testar conta live
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            acc.status = "CONNECTED"
            acc.live_mode = True
            acc.encrypted_access_token = encrypt_token("TOKEN_LIVE")
            await db.commit()

        resp_live = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        self.assertTrue(resp_live.json().get("live_mode"))

        # Testar conta sandbox
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            acc.live_mode = False
            await db.commit()

        resp_sand = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        self.assertFalse(resp_sand.json().get("live_mode"))

    # ==========================================
    # T13: Google OAuth preservado
    # ==========================================
    async def test_t13_google_oauth_preserved(self):
        # O endpoint oficial Google Auth do ArenaGo é POST /api/v1/auth/google
        # Rejeita chamadas sem credencial com 400 Bad Request
        resp_empty = await self.client.post("/api/v1/auth/google", json={"credential": ""})
        self.assertEqual(resp_empty.status_code, 400)
        self.assertIn("Credencial oficial do Google ausente", resp_empty.json().get("detail", ""))

        # Rejeita credenciais inválidas (validando junto às APIs oficiais)
        resp_fake = await self.client.post("/api/v1/auth/google", json={"credential": "invalid_fake_google_token_12345"})
        self.assertIn(resp_fake.status_code, [400, 401, 503])

    # ==========================================
    # T14: Agendamentos presenciais funcionam sem Mercado Pago conectado
    # ==========================================
    async def test_t14_manual_in_person_bookings_work_without_mercadopago(self):
        # Garantir que a arena está com status DISCONNECTED
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            acc.status = "DISCONNECTED"
            acc.encrypted_access_token = None
            await db.commit()

        start = datetime.now(timezone.utc) + timedelta(days=3, hours=14)
        end = start + timedelta(hours=1)

        resp = await self.client.post(
            "/api/v1/bookings",
            headers={"Authorization": f"Bearer {self.token_manager_a}"},
            json={
                "court_id": self.court_a_id,
                "start_time": start.isoformat(),
                "end_time": end.isoformat(),
                "booking_type": "IN_PERSON",
                "payment_method": "CASH",
                "notes": "Agendamento presencial balcão"
            }
        )
        self.assertEqual(resp.status_code, 201)
        booking_data = resp.json()
        self.created_booking_ids.append(booking_data["id"])
        self.assertEqual(booking_data["booking_type"], "IN_PERSON")
        self.assertEqual(booking_data["court_id"], self.court_a_id)

    # ==========================================
    # P0.2 - T15: Troca de código OAuth envia test_token=true em ambiente Sandbox
    # ==========================================
    async def test_t15_oauth_token_exchange_includes_test_token_in_sandbox(self):
        from unittest.mock import MagicMock
        sent_payloads = []

        mock_post_resp = MagicMock()
        mock_post_resp.status_code = 200
        mock_post_resp.json.return_value = {
            "access_token": "TEST-123456789-TOKEN",
            "refresh_token": "TG-123456789-REFRESH",
            "public_key": "TEST-PUB-KEY",
            "user_id": 123456,
            "live_mode": False
        }

        mock_get_resp = MagicMock()
        mock_get_resp.status_code = 200
        mock_get_resp.json.return_value = {
            "email": "test_seller@test.com",
            "first_name": "Vendedor",
            "last_name": "Teste"
        }

        async def fake_post(client_self, url, *args, **kwargs):
            if "json" in kwargs:
                sent_payloads.append(kwargs["json"])
            elif "data" in kwargs:
                sent_payloads.append(kwargs["data"])
            return mock_post_resp

        async def fake_get(client_self, url, *args, **kwargs):
            return mock_get_resp

        original_sandbox = settings.MERCADOPAGO_SANDBOX
        original_secret = settings.MERCADOPAGO_CLIENT_SECRET
        original_client_id = settings.MERCADOPAGO_CLIENT_ID
        try:
            settings.MERCADOPAGO_SANDBOX = True
            settings.MERCADOPAGO_CLIENT_SECRET = "TEST_VALID_SECRET_123"
            settings.MERCADOPAGO_CLIENT_ID = "998877"
            with patch("httpx.AsyncClient.post", fake_post):
                with patch("httpx.AsyncClient.get", fake_get):
                    res = await MercadoPagoService.exchange_oauth_code("code_sandbox_123")
                    self.assertFalse(res["live_mode"])
                    self.assertEqual(res["account_email"], "test_seller@test.com")
                    self.assertEqual(res["account_name"], "Vendedor Teste")
                    self.assertTrue(len(sent_payloads) > 0)
                    self.assertEqual(sent_payloads[0].get("test_token"), "true")
        finally:
            settings.MERCADOPAGO_SANDBOX = original_sandbox
            settings.MERCADOPAGO_CLIENT_SECRET = original_secret
            settings.MERCADOPAGO_CLIENT_ID = original_client_id

    # ==========================================
    # P0.2 - T16: Conta LIVE conectada em Sandbox bloqueia cobranças reais (Safety Rail)
    # ==========================================
    async def test_t16_live_account_blocked_from_payments_when_system_in_sandbox(self):
        original_sandbox = settings.MERCADOPAGO_SANDBOX
        try:
            settings.MERCADOPAGO_SANDBOX = True
            # Configurar Arena A como conectada com conta LIVE
            async with AsyncSessionLocal() as db:
                res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
                acc = res.scalar_one_or_none()
                acc.status = "CONNECTED"
                acc.live_mode = True
                acc.encrypted_access_token = encrypt_token("APP_USR-PERSONAL-DEV-TOKEN")
                acc.account_email = "developer@personal.com"
                acc.account_name = "Dev Personal Account"
                await db.commit()

            start = datetime.now(timezone.utc) + timedelta(days=2, hours=10)
            end = start + timedelta(hours=1)
            resp = await self.client.post(
                "/api/v1/payments/create-intent",
                headers={"Authorization": f"Bearer {self.token_player}"},
                json={
                    "court_id": self.court_a_id,
                    "start_time": start.isoformat(),
                    "end_time": end.isoformat(),
                    "payment_method": "PIX"
                }
            )
            # DEVE falhar com 400 por segurança: sistema em Sandbox não pode cobrar conta LIVE
            self.assertEqual(resp.status_code, 400)
            detail = resp.json().get("detail", "")
            self.assertIn("LIVE", detail)
            self.assertIn("Sandbox", detail)
        finally:
            settings.MERCADOPAGO_SANDBOX = original_sandbox

    # ==========================================
    # P0.2 - T17: Desconexão limpa live_mode e prepara arena para nova conta de teste
    # ==========================================
    async def test_t17_disconnect_resets_live_mode_and_credentials(self):
        # Conectar conta live
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            acc.status = "CONNECTED"
            acc.live_mode = True
            acc.encrypted_access_token = encrypt_token("LIVE-TOKEN-TEMP")
            await db.commit()

        # Desconectar via endpoint de manager
        resp = await self.client.delete(
            f"/api/v1/payments/manager/disconnect?venue_id={self.venue_a_id}",
            headers={"Authorization": f"Bearer {self.token_manager_a}"}
        )
        self.assertEqual(resp.status_code, 200)

        # Verificar se live_mode foi resetado para False
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == self.venue_a_id))
            acc = res.scalar_one_or_none()
            self.assertEqual(acc.status, "DISCONNECTED")
            self.assertFalse(acc.live_mode)
            self.assertIsNone(acc.encrypted_access_token)

    # ==========================================
    # P0.2 - T18: Estorno não utiliza token global do desenvolvedor como fallback
    # ==========================================
    async def test_t18_refund_strictly_uses_venue_token_no_global_fallback(self):
        original_sandbox = settings.MERCADOPAGO_SANDBOX
        try:
            settings.MERCADOPAGO_SANDBOX = False
            # Em produção, sem token da arena deve lançar ValueError e nunca usar token global
            with self.assertRaises(ValueError) as ctx:
                await MercadoPagoService.refund_payment("pay_999", access_token=None)
            self.assertIn("Token da arena obrigatório", str(ctx.exception))
        finally:
            settings.MERCADOPAGO_SANDBOX = original_sandbox

