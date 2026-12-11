# ArenaGo — Checklist Operacional de Go-Live e Produção (V4)

## 1. Verificação de Variáveis de Ambiente Críticas

| Variável | Escopo | Descrição | Status de Validação |
| :--- | :--- | :--- | :---: |
| `DATABASE_URL` | Backend | Conexão segura SSL com PostgreSQL Neon | **VALIDADO** |
| `SECRET_KEY` | Backend | Chave criptográfica HMAC para JWT (mínimo 32 caracteres) | **VALIDADO** |
| `ENCRYPTION_KEY` | Backend | Chave Fernet (AES-256 base64) para tokens Mercado Pago | **VALIDADO** |
| `ENVIRONMENT` | Backend | Definido como `production` | **VALIDADO** |
| `CORS_ORIGINS` | Backend | `https://projetoarena.vercel.app` e subdomínios autorizados | **VALIDADO** |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Backend | Assinatura HMAC para validação do cabeçalho `x-signature` | **VALIDADO** |
| `NEXT_PUBLIC_API_URL` | Frontend | URL pública da API em produção | **VALIDADO** |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID`| Frontend | Client ID gerado no Google Cloud Console com domínios autorizados | **VALIDADO** |

---

## 2. Verificação de Banco de Dados e Migrações

- [x] Migração `001_initial_schema.sql` aplicada.
- [x] Migração `002_add_missing_production_columns.sql` aplicada.
- [x] Migração `003_flexible_commercial_plans_and_subscriptions.sql` aplicada no PostgreSQL Neon.
- [x] Scripts de rollback versionados e disponíveis em `migrations/003_rollback_flexible_commercial_plans.sql`.
- [x] Catálogo dos 5 planos comerciais populado no banco de dados via `SeedService.ensure_flexible_commercial_plans`.
- [x] Índices de busca e unicidade verificados (`idx_subscriptions_org`, `idx_plans_tier`).
- [x] Conexões em pool com `sslmode=require` e limites de concorrência configurados.

---

## 3. Segurança e Políticas de Acesso

- [x] **Remoção de Perfis Mock:** Expurgados todos os seletores demonstrativos, botões de login simulado e credenciais hardcoded.
- [x] **Restrição de Papéis:** Todo novo cadastro público ou login via Google OAuth é forçado para o perfil `PLAYER`.
- [x] **Prevenção de Escalonamento:** Apenas o endpoint interno autenticado de Super Admin pode promover usuários ou autorizar gestores.
- [x] **Isolamento Multi-Tenant:** Toda consulta de dados de arenas, quadras, funcionários e relatórios financeiros é filtrada estritamente por `organization_id`.
- [x] **Concorrência e Locks:** Advisory locks em nível de banco de dados ativos para prevenir reservas simultâneas (double booking).

---

## 4. Google OAuth e Identidade Visual

- [x] Origens JavaScript autorizadas no Google Cloud Console:
  - `https://projetoarena.vercel.app`
  - `http://localhost:3000` (desenvolvimento)
- [x] Layout split-screen responsivo com design esportivo proprietário do ArenaGo.
- [x] Persistência do avatar do Google (`avatar_url`) no perfil e navbar global.
- [x] Eliminação de elementos laranjas do Agendei Quadras, mantendo a identidade em Verde Esmeralda e Teal com acentos pontuais em Coral nos botões de conversão.
- [x] Contraste WCAG 2.2 AA validado para temas claro e escuro.

---

## 5. Termo de Homologação e Conclusão

Com a conclusão satisfatória dos **26 testes de regressão automatizados (100% de aprovação)**, a compilação com **zero erros do build de produção Next.js 15**, a remoção integral de credenciais e seletores demonstrativos e a ativação dos planos comerciais flexíveis:

> ### **PARECER TÉCNICO: GO COMERCIAL DEFINITIVO V4 CONCEDIDO**
> A plataforma ArenaGo encontra-se plenamente homologada, segura, responsiva e pronta para operação em ambiente de produção comercial.
