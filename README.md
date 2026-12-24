# ArenaGo

Reserva de quadras para atletas e gestão completa para arenas.

| Área | Rota | Para quem |
|---|---|---|
| Marketplace e reserva | `/`, `/schedule`, `/checkout` | Público |
| Página institucional e planos | `/sobre` | Público |
| Minhas reservas | `/player` | Atleta |
| Painel da arena | `/manager` | Gestor e funcionário |
| Administração | `/admin` | SuperAdmin |

## Tecnologia

Next.js 15 e Tailwind em `apps/web`. FastAPI e SQLAlchemy em `apps/api`. PostgreSQL 16 com restrição de exclusão que impede reservas sobrepostas. Redis é opcional, para travas e limite de tentativas globais. Pagamentos por Pix na conta Mercado Pago de cada arena.

## Executar localmente

```bash
# API em http://127.0.0.1:8001, com dados de demonstração
cd apps/api
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt     # Linux e macOS: .venv/bin/pip
ENVIRONMENT=development .venv/Scripts/python -m uvicorn app.main:app --port 8001

# Frontend em http://localhost:3000
cd apps/web
npm install
npm run dev
```

As contas de demonstração são criadas apenas em desenvolvimento, por `apps/api/app/services/seed_service.py`. Nunca as use em produção.

## Testes

```bash
cd apps/api && ./run_tests.sh            # SQLite
cd apps/api && ./run_tests.sh postgres   # PostgreSQL local
cd apps/web && npx tsc --noEmit && npx next lint && npx next build
```

## Produção

Siga [docs/CHECKLIST_GO_LIVE_V6.md](docs/CHECKLIST_GO_LIVE_V6.md). A API não inicia em produção sem as variáveis obrigatórias, e as migrations devem ser aplicadas antes do deploy.

## Documentação

- [Backend na Hostinger](docs/DEPLOY_HOSTINGER.md)
- [Rotação de credenciais](docs/seguranca/ROTACAO_DE_CREDENCIAIS.md)
- [Auditoria V6](docs/AUDITORIA_V6.md)
- [Design System V6](docs/DESIGN_SYSTEM_V6.md)
- [Matriz de homologação V6](docs/MATRIZ_HOMOLOGACAO_V6.md)
- [Arquitetura](docs/ARQUITETURA.md) e [planos comerciais](docs/CONFIGURACAO_PLANOS_COMERCIAIS.md)

Os demais arquivos em `docs/` são registros de versões anteriores.
