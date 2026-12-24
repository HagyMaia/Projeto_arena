# Auditoria diferencial V6

Base: `main` em 24/12/2026. Branch: `feat/arenago-v6`.
P0 impede operação, segurança ou dinheiro correto. P1 prejudica uso comercial. P2 é qualidade.

## Causas raiz corrigidas

| Prioridade | Problema em `main` | Causa | Correção |
|---|---|---|---|
| P0 | Telefone de Minha Arena voltava ao valor antigo | "Salvar" em Dados Gerais não enviava telefone, WhatsApp nem fuso | O formulário envia os três campos. Coberto por teste de API e E2E (recarregar, novo login, página pública e isolamento) |
| P0 | Senhas de banco no código | URL do Neon em base64 em `config.py` | Removida. A API não inicia em produção sem as variáveis obrigatórias |
| P0 | Atleta podia criar reserva já confirmada | Tipo e situação vinham do cliente | Servidor define ambos |
| P0 | Estorno recusado registrado como concluído | Situação gravada antes da resposta do gateway | Só grava após confirmação do Mercado Pago |
| P0 | Botão "Limpar Reservas Teste" apagava **todas** as reservas e pagamentos | Rotina sem distinguir teste de real | Retirado da tela e bloqueado (403) fora de desenvolvimento e teste |
| P0 | Admin exibia "atualizado com sucesso" quando o salvamento falhava | Atualização local dentro do `catch` | Mostra o erro real |
| P0 | Pedido de cadastro de arena sem CNPJ gerava erro 500, e a tela de sucesso esperava outro formato | Coluna obrigatória no banco com campo opcional na API; tipo divergente no frontend | API aceita sem documento; contrato alinhado; teste de regressão |
| P1 | Troca rápida de data podia mostrar a grade do dia anterior | Resposta atrasada sobrescrevia a atual | Respostas antigas descartadas em agenda, reservas, financeiro e indicadores |
| P1 | "OAuth Conectado" para toda arena | Texto fixo | Estado real de `payment_connected` |
| P1 | Plano "Professional ativo" para arena sem assinatura | Valor padrão na API | Exibe "Sem plano" |
| P1 | Cliente do balcão aparecia com o nome do gestor no financeiro | Nome lido do usuário que registrou | Usa o cliente informado na reserva |
| P1 | Horários passados, fora do funcionamento e após meia-noite | Regras só na tela e relógio do servidor | Validação no servidor, no fuso da arena |
| P1 | Estouro lateral em indicadores e financeiro | Tabelas sem contenção | Sem estouro de 320 px a 1440 px nas telas verificadas |
| P0 | API aceitava chave de sessão pública quando a variável faltava | Valor padrão no código | Produção exige chaves exclusivas; senhas que já foram públicas são recusadas |
| P1 | Trocar a senha não encerrava outras sessões | Token sem vínculo com a senha | Sessões anteriores são encerradas |
| P1 | Reserva de balcão enviava e-mail de confirmação ao operador | Destinatário era quem registrou | Sem envio no balcão |
| P1 | Apagar a foto principal deixava a quadra sem foto principal | Consulta antes de gravar a exclusão | A próxima foto assume |
| P1 | Gestor de uma arena que fosse funcionário em outra podia trocar as imagens dela | Vínculo verificado sem o papel | Funcionário não altera imagens |

## Incluído na V6

Página institucional em `/sobre`, perfil e troca de senha do atleta, fechamento de datas para feriados e aviso de cancelamento ou reembolso por e-mail (depende de SMTP).

## Simulações e valores fictícios removidos

Avaliações, mapa e galeria de aplicativo inexistentes; crescimento e indicadores fixos; imagens prontas de arena; senhas, endereços e telefones de preenchimento; seletor de perfil de demonstração; formulário de cartão sem tokenização oficial.

## Matriz de perfis

| Área | Atleta | Funcionário | Gestor | SuperAdmin |
|---|---|---|---|---|
| Marketplace e checkout | sim | sim | sim | sim |
| Próprias reservas | sim | sim | sim | sim |
| Agenda, balcão, recorrentes, clientes | não | da própria arena | da própria arena | todas |
| Financeiro, indicadores, preços, equipe, integrações | não | não | da própria arena | todas |
| Arenas, planos, auditoria | não | não | não | sim |

## Achados que dependem do proprietário

1. **Senhas do Neon seguem no histórico do Git, em repositório público.** Remover do código não basta: é preciso trocá-las. Os textos `APP_USR-` e `TEST-` do histórico são exemplos de teste, sem o formato de credenciais reais.
2. Conferir contas de demonstração e senhas padrão em produção com `apps/api/scripts/auditoria_seguranca.py`.

Procedimento: [ROTACAO_DE_CREDENCIAIS.md](seguranca/ROTACAO_DE_CREDENCIAIS.md).

## Limites desta auditoria

Nenhum acesso ao Neon de produção. Nenhuma cobrança, estorno ou conexão OAuth real. Leitores de tela não foram testados.
