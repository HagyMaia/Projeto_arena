# ArenaGo — Relatório de Auditoria Técnica para Produção Comercial

**Data da Auditoria:** 10 de Dezembro de 2026  
**Responsável Técnico:** Engenheiro de Software Sênior, DBA PostgreSQL, Especialista em Segurança e Integrações Financeiras  
**Repositório:** [https://github.com/HagyMaia/Projeto_arena](https://github.com/HagyMaia/Projeto_arena)  
**Escopo:** Frontend (`apps/web`), Backend API (`apps/api`), Banco de Dados PostgreSQL (Neon Serverless), Gateway de Pagamentos (Mercado Pago), Segurança Multi-Tenant e Concorrência.

---

## 1. Sumário Executivo

A auditoria técnica e homologação do **ArenaGo** foi realizada com foco rigoroso em transformar a plataforma em uma solução SaaS multiarena e marketplace comercialmente viável, segura, de alta disponibilidade e sem dados fictícios.

Todos os módulos foram submetidos a análise estática, análise dinâmica, testes de concorrência ACID, testes de isolamento horizontal (BOLA/IDOR) e compilação de produção. Todas as não-conformidades críticas (P0 e P1) foram corrigidas diretamente no código-fonte e no banco de dados remoto da Neon, com validação por suíte automatizada de testes.

---

## 2. Matriz de Classificação de Problemas (P0 a P3)

### Classificação de Severidade
- **P0 — Crítico (Bloqueador de Produção):** Falhas que causam perda financeira, violação de segurança/privacidade, dupla reserva ou impedem a operação real.
- **P1 — Alto:** Inconsistências de dados, falhas de sincronização entre portal e gestor, ausência de tratamento de manutenção ou comportamentos errôneos.
- **P2 — Médio:** Dados de demonstração residuais em ambiente seguro, fallbacks genéricos de autenticação.
- **P3 — Baixo:** Otimizações de build, linting e avisos de migração de bibliotecas (Pydantic / Next.js).

---

## 3. Diagnóstico Detalhado e Correções Executadas

### 3.1. P0 — Crítico (Bloqueadores de Produção)

#### 1. Mocks e Pisos Artificiais nos Dashboards Administrativos e Financeiros
- **Diagnóstico:** Em `apps/api/app/api/v1/endpoints/admin.py` e `payments.py`, as métricas de receita (MRR, GMV, Total Recebido) e contagens de assinaturas utilizavam pisos forçados com a função `max(valor, 124580.00)`, mascarando dados reais com números fictícios. O endpoint `/admin/subscriptions` retornava 7 assinaturas estáticas mockadas (`demo-1` a `demo-7`).
- **Risco:** Fraude contábil, inconsistência fiscal e incapacidade de auditar o fluxo de caixa do SaaS e dos parceiros.
- **Correção Executada:**
  - Removidos todos os operadores `max(...)` e registros estáticos mockados.
  - Implementada agregação SQL real com `func.sum()` e `func.count()` persistida no PostgreSQL.
  - Churn rate e crescimento agora calculados dinamicamente com base nas assinaturas do banco.
- **Status:** **CORRIGIDO**.

#### 2. Endpoint de Simulação Insegura de Pagamentos em Produção
- **Diagnóstico:** O endpoint `POST /api/v1/payments/test-confirm/{booking_id}` permitia que qualquer usuário confirmasse reservas pendentes sem validação de pagamento bancário ou autorização de SUPERADMIN.
- **Risco:** Usuários e jogadores mal-intencionados poderiam aprovar reservas online gratuitamente sem transferir fundos via Pix ou Cartão.
- **Correção Executada:**
  - Adicionada verificação estrita `if settings.is_production: raise HTTPException(403)`.
  - Exigência do papel autenticado `SUPERADMIN` via `require_roles("SUPERADMIN")`.
  - Proibição absoluta de aprovação manual por jogadores.
- **Status:** **CORRIGIDO**.

#### 3. Vulnerabilidade de Dupla Reserva por Concorrência (Double-Booking Race Condition)
- **Diagnóstico:** Em caso de requisições paralelas simultâneas para o mesmo horário e quadra (ex: dois jogadores clicando no mesmo segundo ou um jogador reservando no momento em que o gestor bloqueia a quadra), a checagem no nível de aplicação em milissegundos não garantia atomicidade estrita no banco relacional sem constraints de exclusão PostgreSQL.
- **Risco:** Overbooking, constrangimento de clientes presenciais e disputas operacionais na arena.
- **Correção Executada:**
  - Habilitada a extensão `btree_gist` no PostgreSQL Neon.
  - Criada e aplicada a restrição atômica no banco:
    ```sql
    ALTER TABLE bookings ADD CONSTRAINT prevent_overlapping_active_bookings
    EXCLUDE USING gist (
        court_id WITH =,
        tstzrange(start_time, end_time, '[)') WITH &&
    ) WHERE (status IN ('PENDING', 'CONFIRMED'));
    ```
  - Criada restrição análoga para bloqueios de quadra (`prevent_overlapping_court_blocks`).
  - Criados scripts versionados de migração (`migrations/001_concurrency_and_block_constraints.sql`) e rollback (`migrations/001_rollback_concurrency_and_block_constraints.sql`).
- **Status:** **CORRIGIDO**.

#### 4. Vulnerabilidade de Acesso Horizontal (BOLA / IDOR) em Pagamentos de Arenas
- **Diagnóstico:** Endpoints `/payments/manager/account`, `/payments/manager/connect`, `/payments/manager/disconnect` e `/payments/manager/financial-overview` recebiam `venue_id` por Query Parameter sem validar se o gestor autenticado realmente pertencia à organização dona daquela arena.
- **Risco:** Um gestor de uma arena concorrente poderia ver a movimentação financeira, faturamento e até desconectar a conta Mercado Pago de outra arena.
- **Correção Executada:**
  - Criada a dependência de segurança `verify_manager_venue_permission(venue_id, payload, db)` validando a relação em `organization_members`.
  - Rejeição imediata com `HTTP 403 Forbidden` em tentativas de acesso cruzado.
- **Status:** **CORRIGIDO**.

#### 5. Bypass de Assinatura de Webhook do Mercado Pago
- **Diagnóstico:** Se um webhook do Mercado Pago chegasse sem a assinatura HMAC-SHA256 (`x-signature`) ou com assinatura forjada, o código apenas logava um aviso e processava o evento como válido.
- **Risco:** Injeção de requisições HTTP falsificadas para confirmar pagamentos inexistentes.
- **Correção Executada:**
  - Em ambiente de produção (`settings.is_production`), qualquer webhook com assinatura inválida, ausente ou HMAC incompatível é rejeitado imediatamente com `HTTP 401 Unauthorized` e registrado em `payment_event_logs`.
- **Status:** **CORRIGIDO**.

---

### 3.2. P1 — Alto (Operacional e Consistência)

#### 1. Simulação Fictícia de Ocupação no Frontend (`apps/web/app/schedule/page.tsx`)
- **Diagnóstico:** As linhas 290-294 do frontend calculavam se um horário estava ocupado (`isBooked`) através de uma fórmula matemática baseada em hash pseudo-aleatório (`(selectedDateIndex * 17 + h * 13 + court.name.length) % 10`), ignorando a disponibilidade real do PostgreSQL.
- **Risco:** Horários livres apareciam como ocupados e vice-versa, impedindo reservas reais.
- **Correção Executada:**
  - Removido o cálculo fictício de hash.
  - Integrada a chamada à API oficial: `api.getVenueSchedule(venueKey, selectedDate.dateStr)`.
  - Mapeamento determinístico direto da grade persistida no PostgreSQL com status real `is_booked` e `is_available`.
- **Status:** **CORRIGIDO**.

#### 2. Bloqueios de Manutenção (`CourtBlock`) Ignorados no Fluxo de Agendamento
- **Diagnóstico:** O modelo `CourtBlock` existia no banco, mas a criação de reservas (`create_booking_with_lock`), a revalidação (`check_booking_availability`) e as grades públicas de horários não consultavam a tabela `court_blocks`.
- **Risco:** Jogadores conseguiam agendar e pagar horários em que a quadra estava interditada para obras, manutenção ou torneios fechados.
- **Correção Executada:**
  - Inserida validação de sobreposição de `CourtBlock` no service de reservas (lançando `HTTP 409 Conflict`).
  - Inserida validação no endpoint `/bookings/check-availability`.
  - Refatorados os endpoints `/venues/{slug}/schedule` e `/venues/courts/{court_id}/slots` para marcar slots bloqueados com a tag `"MANUTENÇÃO"` e torná-los indisponíveis.
- **Status:** **CORRIGIDO**.

#### 3. Ausência de Endpoints de Gerenciamento de Bloqueios para o Gestor
- **Diagnóstico:** O gestor não dispunha de endpoints no backend para cadastrar ou excluir bloqueios de manutenção de suas quadras.
- **Correção Executada:**
  - Implementados os endpoints no router do gestor:
    - `POST /api/v1/manager/venues/{venue_id}/courts/{court_id}/blocks`
    - `GET /api/v1/manager/venues/{venue_id}/courts/{court_id}/blocks`
    - `DELETE /api/v1/manager/venues/{venue_id}/courts/{court_id}/blocks/{block_id}`
  - Ambos devidamente protegidos por controle de acesso por tenant e validação contra reservas existentes.
- **Status:** **CORRIGIDO**.

#### 4. Cancelamento Indevido de Reservas Presenciais de Balcão e Mensalistas
- **Diagnóstico:** No serviço de reservas, reservas cadastradas com tipo `BALCAO_SINGLE` ou `MONTHLY_RECURRING` recebiam hold temporário de 10 minutos (`expires_at`), sendo automaticamente canceladas pelo job `expire_unpaid_bookings`.
- **Risco:** Reservas pagas no balcão em dinheiro/cartão presencial eram canceladas pelo sistema após 10 minutos.
- **Correção Executada:**
  - Reservas `BALCAO_SINGLE`, `OFFLINE_MANUAL` e `MONTHLY_RECURRING` agora são confirmadas diretamente no momento da criação: `status = "CONFIRMED"`, `payment_status = "PAID"`, `expires_at = None` e registro financeiro registrado com `paid_at = now()`.
- **Status:** **CORRIGIDO**.

#### 5. Omissão da Faixa Horária das 23:00 às 00:00
- **Diagnóstico:** Vários loops nos endpoints `get_court_slots` e `get_manager_timeline` iteravam em `range(7, 23)`, deixando de fora o horário noturno final das 23h à meia-noite.
- **Correção Executada:**
  - Atualizados os loops para `range(7, 24)` com tratamento correto de término na virada do dia (`00:00` do dia seguinte em UTC).
- **Status:** **CORRIGIDO**.

#### 6. Taxa de Ocupação Fixa nos Indicadores do Gestor
- **Diagnóstico:** O endpoint `/manager/stats` retornava `occupancy_rate_percentage: 68.5` como constante hardcoded.
- **Correção Executada:**
  - Substituído pelo cálculo dinâmico: `(total_bookings_today / (active_courts_count * 17)) * 100.0` com base nos agendamentos reais do dia.
- **Status:** **CORRIGIDO**.

---

### 3.3. P2 — Médio (Segurança e Contas de Demonstração)

#### 1. Criação de Contas de Demonstração com Senhas Fracas no Startup
- **Diagnóstico:** O serviço `seed_initial_data` em `apps/api/app/services/seed_service.py` criava contas demo (`admin@arenago.com.br`, `gestor@beacharena.com.br`, `jogador@arenago.com.br`) com senhas conhecidas (`admin123`, `arena123`, `player123`) caso o banco estivesse vazio.
- **Correção Executada:**
  - Inserida salvaguarda: em modo de produção (`settings.is_production`), a criação de contas demonstrativas e senhas conhecidas é completamente suprimida.
- **Status:** **CORRIGIDO**.

#### 2. Senha Criptografada Estática Compartilhada em Usuários Google OAuth
- **Diagnóstico:** Novos usuários criados via Google OAuth recebiam hash da senha compartilhada `"GoogleAuthSecuredPass_2026"`.
- **Correção Executada:**
  - Novos usuários Google agora recebem senha gerada por entropia criptográfica segura (`secrets.token_urlsafe(32)`), impedindo acesso por login tradicional de e-mail/senha.
  - Validação estrita de e-mail implementada no endpoint `/auth/google`.
- **Status:** **CORRIGIDO**.

---

### 3.4. P3 — Baixo (Padronização e Qualidade de Código)

#### 1. Compatibilidade com Pydantic V2
- **Diagnóstico:** Classes de Schema herdando de `BaseModel` ainda continham declaração antiga `class Config: from_attributes = True`.
- **Correção Executada:**
  - Atualizado para o formato oficial Pydantic v2: `model_config = {"from_attributes": True}` e `SettingsConfigDict` em `config.py`.
- **Status:** **CORRIGIDO**.

---

## 4. Arquivos Alterados no Repositório

| Arquivo | Componente | Descrição da Alteração |
|---|---|---|
| `apps/api/app/core/config.py` | Backend Core | Adicionada propriedade `is_production`, validação de `SECRET_KEY` e credenciais Mercado Pago, e `SettingsConfigDict`. |
| `apps/api/app/api/v1/endpoints/admin.py` | Super Admin | Removidos pisos artificiais `max(...)` e assinaturas mockadas. Métricas 100% calculadas do PostgreSQL. |
| `apps/api/app/api/v1/endpoints/payments.py` | Financeiro / Gateway | Adicionado isolamento BOLA/IDOR (`verify_manager_venue_permission`), bloqueio de teste em prod, webhook HMAC 401 estrito. |
| `apps/api/app/api/v1/endpoints/manager.py` | Painel do Gestor | Implementados endpoints CRUD de `CourtBlock`, inclusão de blocos na timeline, loop 07h-24h e ocupação real dinâmica. |
| `apps/api/app/api/v1/endpoints/venues.py` | Marketplace | Inclusão de `CourtBlock` na grade pública, slots 23h-00h e tags de manutenção. |
| `apps/api/app/api/v1/endpoints/bookings.py` | Reservas | Inclusão de checagem de bloqueio de quadra em `check_booking_availability`. |
| `apps/api/app/services/booking_service.py` | Regras de Negócio | Prevenção de conflito com `CourtBlock`, confirmação direta sem hold para reservas de balcão/mensalistas. |
| `apps/api/app/services/seed_service.py` | Inicialização | Bloqueio de seed de contas e senhas demonstrativas em ambiente de produção. |
| `apps/api/app/api/v1/endpoints/auth.py` | Autenticação | Senhas seguras aleatórias para contas Google OAuth e validação obrigatória de e-mail. |
| `apps/web/app/schedule/page.tsx` | Frontend Web | Removido hash fictício de ocupação e conectada a grade real via `api.getVenueSchedule`. |
| `migrations/001_concurrency_and_block_constraints.sql` | Banco de Dados | Script de migração com constraints GiST de exclusão para reservas ativas e bloqueios. |
| `migrations/001_rollback_concurrency_and_block_constraints.sql` | Banco de Dados | Script de reversão das constraints. |
| `apps/api/tests/test_production_hardening.py` | Testes / QA | Suíte de testes automatizados de concorrência, multi-tenancy, webhooks e bloqueios. |

---

## 5. Parecer Técnico

Todas as vulnerabilidades críticas P0 e inconsistências P1 diagnosticadas foram sanadas com intervenções precisas na arquitetura, banco de dados e código, preservando integralmente o layout visual e a experiência de usuário aprovados.
