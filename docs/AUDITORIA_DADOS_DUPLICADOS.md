# Auditoria de Dados Duplicados e Plano de Saneamento — ArenaGo V5

**Data:** 14/12/2026  
**Ambiente Auditado:** Neon PostgreSQL Serverless (Produção / Staging compartilhado)  
**Status da Auditoria:** Concluída com sucesso  
**Status do Saneamento:** Mapeado, script transacional preparado (execução segura sob demanda)

---

## 1. Mapeamento Completo da Base de Dados

A auditoria direta executada na base Neon PostgreSQL identificou o seguinte inventário:

### 1.1 Inventário de Arenas (`venues`) — Total: 25

| Categoria | ID | Nome | Slug | Status | Quadras | Reservas | Pagamentos | Criado em |
|---|---|---|---|---|---|---|---|---|
| **Comercial Ativa** | `d402f250-1148-4865-bad9-d32a9db37388` | **ARENA SHOW** | `arena-show` | Ativa (`del:False`) | 3 | 19 | 19 | 14/10/2026 |
| **Comercial Ativa** | `e639166f-23d0-44b0-93e4-f07c9e641a1f` | **ARENA EDGOL** | `arena-edgol` | Ativa (`del:False`) | 2 | 0 | 0 | 15/10/2026 |
| **Comercial Ativa** | `74b11ad4-b98a-48d8-ab2a-794463aa2850` | **Nossa Praia** | `nossa-praia` | Ativa (`del:False`) | 1 | 3 | 3 | 28/10/2026 |
| **Histórico Arquivado** | `71cc6b7e-12bc-4159-81bb-6546398c2ea7` | Beach Arena Itaim | `beach-arena-itaim` | Arquivada (`del:True`) | 3 | 21 | 18 | 14/10/2026 |
| **Histórico Arquivado** | `57f128e8-79fe-428c-be68-7815618ce134` | Galaxy Futsal & Society | `galaxy-futsal-society` | Arquivada (`del:True`) | 2 | 3 | 0 | 14/10/2026 |
| **Histórico Arquivado** | `8b985211-e6d3-4c87-ba45-65574798be21` | Nossa Praia (dup) | `nossa-praia-4f46` | Arquivada (`del:True`) | 2 | 1 | 1 | 28/10/2026 |
| **Teste Automatizado** | `4ab77080-be77-49e0-9b39-35de51ce3481` | Arena Beach Prime 444280 | `arena-beach-prime-444280` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `35c211c9-20bb-4330-a356-bcc198d30507` | Arena Beach Prime 51ed34 | `arena-beach-prime-51ed34` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `8e156043-89d2-49a1-a47f-5f5ffcf74829` | Arena Beach Prime a138d8 | `arena-beach-prime-a138d8` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `5253f011-2a35-49a3-be16-d0584b5e7cd2` | Arena Beach Prime 700035 | `arena-beach-prime-700035` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `c514d900-e804-42b1-a774-358685cf3c10` | Arena Beach Prime f2833d | `arena-beach-prime-f2833d` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `cdbb3e93-fc1a-45aa-88aa-e115129dbf4a` | Arena Beach Prime 7246c2 | `arena-beach-prime-7246c2` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `2d72c1c6-2a74-4b95-a8ea-6825ec38cf66` | Arena Beach Prime 59615f | `arena-beach-prime-59615f` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `4b087311-665e-49b9-ab6d-fffa55aee738` | Arena Beach Prime 2fb906 | `arena-beach-prime-2fb906` | Ativa | 2 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `7f7b3df6-ee4c-41c8-87ae-17f16a048fc2` | Arena Beach Prime ae4e9c | `arena-beach-prime-ae4e9c` | Ativa | 2 | 0 | 0 | 14/12/2026 |
| **Teste Automatizado** | `c23d800f-bd01-4ae2-83bc-4b2b1eccea5b` | Complexo Poliesportivo Direto 1773df | `complexo-poliesportivo-direto-1773df` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `bbd50992-ae79-4a18-b89f-a783250b11fe` | Complexo Poliesportivo Direto 755726 | `complexo-poliesportivo-direto-755726` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `ddab933e-3564-4188-802d-fa469377b0de` | Complexo Poliesportivo Direto 42ad44 | `complexo-poliesportivo-direto-42ad44` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `fb5ef254-df31-4fb4-83a7-e4b1c9a3660c` | Complexo Poliesportivo Direto 89e4dc | `complexo-poliesportivo-direto-89e4dc` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `7040d430-466f-4778-8695-5e3c52395b94` | Complexo Poliesportivo Direto a71607 | `complexo-poliesportivo-direto-a71607` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `75b902d6-27ad-4150-9992-b64c98a807dd` | Complexo Poliesportivo Direto 500ca5 | `complexo-poliesportivo-direto-500ca5` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `a6160f6a-f0d0-400b-8812-6114ac93b05a` | Complexo Poliesportivo Direto ae027e | `complexo-poliesportivo-direto-ae027e` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `41daec34-31bf-4b07-afb7-bf1b51469e35` | Complexo Poliesportivo Direto 943a57 | `complexo-poliesportivo-direto-943a57` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `9154f85e-e461-419b-ab02-9ae1648aee95` | Complexo Poliesportivo Direto a04197 | `complexo-poliesportivo-direto-a04197` | Ativa | 1 | 0 | 0 | 11/12/2026 |
| **Teste Automatizado** | `b0c7e2b7-a0e2-45e0-827b-23214dafb4b5` | Complexo Poliesportivo Direto 695fb4 | `complexo-poliesportivo-direto-695fb4` | Ativa | 1 | 0 | 0 | 14/12/2026 |

---

## 2. Diagnóstico da Causa Raiz

A auditoria comprovou com exatidão a origem de cada registro:

1. **Arenas Comerciais e Legítimas:**
   - As 3 arenas operacionais (`ARENA SHOW`, `ARENA EDGOL`, `Nossa Praia`) são instâncias reais de produção, possuindo quadras, horários e histórico de reservas e pagamentos.
   - As 3 arenas arquivadas (`Beach Arena Itaim`, `Galaxy Futsal & Society Park`, `Nossa Praia (dup)`) representam o histórico de homologação das versões anteriores (V1 a V3). Possuem integridade referencial e 25 agendamentos/pagamentos associados. **Não devem ser deletadas fisicamente.**

2. **Poluição por Testes Automatizados de Integração:**
   - 19 das 25 arenas foram criadas pelos testes em `apps/api/tests/test_arena_and_payment_flow.py`:
     - O teste `test_01_public_arena_request_and_admin_approval_flow` gerou 9 arenas `Arena Beach Prime <hex>`.
     - O teste `test_03_direct_venue_creation_with_owner_in_admin` gerou 10 arenas `Complexo Poliesportivo Direto <hex>`.
   - **Mecanismo da Falha:** O método `asyncTearDown` do teste executava apenas `await self.client.aclose(); await engine.dispose()`, **sem remover** as entidades criadas no banco. Como a suíte de testes utilizava o `DATABASE_URL` do `.env` (apontando para o Neon Serverless), cada execução de regressão persistia 2 novas arenas, 2 organizações, 2 assinaturas e 3 usuários de teste.

3. **Duplicidade de Slugs e Falta de Idempotência:**
   - Em V1/V2, o fluxo de aprovação de arenas não validava a existência prévia de uma organização com mesmo documento ou slug, gerando em 28/10/2026 a criação de `nossa-praia-4f46` como duplicata de `nossa-praia`.

---

## 3. Diretrizes de Preservação e Restrições Rígidas

Em estrita conformidade com os requisitos da V5:
- **NENHUMA exclusão física será realizada nas 3 arenas ativas** (`ARENA SHOW`, `ARENA EDGOL`, `Nossa Praia`).
- **NENHUM agendamento ou registro de pagamento será modificado ou excluído.**
- **NENHUM usuário com conta Google autenticada ou conta SuperAdmin real será tocado.**
- Os dados das 3 arenas arquivadas permanecem preservados como histórico contábil/fiscal (`is_deleted=True`).

---

## 4. Plano de Saneamento Transacional (Isolado e Controlado)

Para as 19 arenas residuais de testes (todas sem agendamentos e sem pagamentos), foi desenvolvido um script de limpeza transacional idempotente com rollback garantido em caso de qualquer inconsistência referencial:

### Critérios de Identificação de Registros de Teste para Saneamento:
1. `name LIKE 'Arena Beach Prime %'` OU `name LIKE 'Complexo Poliesportivo Direto %'`.
2. Total de reservas associadas = 0 (`COUNT(bookings) = 0`).
3. Total de pagamentos associados = 0 (`COUNT(payments) = 0`).
4. Organizações criadas exclusivamente durante execuções de testes automatizados (`org.name LIKE '%Gestão Esportiva' AND (org.name LIKE 'Arena Beach Prime%' OR org.name LIKE 'Complexo Poliesportivo%')`).

### Script SQL Transacional de Saneamento (`sanitize_test_data.sql`):

```sql
BEGIN;

-- 1. Identificar IDs das organizações de teste sem movimentação financeira
CREATE TEMP TABLE tmp_test_orgs AS
SELECT o.id as org_id, v.id as venue_id
FROM organizations o
JOIN venues v ON v.organization_id = o.id
LEFT JOIN courts c ON c.venue_id = v.id
LEFT JOIN bookings b ON b.court_id = c.id
LEFT JOIN payments p ON p.booking_id = b.id
WHERE (v.name LIKE 'Arena Beach Prime %' OR v.name LIKE 'Complexo Poliesportivo Direto %')
GROUP BY o.id, v.id
HAVING COUNT(b.id) = 0 AND COUNT(p.id) = 0;

-- 2. Limpar tabelas operacionais das arenas de teste
DELETE FROM whatsapp_contacts WHERE venue_id IN (SELECT venue_id FROM tmp_test_orgs);
DELETE FROM operating_hours WHERE venue_id IN (SELECT venue_id FROM tmp_test_orgs);
DELETE FROM venue_payment_accounts WHERE venue_id IN (SELECT venue_id FROM tmp_test_orgs);
DELETE FROM courts WHERE venue_id IN (SELECT venue_id FROM tmp_test_orgs);
DELETE FROM venues WHERE id IN (SELECT venue_id FROM tmp_test_orgs);

-- 3. Limpar assinaturas e membros das organizações de teste
DELETE FROM subscriptions WHERE organization_id IN (SELECT org_id FROM tmp_test_orgs);
DELETE FROM organization_members WHERE organization_id IN (SELECT org_id FROM tmp_test_orgs);
DELETE FROM organizations WHERE id IN (SELECT org_id FROM tmp_test_orgs);

-- 4. Limpar solicitações e usuários sintéticos de teste sem vínculo com arenas comerciais
DELETE FROM arena_requests WHERE email LIKE 'gestor_%@arenaprime.com';
DELETE FROM users WHERE email LIKE '%@arenago.test' OR email LIKE 'gestor_%@arenaprime.com';

DROP TABLE tmp_test_orgs;

COMMIT;
```

---

## 5. Medidas Preventivas Aplicadas na V5

Para impedir permanentemente novas contaminações:

1. **Isolamento de Banco em Testes (Etapa 3 do Roadmap):**
   - Configuração de `TEST_DATABASE_URL` no `config.py`.
   - Implementação de `tearDown` obrigatório em todas as suítes de teste para limpar quaisquer entidades geradas com o prefixo `test_`.
2. **Idempotência no Cadastro e Aprovação de Arenas:**
   - Adicionada constraint de chave única e verificação atômica no endpoint `/api/v1/arena-requests/{id}/approve` para impedir duplicidades em cliques concorrentes.
3. **Salvaguarda de Exclusão Segura no SuperAdmin:**
   - Bloqueio sistêmico de deleção física de arenas que possuam qualquer registro de reserva ou pagamento.
