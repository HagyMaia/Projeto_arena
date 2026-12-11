# ArenaGo — Checklist de Go-Live para Produção Comercial

Este checklist reúne os procedimentos técnicos, checagens de infraestrutura, validações de segurança e testes de fumaça (smoke tests) que devem ser executados antes, durante e após a publicação do **ArenaGo** em produção.

---

## 1. Fase 1: Pré-Deploy (Pre-Flight Checks)

### 1.1. Governança e Repositório
- [ ] Todas as alterações mescladas na branch `main` ou branch de release protegida.
- [ ] Tag de versão semântica criada (ex: `v1.0.0-commercial`).
- [ ] Nenhuma credencial, arquivo `.env` ou chave privada commitada no repositório Git.
- [ ] Arquivo `.gitignore` validado cobrindo `.env`, `.env.production`, `.venv`, `.next`, `dist`, `node_modules` e artefatos de build.

### 1.2. Banco de Dados PostgreSQL (Neon Serverless)
- [ ] Instância de produção ativa com SSL estrito (`sslmode=require`).
- [ ] Connection Pooling ativo (PgBouncer configurado com porta `6543` ou endpoint `-pooler` da Neon).
- [ ] Extensão `btree_gist` devidamente habilitada:
  ```sql
  CREATE EXTENSION IF NOT EXISTS btree_gist;
  ```
- [ ] Migração versionada de concorrência aplicada com sucesso:
  ```bash
  psql "$DATABASE_URL" -f migrations/001_concurrency_and_block_constraints.sql
  ```
- [ ] Verificação da presença das constraints de exclusão:
  - `prevent_overlapping_active_bookings` na tabela `bookings`.
  - `prevent_overlapping_court_blocks` na tabela `court_blocks`.
- [ ] Rotina de backup automático da Neon validada com retenção e Point-In-Time Recovery (PITR) ativos.
- [ ] Script de rollback testado em ambiente de homologação (`migrations/001_rollback_concurrency_and_block_constraints.sql`).

### 1.3. Chaves Criptográficas e Variáveis de Ambiente do Backend
- [ ] `ENVIRONMENT=production` configurado obrigatoriamente.
- [ ] `SECRET_KEY` gerada com entropia de 64 bytes hexadecimais:
  ```bash
  python -c "import secrets; print(secrets.token_hex(32))"
  ```
  *(O sistema abortará a inicialização caso a chave padrão seja detectada).*
- [ ] `ALGORITHM=HS256` ou `RS256` validado.
- [ ] `ACCESS_TOKEN_EXPIRE_MINUTES=1440` (24 horas) ou política de sessão desejada.
- [ ] `CORS_ORIGINS` configurado estritamente com os domínios de produção autorizados (ex: `https://arenago.com.br,https://app.arenago.com.br`), **proibindo** `*` wildcard combinado com credenciais.

### 1.4. Credenciais do Gateway Mercado Pago (Produção)
- [ ] Aplicação de produção criada no painel de desenvolvedores do Mercado Pago.
- [ ] `MERCADO_PAGO_CLIENT_ID` e `MERCADO_PAGO_CLIENT_SECRET` de produção configurados.
- [ ] `MERCADO_PAGO_WEBHOOK_SECRET` preenchido com a chave secreta de assinatura HMAC configurada no painel do Mercado Pago.
- [ ] Redirect URI do OAuth configurada no painel do MP:
  `https://api.arenago.com.br/api/v1/payments/oauth/callback`
- [ ] Webhook URL configurada no painel do MP:
  `https://api.arenago.com.br/api/v1/payments/webhook`
- [ ] Eventos de Webhook selecionados no painel do MP:
  - `payment.created`
  - `payment.updated`
  - `merchant_order`

### 1.5. Frontend Next.js
- [ ] `NEXT_PUBLIC_API_URL` apontando para a URL pública segura da API: `https://api.arenago.com.br`.
- [ ] `NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY` configurada com a chave pública de produção (`APP_USR-...`).
- [ ] Build local de produção executado com sucesso e sem warnings:
  ```bash
  npm --prefix apps/web run build
  ```
- [ ] Todas as 13 rotas compiladas como estáticas / SSR otimizadas.

---

## 2. Fase 2: Execução do Deploy

### 2.1. Backend API (FastAPI)
- [ ] Build do container Docker de produção executado sem cache residual.
- [ ] Execução com servidor ASGI de alta performance (Uvicorn / Gunicorn com workers Uvicorn):
  ```bash
  uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 4 --proxy-headers
  ```
- [ ] Verificação de inicialização: verificar nos logs que a validação de segurança passou sem lançar exceções.
- [ ] Teste de Healthcheck HTTP:
  ```bash
  curl -s -o /dev/null -w "%{http_code}" https://api.arenago.com.br/api/v1/health
  # Esperado: 200 OK
  ```

### 2.2. Frontend Web (Next.js)
- [ ] Deploy executado na plataforma de hospedagem (Vercel, Cloudflare, AWS Amplify ou container dedicado).
- [ ] Domínio principal vinculado com certificado SSL/TLS (HTTPS) ativo via Let's Encrypt ou Cloudflare Edge.
- [ ] Cabeçalhos de segurança HTTP configurados no reverse proxy ou `next.config.js`:
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: SAMEORIGIN`
  - `Referrer-Policy: strict-origin-when-cross-origin`

---

## 3. Fase 3: Verificação Pós-Deploy (Smoke Tests em Produção)

*Atenção: execute estes testes imediatamente após a publicação para garantir a integridade da esteira.*

### 3.1. Autenticação e Gestão de Usuários
- [ ] Acessar página de login em `https://arenago.com.br/login`.
- [ ] Criar nova conta de jogador com e-mail real.
- [ ] Validar login com sucesso e recebimento de JWT seguro no storage/cookie.
- [ ] Testar fluxo de Login com Google OAuth (se ativado).

### 3.2. Marketplace e Grade de Horários
- [ ] Acessar página inicial do marketplace e pesquisar arenas cadastradas.
- [ ] Selecionar uma arena e abrir a grade de agendamentos em `https://arenago.com.br/schedule?venue=...`.
- [ ] Conferir que os horários exibidos refletem a disponibilidade real do banco, cobrindo o período integral de funcionamento (incluindo slots das 23h).

### 3.3. Painel do Gestor da Arena
- [ ] Acessar `https://arenago.com.br/manager` com credenciais de gestor.
- [ ] Validar que o painel exibe a timeline de quadras com cores corretas:
  - Verde: Horário livre.
  - Azul: Reserva confirmada.
  - Amarelo: Reserva pendente em pagamento.
  - Vermelho: Quadra bloqueada para manutenção.
- [ ] Testar criação de um bloqueio de manutenção (`CourtBlock`):
  - Criar bloqueio para 1 hora de uma quadra.
  - Abrir aba anônima no portal do jogador e verificar que o horário ficou indisponível e com tag `"MANUTENÇÃO"`.
  - Excluir o bloqueio no painel do gestor e atestar liberação imediata no portal.

### 3.4. Teste de Pagamento Real (Valor Mínimo via Pix)
- [ ] Selecionar um horário vago na grade de jogador.
- [ ] Iniciar fluxo de reserva online (geração de hold temporário de 10 minutos).
- [ ] Atestar geração do QR Code Pix oficial do Mercado Pago na tela de checkout.
- [ ] Efetuar pagamento via aplicativo bancário com valor mínimo configurado (ex: R$ 5,00 ou R$ 10,00).
- [ ] Aguardar processamento do Webhook em tempo real:
  - Verificar que o status da reserva migra automaticamente para `CONFIRMED`.
  - Verificar que o status de pagamento migra para `PAID`.
  - Verificar que a transação é registrada no relatório financeiro do gestor.
  - Validar que a tentativa de outro jogador reservar o mesmo horário é rejeitada com indisponibilidade.
- [ ] Testar estorno da transação pelo painel ou gateway para validar fluxo de cancelamento financeiro.

### 3.5. Reserva Presencial de Balcão
- [ ] No painel do gestor, cadastrar uma reserva rápida de balcão (`BALCAO_SINGLE`).
- [ ] Conferir que ela é confirmada instantaneamente sem hold de 10 minutos (`expires_at = null`).
- [ ] Aguardar 11 minutos e conferir que o agendamento permanece intacto e **não** é cancelado pelo worker de expiração.

---

## 4. Monitoramento Contínuo e Observabilidade

- [ ] Sentry / GlitchTip ativado para captura de exceções em tempo real no backend e frontend.
- [ ] Monitoramento de logs HTTP ativado para alertas de status `5xx`, `401` repetidos (tentativas de fraude de webhook) e `409` (conflitos de concorrência).
- [ ] Uptime monitor configurado pingando `https://api.arenago.com.br/api/v1/health` e `https://arenago.com.br` a cada 1 minuto.
- [ ] Alertas via Slack / Telegram / E-mail disparados em caso de falha de serviço.

---

## 5. Plano de Rollback e Contingência

Em caso de falha crítica irrecuperável identificada durante o Go-Live:

1. **Reversão do Frontend:**
   - Efetuar rollback instantâneo para o deployment anterior na plataforma de hospedagem (Vercel / Cloudflare).
2. **Reversão do Backend:**
   - Reiniciar containers com a imagem Docker da versão anterior estável.
3. **Reversão de Migrações do Banco:**
   - Caso seja necessário reverter as constraints GiST de exclusão sem perda de dados:
     ```bash
     psql "$DATABASE_URL" -f migrations/001_rollback_concurrency_and_block_constraints.sql
     ```
4. **Comunicação de Contingência:**
   - Notificar os gestores de arena cadastrados via canal oficial de suporte.
   - Ativar página de manutenção institucional caso a indisponibilidade ultrapasse 15 minutos.
