# ArenaGo — Matriz de Permissões e Autonomia dos Proprietários V5

Este documento formaliza o modelo de controle de acesso baseado em papéis (**RBAC - Role-Based Access Control**) e o isolamento multi-tenant do **ArenaGo**, com foco nas atribuições e limites dos perfis de usuário.

---

## 1. Definição dos Perfis de Usuário

| Papel | Escopo | Descrição |
| :--- | :--- | :--- |
| **SUPERADMIN** | Global / Plataforma | Administrador mestre da plataforma SaaS ArenaGo. Possui controle total de governança, métricas de MRR, homologação de planos, auditoria contábil, suspensão e exclusão de complexos esportivos. |
| **MANAGER** | Organização / Arena | Proprietário ou gestor-geral da arena. Possui autonomia operacional completa sobre sua organização e arena: quadras, horários, preços, funcionários, relatórios e identidade visual. |
| **EMPLOYEE** | Arena (Operacional) | Operador de caixa, recepcionista ou atendente. Pode registrar agendamentos presenciais no balcão, confirmar pagamentos em dinheiro/PIX local e visualizar a grade da timeline. Não pode alterar planos comerciais, excluir a arena ou demitir o proprietário. |
| **PLAYER** | Usuário Atleta | Atleta / cliente final. Pode pesquisar arenas no marketplace, visualizar disponibilidade, realizar reservas online, pagar via PIX ou Cartão de Crédito e gerenciar seu perfil. |

---

## 2. Matriz de Ações e Permissões

| Módulo / Ação | SUPERADMIN | MANAGER | EMPLOYEE | PLAYER |
| :--- | :---: | :---: | :---: | :---: |
| **Autenticação Oficial Google** | ✅ | ✅ | ✅ | ✅ |
| **Visualizar Marketplace Público** | ✅ | ✅ | ✅ | ✅ |
| **Realizar Reserva Online (Atleta)** | ✅ | ✅ | ✅ | ✅ |
| **Aprovar/Rejeitar Solicitações de Cadastro** | ✅ | ❌ | ❌ | ❌ |
| **Acessar Métricas SaaS & MRR da Plataforma** | ✅ | ❌ | ❌ | ❌ |
| **Alterar Plano Comercial da Arena** | ✅ | ❌ | ❌ | ❌ |
| **Transferir Dono Autorizado da Arena** | ✅ | ❌ | ❌ | ❌ |
| **Suspender / Reativar Arenas Globalmente** | ✅ | ❌ | ❌ | ❌ |
| **Arquivar Arena (Soft Delete Seguro)** | ✅ | ❌ | ❌ | ❌ |
| **Exclusão Física (Apenas Arenas de Teste)** | ✅ | ❌ | ❌ | ❌ |
| **Editar Dados da "Minha Arena" (10 Abas)** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Fazer Upload de Logo, Capa e Galeria** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Criar / Editar / Ativar Quadras** | ✅ | ✅ (Própria)* | ❌ | ❌ |
| **Definir Horários e Dias de Funcionamento** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Configurar Tarifas, Descontos e Promoções** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Configurar Políticas de Cancelamento** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Publicar / Despublicar no Marketplace** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Conectar Conta Mercado Pago (OAuth)** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Cadastrar e Demitir Funcionários (Staff)** | ✅ | ✅ (Própria) | ❌ | ❌ |
| **Lançar Agendamento de Balcão (Presencial)** | ✅ | ✅ | ✅ | ❌ |
| **Confirmar Pagamento Presencial (Balcão)** | ✅ | ✅ | ✅ | ❌ |
| **Bloquear Horário de Quadra (Manutenção)** | ✅ | ✅ | ✅ | ❌ |
| **Visualizar Extrato e Relatório Financeiro** | ✅ | ✅ (Própria) | Leitura Limitada | ❌ |

*\*A criação de novas quadras pelo gestor é limitada pelo teto máximo de quadras do plano comercial contratado (`Subscription.max_courts`).*

---

## 3. Regras de Segurança Multi-Tenant

1. **Isolamento Estrito por Organização (`organization_id`):**
   - Um gestor (`MANAGER`) só consegue ler e editar registros vinculados à sua própria `organization_id`.
   - Tentativas de acessar dados de outro estabelecimento via alteração de parâmetro de URL ou payload JSON resultam em erro HTTP 403 Forbidden.
2. **Imutabilidade de Credenciais Externas:**
   - A alteração do e-mail do proprietário deve ser executada exclusivamente pelo SuperAdmin no endpoint `/admin/venues/{id}/owner`, mantendo a integridade da identidade Google OAuth.
3. **Auditoria Contínua:**
   - Todas as ações administrativas sensíveis (suspensão, arquivamento, alteração de contrato) registram o timestamp e o usuário executor no PostgreSQL.
