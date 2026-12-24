# Publicação da V6

A ordem é obrigatória. Projeto Vercel: `projeto_arena`. Domínio, callbacks OAuth e webhooks não mudam.

## 1. Rotação de credenciais (proprietário)

- [ ] Seguir [seguranca/ROTACAO_DE_CREDENCIAIS.md](seguranca/ROTACAO_DE_CREDENCIAIS.md), incluindo a auditoria de contas.
- [ ] Confirmar a conclusão antes de qualquer outra etapa. Não envie as branches ao GitHub antes disso.

## 2. Hotfix de segurança

- [ ] Publicar `hotfix/seguranca-credenciais`. Não altera o banco e não depende da V6.
- [ ] Conferir login, marketplace, `/api/v1/venues` e conexão Mercado Pago de uma arena.

Reversão: voltar ao deploy feito no passo 1, já com as credenciais novas. Deploys anteriores à rotação deixam de funcionar.

## 3. Preview com banco próprio

- [ ] Criar no Neon um projeto **vazio** para Preview. Uma branch da produção copiaria dados reais de clientes.
- [ ] Cadastrar na Vercel, somente em **Preview**: `DATABASE_URL`, `SECRET_KEY` e `ENCRYPTION_KEY` próprias, `MERCADOPAGO_SANDBOX=true`.
- [ ] Publicar o Preview e obter a aprovação visual.
- [ ] Com autorização: homologar login com Google, Pix de teste, webhook e estorno em Sandbox.

## 4. Banco de produção (só com autorização expressa)

- [ ] Backup no Neon, com abertura conferida.
- [ ] Aplicar a migration 005 em uma branch desse backup e abrir a V6 contra ela.
- [ ] Aplicar `migrations/005_counter_customers_and_recurrence.sql` em produção **antes** do deploy. A versão atual continua funcionando com as colunas novas.

`migrations/homologar_005.sh` repete em PostgreSQL local: backup, restauração, migration, rollback e nova aplicação.

## 5. Produção

- [ ] Merge em `main` e deploy.
- [ ] Conferir, nesta ordem: `/sobre`, `/`, login de cada perfil, painéis, agenda, reserva de balcão, `/api/v1/venues`.
- [ ] Acompanhar SuperAdmin > Auditoria e os registros da Vercel por 48 horas.

Reversão: voltar ao deploy do hotfix. A migration 005 só adiciona colunas e pode permanecer. O arquivo de rollback apaga nomes de clientes de balcão e vínculos de séries: exporte antes e use apenas se for indispensável.

## Variáveis de Production

| Variável | Situação em 24/12/2026 | Efeito se faltar |
|---|---|---|
| `DATABASE_URL` | **ausente** | a API não inicia |
| `SECRET_KEY`, 32 caracteres ou mais | **ausente** | a API não inicia |
| `ENCRYPTION_KEY`, diferente da anterior | presente, manter | a API não inicia |
| `MERCADOPAGO_*` | presentes | arenas não conectam e avisos de pagamento são recusados |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | ausentes | sem e-mail de confirmação, cancelamento e recuperação de senha |
| `GOOGLE_CLIENT_ID` | ausente na API | sem login com Google |
| `REDIS_URL` | ausente | limite de tentativas vale por instância, não global |

## Decisões do proprietário

- [ ] Textos de termos e privacidade (`docs/juridico`).
- [ ] Prazo e valor de estorno, e política padrão quando a arena não tiver uma.
- [ ] Fechamento às 23h vende hoje o horário das 23h às 24h: confirmar.
- [ ] Comissão da plataforma sobre pagamento no balcão.
- [ ] Desconto para mensalistas.
- [ ] Cupons: quem cria, quem paga o desconto, efeito na comissão e no estorno. Não implementados até essa definição.
- [ ] Lembretes e notificações além do e-mail.
- [ ] Cobrança, atraso e suspensão das assinaturas.
- [ ] Homologação de cartão.
