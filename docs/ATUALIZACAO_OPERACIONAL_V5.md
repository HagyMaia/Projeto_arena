# ArenaGo — Atualização Operacional, Onboarding de Arenas e Autonomia dos Proprietários V5

**Data da Atualização:** 14 de Dezembro de 2026  
**Versão:** V5.0.0-PROD  
**Repositório:** [https://github.com/HagyMaia/Projeto_arena](https://github.com/HagyMaia/Projeto_arena)  
**Produção:** [https://projetoarena.vercel.app](https://projetoarena.vercel.app)  
**Banco de Dados:** Neon PostgreSQL Serverless  

---

## 1. Sumário Executivo

A versão **V5** do **ArenaGo** foca na excelência da experiência dos proprietários de arenas esportivas, na simplificação e padronização do onboarding de novos complexos esportivos, na autonomia operacional dos gestores e no fortalecimento das ferramentas de governança e auditoria do SuperAdmin.

Todas as diretrizes e restrições obrigatórias foram rigorosamente cumpridas:
- **Google OAuth preservado:** Login oficial Google via JWT criptográfico (Google API Client) mantido 100% funcional.
- **Métricas SaaS & MRR preservadas:** Cálculo de MRR, assinaturas ativas, churn e faturamento por plano comercial preservados.
- **Visual Identity & Temas:** Paleta oficial Navy (`#0B1220`), Emerald (`#10B981`) e suporte nativo a temas Claro e Escuro mantidos.
- **Zero Mocks:** Todos os dados operam exclusivamente sobre o banco de dados remoto Neon PostgreSQL Serverless, sem dados fictícios em produção.
- **Preservação Contábil:** Agendamentos, pagamentos e registros fiscais protegidos contra exclusões destrutivas.

---

## 2. Principais Pilares da Versão V5

### 2.1. Padronização do Onboarding em 5 Etapas
O cadastro público de complexos esportivos foi desmembrado em um fluxo seguro, desacoplado e idempotente:
1. **Solicitação Pública Simplificada (`/cadastrar-arena`):** O proponente informa apenas os dados essenciais (Nome, E-mail, WhatsApp, Nome da Arena, Cidade/UF, Modalidades e Estimativa de Quadras). O envio de CNPJ/documentos é opcional.
2. **Aprovação do SuperAdmin (`/admin`):** O administrador master avalia a solicitação, define o plano contratual (`BRONZE`, `SILVER`, `GOLD`, `PRO`, `ENTERPRISE`), período de gratuidade (trial) e comissões.
3. **Criação Atômica e Idempotente:** O backend provisiona atomicamente a Organização, Arena, Vínculo de Membro (`MANAGER`), Assinatura Comercial, Horários de Funcionamento Padrão (07:00–23:00) e uma quadra inicial rascunho ("Quadra 01").
4. **Primeiro Acesso Seguro:** O gestor acessa com sua identidade Google verificada ou e-mail previamente registrado.
5. **Configuração & Publicação:** O gestor preenche os dados operacionais através do checklist de 9 etapas antes de disponibilizar o complexo para reservas públicas no marketplace.

### 2.2. Autonomia do Proprietário: Painel "Minha Arena"
No painel do gestor (`/manager`), foi implementada a seção centralizada **Minha Arena (Configurações da Arena)**, estruturada em 10 abas temáticas reutilizando componentes existentes sem duplicação de rotas:
1. **Dados Gerais:** Nome comercial, descrição, comodidades estruturais e políticas públicas.
2. **Identidade Visual & Imagens:** Logo, foto de capa e galeria com upload persistente.
3. **Quadras:** Criação, edição, ativação/desativação, modalidades, piso, cobertura e capacidade.
4. **Horários de Funcionamento:** Grade completa por dia da semana (segunda a domingo), horário de abertura/fechamento e alternância de dias fechados.
5. **Preços e Promoções:** Preço base da hora, percentual de desconto e selos promocionais em tempo real.
6. **Regras de Agendamento:** Políticas de cancelamento, antecedência mínima/máxima de agendamento.
7. **Contato e Localização:** Endereço completo, bairro, CEP, telefone fixo e WhatsApp oficial.
8. **Pagamentos e Integrações:** Integração direta com Mercado Pago (PIX e Cartão de Crédito) com suporte a recebimento presencial no balcão.
9. **Funcionários e Permissões:** Gestão de operadores e funcionários da equipe com controle de acesso RBAC.
10. **Plano Contratado:** Visão transparente do plano comercial ativo, limite de quadras, status da assinatura e renovação.

### 2.3. Upload Real de Mídia no Neon PostgreSQL (`media_assets`)
Para atender ao requisito mandatório de persistência real sem depender do filesystem efêmero `/tmp` da Vercel e sem exigir credenciais de nuvens terceiras adicionais:
- Criada a tabela `media_assets` no PostgreSQL com armazenamento binário `BYTEA` otimizado.
- Processamento e compressão server-side com `Pillow 10.2.0+`, convertendo arquivos JPG, PNG e WebP para o formato WebP otimizado (85% de qualidade, redimensionamento proporcional).
- Endpoint público de entrega com headers HTTP de cache longo (`Cache-Control: public, max-age=31536000, immutable`) e `Content-Type: image/webp`.
- Validações de segurança: limite de 5MB por arquivo, validação MIME type e isolamento estrito por `organization_id`.

### 2.4. Sincronização com o Marketplace & Checklist de Publicação
- Atualizações salvas pelo gestor refletem imediatamente no PostgreSQL e na rota pública `/arenas/[slug]` (`/centro-esportivo/[slug]`).
- Botão "Visualizar minha arena" permite conferir a página do marketplace antes da publicação.
- **Checklist de Publicação com 9 itens operacionais:**
  1. Dados gerais configurados.
  2. Endereço completo definido.
  3. Contato e WhatsApp cadastrados.
  4. Logo ou imagem de capa definida.
  5. Pelo menos uma quadra ativa cadastrada.
  6. Horários de funcionamento confirmados.
  7. Preço horário base configurado.
  8. Política de cancelamento preenchida.
  9. Método de pagamento configurado (Mercado Pago ou Presencial Balcão).
- Validação no backend impede a publicação no marketplace se os requisitos mínimos estiverem incompletos.

### 2.5. Poderes Administrativos do SuperAdmin & Salvaguardas Contábeis
No painel SuperAdmin (`/admin`):
- **Auditoria de Impacto Contábil:** Endpoint `GET /admin/venues/{venue_id}/audit-impact` avalia previamente a contagem de quadras, reservas, pagamentos e membros vinculados.
- **Bloqueio de Exclusão Destrutiva:** Se houver qualquer histórico financeiro (reservas ou transações), a exclusão física é estritamente bloqueada pelo backend com código HTTP 400.
- **Arquivamento Seguro (Soft Delete):** Arenas descontinuadas com histórico contábil são arquivadas (`is_deleted=True, is_active=False, is_published=False`), preservando auditoria e conformidade fiscal.
- **Exclusão Física em Cascata Controlada:** Permitida única e exclusivamente para complexos esportivos de teste/rascunho sem histórico de reservas/pagamentos.
- **Alteração de Proprietário:** Endpoint `PUT /admin/venues/{venue_id}/owner` transfere a governança da arena para outro usuário verificado.
- **Alteração de Plano Comercial:** Endpoint `PUT /admin/venues/{venue_id}/commercial-plan` ajusta planos, valores de MRR e comissões.

---

## 3. Arquitetura de Endpoints V5

| Método | Rota | Papel | Descrição |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/arena-requests` | Público | Envio de solicitação simplificada |
| `GET` | `/api/v1/arena-requests` | SUPERADMIN | Listagem de solicitações com filtros |
| `POST` | `/api/v1/arena-requests/{id}/approve` | SUPERADMIN | Aprovação e criação atômica da arena |
| `POST` | `/api/v1/arena-requests/{id}/reject` | SUPERADMIN | Rejeição fundamentada de solicitação |
| `GET` | `/api/v1/manager/venues/current` | MANAGER | Dados da arena do gestor autenticado |
| `PUT` | `/api/v1/manager/venues/current` | MANAGER | Atualização de dados da arena |
| `GET` | `/api/v1/manager/venues/current/operating-hours` | MANAGER | Horários da arena |
| `PUT` | `/api/v1/manager/venues/current/operating-hours` | MANAGER | Atualização de horários de funcionamento |
| `GET` | `/api/v1/manager/venues/current/courts` | MANAGER | Listagem de quadras da arena |
| `POST` | `/api/v1/manager/venues/current/courts` | MANAGER | Criação de nova quadra respeitando plano |
| `PUT` | `/api/v1/manager/venues/current/courts/{id}` | MANAGER | Edição de quadra |
| `DELETE` | `/api/v1/manager/venues/current/courts/{id}` | MANAGER | Exclusão/desativação de quadra |
| `GET` | `/api/v1/manager/venues/current/subscription` | MANAGER | Detalhes do plano comercial e limites |
| `GET` | `/api/v1/manager/venues/current/checklist` | MANAGER | Status do checklist de publicação (9 itens) |
| `POST` | `/api/v1/manager/venues/current/publish` | MANAGER | Alternar publicação no marketplace |
| `POST` | `/api/v1/media/upload` | MANAGER/ADMIN | Upload de imagem convertida para WebP |
| `GET` | `/api/v1/media/{asset_id}` | Público | Entrega de imagem persistida com cache longo |
| `GET` | `/api/v1/admin/venues/{id}/audit-impact` | SUPERADMIN | Auditoria contábil de impacto antes de exclusão |
| `POST` | `/api/v1/admin/venues/{id}/suspend` | SUPERADMIN | Suspensão imediata de arena |
| `POST` | `/api/v1/admin/venues/{id}/reactivate` | SUPERADMIN | Reativação de arena |
| `POST` | `/api/v1/admin/venues/{id}/archive` | SUPERADMIN | Arquivamento com histórico preservado |
| `DELETE` | `/api/v1/admin/venues/{id}?permanent=bool` | SUPERADMIN | Exclusão com salvaguarda contábil |
| `PUT` | `/api/v1/admin/venues/{id}/owner` | SUPERADMIN | Transferência de proprietário |
| `PUT` | `/api/v1/admin/venues/{id}/commercial-plan` | SUPERADMIN | Ajuste de plano e condições contratuais |
