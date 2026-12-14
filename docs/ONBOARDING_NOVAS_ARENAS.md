# ArenaGo — Guia Operacional de Onboarding de Novas Arenas V5

Este documento detalha o fluxo completo e padronizado de onboarding de novos estabelecimentos esportivos no **ArenaGo**, cobrindo desde a solicitação pública até a publicação oficial no marketplace.

---

## 1. Visão Geral do Fluxo em 5 Etapas

```
[Etapa 1: Proponente]              [Etapa 2: SuperAdmin]               [Etapa 3: Backend Atômico]
Formulário Público (/cadastrar)  ---> Painel /admin (Solicitações)   ---> Provisionamento Transacional
• Dados essenciais apenas            • Análise cadastral                 • Organização + Arena (DRAFT)
• Nome, E-mail, WhatsApp             • Definição de Plano e Trial        • Quadra 01 (Rascunho)
• Modalidades e Quadras              • Aprovação / Rejeição              • Horários padrão (07h-23h)
                                                                         • Vínculo de Membro (MANAGER)
                                                                                    |
                                                                                    v
[Etapa 5: Publicação Marketplace]  <---  [Etapa 4: Primeiro Acesso Gestor] <---------+
Checklist de 9 Itens Concluído           Login Oficial Google ou E-mail
• Status ACTIVE / Published              Acesso ao Painel "Minha Arena"
```

---

## 2. Etapa por Etapa

### Etapa 1 — Solicitação de Cadastro Simplificada
- **Página pública:** `/cadastrar-arena`
- **Objetivo:** Eliminar barreiras de entrada. Anteriormente, formulários solicitavam dados fiscais e configurações operacionais complexas que afastavam os proprietários.
- **Campos Obrigatórios:**
  1. Nome Completo do Responsável
  2. Nome Fantasia / Comercial do Estabelecimento
  3. E-mail de Contato Comercial
  4. Telefone e WhatsApp com DDD
  5. Cidade e Estado (UF)
  6. Endereço aproximado
  7. Modalidades Esportivas Praticadas (seleção múltipla: Futebol Society, Beach Tennis, Futevôlei, Vôlei, Padel, Tênis, Basquete, etc.)
  8. Quantidade Estimada de Quadras
- **Campos Opcionais:** CNPJ, Razão Social e comprovantes.
- **Idempotência:** A submissão gera um registro na tabela `arena_requests` com status `PENDING`, número de protocolo sequencial (`#1001`, `#1002`, etc.) e previne submissões duplicadas simultâneas.

---

### Etapa 2 — Análise e Aprovação pelo SuperAdmin
- **Painel:** `/admin` -> Aba "Solicitações de Cadastro"
- **Poderes do SuperAdmin:**
  - Visualizar ficha cadastral detalhada e contatar proponente via link direto do WhatsApp com mensagem pré-formatada.
  - Editar dados cadastrais se necessário (correção ortográfica de nomes ou endereços).
  - **Definir Condições Comerciais:**
    - Plano comercial contratado (`BRONZE`, `SILVER`, `GOLD`, `PRO`, `ENTERPRISE`).
    - Período de teste gratuito (dias de trial, ex.: 14 ou 30 dias).
    - Valor da mensalidade (permite desconto personalizado sobre a tabela base).
    - Percentual de comissão sobre transações online.
    - Valor base padrão da hora de locação (ex.: R$ 100,00).
    - Senha provisória de acesso (quando aplicável).
  - **Aprovar ou Rejeitar:** Rejeições exigem justificativa fundamentada registrada no histórico de auditoria.

---

### Etapa 3 — Criação Atômica do Ambiente Operacional
Ao confirmar a aprovação, o endpoint `POST /api/v1/arena-requests/{request_id}/approve` executa uma transação única no Neon PostgreSQL contendo:
1. **Criação da Organização (`organizations`):** Registro do tenant proprietário.
2. **Criação da Arena (`venues`):**
   - Estado inicial: `is_active = True`, `is_published = False` (estado DRAFT operacional).
   - Endereço, telefone, slug único e modalidades configuradas.
3. **Criação / Vinculação do Usuário Gestor (`users` e `organization_members`):**
   - Papel: `MANAGER`.
   - Vinculado com autorização prévia e registro de auditoria.
4. **Assinatura Comercial (`subscriptions`):**
   - Plano selecionado com limites de quadras, comissão e data de término de trial.
5. **Horários de Funcionamento Padrão (`operating_hours`):**
   - Segunda a Domingo: 07:00 às 23:00 (duração padrão de 60 minutos por slot).
6. **Quadra Inicial Rascunho (`courts`):**
   - Denominada `"Quadra 01"` em estado DRAFT (`is_active = False`).
   - Requer confirmação e ativação pelo gestor.
7. **Estrutura Financeira Zerada:**
   - Nenhum agendamento, despesa, cliente ou pagamento fictício é criado.
   - Indicadores de faturamento iniciam com valor real `R$ 0,00`.

---

### Etapa 4 — Primeiro Acesso Seguro do Gestor
- **Autenticação:** O gestor acessa diretamente via `/login`.
- **Login Oficial Google:** Ao autenticar-se com sua conta Google (`loginWithGoogle`), o sistema valida o JWT criptografado da Google, reconhece a associação do e-mail aprovado e concede acesso ao painel `/manager`.
- **Sem Senhas Compartilhadas:** Nenhuma credencial estática ou mockada é utilizada. A autorização é validada pelo token JWT Bearer assinado pelo backend.

---

### Etapa 5 — Configuração, Checklist e Publicação
O proprietário encontra em `/manager` o acordeão com o **Checklist de Publicação (9 Itens)**:
1. ✅ Dados gerais e descrição preenchidos.
2. ✅ Endereço completo informado.
3. ✅ Contato e WhatsApp confirmados.
4. ✅ Logo ou foto de capa definida.
5. ✅ Ao menos uma quadra ativada.
6. ✅ Grade de horários confirmada.
7. ✅ Valores e tarifas configuradas.
8. ✅ Regras de cancelamento estabelecidas.
9. ✅ Método de pagamento ativo (Presencial Balcão ou Mercado Pago).

O botão **"Publicar no Marketplace"** permanece bloqueado até que os requisitos mínimos operacionais estejam preenchidos, garantindo que nenhum complexo esportivo incompleto ou sem quadras ativas apareça para reservas de atletas.
