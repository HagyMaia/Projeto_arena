import asyncio
import json
import os
import random
import sys
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

sys.path.insert(0, os.path.abspath("."))

os.environ["ENVIRONMENT"] = "testing"
os.environ["MERCADOPAGO_SANDBOX"] = "true"

from app.core.config import settings
settings.ENVIRONMENT = "testing"
settings.MERCADOPAGO_SANDBOX = True

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.arena_request import ArenaRequest
from app.models.booking import Booking
from app.models.payment import Payment, PaymentEventLog, VenuePaymentAccount
from app.models.user import User
from app.models.venue import Court, OperatingHour, Venue, WhatsAppContact
from app.services.mercadopago_service import (
    MercadoPagoService,
    decrypt_token,
    encrypt_token,
)


class ArenaAndPaymentFlowIntegrationTest(unittest.IsolatedAsyncioTestCase):
    """
    Testes de integração ponta a ponta:
    1. Cadastro de arena público (/cadastrar-arena -> /arena-requests)
    2. Aprovação pelo SuperAdmin (/admin -> /arena-requests/{id}/approve)
    3. Criação direta de arena com proprietário (/admin/venues-with-owner)
    4. Vinculação da conta Mercado Pago por arena com Fernet
    5. Revalidação e reconexão de credenciais Mercado Pago
    6. Criação de reserva e geração de cobrança Pix BACEN
    7. Webhook de confirmação automática (PENDING -> PAID / CONFIRMED)
    8. Visão financeira consolidada do Gestor (/manager)
    9. Estorno integral com liberação da agenda
    """

    async def asyncSetUp(self):
        from app.core.database import engine, Base
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        self.transport = ASGITransport(app=app)
        self.client = AsyncClient(transport=self.transport, base_url="http://testserver")

        # Gerar tokens de autenticação JWT para os diferentes perfis
        self.superadmin_user_id = f"test_super_{uuid.uuid4().hex[:6]}"
        self.superadmin_token = create_access_token(
            subject=self.superadmin_user_id,
            role="SUPERADMIN"
        )
        self.manager_user_id = f"test_mgr_{uuid.uuid4().hex[:6]}"
        self.manager_token = create_access_token(
            subject=self.manager_user_id,
            role="MANAGER"
        )
        self.player_user_id = f"test_player_{uuid.uuid4().hex[:6]}"
        self.player_token = create_access_token(
            subject=self.player_user_id,
            role="PLAYER"
        )

        # Garantir que os usuários existem no banco para relacionamentos de chave estrangeira
        self.created_venue_ids = []
        self.created_request_ids = []
        self.created_booking_ids = []
        self.created_user_ids = [self.superadmin_user_id, self.manager_user_id, self.player_user_id]
        self.created_org_ids = []

        async with AsyncSessionLocal() as db:
            for uid, role, prefix, full_name in [
                (self.superadmin_user_id, "SUPERADMIN", "super", "Super Administrador"),
                (self.manager_user_id, "MANAGER", "manager", "Gestor de Arena"),
                (self.player_user_id, "PLAYER", "atleta", "Atleta de Teste ArenaGo"),
            ]:
                p_res = await db.execute(select(User).where(User.id == uid))
                if not p_res.scalar_one_or_none():
                    user = User(
                        id=uid,
                        email=f"{prefix}_{uuid.uuid4().hex[:4]}@arenago.test",
                        full_name=full_name,
                        phone="11999998888",
                        hashed_password="hash_test_password",
                        role=role,
                        is_active=True
                    )
                    db.add(user)
            await db.commit()

    async def asyncTearDown(self):
        await self.client.aclose()
        # Limpeza estrita de entidades de teste para não poluir o banco remoto
        try:
            from sqlalchemy import delete
            from app.models.organization import Organization, OrganizationMember
            from app.models.subscription import Subscription
            async with AsyncSessionLocal() as db:
                if self.created_booking_ids:
                    # Obter payment_ids
                    pay_q = await db.execute(select(Payment.id).where(Payment.booking_id.in_(self.created_booking_ids)))
                    pay_ids = pay_q.scalars().all()
                    if pay_ids:
                        await db.execute(delete(PaymentEventLog).where(PaymentEventLog.payment_id.in_(pay_ids)))
                        await db.execute(delete(Payment).where(Payment.id.in_(pay_ids)))
                    await db.execute(delete(Booking).where(Booking.id.in_(self.created_booking_ids)))

                if self.created_venue_ids:
                    # Obter org_ids associados se não rastreados
                    v_q = await db.execute(select(Venue.organization_id).where(Venue.id.in_(self.created_venue_ids)))
                    for oid in v_q.scalars().all():
                        if oid and oid not in self.created_org_ids:
                            self.created_org_ids.append(oid)

                    await db.execute(delete(WhatsAppContact).where(WhatsAppContact.venue_id.in_(self.created_venue_ids)))
                    await db.execute(delete(OperatingHour).where(OperatingHour.venue_id.in_(self.created_venue_ids)))
                    await db.execute(delete(VenuePaymentAccount).where(VenuePaymentAccount.venue_id.in_(self.created_venue_ids)))
                    await db.execute(delete(Court).where(Court.venue_id.in_(self.created_venue_ids)))
                    await db.execute(delete(Venue).where(Venue.id.in_(self.created_venue_ids)))

                if self.created_org_ids:
                    # Obter users membros associados
                    m_q = await db.execute(select(OrganizationMember.user_id).where(OrganizationMember.organization_id.in_(self.created_org_ids)))
                    for uid in m_q.scalars().all():
                        if uid and uid not in self.created_user_ids:
                            self.created_user_ids.append(uid)

                    await db.execute(delete(Subscription).where(Subscription.organization_id.in_(self.created_org_ids)))
                    await db.execute(delete(OrganizationMember).where(OrganizationMember.organization_id.in_(self.created_org_ids)))
                    await db.execute(delete(Organization).where(Organization.id.in_(self.created_org_ids)))

                if self.created_request_ids:
                    await db.execute(delete(ArenaRequest).where(ArenaRequest.id.in_(self.created_request_ids)))

                if self.created_user_ids:
                    await db.execute(delete(User).where(User.id.in_(self.created_user_ids)))

                await db.commit()
        except Exception as e:
            print(f"Aviso durante cleanup do teste: {e}")
        finally:
            from app.core.database import engine
            await engine.dispose()

    async def test_01_public_arena_request_and_admin_approval_flow(self):
        """
        Testa o fluxo completo do formulário público de cadastro de arena
        e a posterior aprovação pelo SuperAdmin com inicialização automática do Mercado Pago.
        """
        unique_suffix = uuid.uuid4().hex[:6]
        arena_name = f"Arena Beach Prime {unique_suffix}"
        manager_email = f"gestor_{unique_suffix}@arenaprime.com"

        # 1. Submissão pública da solicitação
        payload = {
            "responsible_name": "Gestor Responsável Prime",
            "email": manager_email,
            "whatsapp": "92991234567",
            "document_type": "CNPJ",
            "document_number": f"{random.randint(10, 99)}.{random.randint(100, 999)}.{random.randint(100, 999)}/0001-{random.randint(10, 99)}",
            "arena_name": arena_name,
            "description": "Complexo esportivo com quadras de beach tennis e society.",
            "postal_code": "69050-000",
            "address_street": "Avenida Djalma Batista",
            "address_number": "1000",
            "neighborhood": "Chapada",
            "city": "Manaus",
            "state": "AM",
            "sports_modalities": ["Beach Tennis", "Futebol Society"],
            "court_count": 2,
            "operating_hours_info": "Segunda a Sábado das 06h às 23h, Domingo das 07h às 20h",
            "additional_notes": "Solicitação com prioridade de teste."
        }

        resp = await self.client.post("/api/v1/arena-requests", json=payload)
        self.assertEqual(resp.status_code, 201, f"Erro ao criar solicitação: {resp.text}")
        data = resp.json()
        request_id = data["id"]
        self.created_request_ids.append(request_id)
        self.assertEqual(data["status"], "PENDING")
        self.assertIn("REQ-2026-", data["request_number"])
        self.assertIn("whatsapp_url", data)

        # 2. Aprovação pelo SuperAdmin
        approve_resp = await self.client.post(
            f"/api/v1/arena-requests/{request_id}/approve",
            headers={"Authorization": f"Bearer {self.superadmin_token}"},
            json={"decision_notes": "Aprovado via teste automatizado de integração."}
        )
        self.assertEqual(approve_resp.status_code, 200, f"Erro ao aprovar: {approve_resp.text}")
        approve_data = approve_resp.json()
        self.assertTrue(approve_data["success"])
        venue_id = approve_data["venue_id"]
        self.created_venue_ids.append(venue_id)

        # 3. Verificar persistência no banco de dados (Neon PostgreSQL)
        async with AsyncSessionLocal() as db:
            # Validar Arena (V5: Criada em DRAFT com is_published=False)
            v_res = await db.execute(select(Venue).where(Venue.id == venue_id))
            venue = v_res.scalar_one_or_none()
            self.assertIsNotNone(venue)
            self.assertFalse(venue.is_published, "Na V5, a arena nasce em DRAFT (is_published=False)")
            self.assertFalse(venue.is_deleted)
            self.assertTrue(venue.is_active)

            # Validar Quadra Inicial (V5: 1 quadra em DRAFT 'Quadra 01', is_active=False)
            courts_res = await db.execute(select(Court).where(Court.venue_id == venue_id))
            courts = courts_res.scalars().all()
            self.assertEqual(len(courts), 1, "Na V5, nasce com 1 quadra inicial em rascunho")
            self.assertEqual(courts[0].name, "Quadra 01")
            self.assertFalse(courts[0].is_active)

            # Validar Horários de Funcionamento (7 dias)
            hours_res = await db.execute(select(OperatingHour).where(OperatingHour.venue_id == venue_id))
            hours = hours_res.scalars().all()
            self.assertEqual(len(hours), 7)

            # Validar Contato Oficial de WhatsApp
            wa_res = await db.execute(select(WhatsAppContact).where(WhatsAppContact.venue_id == venue_id))
            contacts = wa_res.scalars().all()
            self.assertTrue(len(contacts) >= 1)
            self.assertTrue(contacts[0].is_primary)
            self.assertEqual(contacts[0].phone_number, "92991234567")

            # Validar Conta Mercado Pago estritamente DISCONNECTED (Segurança P0 Multi-tenant)
            vpa_res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == venue_id))
            vpa = vpa_res.scalar_one_or_none()
            self.assertIsNotNone(vpa, "VenuePaymentAccount deve ser criada automaticamente na aprovação")
            self.assertEqual(vpa.status, "DISCONNECTED")
            self.assertIsNone(vpa.encrypted_access_token)
            self.assertIsNone(vpa.account_email)

        print("  [OK] Fluxo de Solicitação e Aprovação de Arena com Mercado Pago validado.")

    async def test_02_admin_direct_venue_creation(self):
        """
        Valida o endpoint do painel de administração para criação direta de arenas
        (/api/v1/admin/venues-with-owner), confirmando que a arena já nasce publicada
        e com VenuePaymentAccount inicializada.
        """
        suffix = uuid.uuid4().hex[:6]
        payload = {
            "name": f"Complexo Poliesportivo Direto {suffix}",
            "description": "Arena criada diretamente pelo painel administrativo.",
            "phone": "92999887766",
            "address_street": "Rua Recife",
            "address_number": "500",
            "neighborhood": "Adrianópolis",
            "city": "Manaus",
            "state": "AM",
            "postal_code": "69057-002",
            "owner_name": "Gestor Administrativo",
            "owner_email": f"gestor_{suffix}@adminarenago.com",
            "owner_phone": "92999887766",
            "owner_password": "SenhaSegura123!",
            "plan_tier": "PRO",
            "courts": [
                {
                    "name": "Quadra Central Padel 1",
                    "sport_type": "PADEL",
                    "surface": "SYNTHETIC_GRASS",
                    "is_indoor": True,
                    "default_hourly_rate": 140.0
                }
            ]
        }

        resp = await self.client.post(
            "/api/v1/admin/venues-with-owner",
            headers={"Authorization": f"Bearer {self.superadmin_token}"},
            json=payload
        )
        self.assertEqual(resp.status_code, 201, f"Erro ao criar arena direta: {resp.text}")
        data = resp.json()
        venue_id = data.get("venue", {}).get("id") or data["id"]
        self.created_venue_ids.append(venue_id)

        async with AsyncSessionLocal() as db:
            # Conferir Venue
            v_res = await db.execute(select(Venue).where(Venue.id == venue_id))
            venue = v_res.scalar_one_or_none()
            self.assertIsNotNone(venue)
            self.assertTrue(venue.is_published)
            self.assertFalse(venue.is_deleted)

            # Conferir Quadra
            c_res = await db.execute(select(Court).where(Court.venue_id == venue_id))
            court = c_res.scalars().first()
            self.assertEqual(court.sport_type, "PADEL")

            # Conferir VenuePaymentAccount (Segurança P0 Multi-tenant: inicia DISCONNECTED)
            vpa_res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == venue_id))
            vpa = vpa_res.scalar_one_or_none()
            self.assertIsNotNone(vpa)
            self.assertEqual(vpa.status, "DISCONNECTED")
            self.assertIsNone(vpa.encrypted_access_token)

        print("  [OK] Criação direta no painel admin com VenuePaymentAccount validada.")

    async def test_03_mercado_pago_reconnect_and_oauth_endpoints(self):
        """
        Valida a obtenção da conta de pagamentos da arena, a URL oficial OAuth,
        a reconexão e a validação de permissões/credenciais.
        """
        # 1. Pegar uma arena existente
        async with AsyncSessionLocal() as db:
            v_res = await db.execute(select(Venue).limit(1))
            venue = v_res.scalar_one_or_none()
            if not venue:
                from app.models.organization import Organization
                org = Organization(name="Org Test 03")
                db.add(org)
                await db.flush()
                self.created_org_ids.append(org.id)
                venue = Venue(
                    organization_id=org.id,
                    name="Arena Test 03",
                    slug=f"arena-test-{uuid.uuid4().hex[:6]}",
                    address_street="Rua Teste",
                    address_number="100",
                    neighborhood="Bairro",
                    city="Manaus",
                    state="AM",
                    postal_code="69000-000",
                    is_published=True,
                    is_active=True
                )
                db.add(venue)
                await db.flush()
                self.created_venue_ids.append(venue.id)
                vpa = VenuePaymentAccount(venue_id=venue.id, status="DISCONNECTED")
                db.add(vpa)
                await db.commit()
            self.assertIsNotNone(venue)
            venue_id = venue.id

        # 2. Consultar status da conta Mercado Pago
        acc_resp = await self.client.get(
            f"/api/v1/payments/manager/account?venue_id={venue_id}",
            headers={"Authorization": f"Bearer {self.superadmin_token}"}
        )
        self.assertEqual(acc_resp.status_code, 200)
        acc_data = acc_resp.json()
        self.assertIn("auth_url", acc_data)
        self.assertIn("https://auth.mercadopago.com/authorization", acc_data["auth_url"])

        # 3. Testar endpoint de reconexão / revalidação de credenciais
        reconn_resp = await self.client.post(
            f"/api/v1/payments/manager/reconnect?venue_id={venue_id}",
            headers={"Authorization": f"Bearer {self.superadmin_token}"}
        )
        self.assertEqual(reconn_resp.status_code, 200)
        reconn_data = reconn_resp.json()
        # Se a arena estiver desconectada (sem tokens), a reconexão exige novo fluxo OAuth (Segurança P0)
        if not reconn_data.get("connected"):
            self.assertTrue(reconn_data.get("requires_reauth"))
            self.assertFalse(reconn_data.get("success"))
        else:
            self.assertTrue(reconn_data.get("success"))

        print("  [OK] Endpoints de Mercado Pago OAuth e Reconexão validados.")

    async def test_04_full_booking_pix_payment_and_confirmation_flow(self):
        """
        Valida o fluxo ponta a ponta do marketplace:
        1. Criação do intent de pagamento e reserva temporária
        2. Validação da cobrança Pix BACEN (EMV e QR Code)
        3. Confirmação automática via Webhook do Mercado Pago
        4. Transição de status para CONFIRMED e PAID
        5. Atualização da visão financeira do Gestor
        6. Estorno integral pelo Gestor
        """
        # Obter quadra ativa e conectar temporariamente a conta de pagamentos da arena para o teste
        async with AsyncSessionLocal() as db:
            c_res = await db.execute(
                select(Court)
                .join(Court.venue)
                .where(Venue.is_published == True, Venue.is_active == True)
                .options(selectinload(Court.venue).selectinload(Venue.payment_account))
                .limit(1)
            )
            court = c_res.scalar_one_or_none()
            if not court:
                from app.models.organization import Organization
                org = Organization(name="Org Test 04")
                db.add(org)
                await db.flush()
                self.created_org_ids.append(org.id)
                v = Venue(
                    organization_id=org.id,
                    name="Arena Test 04",
                    slug=f"arena-test-{uuid.uuid4().hex[:6]}",
                    address_street="Rua Teste",
                    address_number="100",
                    neighborhood="Bairro",
                    city="Manaus",
                    state="AM",
                    postal_code="69000-000",
                    is_published=True,
                    is_active=True
                )
                db.add(v)
                await db.flush()
                self.created_venue_ids.append(v.id)
                court = Court(
                    venue_id=v.id,
                    name="Quadra 01",
                    sport_type="BEACH_TENNIS",
                    surface="SAND",
                    default_hourly_rate=100.0,
                    is_active=True
                )
                db.add(court)
                await db.flush()
            self.assertIsNotNone(court)
            court_id = court.id
            venue_id = court.venue_id

            acc_res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == venue_id))
            acc = acc_res.scalar_one_or_none()
            if not acc:
                acc = VenuePaymentAccount(venue_id=venue_id)
                db.add(acc)
            acc.status = "CONNECTED"
            acc.encrypted_access_token = encrypt_token("APP_USR-TEST-ACCESS-TOKEN-ARENA")
            acc.account_email = "gestor.teste@arenago.com.br"
            acc.account_name = "Arena Teste Conectada"
            await db.commit()

        # Definir horário futuro
        now = datetime.now(timezone.utc)
        random_days = random.randint(35, 180)
        start_time = (now + timedelta(days=random_days)).replace(hour=14, minute=0, second=0, microsecond=0)
        end_time = start_time + timedelta(hours=1)

        # 1. Gerar intenção de pagamento Pix (com mock do gateway Mercado Pago para ambiente de teste)
        from unittest.mock import patch
        
        intent_payload = {
            "court_id": court_id,
            "start_time": start_time.isoformat(),
            "end_time": end_time.isoformat(),
            "payment_method": "PIX",
            "booking_type": "ONLINE_SINGLE",
            "notes": "Reserva automatizada de teste."
        }
        
        mock_pix = {
            "id": "mp_test_pix_123",
            "mp_payment_id": "mp_test_pix_123",
            "status": "pending",
            "status_detail": "pending_waiting_transfer",
            "pix_code": "00020126580014br.gov.bcb.pix0136123e4567-e89b-12d3-a456-426614174000520400005303986540510.005802BR5913ArenaGo Test6008Brasilia62070503***6304E2CA",
            "pix_qr_code": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            "transaction_amount": 100.0,
            "date_created": datetime.now(timezone.utc).isoformat(),
            "date_of_expiration": (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
        }
        
        with patch.object(MercadoPagoService, "create_pix_payment", return_value=mock_pix):
            intent_resp = await self.client.post(
                "/api/v1/payments/create-intent",
                headers={"Authorization": f"Bearer {self.player_token}"},
                json=intent_payload
            )
        self.assertEqual(intent_resp.status_code, 201, f"Erro no intent: {intent_resp.text}")
        intent_data = intent_resp.json()
        booking_id = intent_data["booking_id"]
        payment_id = intent_data["payment_id"]
        self.created_booking_ids.append(booking_id)

        self.assertIn(intent_data["status"], ["PENDING", "PENDING_PAYMENT"])
        self.assertTrue(intent_data["pix_code"].startswith("00020126580014br.gov.bcb.pix"))
        self.assertTrue(bool(intent_data["pix_qr_code"]))
        self.assertTrue(intent_data["amount"] > 0)

        # 2. Consultar status antes do pagamento (deve estar PENDING)
        status_resp = await self.client.get(f"/api/v1/payments/status/{booking_id}")
        self.assertEqual(status_resp.status_code, 200)
        self.assertFalse(status_resp.json()["is_confirmed"])
        self.assertEqual(status_resp.json()["payment_status"], "PENDING")

        # 3. Simular disparo do Webhook oficial do Mercado Pago aprovado
        MercadoPagoService.simulate_payment_approval("mp_test_pix_123", amount=float(intent_data["amount"]))
        webhook_payload = {
            "action": "payment.created",
            "data": {
                "id": "mp_test_pix_123"
            }
        }
        # Dispara via webhook
        webhook_resp = await self.client.post(
            f"/api/v1/payments/webhook?data.id=mp_test_pix_123&id=mp_test_pix_123",
            json=webhook_payload
        )
        self.assertEqual(webhook_resp.status_code, 200)

        # 4. Verificar se a reserva e o pagamento transitaram para CONFIRMED e PAID
        status_after_resp = await self.client.get(f"/api/v1/payments/status/{booking_id}")
        self.assertEqual(status_after_resp.status_code, 200)
        status_after = status_after_resp.json()
        self.assertTrue(status_after["is_confirmed"])
        self.assertEqual(status_after["booking_status"], "CONFIRMED")
        self.assertEqual(status_after["payment_status"], "PAID")
        self.assertIsNotNone(status_after["voucher_code"])

        # 5. Conferir visão financeira do Gestor (/manager)
        overview_resp = await self.client.get(
            f"/api/v1/payments/manager/financial-overview?venue_id={venue_id}",
            headers={"Authorization": f"Bearer {self.superadmin_token}"}
        )
        self.assertEqual(overview_resp.status_code, 200)
        overview_data = overview_resp.json()
        self.assertTrue(overview_data["metrics"]["gross_revenue"] > 0)
        self.assertTrue(overview_data["metrics"]["count_paid"] >= 1)

        # Localizar a transação da nossa reserva na lista
        matching_tx = [t for t in overview_data["transactions"] if t["booking_id"] == booking_id]
        self.assertEqual(len(matching_tx), 1)
        self.assertEqual(matching_tx[0]["status"], "PAID")

        # 6. Testar Estorno Integral pelo Gestor
        refund_resp = await self.client.post(
            f"/api/v1/payments/{booking_id}/refund",
            headers={"Authorization": f"Bearer {self.superadmin_token}"}
        )
        self.assertEqual(refund_resp.status_code, 200)
        refund_data = refund_resp.json()
        self.assertTrue(refund_data["success"])

        # Verificar se status da reserva virou CANCELLED e pagamento REFUNDED
        async with AsyncSessionLocal() as db:
            b_res = await db.execute(select(Booking).where(Booking.id == booking_id))
            b = b_res.scalar_one_or_none()
            self.assertEqual(b.status, "CANCELLED")
            self.assertEqual(b.payment_status, "REFUNDED")

            p_res = await db.execute(select(Payment).where(Payment.id == payment_id))
            p = p_res.scalar_one_or_none()
            self.assertEqual(p.status, "REFUNDED")
            self.assertIsNotNone(p.refunded_at)

            # Saneamento de segurança P0: restaurar status DISCONNECTED
            vpa_res = await db.execute(select(VenuePaymentAccount).where(VenuePaymentAccount.venue_id == venue_id))
            vpa_cleanup = vpa_res.scalar_one_or_none()
            if vpa_cleanup:
                vpa_cleanup.status = "DISCONNECTED"
                vpa_cleanup.encrypted_access_token = None
                vpa_cleanup.account_email = None
                vpa_cleanup.account_name = None
                await db.commit()

        print("  [OK] Fluxo de Reserva, Cobrança Pix, Webhook, Dashboard Gestor e Estorno validado com sucesso!")


if __name__ == "__main__":
    unittest.main()
