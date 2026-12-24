# Rotação de credenciais

Executada pelo proprietário. Nunca cole valores em chat, commit, issue ou captura de tela.

## O que trocar

| Credencial | Trocar | Efeito |
|---|---|---|
| Senha do Neon usada pela produção | sim | a API para até receber a nova `DATABASE_URL` |
| Senha de qualquer outro projeto Neon antigo do ArenaGo | sim, ou excluir o projeto se não for usado | nenhum na produção |
| `SECRET_KEY` | criar uma exclusiva | encerra todas as sessões; todos entram de novo |
| Senhas de contas administrativas e de arenas criadas com senha padrão | sim | cada pessoa recebe a nova senha |
| `ENCRYPTION_KEY` | **manter** a atual, se for exclusiva | trocar obriga todas as arenas a reconectar o Mercado Pago |
| Credenciais do Mercado Pago | não foram encontradas no histórico do Git | trocar apenas se houver outra suspeita |

## Passo a passo

A produção fica fora do ar entre os passos 3 e 5. Escolha um horário sem movimento.

1. **Neon:** crie uma branch de backup a partir da principal e confira se ela abre.
2. **Gere a chave**, no seu computador: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
3. **Neon:** em Roles, redefina a senha do usuário da aplicação e copie a URL com pooler.
4. **Vercel**, projeto `projeto_arena`, Settings, Environment Variables, somente **Production**, tipo Sensitive:
   - `DATABASE_URL`: a nova URL;
   - `SECRET_KEY`: a chave gerada;
   - `ENVIRONMENT`: confira se está como `production`;
   - `ENCRYPTION_KEY`: já existe, mantenha. Precisa ser diferente da `SECRET_KEY`.
5. **Vercel:** em Deployments, abra o atual e use Redeploy.
6. **Audite o banco**, no seu computador, em `apps/api`:
   ```bash
   python scripts/auditoria_seguranca.py                      # só leitura
   python scripts/auditoria_seguranca.py --redefinir E-MAIL   # contas marcadas com SENHA PÚBLICA
   python scripts/auditoria_seguranca.py --desativar E-MAIL   # contas de demonstração
   ```
   Faça isso **antes** do deploy do hotfix: ele recusa senhas públicas no login, inclusive a sua, se for uma delas.
7. Confira nas contas desconhecidas a data de criação. Se houver SuperAdmin que você não reconhece, desative e avise antes de seguir.
8. **GitHub, Vercel e Neon:** ative a verificação em duas etapas e revise membros, tokens e aplicativos conectados. Considere tornar o repositório privado.

Reescrever o histórico do Git não substitui a troca: cópias antigas continuam existindo.

## O que o hotfix muda

- A API publicada não inicia sem `DATABASE_URL`, `SECRET_KEY` com 32 caracteres ou mais e `ENCRYPTION_KEY`, exclusivas e diferentes entre si.
- A proteção depende da Vercel, não do texto de `ENVIRONMENT`.
- O papel e a situação da conta são lidos do banco a cada requisição.
- Senhas que já foram públicas são recusadas em produção.
- Limite de tentativas em login, cadastro e recuperação de senha.
- As rotinas que apagavam reservas e pagamentos ficam bloqueadas em produção.
- `/docs` e `/openapi.json` ficam desativados em produção.
- Não há mudança no banco, portanto voltar ao deploy anterior é seguro **se** `DATABASE_URL` e `SECRET_KEY` estiverem cadastradas.
