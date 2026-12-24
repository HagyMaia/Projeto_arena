# Rotação de credenciais

Executada pelo proprietário. Nunca cole valores em chat, commit, issue ou captura de tela.

## O que trocar

| Credencial | Trocar | Efeito |
|---|---|---|
| Senha do Neon usada pela produção | sim | nenhum, se for feita só depois de publicar com a role nova |
| Senha de qualquer outro projeto Neon antigo do ArenaGo | sim, ou excluir o projeto se não for usado | nenhum na produção |
| `SECRET_KEY` | criar uma exclusiva | encerra todas as sessões; todos entram de novo |
| Senhas de contas administrativas e de arenas criadas com senha padrão | sim | cada pessoa recebe a nova senha |
| `ENCRYPTION_KEY` | **manter** a atual, se for exclusiva | trocar obriga todas as arenas a reconectar o Mercado Pago |
| Credenciais do Mercado Pago | não foram encontradas no histórico do Git | trocar apenas se houver outra suspeita |

## Passo a passo

O site não sai do ar: a API passa a usar uma role nova, e a senha exposta só é revogada no fim. Todos precisarão entrar de novo. Escolha um horário calmo, porque um Pix em andamento exige novo login.

Rode os comandos no Git Bash, na raiz do repositório, com a branch `hotfix/seguranca-credenciais` ativa.

1. **Neon:** crie uma branch de backup a partir da principal.
2. **Neon, SQL Editor:** rode `docs/seguranca/role_neon.sql` com uma senha nova (`openssl rand -hex 32`). A role `arenago_app` lê e grava dados, mas não altera a estrutura.
3. **Audite**, em `apps/api`, com a URL da role nova:
   ```bash
   python scripts/auditoria_seguranca.py                      # só leitura
   python scripts/auditoria_seguranca.py --planos             # só leitura
   python scripts/auditoria_seguranca.py --redefinir E-MAIL   # contas com SENHA PÚBLICA, inclusive a sua
   python scripts/auditoria_seguranca.py --desativar E-MAIL   # contas de demonstração
   ```
   O hotfix recusa senhas públicas: redefina antes do passo 6. SuperAdmin que você não reconhece deve ser desativado.
4. **Vercel**, Environment Variables, somente **Production**, tipo Sensitive. Isso não muda o site atual:
   - `DATABASE_URL`: a URL com pooler do Neon, trocando usuário e senha pelos da `arenago_app`;
   - `SECRET_KEY`: `openssl rand -hex 32`;
   - não altere `ENCRYPTION_KEY`, `MERCADOPAGO_*`, `API_ORIGIN` nem `API_PROXY_SECRET`.
5. **Prepare:** `bash scripts/hotfix_producao.sh preparar`. Cria dois deploys sem domínio, HOTFIX e VOLTA (código atual com as variáveis novas), e valida o primeiro. Abra a URL do HOTFIX e entre com a sua conta. Anote as duas URLs. Se algo falhar, pare: o site não mudou.
6. **Publique:** `vercel promote URL_DO_HOTFIX --scope hagy-maia-s-projects`.
7. **Valide:** `bash scripts/hotfix_producao.sh validar https://projetoarena.vercel.app`. Confira também login, agenda e a conta do Mercado Pago conectada.
8. **Neon, Roles:** redefina a senha de `neondb_owner` e repita o passo 7. Só aqui a senha exposta deixa de valer. Guarde a nova para o dump da virada.
9. **Git:** leve o hotfix para a `main` sem merge da V6: `git push origin hotfix/seguranca-credenciais:main`. A Vercel publica o mesmo código. Sem isso, o próximo push na `main` desfaz o hotfix.
10. Ative a verificação em duas etapas em GitHub, Vercel e Neon e revise membros e tokens.

## Rollback

- **Antes do passo 6:** nada a desfazer.
- **Depois:** `vercel promote URL_DA_VOLTA --scope hagy-maia-s-projects`. As credenciais novas continuam valendo.
- **Não use o deploy antigo da lista depois do passo 8.** Cada deploy guarda as variáveis de quando foi criado: o antigo usa a senha revogada e a chave pública.
- Não há mudança na estrutura do banco.

## API_ORIGIN em Production

A versão atual e o hotfix não leem `API_ORIGIN`, portanto ela não tem efeito agora. Só a V6 a usa: publicar a V6 em Production viraria o tráfego para a Hostinger.

Reescrever o histórico do Git não substitui a troca: cópias antigas continuam existindo.

## O que o hotfix muda

- A API publicada não inicia sem `DATABASE_URL`, `SECRET_KEY` com 32 caracteres ou mais e `ENCRYPTION_KEY`, exclusivas e diferentes entre si.
- A proteção depende da Vercel, não do texto de `ENVIRONMENT`.
- O papel e a situação da conta são lidos do banco a cada requisição.
- Senhas que já foram públicas são recusadas em produção.
- Limite de tentativas em login, cadastro e recuperação de senha.
- As rotinas que apagavam reservas e pagamentos ficam bloqueadas em produção.
- `/docs` e `/openapi.json` ficam desativados em produção.
