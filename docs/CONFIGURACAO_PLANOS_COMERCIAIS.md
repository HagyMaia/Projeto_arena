# Planos comerciais

Fonte única: tabela `plans`, gravada pelas migrations 006 e 007 e editada pelo SuperAdmin. Regras em `apps/api/app/services/plan_service.py`.

## Catálogo

| Plano | Mensalidade | Comissão ArenaGo | Quadras ativas por arena | Teste | Fidelidade |
|---|---|---|---|---|---|
| Flex | R$ 0,00 | 6% | ilimitadas | não | não |
| Start | R$ 99,90 | 0% | 2 | 14 dias | não |
| Pro | R$ 199,90 | 0% | 5 | 14 dias | não |
| Premium | R$ 299,90 | 0% | ilimitadas | 14 dias | não |
| Fundador | R$ 159,90 | 0% | 5 | 30 dias | 12 meses a partir do primeiro mês pago |

Fundador só é vendido de 01/01 a 30/06/2027 (data de Brasília): fora disso some da vitrine e o servidor recusa proposta e aceite.

Starter, Business e Enterprise ficam inativos: não aceitam novas contratações, mas quem já assina continua neles.
A tarifa do Mercado Pago é cobrada por ele e não faz parte da comissão. Fora quadras, comissão e fidelidade, todos os planos têm os mesmos recursos: o sistema não bloqueia nenhuma função por plano, portanto não anuncie diferença além dessas.

## Contrato

- **Condições congeladas:** a assinatura guarda mensalidade, comissão e limite contratados (`contracted_*`). Editar o catálogo só afeta novas contratações.
- **Aceite:** toda troca de plano, ou preço pior que o atual, vira proposta. Só vale quando o gestor aceita no painel; o SuperAdmin não aceita pela arena. Ficam gravados nome, e-mail, IP, data, versão, texto e SHA-256, com comprovante para baixar e por e-mail.
- **Versões:** `assinatura-v1` e `fundador-v2`. Mudou o texto em `contract_terms`, mude a versão.
- **Quem já assinava** mantém plano, preço, comissão e limite, e **nunca é faturado nem bloqueado** enquanto não aceitar um contrato novo.
- **Limite de quadras:** por arena, conferido no servidor. Redução só se a arena já couber.
- **Upgrade:** sem multa. **Cancelamento:** multa só estimada; não existe código que a cobre.
- **Fim da fidelidade:** o sistema oferece uma vez o Pro vigente, com e-mail. Sem aceite, nada muda.

## Cobrança (`services/billing_service.py`)

| Momento | O que acontece |
|---|---|
| 5 dias antes | fatura emitida e e-mail com valor, vencimento e link (abre só com login de gestor) |
| Vencimento | aviso; no dia seguinte a assinatura fica "Em atraso" |
| 3º dia | aviso de tolerância |
| 6º dia | último aviso, com a data da suspensão |
| 8º dia | suspensão de novas reservas, séries, quadras e equipe |
| Pagamento confirmado | desbloqueio automático e e-mail |

- O bloqueio exige as três condições: prazo vencido, último aviso entregue ao servidor de e-mail em dia anterior e consulta ao Mercado Pago sem pagamento. Se o SMTP ou o Mercado Pago falhar, ninguém é bloqueado.
- Durante o bloqueio continuam: consulta, cancelamento, reservas existentes, pagamento e exportação (ZIP com CSV).
- Primeira fatura: primeiro dia de vencimento após o teste e no mínimo 5 dias após o aceite. Nada é cobrado retroativamente, nem se a rotina ficar parada.
- Troca de plano: a fatura não vencida é refeita com o valor novo; a vencida continua devida. Não há valor proporcional.
- Pagamento com valor, moeda, ambiente ou recebedor diferente não quita e aparece na Auditoria. Pagamento em duplicidade também.
- SuperAdmin pode dar baixa com referência ou dispensar a fatura; ambos ficam na Auditoria.
- A comissão Flex aparece separada em online e balcão, **só como informação: hoje o sistema não a cobra por nenhum meio**.

### Ativação

| Variável em `api.env` | Valor inicial | Para ativar |
|---|---|---|
| `SUBSCRIPTION_BILLING` | `off` | `live`; voltar para `off` desliga tudo e libera quem estiver bloqueado |
| `BILLING_MP_ACCESS_TOKEN` | vazio | token da conta Mercado Pago da ArenaGo |
| `SUBSCRIPTION_RECURRING_ENABLED` | `false` | `true` após homologar a cobrança automática |

`sandbox` exige token `TEST-` e só funciona fora da API publicada, porque lá os avisos iriam a clientes reais. A rotina roda de hora em hora pelo cron criado por `arenago.sh`.

Falta homologar com o Mercado Pago real em Sandbox: até aqui ele foi simulado nos testes. A documentação dele diverge sobre avisos de assinatura; por isso a rotina também consulta os pagamentos.

## Migrations 006 e 007

Ordem: 005, 006, 007, com `arenago.sh migrar --autorizado`. Podem ser repetidas, e `health/ready` responde 503 sem elas. O rollback (007, 006, 005) recusa se houver contrato aceito ou fatura; nesse caso, volte só a API, que é compatível.

## Decisões pendentes

1. Revisão jurídica do contrato e da multa, com razão social e CNPJ da ArenaGo no texto.
2. Comissão do Flex: cobrar também no balcão? E por qual meio cobrar a online: divisão no pagamento ou fatura mensal?
3. O que acontece com a arena nova que não aceita o contrato, e com a cancelada: hoje seguem operando sem fatura.
4. Subir de plano no meio do mês cobra diferença proporcional? Hoje não.
