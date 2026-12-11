# ArenaGo — Checklist Operacional de Go-Live Comercial (V2)

**Data:** 10 de Dezembro de 2026  
**Versão:** 2.0 (Pós-Auditoria Independente)  
**Status do Checklist:** **PRONTO PARA DEPLOY EM PRODUÇÃO**

---

## 1. Variáveis de Ambiente Mandatórias

### 1.1. Backend (`apps/api/.env`)

| Variável | Configuração Produção | Finalidade / Validação |
|---|---|---|
| `ENVIRONMENT` | `production` | Ativa verificações estritas de segurança e desativa mocks/fallbacks. |
| `SECRET_KEY` | *(Gerar chave de 64 caracteres hexadecimais)* | Assinatura segura de tokens JWT. O sistema bloqueia chaves padrão. |
| `ALGORITHM` | `HS256` | Algoritmo criptográfico dos tokens de acesso. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `60` ou `120` | Janela de expiração dos tokens de sessão. |
| `DATABASE_URL` | `postgresql+asyncpg://user:pass@host/db?ssl=require` | Conexão segura com pooling com o PostgreSQL Neon. |
| `MERCADOPAGO_ACCESS_TOKEN` | `APP_USR-...` | Token de produção da conta integradora do ArenaGo. |
| `MERCADOPAGO_PUBLIC_KEY` | `APP_USR-...` | Chave pública do Mercado Pago para o frontend. |
| `MERCADOPAGO_CLIENT_ID` | `...` | ID da aplicação no portal Mercado Pago Developers. |
| `MERCADOPAGO_CLIENT_SECRET` | `...` | Segredo OAuth para troca de tokens das arenas parceiras. |
| `MERCADOPAGO_WEBHOOK_SECRET` | `...` | Segredo HMAC-SHA256 para validação do header `x-signature`. |
| `MERCADOPAGO_REDIRECT_URI` | `https://api.arenago.com.br/api/v1/payments/oauth/callback` | Callback de autorização OAuth por organização. |
| `MERCADOPAGO_SANDBOX` | `false` | Desativa emulação de pagamentos e exige transações bancárias reais. |
| `FERNET_KEY` | *(Chave Fernet de 32 bytes em base64)* | Criptografia simétrica em repouso dos tokens OAuth no PostgreSQL. |
| `CORS_ORIGINS` | `https://arenago.com.br,https://admin.arenago.com.br` | Restrição estrita de origens HTTP permitidas. |

### 1.2. Frontend (`apps/web/.env.production`)

| Variável | Valor de Produção | Finalidade |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.arenago.com.br/api/v1` | URL base da API REST. |
| `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` | `APP_USR-...` | Inicialização do SDK do Mercado Pago no Checkout. |

---

## 2. Banco de Dados & Migrações

- [x] **Migração 001:** `migrations/001_initial_schema.sql` (Estrutura base, GiST constraints, tabelas centrais).
- [x] **Migração 002:** `migrations/002_reconciliation_and_audit_indexes.sql` (Status `PENDING_RECONCILIATION`, índices de busca rápida e auditoria de pagamentos).
- [x] **Rollback Testado:** `migrations/002_rollback_reconciliation_and_audit_indexes.sql` validado para rollback seguro em caso de contingência.
- [x] **Advisory Locks Nativos:** Testado e aprovado o uso de `pg_advisory_xact_lock` no pool Neon.
- [x] **Bkp Automatizado:** Políticas diárias de Point-in-Time Recovery (PITR) ativas no Neon PostgreSQL.

---

## 3. Segurança & Isolamento

- [x] **Validação de Início de Produção:** `validate_production_security()` executa no boot da aplicação e recusa subir se chaves de desenvolvimento estiverem presentes.
- [x] **Multi-Tenancy Enforced:**
  - Bloqueio de cancelamento de reservas entre diferentes organizações (`verify_booking_manager_access`).
  - Bloqueio de recebimento de caixa cruzado entre arenas (`verify_venue_manager_access`).
  - Bloqueio de consulta a dados financeiros de terceiros (`verify_manager_venue_permission`).
- [x] **Proteção de Webhooks:** Validação estrita de assinatura `x-signature` com `ts` e `v1` via HMAC-SHA256, com rejeição de notificações sem chave.
- [x] **Proteção de Tokens Sensíveis:** `access_token` e `refresh_token` do Mercado Pago armazenados no PostgreSQL com cifragem Fernet.

---

## 4. Rotinas Operacionais & Background Tasks

- [x] **Expiração de Holds:** Execução periódica de `expire_unpaid_bookings()` com `skip_locked=True` para liberar slots de reservas não pagas no prazo de 15 minutos.
- [x] **Reconciliação de Pagamentos Tardios:** Fila de pagamentos com status `PENDING_RECONCILIATION` exibida no painel do gestor para aprovação ou estorno com 1 clique.
- [x] **Horários de Operação:** Sistema dinâmico calculando capacidade e horários reais por dia da semana e pós-meia-noite.

---

## 5. Playbook de Contingência & Rollback

Caso ocorra anomalia pós-deploy em produção:
1. **Reverter Tráfego Frontend:** No dashboard da Vercel, acionar rollback instantâneo para o deployment anterior estável.
2. **Reverter API:** Fazer rollback da release no Render / Fly.io / AWS ECS.
3. **Rollback de Banco de Dados:**
   ```bash
   psql $DATABASE_URL -f migrations/002_rollback_reconciliation_and_audit_indexes.sql
   ```
4. **Comunicação Operacional:** Informar os gestores parceiros caso haja necessidade de reconciliação manual temporária.
