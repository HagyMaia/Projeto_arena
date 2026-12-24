# Checklist de produção V6

A ordem importa. Não faça merge antes de concluir as etapas 1 a 3.

## 1. Segurança

- [ ] Trocar as senhas do Neon: estão no histórico público do Git.
- [ ] Verificar e, se forem válidas, trocar as credenciais `APP_USR-` e `TEST-` do histórico.
- [ ] Desativar em produção contas de demonstração ou com senha padrão.

## 2. Variáveis na Vercel (Production)

| Variável | Efeito se faltar |
|---|---|
| `DATABASE_URL` | a API não inicia |
| `SECRET_KEY` exclusiva | a API não inicia |
| `ENCRYPTION_KEY` | os tokens do Mercado Pago passam a depender da `SECRET_KEY` |
| `MERCADOPAGO_WEBHOOK_SECRET` | avisos de pagamento são recusados |
| `MERCADOPAGO_CLIENT_ID`, `MERCADOPAGO_CLIENT_SECRET`, `MERCADOPAGO_REDIRECT_URI`, `MERCADOPAGO_SANDBOX` | as arenas não conectam a conta |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | sem e-mail de confirmação e de senha |
| `GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | sem login com Google |
| `REDIS_URL` | limite de tentativas vale por instância, não global |

Trocar a `SECRET_KEY` encerra todas as sessões. Se os tokens do Mercado Pago dependiam dela, as arenas precisam reconectar.

- [ ] Preview com banco próprio, nunca o de produção.

## 3. Banco

- [ ] Gerar cópia de segurança ou branch no Neon.
- [ ] Testar `migrations/005_counter_customers_and_recurrence.sql` nessa cópia.
- [ ] Aplicar em produção **antes** do deploy.

## 4. Homologação com o proprietário

- [ ] Aprovação visual no Preview.
- [ ] Pix de baixo valor, webhook e estorno em uma arena piloto.
- [ ] Conexão OAuth, login com Google e e-mails.

## 5. Decisões do proprietário

- [ ] Textos de termos e privacidade (`docs/juridico`).
- [ ] Prazo e valor de estorno, e política padrão quando a arena não tiver uma.
- [ ] Fechamento às 23h vende hoje o horário das 23h às 24h: confirmar.
- [ ] Comissão da plataforma sobre pagamento no balcão.
- [ ] Desconto para mensalistas, cupons, feriados e complementos.
- [ ] Cobrança, atraso e suspensão das assinaturas.
- [ ] Homologação de cartão.

## 6. Depois do deploy

- [ ] Verificar login de cada perfil, agenda, reserva de balcão e telefone em Minha Arena.
- [ ] Acompanhar SuperAdmin > Auditoria e os registros da Vercel por 48 horas.

Reversão: voltar ao deploy anterior na Vercel. A migration 005 só adiciona colunas e pode permanecer. O arquivo de rollback apaga nomes de clientes de balcão e vínculos de séries, então use-o apenas se for indispensável.
