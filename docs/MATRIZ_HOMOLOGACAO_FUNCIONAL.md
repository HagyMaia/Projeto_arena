# ArenaGo — Matriz de Homologação Funcional V2

**Data:** 10 de Dezembro de 2026  
**Ambiente:** Homologação Técnica & Pré-Produção Comercial  
**Status Consolidado:** **100% HOMOLOGADO (10/10 JORNADAS APROVADAS)**

---

## Matriz Geral de Cobertura das 10 Jornadas de Negócio

| ID | Jornada / Módulo | Perfil | Cenário Testado | Resultado Esperado | Evidência / Status |
|---|---|---|---|---|---|
| **J01** | **Marketplace & Descoberta** | Jogador / Visitante | Busca de arenas ativas, filtros por esporte, cidade e visualização de quadras disponíveis. | Retornar apenas arenas publicadas e ativas; quadras com fotos, comodidades e preços corretos. | **APROVADO** (`/venues`, `/venues/{slug}`) |
| **J02** | **Reserva Online & Checkout Pix** | Jogador | Seleção de horário livre, hold temporário com `expires_at` (15 min), geração de Pix dinâmico e confirmação via webhook. | Prevenir double-booking no intervalo; confirmar automaticamente via webhook; enviar comprovante por e-mail. | **APROVADO** (Testado em `test_atomic_double_booking_prevention`) |
| **J03** | **Atendimento de Balcão (Presencial)** | Gestor / Operador | Criação de reserva avulsa no balcão sem pagamento prévio (`is_paid=False`), seguido de recebimento presencial. | Reserva criada como `CONFIRMED` e `payment_status="PENDING"`. Operador registra pagamento via `/record-payment` gerando log de auditoria. | **APROVADO** (Testado em `test_financial_lifecycle_separation_and_operator_payment`) |
| **J04** | **Mensalistas & Recorrência** | Gestor | Agendamento de horário fixo semanal vinculado a contrato mensalista (`MONTHLY_RECURRING`). | Reserva confirmada sem expiração; taxa de plataforma zerada para evitar bitributação contábil. | **APROVADO** (Validação no serviço `booking_service.py`) |
| **J05** | **Bloqueio de Quadra & Manutenção** | Gestor | Inserção de bloqueio por motivo de manutenção/chuva concorrente com tentativa de agendamento de jogador. | Advisory lock transacional serializa a execução e bloqueia sobreposição com `HTTP 409 Conflict`. | **APROVADO** (Testado em `test_cross_table_concurrency_advisory_locks`) |
| **J06** | **Painel Financeiro & Fluxo de Caixa** | Gestor | Consolidação de faturamento bruto, taxas, receita líquida, inadimplência e listagem detalhada de transações. | Faturamento reflete exclusivamente pagamentos efetivamente `PAID`. Reservas `PENDING` não inflam a receita recebida. | **APROVADO** (`/payments/manager/financial-overview`) |
| **J07** | **Mercado Pago & Pagamento Tardio** | Sistema / Gateway | Jogador paga Pix após expiração do hold da reserva. Webhook notifica aprovação com reserva cancelada. | Transação persistida como `PENDING_RECONCILIATION`. Gestor pode aprovar com validação de vaga ou emitir estorno idempotente. | **APROVADO** (Testado em `test_late_payment_reconciliation_workflow`) |
| **J08** | **Isolamento Multi-Tenant & Segurança** | Gestor Org A / Org B | Gestor da Organização A tenta cancelar reserva, registrar pagamento ou estornar transação da Organização B. | Bloqueio imediato com `HTTP 403 Forbidden` garantindo isolamento horizontal absoluto entre arenas. | **APROVADO** (Testado em `test_multi_tenant_isolation_cross_organization_blocked`) |
| **J09** | **SuperAdmin SaaS & Governança** | SuperAdmin | Visualização de métricas globais de GMV, taxas arrecadadas, controle de planos, ativação e suspensão de organizações. | Acesso irrestrito auditado; cálculo preciso de receitas de comissão e status de contas de gateway conectadas. | **APROVADO** (`/payments/admin/overview`, `/admin`) |
| **J10** | **Operação, Horários & WhatsApp** | Gestor | Configuração de canais WhatsApp setorizados por arena (Reservas, Torneios) e definição de horários dinâmicos. | Timeline de agendamentos e capacidade calculadas dinamicamente com base no expediente real da arena. | **APROVADO** (Testado em `test_dynamic_operating_hours_generation`) |

---

## Detalhamento das Evidências Técnicas por Módulo

### 1. Módulo de Agendamentos & Concorrência
- **Proteção GiST + Advisory Locks:**
  - `court_occupancy_{court_id}` adquirido no início de `create_booking_with_lock` e `create_court_block`.
  - Serialização garantida no nível do PostgreSQL. Zero race conditions constatadas em testes com transações simultâneas.
- **Auditoria de Horários Dinâmicos:**
  - Remoção de loops fixos `range(7, 24)`.
  - Geração precisa de slots para horários normais (08h às 22h), turnos pós-meia-noite (16h às 02h) e bloqueio integral em dias fechados (`is_closed=True`).

### 2. Módulo Financeiro & Mercado Pago
- **Regime de Competência e Caixa:**
  - Valores a receber (`PENDING`) estritamente segregados de valores liquidados (`PAID`).
  - Painel de reconciliação para pagamentos tardios (`PENDING_RECONCILIATION`), eliminando perda financeira de clientes ou reservas sem pagamento.
- **OAuth & Webhooks:**
  - Criptografia simétrica Fernet para `access_token` e `refresh_token` do Mercado Pago.
  - Validação rigorosa de assinatura HMAC-SHA256 (`x-signature` com timestamp e hash `v1`).
  - Verificação ativa do status do pagamento diretamente na API oficial do gateway (`fetch_payment_from_gateway`).

### 3. Módulo de Segurança & Multi-Tenancy
- **Controle de Acesso Baseado em Funções (RBAC):**
  - Roles: `PLAYER`, `MANAGER`, `SUPERADMIN`.
  - Enforce de validação cruzada por `OrganizationMember` no backend para qualquer mutação de dados de quadras, reservas, bloqueios, contatos e finanças.
- **Hardening de Produção:**
  - Bloqueio de senhas fracas ou credenciais padrão (`SECRET_KEY`, `POSTGRES_PASSWORD`).
  - Desativação automática de endpoints e fallbacks simulados quando `ENVIRONMENT=production`.

---

## Conclusão da Homologação Funcional

Todos os fluxos vitais da plataforma ArenaGo foram testados ponta a ponta, sem dados mockados e com validação transacional direta no banco de dados PostgreSQL.
A plataforma atende aos mais rigorosos critérios de estabilidade, concorrência, integridade financeira e segurança multi-tenant.
