# Relatório de Homologação P0.2 — Mercado Pago OAuth Sandbox & Isolamento Multi-Tenant

**ArenaGo** — Gestão Operacional e Marketplace de Quadras Esportivas  
**Data:** 14/12/2026  
**Ambiente:** Homologação / Staging / Sandbox  
**Repositório:** [https://github.com/HagyMaia/Projeto_arena](https://github.com/HagyMaia/Projeto_arena)  
**Produção:** [https://projetoarena.vercel.app](https://projetoarena.vercel.app)  

---

## 1. Contexto e Diagnóstico da Causa Raiz

### 1.1 Sintoma Observado
Após a aplicação da correção P0 (desvinculação de contas mockadas em novas arenas), ao clicar no botão **"Conectar Mercado Pago"** no painel da arena, o gestor era redirecionado para a autorização oficial do Mercado Pago e retornado à plataforma. Contudo, a integração conectava automaticamente a conta pessoal do desenvolvedor da aplicação (`Hagy Maia Barbosa`) com o status:
- **Mercado Pago:** Conectado
- **Ambiente:** PRODUÇÃO (LIVE)
- **Titular:** Hagy Maia Barbosa

### 1.2 Auditoria Técnica da Causa Raiz
1. **Sessão Ativa do Navegador (Browser Session Hijacking):**  
   O endpoint oficial de autorização do Mercado Pago (`https://auth.mercadopago.com/authorization`) herda automaticamente qualquer sessão HTTP ativa (cookies de autenticação) do domínio `mercadopago.com.br` no navegador do usuário. A API do Mercado Pago não possui parâmetros padrão (como `prompt=login` ou `prompt=select_account`) para forçar a tela de login quando uma conta já estiver logada no navegador. Assim, se o desenvolvedor ou gestor estiver logado no Mercado Pago com sua conta pessoal, a autorização ocorre silenciosamente em nome dessa conta pessoal.
2. **Parâmetro de Sandbox no Token Exchange (`test_token`):**  
   Na documentação oficial do Mercado Pago para Marketplaces e OAuth, o endpoint `POST https://api.mercadopago.com/oauth/token` emite tokens em modo LIVE (`live_mode: true`) por padrão. Para gerar credenciais de homologação com contas de teste (`live_mode: false`), é obrigatório enviar o parâmetro `"test_token": "true"` no corpo da requisição de troca de authorization code.
3. **Falta de Salvaguarda de Bloqueio em Sandbox:**  
   Não havia barreira no backend impedindo que uma conta classificada como LIVE processasse agendamentos quando o servidor estivesse configurado em `MERCADOPAGO_SANDBOX=True`, gerando o risco de cobranças financeiras reais com cartões de teste ou contas pessoais.

---

## 2. Correções Implementadas

### 2.1 Backend (FastAPI / Python)
- **Injeção do parâmetro `test_token` no OAuth:**  
  Em [apps/api/app/services/mercadopago_service.py](file:///F:/hagy.barbosa/Projet_arenas/apps/api/app/services/mercadopago_service.py), atualizou-se o método `exchange_code_for_token`:
  ```python
  payload = {
      "client_secret": settings.MERCADOPAGO_CLIENT_SECRET,
      "client_id": settings.MERCADOPAGO_CLIENT_ID,
      "grant_type": "authorization_code",
      "code": code,
      "redirect_uri": redirect_uri,
  }
  if settings.MERCADOPAGO_SANDBOX:
      payload["test_token"] = "true"
  ```
- **Salvaguarda Crítica de Pagamento (Trava Anti-Cobrança Real):**  
  Em [apps/api/app/api/v1/endpoints/payments.py](file:///F:/hagy.barbosa/Projet_arenas/apps/api/app/api/v1/endpoints/payments.py), adicionou-se validação estrita no `create_payment_intent`:
  ```python
  if settings.MERCADOPAGO_SANDBOX and payment_account.live_mode:
      raise HTTPException(
          status_code=400,
          detail="Ambiente de testes Sandbox ativo. A conta conectada é de PRODUÇÃO (LIVE)..."
      )
  ```
  Isso garante impossibilidade matemática de cobrança real enquanto em modo Sandbox, mesmo que uma conta de produção venha a ser conectada acidentalmente.
- **Blindagem de Estornos (`refund_payment`):**  
  Removido qualquer fallback para credencial global de desenvolvedor. Em produção (`not settings.MERCADOPAGO_SANDBOX`), o token individual da arena é estritamente obrigatório (`ValueError("Token da arena obrigatório para estorno financeiro.")`).
- **Desconexão Completa e Segura:**  
  No endpoint `disconnect_manager_mercadopago`, além de purgar o access token e refresh token criptografados via AES Fernet, o campo `account.live_mode` é redefinido para `False`.
- **Exposição do Modo Sandbox para o Frontend:**  
  O schema `ManagerPaymentAccountResponse` agora retorna `sandbox_mode: bool`.

### 2.2 Frontend (Next.js / TypeScript / Tailwind CSS)
- **Botão "Copiar Link (Aba Anônima)":**  
  Implementado tanto na aba *Financeiro & Recebimentos* ([apps/web/app/manager/page.tsx](file:///F:/hagy.barbosa/Projet_arenas/apps/web/app/manager/page.tsx)) quanto na aba *Minha Arena (Configurações)* ([apps/web/components/MinhaArenaSettings.tsx](file:///F:/hagy.barbosa/Projet_arenas/apps/web/components/MinhaArenaSettings.tsx)).
  - O gestor pode clicar em "Copiar Link (Aba Anônima)" e receber o link de autorização direto na área de transferência com feedback via toast.
- **Banner Educativo de Sandbox:**  
  Avisa que para testar com uma Conta Vendedor de Teste e evitar vincular a conta pessoal logada no navegador, o link deve ser aberto em uma Janela Anônima (`Ctrl + Shift + N`).
- **Alerta Visual de Incompatibilidade de Ambiente (LIVE em Sandbox):**  
  Se uma conta de Produção estiver conectada enquanto o sistema roda em Sandbox, um card de aviso em amarelo/âmbar é exibido alertando que cobranças reais estão bloqueadas e fornecendo o botão direto de "Desconectar Mercado Pago".

---

## 3. Guia Prático Passo a Passo: Conexão com Conta Vendedor de Teste

Para realizar a homologação sem risco e garantir o vínculo da conta de teste:

### Passo 1: Criar a Conta Vendedor de Teste no Mercado Pago
1. Acesse o portal [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel).
2. No menu lateral esquerdo, clique em **Contas de teste** (Test Accounts).
3. Clique em **Criar conta de teste**.
4. Configure:
   - **Descrição:** Vendedor Teste ArenaGo (ex: Arena Itaim Teste)
   - **País:** Brasil
   - **Tipo de conta:** Vendedor
   - **Saldo em conta:** R$ 10.000,00
5. Copie o **E-mail gerado** (ex: `test_user_xxxx@testuser.com`) e a **Senha** atribuída.

### Passo 2: Autorizar a Arena no ArenaGo via Aba Anônima
1. No ArenaGo ([https://projetoarena.vercel.app/manager](https://projetoarena.vercel.app/manager)), acesse **Financeiro & Recebimentos** ou **Minha Arena (Configurações)**.
2. Se houver alguma conta conectada incorretamente, clique em **"Desconectar Mercado Pago"**.
3. No card *Mercado Pago — Não conectado*, clique no botão secundário **"Copiar Link (Aba Anônima)"**.
4. Abra uma **Nova Janela Anônima** no seu navegador (`Ctrl + Shift + N` no Chrome/Edge).
5. Cole o link na barra de endereços e pressione Enter.
6. Na tela de login do Mercado Pago que será aberta, insira as credenciais da **Conta Vendedor de Teste** (criada no Passo 1).
7. Clique em **"Autorizar"** / **"Permitir"**.
8. O Mercado Pago redirecionará para o callback do ArenaGo (`/manager?connected=1&live_mode=0`).
9. A tela confirmará:
   - **Mercado Pago — Conectado**
   - **Ambiente:** Sandbox / Testes
   - **Titular:** Nome da Conta de Teste
   - **Criptografia:** AES Fernet Ativo

---

## 4. Evidências de Testes Automatizados

### 4.1 Bateria de Testes P0.2 (`apps/api/tests/test_mercadopago_oauth_p0.py`)
Executados com sucesso:
- `test_t15_oauth_token_exchange_includes_test_token_in_sandbox`: Valida que o payload enviado para `POST /oauth/token` inclui `"test_token": "true"` quando `MERCADOPAGO_SANDBOX=True`.
- `test_t16_live_account_blocked_from_payments_when_system_in_sandbox`: Valida que qualquer tentativa de pagamento em ambiente Sandbox com uma conta LIVE conectada é rejeitada com **HTTP 400** e mensagem explicativa.
- `test_t17_disconnect_resets_live_mode_and_credentials`: Valida que a desconexão limpa os tokens AES Fernet e redefine `live_mode = False`.
- `test_t18_refund_strictly_uses_venue_token_no_global_fallback`: Valida que estornos em produção rejeitam tokens globais e exigem o token individual da arena.

### 4.2 Testes de Regressão Financeira (`apps/api/tests/test_payments.py`)
- `test_calculate_platform_split_flex`: PASSED
- `test_calculate_platform_split_pro`: PASSED
- `test_create_payment_intent_missing_venue_account`: PASSED
- `test_webhook_payment_approved_marks_booking_confirmed`: PASSED
- `test_process_expired_bookings_releases_slots`: PASSED

### 4.3 Verificação de Build Frontend (`apps/web`)
- `npm run build`: Compilação limpa, verificação de tipos TypeScript aprovada com 0 erros em todas as 13 rotas.
