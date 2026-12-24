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

O banco da Hostinger é uma cópia antiga: tudo que entrou no Neon depois precisa vir junto. `virada.sh` faz isso em um comando e, se qualquer etapa falhar, volta a liberar o Neon sozinho.

1. **Ensaio, sem alterar nada**, no Git Bash deste computador:
   ```bash
   IP=IP_DA_VPS; ssh root@$IP 'cat > /opt/arenago/api/virada.sh' < deploy/hostinger/virada.sh && ssh -t root@$IP "CHAVES=IMPRESSAO bash /opt/arenago/api/virada.sh ensaiar 545187e"
   ```
   Pede o endereço do Neon com a role `neondb_owner`, sem mostrar. `CHAVES` é a impressão do conjunto de chaves da Vercel, sem revelar valores.
2. **Virada:** `ssh -t root@$IP "IP_VPS=$IP CHAVES=IMPRESSAO bash /opt/arenago/api/virada.sh executar 545187e --autorizado"`. Congela o Neon (`REVOKE` e banco somente leitura, com espera do que estava gravando), gera dump e SHA256, exige a cópia externa, importa, compara todas as tabelas, migra, sobe a API e testa o backup.
3. **Só depois de `MIGRADO`:** promova na Vercel o deploy da V6 já validado sem domínio.
4. Confira `/api/v1/health/ready` no domínio oficial, login, agenda e conexão Mercado Pago de uma arena.

Durante a janela o site abre, mas reservas e cadastros dão erro. Avisos do Mercado Pago falham e são reenviados por ele; a V6 os recebe no mesmo endereço.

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
- **Antes de promover a V6:** `virada.sh descongelar`. O site continua no Neon, sem perda.
- **Depois de reabrir:** novas reservas existem só na Hostinger. Voltar ao Neon as perderia: corrija na Hostinger ou exporte antes.
- **Migrations:** podem permanecer com a API anterior. O rollback da 005 apaga nomes de clientes de balcão; os da 006 e 007 recusam se houver contrato aceito ou fatura.

## Limites

- Contêiner com 768 MB, 1 CPU, sistema de arquivos somente leitura e usuário sem privilégios.
- Um único processo: limite de tentativas, travas e eventos ficam em memória. Mais processos exigem Redis.
- Preview da Vercel sem `API_ORIGIN` próprio responde 503 em `/api`. Desde 24/12/2026, Preview usa a API da Hostinger para homologação, só com leitura. Retire o escopo Preview de `API_ORIGIN` e `API_PROXY_SECRET` antes da virada.
