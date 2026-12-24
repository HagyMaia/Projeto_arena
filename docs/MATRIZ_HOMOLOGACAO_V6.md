# Matriz de homologação V6

Executada em 24/12/2026, em ambiente local, com bancos descartáveis.

## Resultado

| Verificação | Resultado |
|---|---|
| API em SQLite | 99 aprovados, 6 ignorados (exigem PostgreSQL) |
| API em PostgreSQL 16 | 105 aprovados, incluindo concorrência |
| TypeScript | sem erros |
| Lint | sem erros, 3 avisos em `app/admin/page.tsx` |
| Build de produção | aprovado |
| E2E de jornadas críticas | 8 de 8 |
| Páginas públicas em 320, 375, 768, 1024, 1440 e 1920 px | 54 combinações, sem estouro lateral |
| Módulos do gestor em 320 px | 12 módulos, sem estouro lateral |

## Jornadas E2E

| Jornada | Dados |
|---|---|
| Telefone e WhatsApp: salvar, recarregar, novo login, página pública, outra arena intacta | API e PostgreSQL locais |
| Seleção de horários, login no meio do checkout, Pix, voucher só após confirmação | Mercado Pago **simulado no navegador** |
| Checkout de arena sem Mercado Pago conectado | API e PostgreSQL locais |
| Balcão, registro de pagamento, série semanal, bloqueio, cancelamento, clientes | API e PostgreSQL locais |
| Resposta atrasada da agenda | resposta retardada de propósito |
| Módulos do gestor no celular | API e PostgreSQL locais |
| SuperAdmin e bloqueio de acesso do atleta | API e PostgreSQL locais |
| Cadastro de atleta e de arena, senha errada, redirecionamento externo | CEP simulado |

## Não homologado

| Item | Motivo |
|---|---|
| Pix, estorno, webhook e OAuth reais do Mercado Pago | exige conta e autorização do proprietário |
| Login com Google e envio de e-mail reais | exige credenciais |
| Cartão | desligado até homologar a tokenização oficial |
| Migration 005 em cópia do banco de produção | exige acesso ao Neon |
| Cancelamento pelo atleta e acesso do funcionário, pela tela | cobertos por testes de API, não por E2E |
| Leitor de tela e aparelhos físicos | não executados |

## Como repetir

```bash
docker run --rm -d --name arenago-v6-test -p 127.0.0.1:55432:5432 -e POSTGRES_USER=t -e POSTGRES_PASSWORD=t postgres:16
cd apps/api && ./run_tests.sh && ./run_tests.sh postgres
# E2E: API na porta 8001, frontend compilado na 3200 e o pacote playwright disponível
BASE_URL=http://127.0.0.1:3200 node apps/web/e2e/critical.mjs
```

Antes e depois: [computador claro](references/v6/v6-desktop-claro.jpg), [computador escuro](references/v6/v6-desktop-escuro.jpg), [celular claro](references/v6/v6-celular-claro.jpg), [celular escuro](references/v6/v6-celular-escuro.jpg).
