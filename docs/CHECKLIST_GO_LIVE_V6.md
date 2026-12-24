# Publicação da V6

A ordem é obrigatória. Projeto Vercel: `projeto_arena`. Domínio, callbacks OAuth e webhooks não mudam.

## 1. Rotação de credenciais (proprietário)

- [ ] Seguir [seguranca/ROTACAO_DE_CREDENCIAIS.md](seguranca/ROTACAO_DE_CREDENCIAIS.md), incluindo a auditoria de contas.
- [ ] Confirmar a conclusão antes de qualquer outra etapa. Não envie as branches ao GitHub antes disso.

## 2. Hotfix de segurança

- [ ] Publicar `hotfix/seguranca-credenciais`. Não altera o banco e não depende da V6.
- [ ] Conferir login, marketplace, `/api/v1/venues` e conexão Mercado Pago de uma arena.

Reversão: voltar ao deploy feito no passo 1, já com as credenciais novas. Deploys anteriores à rotação deixam de funcionar.

## 3. Backend na Hostinger

- [ ] Seguir [DEPLOY_HOSTINGER.md](DEPLOY_HOSTINGER.md): preparar o servidor, HTTPS e, só com autorização, migration e virada.
- [ ] Manter o Neon intacto até a Hostinger operar sem problemas e haver backup fora da VPS.

## 4. Preview

- [x] Leitura homologada em 24/12/2026 no commit `eb8309f`: `health/ready` 200 pela Hostinger.
- [ ] Antes da virada, retire o escopo Preview de `API_ORIGIN` e `API_PROXY_SECRET`.
- [ ] Para testar gravações no Preview, use outra instância com banco sem dados reais e cadastre `API_ORIGIN` e `API_PROXY_SECRET` somente em Preview.
- [ ] Aprovação visual. Com autorização: login com Google, Pix de teste, webhook e estorno em Sandbox.

## 5. Produção

- [ ] Virada conforme o guia, merge em `main` e deploy.
- [ ] Conferir, nesta ordem: `/sobre`, `/`, login de cada perfil, painéis, agenda, reserva de balcão, `/api/v1/health/ready`.
- [ ] Manter `SUBSCRIPTION_BILLING='off'` na virada. Ativar depois, com SMTP testado e Sandbox homologado.
- [ ] Acompanhar SuperAdmin > Auditoria e `docker logs arenago-api` por 48 horas.

## Variáveis

| Onde | Variáveis |
|---|---|
| Hostinger, `api.env` | todas as do backend: ver `deploy/hostinger/api.env.example` |
| Vercel, Production | `API_ORIGIN`, `API_PROXY_SECRET`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY` |

As variáveis antigas do backend na Vercel só podem ser removidas depois que a reversão para o Neon deixar de ser necessária.

## Decisões do proprietário

- [ ] Textos de termos e privacidade (`docs/juridico`).
- [ ] Prazo e valor de estorno, e política padrão quando a arena não tiver uma.
- [ ] Fechamento às 23h vende hoje o horário das 23h às 24h: confirmar.
- [ ] Comissão Flex: no balcão e meio de cobrança.
- [ ] Desconto para mensalistas.
- [ ] Cupons: quem cria, quem paga o desconto, efeito na comissão e no estorno. Não implementados até essa definição.
- [ ] Lembretes e notificações além do e-mail.
- [x] Cobrança, carência de 7 dias e suspensão: definidas em 24/12/2026. Ativação separada, ver [CONFIGURACAO_PLANOS_COMERCIAIS.md](CONFIGURACAO_PLANOS_COMERCIAIS.md).
- [ ] Revisão jurídica do contrato online e da multa.
- [ ] Homologação de cartão.
