# ArenaGo

Marketplace de quadras e gestão de arenas. `apps/api` (FastAPI, SQLAlchemy async), `apps/web` (Next.js 15, Tailwind), `migrations/*.sql`, frontend na Vercel por `vercel.json`, API na VPS Hostinger por `deploy/hostinger/`.

## Comandos

- Testes da API: `cd apps/api && ./run_tests.sh` (SQLite) e `./run_tests.sh postgres` (PostgreSQL local, ver `docs/MATRIZ_HOMOLOGACAO_V6.md`). SQLite não substitui PostgreSQL.
- Frontend: `npx tsc --noEmit`, `npx next lint`, `npx next build` em `apps/web`.
- Migration 005: `migrations/homologar_005.sh` valida backup, aplicação e rollback em banco descartável.
- E2E: `apps/web/e2e/critical.mjs`, só contra ambiente local.

## Convenções que causam erro se ignoradas

- **Horários de reserva e bloqueio são hora local da arena rotulada como UTC**: 19h na arena é gravado `19:00Z`. No frontend, use `wallTime`, `wallDate` e afins de `lib/utils.ts`. `created_at`, `paid_at` e `expires_at` são UTC real.
- Planos: regras só em `services/plan_service.py`. Use `effective_terms(sub)`, nunca `sub.plan`, para preço, comissão e limite: o contrato do cliente não segue o catálogo. Mudou o catálogo, mude também a migration (há teste comparando). Ver `docs/CONFIGURACAO_PLANOS_COMERCIAIS.md`.
- Mensalidade: `services/billing_service.py`, separada de `payments`. Só fatura contrato aceito; nunca bloqueie sem aviso entregue e consulta ao Mercado Pago. Desligada por `SUBSCRIPTION_BILLING=off`.
- Vencimento é data pura (`invoiceDate`); contrato e pagamento são UTC real.
- Campo `Decimal` em schema de resposta vira texto no JSON: declare `float`.
- Preço, situação e tipo da reserva são definidos no servidor. Nunca confie no cliente.
- Toda rota de gestor verifica se a arena pertence ao usuário. `EMPLOYEE` só opera agenda, balcão e clientes.
- Não registre pagamento ou estorno como concluído antes da confirmação do Mercado Pago.
- Não apague fisicamente registro com histórico financeiro: arquive.
- Sem dados fictícios, valores de preenchimento ou mensagem de sucesso em `catch`.
- Mudança de esquema exige migration com rollback, aplicada antes do deploy.
- Nunca crie valor padrão para segredo: sem `DATABASE_URL`, `SECRET_KEY` e `ENCRYPTION_KEY`, a API publicada não inicia.
- `/` é o marketplace e `/sobre` é a página institucional. Só anuncie em `/sobre` o que já funciona. As telas ficam em `apps/web/public/produto`, sempre com dados de demonstração.
- Tela que recarrega por filtro usa `lib/useLatest.ts`.

- `apps/web/middleware.ts` encaminha `/api` para `API_ORIGIN`. OAuth e webhook continuam no domínio da Vercel. Mantenha `runtime: "nodejs"`: com `services`, a Vercel recusa middleware Edge, e o build local não acusa.
- A API roda em um único processo e com a role `arenago_app`, sem DDL: esquema só muda por migration.

## Limites

- A VPS é compartilhada com o SR Logística: não toque em contêineres, redes, portas ou proxy dele. Nunca use `docker prune` nem publique a 5432.
- **Produção é a V6 na Hostinger desde 24/12/2026.** O Neon está congelado como cópia histórica: nunca o descongele nem promova deploy anterior ao `dpl_8AvgmWcKbRwYfHvQPoiyKzMwWDPj`, que voltaria a ele. O Preview usa a mesma API de produção: teste só com GET.
- Release da V6: branch `release/v6`. Enquanto a `main` tiver o código antigo, um push nela publicaria o site antigo.
- Defeito em produção: corrija para frente ou use `arenago.sh voltar` na VPS. Deploy na Vercel: `--prod --skip-domain`, validar e só então promover.
- Nunca use o banco de produção em testes nem execute cobrança ou estorno real.
- Planos, taxas e políticas comerciais só mudam com aprovação do proprietário.
- Cartão fica desligado (`CARD_PAYMENTS_ENABLED=false`) até homologar a tokenização oficial.
- Visual: siga `docs/DESIGN_SYSTEM_V6.md`.
