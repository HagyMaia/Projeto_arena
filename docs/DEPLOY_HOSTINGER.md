# Backend na Hostinger

Navegador → `projetoarena.vercel.app` (Vercel, Next.js) → `https://api.SEU-DOMINIO` (Nginx do servidor) → `127.0.0.1:8010` (`arenago-api`) → `arenago-db`.

O navegador, o Google e o Mercado Pago continuam usando `projetoarena.vercel.app/api/...`. Callback OAuth e webhook não mudam. O banco segue sem porta publicada.

## 1. Preparar o servidor

No Git Bash deste computador, na raiz do projeto. Troque `IP_DA_VPS`:

```bash
B=release/v6; V=$(git rev-parse --short $B); D=/opt/arenago/api/releases/$V; git -c core.autocrlf=false archive $B apps/api migrations deploy/hostinger | ssh root@IP_DA_VPS "mkdir -p $D && tar -x -C $D && bash $D/deploy/hostinger/arenago.sh implantar $V"
```

O comando pode ser repetido. Ele confere o servidor, constrói a imagem, homologa as migrations 005, 006 e 007 e a API em um PostgreSQL descartável (copia só o esquema, com registros sintéticos), faz backup, agenda o backup diário e cria a role `arenago_app`.

Na primeira vez termina em `PREPARADO`, sem iniciar a API, porque faltam:

1. **Variáveis.** Preencha `/opt/arenago/api/api.env` com os valores atuais da Vercel. `ENCRYPTION_KEY` deve ser **a mesma**. `SECRET_KEY`, senha do banco e `API_PROXY_SECRET` já vêm gerados.
2. **Migrations 005, 006 e 007 em produção.** Só com autorização, na VPS: `bash /opt/arenago/api/releases/VERSAO/deploy/hostinger/arenago.sh migrar --autorizado` (o comando único mostra o caminho completo). Faz backup antes e aplica só o que falta, nesta ordem. A API anterior continua funcionando com o esquema novo.

Depois repita o comando único.

## 2. HTTPS

1. Aponte `api.SEU-DOMINIO` para o IP da VPS (registro A).
2. Veja quem atende as portas 80 e 443: `arenago.sh status`.
   - **Nginx no servidor:** copie `nginx-arenago-api.conf` para um arquivo **novo** em `sites-available`, troque o domínio, crie o link em `sites-enabled`, rode `nginx -t && systemctl reload nginx` e depois `certbot --nginx -d api.SEU-DOMINIO`.
   - **Proxy em contêiner (Traefik, Caddy, Nginx Proxy Manager):** ele não alcança `127.0.0.1` do servidor. Não altere nada antes de ajustar o Compose para esse caso.
3. Confira: `curl https://api.SEU-DOMINIO/api/v1/health/ready` deve responder `{"status":"ready"}`.

## 3. Virada

O banco da Hostinger é uma cópia antiga. Tudo que entrou no Neon depois dela precisa vir junto, senão reservas e pagamentos se perdem. Escolha um horário sem movimento.

1. No Neon, bloqueie gravações: `ALTER DATABASE neondb SET default_transaction_read_only = on;` e reinicie o compute. O site passa a recusar reservas. Avisos do Mercado Pago recusados nesse intervalo são reenviados por ele a cada 15 minutos; reservas pagas nesse meio-tempo são confirmadas quando o aviso chega à API nova. Reservas não pagas expiram em 10 minutos: espere esse prazo entre o bloqueio e o dump.
2. Na VPS, gere o dump final. A URL direta do Neon (sem `-pooler`) é digitada sem aparecer na tela:
   ```bash
   read -rsp 'URL do Neon: ' U; docker run --rm -e U="$U" postgres:18 sh -c 'pg_dump -Fc --no-owner --no-acl "$U"' > /root/neon-final.dump; unset U
   sha256sum /root/neon-final.dump | tee /root/neon-final.dump.sha256
   ```
   Gere também a conferência da origem, com o Neon já bloqueado, e leve uma cópia do dump para fora da VPS:
   ```bash
   read -rsp 'URL do Neon: ' U; docker run --rm -i -e U="$U" postgres:18 sh -c 'psql "$U" -v ON_ERROR_STOP=1 -qAt' < /opt/arenago/api/releases/VERSAO/deploy/hostinger/conferencia.sql > /root/conf-neon.txt; unset U
   ```
3. `arenago.sh importar /root/neon-final.dump --autorizado`. Restaura em banco novo, confere com uma segunda restauração isolada e troca os nomes. O banco anterior é preservado. Depois, **antes das migrations**: `arenago.sh conferir | diff /root/conf-neon.txt - && echo IGUAL`. Se não der `IGUAL`, pare e use a reversão.
4. `arenago.sh migrar --autorizado` e o comando único da etapa 1.
5. Na Vercel, somente em **Production**: `API_ORIGIN=https://api.SEU-DOMINIO` e `API_PROXY_SECRET` igual ao de `api.env`. Depois, publique a V6.
6. Confira `/api/v1/health/ready` no domínio oficial, login, agenda e conexão Mercado Pago de uma arena.

Todos precisarão entrar de novo, porque a `SECRET_KEY` é nova.

## Operação

`arenago.sh` fica em `/opt/arenago/api/releases/VERSAO/deploy/hostinger/`.

| Comando | Efeito |
|---|---|
| `status` | contêineres, consumo, último backup e portas 80 e 443 |
| `migrar --autorizado` | aplica as migrations que faltam, com backup |
| `conferir` | contagem e soma de verificação por tabela |
| `voltar` | volta à versão anterior da API, sem mexer no banco |
| `backup` | cópia com SHA256 em `/opt/arenago/backups/api`; a diária fica 14 dias |
| `testar-backup` | restaura a última cópia em banco descartável e sem rede |
| `docker logs --tail 100 arenago-api` | registros, limitados a 50 MB |

Copie os backups para fora da VPS: hoje ficam no mesmo disco do banco.

## Reversão

- **API com defeito:** a implantação volta sozinha à versão anterior. Manual: `voltar`.
- **Virada com defeito, antes de reabrir o site:** volte o deploy na Vercel e, no Neon, `ALTER DATABASE neondb RESET default_transaction_read_only;`.
- **Depois de reabrir:** novas reservas existem só na Hostinger. Voltar ao Neon as perderia: corrija na Hostinger ou exporte antes.
- **Migrations:** podem permanecer com a API anterior. O rollback da 005 apaga nomes de clientes de balcão; os da 006 e 007 recusam se houver contrato aceito ou fatura.

## Limites

- Contêiner com 768 MB, 1 CPU, sistema de arquivos somente leitura e usuário sem privilégios.
- Um único processo: limite de tentativas, travas e eventos ficam em memória. Mais processos exigem Redis.
- Preview da Vercel sem `API_ORIGIN` próprio responde 503 em `/api`. Desde 24/12/2026, Preview usa a API da Hostinger para homologação, só com leitura. Retire o escopo Preview de `API_ORIGIN` e `API_PROXY_SECRET` antes da virada.
