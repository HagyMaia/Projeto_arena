# ArenaGo — Política de Exclusão Segura e Salvaguardas Contábeis de Arenas V5

Este documento define os procedimentos, salvaguardas legais e regras de conformidade fiscal para a exclusão, desativação e arquivamento de complexos esportivos no **ArenaGo**.

---

## 1. Contexto e Motivação

Em plataformas SaaS multi-tenant que operam intermediação financeira e locação de espaços físicos:
- A **exclusão física irrestrita (`HARD DELETE`)** de uma arena esportiva causa quebra de integridade referencial com tabelas contábeis (`bookings`, `payments`, `revenue_splits`).
- Eliminar registros de transações já pagas viola a legislação fiscal e as exigências de auditoria de gateways como o **Mercado Pago**.
- Uma arena homologada que encerrou atividades operacionais deve ter seus dados históricos preservados para fins contábeis e fiscais.

---

## 2. O Mecanismo de Auditoria Prévia (`audit-impact`)

Antes de qualquer ação destrutiva no painel SuperAdmin (`/admin`), o frontend invoca a rota de auditoria de impacto:

```http
GET /api/v1/admin/venues/{venue_id}/audit-impact
```

### Resposta de Auditoria (Exemplo):
```json
{
  "venue_id": "v-7c8d9e0f",
  "venue_name": "Arena Show Society",
  "is_active": true,
  "is_published": true,
  "courts_count": 3,
  "bookings_count": 142,
  "payments_count": 128,
  "members_count": 2,
  "has_financial_history": true,
  "recommended_action": "ARCHIVE",
  "warning": "A arena possui 142 reservas e 128 registros de pagamentos. Por conformidade fiscal e auditoria, apenas o arquivamento (soft delete) é permitido."
}
```

O modal no painel SuperAdmin exibe as métricas de dependência e aplica as seguintes regras:

---

## 3. Diretrizes de Exclusão e Arquivamento

### Cenário A: Arena com Histórico Contábil (`has_financial_history = True`)
- **Ação Permitida:** **Arquivamento Seguro (Soft Delete)**
- **Ação Bloqueada:** **Exclusão Física Permanente (`permanent=true`)**
- **Comportamento do Backend:**
  Se uma requisição `DELETE /api/v1/admin/venues/{venue_id}?permanent=true` for enviada para uma arena com reservas ou pagamentos:
  - O backend **rejeita imediatamente** a operação com status `HTTP 400 Bad Request`.
  - Mensagem retornada:
    > *"Salvaguarda contábil ativada: Esta arena possui X reservas e Y pagamentos vinculados. A exclusão permanente é estritamente proibida para preservar auditoria e compliance fiscal. Utilize a ação de arquivamento (soft delete)."*
- **Efeitos do Arquivamento (`POST /api/v1/admin/venues/{venue_id}/archive`):**
  - `Venue.is_deleted = True`
  - `Venue.is_active = False`
  - `Venue.is_published = False`
  - A arena deixa de aparecer no marketplace e na listagem ativa do gestor.
  - O histórico de transações, extratos e relatórios contábeis da plataforma permanece íntegro.

---

### Cenário B: Arena de Teste / Rascunho sem Histórico (`has_financial_history = False`)
- **Ação Permitida:** **Exclusão Física em Cascata Controlada (`permanent=true`)**
- **Critérios de Elegibilidade:**
  - `bookings_count == 0`
  - `payments_count == 0`
- **Comportamento do Backend:**
  O backend executa a deleção em cascata transacional e segura:
  1. Remove ativos de mídia vinculados na tabela `media_assets`.
  2. Remove imagens e bloqueios de quadras (`court_images`, `court_blocks`).
  3. Remove quadras da arena (`courts`).
  4. Remove horários de funcionamento (`operating_hours`).
  5. Remove contatos de WhatsApp associados (`whatsapp_contacts`).
  6. Remove conta vinculada de pagamentos (`venue_payment_accounts`).
  7. Remove a arena (`venues`).
  8. Se a organização não possuir outras arenas: remove com segurança a assinatura (`subscriptions`), membros (`organization_members`) e a organização (`organizations`).
  9. Confirma transação com `db.commit()`.

---

## 4. Suspensão Preventiva Imediata

Quando um estabelecimento esportivo necessita de bloqueio emergencial (por exemplo, pendência contratual, inadimplência ou reformas):
- **Rota:** `POST /api/v1/admin/venues/{venue_id}/suspend`
- **Efeito:**
  - `Venue.is_active = False`
  - `Venue.is_published = False`
  - Bloqueia imediatamente novos agendamentos online e presenciais.
  - Oculta a arena do catálogo público do marketplace.
  - Pode ser revertida a qualquer momento via `POST /api/v1/admin/venues/{venue_id}/reactivate`.

---

## 5. Expurgo de Agendamentos de Teste e Desbloqueio de Arenas de Teste

Durante os ciclos de homologação V1 a V4, agendamentos e transações de teste foram gerados na base de dados. Para garantir que complexos esportivos de teste possam ser devidamente excluídos ou iniciem sem indicadores poluídos, foram criados mecanismos dedicados de expurgo operacional:

### 5.1. Expurgo de Agendamentos de uma Arena Específica
- **Rota:** `POST /api/v1/admin/venues/{venue_id}/purge-test-bookings`
- **Permissão:** Exclusivo `SUPERADMIN`
- **Ações:**
  1. Remove registros em `payment_event_logs` associados aos bookings da arena.
  2. Remove registros em `payments` associados aos bookings da arena.
  3. Remove registros em `bookings` vinculados às quadras da arena.
- **Efeito:**
  - `bookings_count` e `payments_count` passam para `0`.
  - A salvaguarda contábil é desativada (`has_financial_history = False`).
  - O modal do SuperAdmin passa a exibir o botão **"Excluir Definitivamente (Apenas Arena de Teste)"**.

### 5.2. Expurgo Global de Agendamentos de Teste
- **Rota:** `POST /api/v1/admin/purge-all-test-bookings`
- **Permissão:** Exclusivo `SUPERADMIN`
- **Ações:**
  1. Limpa todos os logs de eventos de pagamento residuais.
  2. Limpa todos os pagamentos de teste de todas as arenas.
  3. Limpa todos os agendamentos de teste de todas as arenas.
- **Efeito:**
  - Todas as arenas cadastradas têm seu histórico de reservas zerado.
  - Indicadores financeiros do painel Manager passam a exibir R$ 0,00 real.
  - Permite a exclusão definitiva ou reconfiguração limpa de qualquer arena de teste.

### 5.3. Integração na Interface do SuperAdmin
- **No Modal de Salvaguarda:** Botão *"Limpar Agendamentos de Teste da Arena"*, permitindo ao SuperAdmin limpar as reservas residuais diretamente na janela de auditoria e re-auditar em tempo real sem sair da tela.
- **Na Barra de Gestão de Arenas:** Botão *"Limpar Reservas Teste (Todas)"*, permitindo ao SuperAdmin expurgar reservas de teste em lote com confirmação de segurança.
