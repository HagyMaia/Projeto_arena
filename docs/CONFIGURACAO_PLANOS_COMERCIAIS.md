# ArenaGo — Configuração de Planos Comerciais e Monetização Dinâmica (V4)

## 1. Visão Geral da Arquitetura Comercial

A atualização V4 consolida um modelo de precificação híbrido e flexível para o ArenaGo, permitindo que a plataforma atenda desde arenas iniciantes com baixo fluxo de caixa até grandes complexos esportivos com múltiplos locais e condições contratuais negociadas.

O sistema suporta:
- **Planos Mensalidade Fixa (0% de comissão):** Cobrança recorrente fixa por quadra/módulo sem qualquer retenção nas transações dos jogadores.
- **Plano Flexível Transacional (Zero Fixo + Comissão):** Isenção de taxa mensal para arenas em fase inicial, monetizando via comissão percentual por reserva realizada.
- **Contratos Personalizados (Custom Overrides):** Capacidade exclusiva do Super Admin de customizar mensalidade, taxa de comissão, limite de quadras, dia de vencimento e carência (trial) individualmente por organização.

---

## 2. Catálogo Oficial de Planos Comerciais (V4)

| Plano | Tier | Modalidade | Mensalidade | Taxa de Comissão | Limite de Quadras | Período de Testes | Destaques e Recursos |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Arena Start** | `START` | `FIXED` | **R$ 99,00** | **0,00%** | Até 2 quadras | 14 dias grátis | Gestão de agenda, financeiro básico, painel web responsivo, suporte via e-mail |
| **Arena Pro** | `PRO` | `FIXED` | **R$ 199,00** | **0,00%** | Até 6 quadras | 14 dias grátis | Relatórios avançados, gestão de mensalistas, múltiplos funcionários, notificações WhatsApp |
| **Arena Premium** | `PREMIUM` | `FIXED` | **R$ 349,00** | **0,00%** | Ilimitadas (99) | 14 dias grátis | Gestão multi-quadras ilimitada, conciliação bancária completa, suporte VIP prioritário 24/7 |
| **Arena Flex** | `FLEX` | `COMMISSION`| **R$ 0,00** | **6,00%** | Até 4 quadras | 30 dias grátis | Sem mensalidade fixa, taxa de 6% retida exclusivamente nas reservas pagas via plataforma |
| **Plano Fundador**| `FUNDADOR` | `FIXED` | **R$ 149,00** | **0,00%** | Até 8 quadras | 30 dias grátis | Condição especial vitalícia para primeiros parceiros, 0% comissão, taxa fixa congelada |

---

## 3. Modelo Matemático do Split de Comissão Dinâmico

O cálculo de repartição financeira ocorre no momento da criação do pedido de agendamento (`BookingService.create_booking`), com garantia de consistência monetária via `Decimal`:

```python
# Resolução da taxa de comissão aplicável
fee_rate = Decimal("0.00")
if subscription.is_custom_contract and subscription.custom_commission_percentage is not None:
    # 1. Prioridade máxima: Contrato personalizado negociado pelo Super Admin
    fee_rate = subscription.custom_commission_percentage
elif plan.commission_percentage:
    # 2. Prioridade padrão: Taxa definida no plano vinculado
    fee_rate = plan.commission_percentage

# Cálculo do Split Financeiro
if fee_rate <= Decimal("0.00"):
    # Planos de mensalidade fixa têm 0% de retenção na plataforma
    platform_fee = Decimal("0.00")
    net_amount = total_amount
else:
    # Planos transacionais ou contratos com taxa retêm a porcentagem correspondente
    platform_fee = (total_amount * (fee_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    net_amount = total_amount - platform_fee
```

### Exemplos Práticos Homologados em Teste:

| Cenário | Plano / Contrato | Valor da Reserva | Taxa Aplicada | Taxa ArenaGo | Líquido para a Arena |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Arena Start / Pro** | `START` (0%) | R$ 120,00 | 0.00% | **R$ 0,00** | **R$ 120,00** |
| **Arena Flex** | `FLEX` (6%) | R$ 150,00 | 6.00% | **R$ 9,00** | **R$ 141,00** |
| **Contrato Customizado** | `PRO` negociado (3%) | R$ 200,00 | 3.00% | **R$ 6,00** | **R$ 194,00** |

---

## 4. Gerenciamento pelo Super Admin

O painel do Super Admin (`/admin`) conta com a aba **"Planos & Assinaturas"**:
1. **Catálogo de Planos:**
   - Visualização de todos os planos ativos com modalidade, valor mensal, taxa de comissão e limites de quadras.
   - Criação de novos planos e edição de limites em tempo real.
   - Ativação e inativação de ofertas comerciais com salvamento no PostgreSQL.
2. **Gestão de Assinaturas e Customização de Contratos:**
   - Lista todas as organizações cadastradas e suas respectivas assinaturas.
   - Modal de Contrato Personalizado: permite ajustar o valor da mensalidade, a taxa de comissão, o limite de quadras e o dia de vencimento individualmente por arena.
   - Histórico e persistência imediata com reflexo nos cálculos de split futuros.
