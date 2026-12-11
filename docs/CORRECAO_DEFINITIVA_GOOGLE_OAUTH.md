# ArenaGo — Correção Definitiva de Autenticação Google OAuth e Privacidade

**Data de Implementação:** 11/12/2026  
**Prioridade:** P0 — CRÍTICA  
**Status:** CONCLUÍDO E HOMOLOGADO  
**Repositório:** [https://github.com/HagyMaia/Projeto_arena](https://github.com/HagyMaia/Projeto_arena)  
**Ambiente Publicado:** [https://projetoarena.vercel.app/login](https://projetoarena.vercel.app/login)

---

## 1. Causa Raiz do Problema

Nas versões anteriores, ocorreram falhas consecutivas na autenticação Google decorrentes dos seguintes fatores estruturais:

1. **Ausência da Variável de Ambiente em Produção:**  
   A variável `NEXT_PUBLIC_GOOGLE_CLIENT_ID` não estava configurada nas variáveis de ambiente da Vercel.
2. **Criação Inadequada de Componente Mock (`GoogleAccountModal.tsx`):**  
   Quando o Client ID estava ausente ou quando ocorria bloqueio de popups pelo navegador, o sistema recorria a um componente de fallback simulado (`GoogleAccountModal`).
3. **Exposição de Dados Pessoais:**  
   Em tentativas anteriores de contornar a digitação manual de credenciais sem o SDK oficial configurado, foram incluídos dados estáticos e nomes pessoais no código-fonte, violando regras fundamentais de privacidade e segurança (LGPD/GDPR).
4. **Validação Backend Permissiva:**  
   O endpoint `/api/v1/auth/google` aceitava parâmetros arbitrários de e-mail e nome sem verificação criptográfica da assinatura do token contra os servidores do Google.

---

## 2. Arquivos Alterados e Removidos

| Arquivo | Ação | Descrição |
|---|---|---|
| `apps/web/components/GoogleAccountModal.tsx` | **REMOVIDO DEFINITIVAMENTE** | Componente mock de modal de contas excluído integralmente. |
| `apps/web/app/login/page.tsx` | **ALTERADO** | Removida qualquer referência ao modal e a contas estáticas. Implementada renderização oficial via Google Identity Services (`renderButton` e `initGoogleAuth`) com avisos claros de configuração caso o Client ID não esteja preenchido. |
| `apps/web/app/checkout/page.tsx` | **ALTERADO** | Removidas importações e invocações do `GoogleAccountModal`. Fluxo de checkout agora utiliza exclusivamente a autenticação nativa. |
| `apps/web/app/page.tsx` | **ALTERADO** | Removidas estruturas de agendamento fictício com dados hardcoded. Integração limpa com a sessão do usuário. |
| `apps/web/lib/googleAuth.ts` | **ALTERADO** | Reescrito para carregar o SDK oficial `https://accounts.google.com/gsi/client`, disparar seletor nativo do Google com contas ativas do Chrome/navegador (`requestAccessToken` com `prompt: ''`) e One Tap oficial. |
| `apps/web/lib/api.ts` | **ALTERADO** | Método `googleLogin(credential: string)` envia estritamente a credencial emitida pelo Google. |
| `apps/api/app/core/config.py` | **ALTERADO** | Adicionada a configuração `GOOGLE_CLIENT_ID: Optional[str] = None`. |
| `apps/api/app/api/v1/endpoints/auth.py` | **ALTERADO** | `GoogleLoginRequest` exige credencial emitida pelo Google. Função `verify_google_credential` valida ID Tokens via `https://oauth2.googleapis.com/tokeninfo?id_token=` e Access Tokens via `oauth2.googleapis.com/tokeninfo?access_token=` e `userinfo`. |
| `apps/api/app/api/v1/endpoints/bookings.py` | **ALTERADO** | Removidos templates HTML estáticos com dados pessoais do proprietário. |
| `apps/api/tests/test_v4_updates.py` | **ALTERADO** | Adicionado teste de validação criptográfica do Google OAuth (`test_v4_google_auth_cryptographic_verification`). |

---

## 3. Justificativa para a Exclusão do `GoogleAccountModal.tsx`

O componente `GoogleAccountModal.tsx` foi criado com a intenção errônea de criar um seletor visual personalizado. No entanto:
- O Google **não permite** que terceiros simulem sua interface de login sob risco de phishing e violação de termos de serviço da Google Identity API.
- Um modal próprio induz ao vazamento de dados privados ou à solicitação de digitação de credenciais, o que vai contra a proposta de 1-clique do Google OAuth.
- Sua exclusão é mandatória para garantir que apenas o seletor nativo emitido e assinado pelo Google (via Google Accounts) seja exibido aos usuários.

---

## 4. Explicação do Fluxo Oficial Implementado

```
[ Usuário clica em "Continuar com Google" / One Tap ]
                         │
                         ▼
        Google Identity Services (GSI)
        - Abre o seletor nativo do Google (Chrome/Google Popup)
        - O usuário seleciona sua conta conectada
                         │
                         ▼
           Credencial emitida pelo Google
      (JWT ID Token assinado criptograficamente)
                         │
                         ▼
           Frontend ArenaGo (Next.js)
        - Envia token para POST /api/v1/auth/google
                         │
                         ▼
           Backend ArenaGo (FastAPI)
        - Consulta https://oauth2.googleapis.com/tokeninfo
        - Valida assinatura, iss (accounts.google.com), exp, aud
        - Confirma email_verified == True
        - Se novo usuário: cria conta com role = "PLAYER"
        - Se usuário existente (MANAGER / SUPERADMIN): preserva role sem escalonamento
        - Emite JWT oficial de sessão do ArenaGo
                         │
                         ▼
        Redirecionamento com Sessão Ativa
```

---

## 5. Instruções Passo a Passo: Google Cloud Console

Para obter e autorizar as credenciais do Google OAuth:

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/).
2. Crie ou selecione o projeto do ArenaGo.
3. Navegue até **APIs & Services (APIs e Serviços)** > **Credentials (Credenciais)**.
4. Clique em **+ Create Credentials (+ Criar Credenciais)** > **OAuth client ID (ID do cliente OAuth)**.
5. Selecione o tipo **Web application (Aplicativo da Web)**.
6. Defina o nome como: `ArenaGo Web Production`.
7. Em **Authorized JavaScript origins (Origens JavaScript autorizadas)**, adicione:
   - `http://localhost:3000`
   - `http://127.0.0.1:3000`
   - `https://projetoarena.vercel.app`
8. Em **Authorized redirect URIs (URIs de redirecionamento autorizadas)**, adicione:
   - `http://localhost:3000`
   - `https://projetoarena.vercel.app`
9. Clique em **Create (Criar)** e copie o **Client ID** gerado (formato: `xxxxxxxxxxxx-xxxxxxxxxxxxxxxx.apps.googleusercontent.com`).

---

## 6. Instruções de Configuração na Vercel

1. Acesse o painel da [Vercel](https://vercel.com/) e selecione o projeto `projetoarena`.
2. Vá em **Settings** > **Environment Variables**.
3. Adicione a variável de ambiente:
   - **Key:** `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
   - **Value:** `<SEU_CLIENT_ID_DO_GOOGLE_CLOUD>`
   - **Environments:** Marque **Production**, **Preview** e **Development**.
4. Clique em **Save**.
5. Dispare um **Redeploy** na aba **Deployments** (ou faça um `git push` na branch `main`) para que a nova variável seja injetada nos bundles client-side do Next.js.

---

## 7. Instruções para Testes Locais

1. Adicione a variável no arquivo `apps/web/.env.local`:
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:8000
   NEXT_PUBLIC_GOOGLE_CLIENT_ID=seu-client-id-google.apps.googleusercontent.com
   ```
2. Adicione no arquivo `apps/api/.env`:
   ```env
   GOOGLE_CLIENT_ID=seu-client-id-google.apps.googleusercontent.com
   ```
3. Inicie o backend:
   ```bash
   cd apps/api
   uvicorn app.main:app --reload --port 8000
   ```
4. Inicie o frontend:
   ```bash
   cd apps/web
   npm run dev
   ```
5. Acesse `http://localhost:3000/login` e clique em **Continuar com Google**. O popup oficial do Google será aberto permitindo a seleção da conta já logada no Chrome sem digitar nada.

---

## 8. Política de Privacidade e Proteção de Dados

- **Zero Hardcoded Data:** Nenhuma conta de e-mail, nome pessoal ou token de teste está presente no repositório.
- **Isolamento Criptográfico:** A autenticação é delegada inteiramente à infraestrutura do Google. O backend não aceita nenhum payload que não seja validado diretamente pela API do Google.
- **Controle de Acesso RBAC:** Novos cadastros recebem exclusivamente o papel `PLAYER`. Nenhum privilégio administrativo pode ser forjado através da autenticação Google.

---

## 9. Garantias Contra Regressão

1. **Testes Automatizados:** O teste `test_v4_google_auth_cryptographic_verification` em `apps/api/tests/test_v4_updates.py` valida:
   - Rejeição de requisições vazias (HTTP 422).
   - Rejeição de tokens forjados ou adulterados (HTTP 401).
   - Verificação das claims do token e atribuição mandatória de `role="PLAYER"`.
2. **Build de Produção:** O comando `npm --prefix apps/web run build` valida a compilação com zero erros em todas as 13 rotas do frontend.
3. **Auditoria de Código:** Nenhuma referência ao modal mock remanesce no repositório.

---

## 10. Checklist de Validação Final

- [x] `apps/web/components/GoogleAccountModal.tsx` excluído definitivamente.
- [x] Referências a modais falsos removidas de `login/page.tsx` e `checkout/page.tsx`.
- [x] Dados pessoais e e-mails hardcoded eliminados do código e da documentação.
- [x] Endpoint FastAPI `/api/v1/auth/google` validando credenciais via `oauth2.googleapis.com/tokeninfo`.
- [x] Configuração `GOOGLE_CLIENT_ID` adicionada ao backend `config.py`.
- [x] Suporte unificado a Google Identity Services (One Tap + RenderButton) e Popup nativo OAuth2.
- [x] Teste de validação criptográfica integrado e aprovado na suíte do pytest.
- [x] Build estático de produção do Next.js gerado com 100% de sucesso.
- [x] Documentação completa e detalhada em `docs/CORRECAO_DEFINITIVA_GOOGLE_OAUTH.md`.
