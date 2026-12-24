# Planos comerciais

Fonte única: tabela `plans`, gravada pela migration 006 e editada pelo SuperAdmin. Regras em `apps/api/app/services/plan_service.py`.

## Catálogo

| Plano | Mensalidade | Comissão ArenaGo | Quadras ativas por arena | Teste | Fidelidade |
|---|---|---|---|---|---|
| Flex | R$ 0,00 | 6% | ilimitadas | não | não |
| Start | R$ 99,90 | 0% | 2 | 14 dias | não |
| Pro | R$ 199,90 | 0% | 5 | 14 dias | não |
| Premium | R$ 299,90 | 0% | ilimitadas | 14 dias | não |
| Fundador | R$ 159,90 | 0% | 5 | 30 dias | 12 meses, com aceite |

Starter, Business e Enterprise ficam inativos: não aceitam novas contratações, mas quem já assina continua neles.
A tarifa do Mercado Pago é cobrada por ele e não faz parte da comissão. Fora quadras, comissão e fidelidade, todos os planos têm os mesmos recursos: o sistema não bloqueia nenhuma função por plano, portanto não anuncie diferença além dessas.

## Regras

- **Contrato congelado:** a assinatura guarda mensalidade, comissão e limite contratados (`contracted_*`). Editar o catálogo só afeta novas contratações. Condição especial tem prioridade sobre o contratado.
- **Limite:** conferido no servidor ao criar, reativar e cadastrar pelo SuperAdmin. Quadras inativas não contam.
- **Troca de plano:** feita pelo SuperAdmin. Reduzir só é aceito se cada arena já couber no novo limite; nenhuma quadra ou reserva é alterada. As condições anteriores ficam em `subscription_contracts`.
- **Fundador:** o SuperAdmin envia a proposta e o plano só muda quando o gestor aceita no painel. Ficam registrados usuário, data, versão, texto, início e fim. Arena nova começa no Pro até o aceite. O SuperAdmin não aceita pela arena.
- **Fim da fidelidade:** ocorre sozinho na data final, sem renovação e sem mudar o preço. O painel do SuperAdmin sinaliza que é preciso definir as condições.
- **Multa:** só estimativa, 10% das mensalidades ainda não iniciadas, limitada a R$ 159,90 e zerada por falha da plataforma. Não existe código de cobrança. O texto `fundador-v1` diz que não há multa: para cobrar, crie outra versão e peça novo aceite.

## Migration 006

Aplicar depois da 005 e antes do deploy: `health/ready` responde 503 sem ela. Pode ser repetida. O rollback devolve o catálogo anterior e recusa se já houver contrato registrado na versão nova; nesse caso, volte só a API.

O `arenago.sh` ainda não aplica a 006. Inclua esse passo antes de implantar esta branch na Hostinger.

## Decisões pendentes

1. Condições do Fundador após 12 meses.
2. Validação jurídica dos termos e da multa: contar ou não a mensalidade em curso, e se o teste conta na fidelidade (hoje conta, a partir do aceite).
3. Subir do Fundador para o Premium antes do prazo gera multa?
4. Limite de quadras vale por arena; um cliente com duas arenas tem o limite em cada uma. Manter?
5. Comissão do Flex em reservas de balcão (hoje é registrada também).
6. Cobrança das mensalidades: ainda não existe no sistema.
7. Prazo ou quantidade de vagas da oferta de lançamento.
