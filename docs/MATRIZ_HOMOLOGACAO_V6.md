# Matriz de homologação V6

Executada em 24/12/2026, em ambiente local, com bancos descartáveis.

## Resultado

| Verificação | Resultado |
|---|---|
| API em SQLite | 114 aprovados, 6 ignorados (exigem PostgreSQL) |
| API em PostgreSQL 18 | 120 aprovados, incluindo concorrência, restrição GiST, travas e isolamento entre arenas |
| Hotfix isolado | 76 aprovados em SQLite e 76 em PostgreSQL 16; build aprovado |
| Backup, migration 005 e rollback | aprovados em PostgreSQL 16 com `migrations/homologar_005.sh`: 17 tabelas idênticas após restaurar e após reverter |
| TypeScript | sem erros |
| Lint | sem erros, 3 avisos em `app/admin/page.tsx` |
| Build de produção | aprovado |
| E2E de jornadas críticas | 10 de 10 |
| Páginas públicas em 320, 375, 768, 1024, 1440 e 1920 px | 54 combinações, sem estouro lateral |
| Módulos do gestor em 320 px | 12 módulos, sem estouro lateral |

## Implantação na Hostinger (simulada em Docker local)

PostgreSQL 18 como `arenago-db`, rede interna e um contêiner vizinho. Nenhum acesso à VPS real.

| Cenário | Resultado |
|---|---|
| Primeira execução para antes de subir a API, com pendências listadas | aprovado |
| Migration sem `--autorizado` | recusada |
| Migration 005, repetição, rollback e restrição de sobreposição | aprovado |
| Role `arenago_app` lê e grava, não cria tabela | aprovado |
| Versão com defeito volta sozinha à anterior; `voltar` manual | aprovado |
| Backup restaurado; importação preserva o banco anterior | aprovado |
| Porta ocupada por outro sistema | recusada, vizinho intacto |
| Proxy: limite por IP real e IP falsificado ignorado | aprovado |
| E2E pelo proxy com a imagem de produção | 10 de 10 |

## Jornadas E2E

| Jornada | Dados |
|---|---|
| Telefone e WhatsApp: salvar, recarregar, novo login, página pública, outra arena intacta | API e PostgreSQL locais |
| Seleção de horários, login no meio do checkout, Pix, voucher só após confirmação | Mercado Pago **simulado no navegador** |
| Checkout em três colunas: botão bloqueado até a seleção válida, toque duplo gera uma cobrança, observação enviada | Mercado Pago **simulado no navegador** |
| Checkout de arena sem Mercado Pago conectado | API e PostgreSQL locais |
| Balcão, registro de pagamento, série semanal, bloqueio, cancelamento, clientes | API e PostgreSQL locais |
| Resposta atrasada da agenda | resposta retardada de propósito |
| Módulos do gestor no celular | API e PostgreSQL locais |
| SuperAdmin e bloqueio de acesso do atleta | API e PostgreSQL locais |
| Perfil, troca de senha e cancelamento pelo atleta | API e PostgreSQL locais |
| Feriado fecha e reabre a arena; funcionário sem financeiro | API e PostgreSQL locais |
| Cadastro de atleta e de arena, senha errada, redirecionamento externo | CEP simulado |

## Não homologado

| Item | Motivo |
|---|---|
| Pix, estorno, webhook e OAuth reais do Mercado Pago | exige conta e autorização do proprietário |
| Login com Google e envio de e-mail reais | exige credenciais |
| Cartão | desligado até homologar a tokenização oficial |
| Migration 005 em cópia do banco de produção | exige acesso ao Neon |
| Upload de logo, capa e fotos, pela tela | coberto por teste de API, não por E2E |
| Leitor de tela e aparelhos físicos | não executados |

## Como repetir

```bash
docker run --rm -d --name arenago-v6-test -p 127.0.0.1:55432:5432 -e POSTGRES_USER=t -e POSTGRES_PASSWORD=t postgres:18
cd apps/api && ./run_tests.sh && ./run_tests.sh postgres
# E2E: API na porta 8001, frontend compilado na 3200 e o pacote playwright disponível
BASE_URL=http://127.0.0.1:3200 node apps/web/e2e/critical.mjs
```

Página institucional: [claro e escuro](references/v6/sobre-desktop.jpg), [celular](references/v6/sobre-celular.jpg).

Antes e depois: [computador claro](references/v6/v6-desktop-claro.jpg), [computador escuro](references/v6/v6-desktop-escuro.jpg), [celular claro](references/v6/v6-celular-claro.jpg), [celular escuro](references/v6/v6-celular-escuro.jpg).

## Planos comerciais (branch `feat/planos-comerciais`, 24/12/2026)

| Verificação | Resultado |
|---|---|
| API em PostgreSQL 18 | 140 aprovados, 20 deles de planos |
| API em SQLite | 132 aprovados, 8 ignorados (exigem PostgreSQL) |
| Migration 006: assinaturas legadas preservadas, repetição, rollback e recusa com contrato aceito | aprovado |
| API da V6 sem esta branch sobre o banco com a 006 | aprovado |
| E2E | 11 de 11, com proposta e aceite do Fundador |

## Release `release/v6`: contratos, cobrança e ensaio da virada (24/12/2026)

| Verificação | Resultado |
|---|---|
| API em PostgreSQL 18, com 36 testes de cobrança | 180 aprovados |
| API em SQLite | 170 aprovados, 9 exigem PostgreSQL |
| E2E | 12 de 12 |
| Ensaio em servidor isolado: esquema da `main`, dump, SHA256, importação, `conferir` igual à origem, migrations 2x, rollback, implantação, rotina e restauração do backup | aprovado, dados sintéticos |
| Mercado Pago real em Sandbox para mensalidade | pendente: falta o token de teste da conta ArenaGo |

## Publicação (24/12/2026)

V6 `545187e` no domínio oficial às 19:43 (Manaus), deploy `dpl_8AvgmWcKbRwYfHvQPoiyKzMwWDPj`. Pré-condições: Neon somente leitura, 0 tabelas graváveis pela aplicação e as mesmas 4 arenas publicadas nos dois lados. Depois: 11 de 11 verificações, proxy 403/200, login 200/401, webhook sem assinatura 401. Um cadastro sintético foi gravado e não apareceu no Neon. Sem pagamento de teste. SMTP pendente (503).
