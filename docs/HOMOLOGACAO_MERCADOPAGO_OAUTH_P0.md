# ArenaGo — Relatório de Homologação e Segurança P0: Mercado Pago OAuth & Isolamento Multi-Tenant

**Data:** 14/12/2026  
**Classificação:** Segurança Crítica (P0)  
**Status:** CONCLUÍDO E HOMOLOGADO (100% dos testes aprovados)  
**Repositório:** [https://github.com/HagyMaia/Projeto_arena](https://github.com/HagyMaia/Projeto_arena)  
**Ambiente:** Produção Vercel + Neon PostgreSQL Serverless  

---

## 1. Resumo Executivo

Durante a auditoria operacional da versão V5, foi identificado um comportamento inaceitável para ambiente comercial: ao cadastrar uma nova arena ou aprovar uma solicitação, o painel financeiro exibia automaticamente uma conta do Mercado Pago conectada com dados simulados (*Conta recebedora: gestor@arena.com.br*, *Titular: Arena Parceira Teste*, *Status: Conectada*, *Criptografia: AES Fernet Ativo*), sem que qualquer autorização OAuth tivesse sido fornecida pelo gestor.

Foi conduzida uma força-tarefa de segurança e engenharia de software para:
1. Eliminar integralmente todos os fallbacks, dados mockados e tokens fictícios do backend e do frontend.
2. Sanitizar a base Neon PostgreSQL remota, expurgando contas e tokens simulados.
3. Implementar o fluxo oficial Mercado Pago OAuth 2.0 com assinatura criptográfica HMAC-SHA256 no parâmetro `state` (prevenção contra CSRF e hijacking de contas).
4. Garantir o isolamento multi-tenant estrito: cada arena responde unicamente pelo seu próprio `venue_id`, suas credenciais e sua chave de criptografia.
5. Bloquear com HTTP 400 tentativas de pagamento online em arenas desconectadas, mantendo o funcionamento pleno dos agendamentos presenciais/balcão.
6. Preservar o Google OAuth oficial, o Design System unificado e o SuperAdmin SaaS.

---

## 2. Auditoria e Identificação da Causa Raiz

A auditoria em código e banco de dados identificou 3 causas interligadas:

1. **Fallbacks no serviço `MercadoPagoService`:**
   - Em `exchange_oauth_code`, quando a chamada oficial à API do Mercado Pago falhava (ou em ausência de `client_secret`), o método recorria a um dicionário estático retornando `user_id="99887766"`, `account_email="gestor@arena.com.br"`, `account_name="Arena Parceira Teste"`, e `access_token="TEST-ACCESS-TOKEN-MOCK-FOR-DEV"`.
   - Em `refresh_access_token`, retornava token simulado `TEST-ACCESS-TOKEN-REFRESHED`.
2. **Criação de arenas com auto-conexão nos endpoints de aprovação e criação:**
   - Em `arena_requests.py` e `admin.py`, o objeto `VenuePaymentAccount` era inicializado com dados de teste pré-definidos se não fornecidos pelo payload.
3. **Frontend com cards estáticos e fallbacks:**
   - No painel do gestor (`apps/web/app/manager/page.tsx` e `MinhaArenaSettings.tsx`), quando a API retornava titular nulo ou status ambíguo, a interface exibia um selo "AES Fernet Ativo" e um botão "Conectar Sandbox / Teste" que permitia conexões artificiais.

---

## 3. Ações de Saneamento Executadas no Neon PostgreSQL

Um script de auditoria e saneamento foi executado diretamente no banco de dados Neon Serverless em produção:
- **Contas identificadas com tokens de teste (`TEST-ACCESS-TOKEN-...`) ou emails simulados (`gestor@arena.com.br`):** 7 registros encontrados.
- **Ação aplicada:** Todas as 7 contas foram redefinidas para:
  - `status = 'DISCONNECTED'`
  - `encrypted_access_token = NULL`
  - `encrypted_refresh_token = NULL`
  - `public_key = NULL`
  - `account_email = NULL`
  - `account_name = NULL`
  - `mp_user_id = NULL`
  - `connected_at = NULL`
- **Re-auditoria:** Executada consulta no Neon confirmando que **zero** contas agora possuem dados fictícios ou conexões simuladas.

---

## 4. Arquitetura de Segurança Implementada

### 4.1. Assinatura Criptográfica HMAC-SHA256 no OAuth State
Para prevenir ataques CSRF e troca maliciosa de contas em ambientes multi-tenant:
- O backend gera o parâmetro `state` combinando: `venue_id:user_id:expiration_timestamp:nonce`.
- O payload é assinado com `HMAC-SHA256` utilizando a chave secreta da aplicação (`SECRET_KEY`).
- O state possui expiração estrita de **15 minutos** (900 segundos) e proteção por nonce.
- No retorno do Mercado Pago em `/api/v1/payments/oauth/callback`, a assinatura é verificada em tempo constante (`hmac.compare_digest`). Qualquer modificação no payload, assinatura incorreta ou expiração resulta em rejeição imediata com redirecionamento de erro seguro.

### 4.2. Autorização Multi-Tenant Estrita no Callback
- O `user_id` autenticado via state é validado contra a tabela `organization_members` para o `venue.organization_id`.
- Somente gestores daquela organização ou administradores globais (`SUPERADMIN`) podem finalizar a conexão. Usuários mal-intencionados que tentarem conectar suas próprias contas MP em arenas alheias são bloqueados.

### 4.3. Criptografia Simétrica de Tokens (AES Fernet)
- Os tokens recebidos da troca oficial do Mercado Pago (`access_token` e `refresh_token`) são criptografados com Fernet (AES-128 em CBC com HMAC-SHA256) antes de qualquer persistência no PostgreSQL.
- O token em texto claro nunca é gravado no banco e nunca é retornado em respostas de API públicas ou administrativas.

### 4.4. Bloqueio Seguro de Pagamentos Online
- No endpoint `POST /api/v1/payments/create-intent`: Se a arena alvo estiver com `payment_account.status != "CONNECTED"` ou sem credenciais criptografadas, a requisição é rejeitada com `HTTP 400 Bad Request` e a mensagem clara:
  > *"Esta arena ainda não conectou sua conta do Mercado Pago para recebimento online. Os pagamentos online estão temporariamente indisponíveis. Entre em contato com a arena ou agende no local."*
- Agendamentos presenciais / balcão criados pelo gestor continuam plenamente operacionais.

---

## 5. Matriz de Homologação P0 (Testes T01 a T15)

O conjunto de testes automatizados `apps/api/tests/test_mercadopago_oauth_p0.py` e os builds de frontend foram executados e registraram **100% de aprovação**:

| Teste | Requisito / Cenário | Resultado |
|---|---|:---:|
| **T01** | Nova arena aprovada pelo SuperAdmin nasce estritamente com `status="DISCONNECTED"`, sem email ou tokens | **APROVADO** |
| **T02** | Tentativa de agendamento online com pagamento Pix/Cartão é rejeitada com HTTP 400 se a arena estiver desconectada | **APROVADO** |
| **T03** | Endpoint `/manager/account` gera URL oficial de autorização Mercado Pago com state HMAC-SHA256 assinado e com expiração de 15 min | **APROVADO** |
| **T04** | State adulterado, assinatura forjada ou timestamp expirado é rejeitado com erro no callback OAuth | **APROVADO** |
| **T05** | Tentativa de vincular conta MP por usuário sem permissão sobre a arena é bloqueada | **APROVADO** |
| **T06** | Troca de código OAuth válida persiste credenciais criptografadas com Fernet e marca status `CONNECTED` | **APROVADO** |
| **T07** | Isolamento multi-tenant: credenciais e status de uma arena não vazam para outras arenas | **APROVADO** |
| **T08** | Desconectar a Arena A deixa as credenciais da Arena B intactas | **APROVADO** |
| **T09** | Revalidação via endpoint `/manager/reconnect` com token revogado desconecta automaticamente a arena | **APROVADO** |
| **T10** | Ausência absoluta de dados mockados (`Arena Parceira Teste`, `gestor@arena.com.br`) em respostas das APIs | **APROVADO** |
| **T11** | Tokens privados (`access_token`, `refresh_token`) nunca são expostos em endpoints públicos ou gerenciais | **APROVADO** |
| **T12** | Distinção explícita entre Live Mode e Sandbox sem misturar credenciais | **APROVADO** |
| **T13** | Preservação integral do Google OAuth oficial (`/api/v1/auth/google`) | **APROVADO** |
| **T14** | Agendamentos presenciais / manuais criados pelo gestor continuam funcionando perfeitamente sem MP conectado | **APROVADO** |
| **T15** | Build de produção Next.js (`npm run build`) concluído com compilação estática e dinâmica sem erros | **APROVADO** |

---

## 6. Testes de Regressão das Versões Anteriores

Todas as suítes de regressão do backend foram reexecutadas e aprovadas com sucesso:

1. **`test_payments.py`**:
   - `test_01_token_encryption_security` — **PASSED**
   - `test_02_pix_payment_generation` — **PASSED**
   - `test_03_card_payment_simulation` — **PASSED**
   - `test_04_oauth_url_and_exchange` — **PASSED**
   - `test_05_webhook_signature_and_refund` — **PASSED**
2. **`test_arena_and_payment_flow.py`**:
   - `test_01_public_arena_request_and_admin_approval_flow` — **PASSED**
   - `test_02_admin_direct_venue_creation` — **PASSED**
   - `test_03_mercado_pago_reconnect_and_oauth_endpoints` — **PASSED**
   - `test_04_full_booking_pix_payment_and_confirmation_flow` — **PASSED**
3. **Suítes Hardening e Versões 2 a 4** (`test_production_hardening.py`, `test_v2_homologation.py`, `test_v4_updates.py`):
   - **18 testes executados e 100% aprovados**.

---

## 7. Conclusão e Prontidão Operacional

A vulnerabilidade P0 foi totalmente eliminada:
- Nenhuma conta do Mercado Pago é vinculada sem autorização expressa do gestor via OAuth oficial.
- Nenhum dado falso ou simulado é apresentado nas telas de gestão.
- A integridade contábil, multi-tenant e a criptografia dos tokens encontram-se plenamente operacionais.
- O sistema está pronto para implantação em produção.
