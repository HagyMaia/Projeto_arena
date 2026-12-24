"""
Auditoria de segurança do banco. Uso pelo proprietário, na própria máquina.

    python scripts/auditoria_seguranca.py                       somente leitura
    python scripts/auditoria_seguranca.py --planos              somente leitura: planos e assinaturas
    python scripts/auditoria_seguranca.py --redefinir E-MAIL    define nova senha
    python scripts/auditoria_seguranca.py --desativar E-MAIL    bloqueia a conta, sem apagar nada

Pede a URL do banco e, se quiser testar os tokens, a ENCRYPTION_KEY, sem exibir o que foi digitado.
Nenhum segredo é impresso nem gravado. O modo padrão abre transação READ ONLY.
"""
import argparse
import asyncio
import base64
import getpass
import hashlib
import os
import re
import sys

import asyncpg
import bcrypt
from cryptography.fernet import Fernet

PUBLICAS = ["admin123", "arena123", "player123", "ArenaGo@2026", "SenhaForte@2026"]
CHAVE_PUBLICA = "arenago_super_jwt_secret_key_change_in_production"


def mascarar(email: str) -> str:
    nome, _, dominio = (email or "").partition("@")
    return f"{nome[:3]}***@{dominio}"


def confere(senha: str, resumo: str) -> bool:
    try:
        return bcrypt.checkpw(senha.encode(), resumo.encode())
    except ValueError:
        return False


def abre(token: str, chave: str) -> bool:
    try:
        Fernet(base64.urlsafe_b64encode(hashlib.sha256(chave.encode()).digest())).decrypt(token.encode())
        return True
    except Exception:
        return False


async def auditar(db: asyncpg.Connection, chave: str) -> int:
    alertas = 0
    async with db.transaction(readonly=True):
        contas = await db.fetch("SELECT email, role, is_active, created_at, hashed_password FROM users WHERE role <> 'PLAYER' OR email LIKE '%@arenago.com.br' ORDER BY role, created_at")
        print(f"\nContas com privilégio ou do domínio da plataforma: {len(contas)}")
        for c in contas:
            publica = c["is_active"] and any(confere(s, c["hashed_password"]) for s in PUBLICAS)
            alertas += publica
            print(f"  {c['role']:<10} {mascarar(c['email']):<34} {'ativa' if c['is_active'] else 'inativa':<8} criada {c['created_at']:%d/%m/%Y}{'   << SENHA PÚBLICA' if publica else ''}")
        soltos = await db.fetchval("SELECT count(*) FROM users u WHERE role IN ('MANAGER','EMPLOYEE') AND NOT EXISTS (SELECT 1 FROM organization_members m WHERE m.user_id = u.id)")
        print(f"\nGestores ou funcionários sem arena vinculada: {soltos}")
        tokens = await db.fetch("SELECT encrypted_access_token t FROM venue_payment_accounts WHERE encrypted_access_token IS NOT NULL AND encrypted_access_token <> ''")
        antigas = sum(abre(r["t"], CHAVE_PUBLICA) for r in tokens)
        alertas += antigas
        print(f"\nContas Mercado Pago com token salvo: {len(tokens)}")
        print(f"  legíveis com a chave pública antiga: {antigas}{'   << RECONECTAR' if antigas else ''}")
        if chave:
            ok = sum(abre(r["t"], chave) for r in tokens)
            print(f"  legíveis com a ENCRYPTION_KEY informada: {ok}")
        print("\nReservas confirmadas sem pagamento aprovado, por mês (possível uso indevido):")
        for r in await db.fetch("""SELECT to_char(date_trunc('month', b.created_at), 'MM/YYYY') mes, b.booking_type, count(*) n FROM bookings b
                 WHERE b.status = 'CONFIRMED' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.status = 'PAID')
                 GROUP BY 1, 2 ORDER BY 1, 2"""):
            print(f"  {r['mes']}  {r['booking_type']:<20} {r['n']}")
    print(f"\nAlertas: {alertas}")
    return alertas


async def planos(db: asyncpg.Connection) -> None:
    async with db.transaction(readonly=True):
        print("\nPlano | situação | mensalidade | comissão | quadras | assinaturas (contrato especial) | mensalidade contratada")
        for r in await db.fetch("""SELECT p.tier, p.is_active, p.monthly_price, p.commission_percentage, p.max_courts, p.features,
                   count(s.id) n, count(s.id) FILTER (WHERE s.is_custom_contract) esp,
                   coalesce(sum(s.mrr_amount) FILTER (WHERE s.status = 'ACTIVE'), 0) mrr,
                   (SELECT string_agg(x.status || ' ' || x.q, ', ' ORDER BY x.status) FROM
                      (SELECT status, count(*) q FROM subscriptions WHERE plan_id = p.id GROUP BY status) x) situacoes
                 FROM plans p LEFT JOIN subscriptions s ON s.plan_id = p.id GROUP BY p.id ORDER BY p.monthly_price"""):
            print(f"{r['tier']} | {'ativo' if r['is_active'] else 'inativo'} | R$ {r['monthly_price']} | {r['commission_percentage']}% | {r['max_courts']} | {r['situacoes'] or 0} ({r['esp']}) | R$ {r['mrr']}")
            print(f"    recursos: {r['features'] or 'não cadastrados'}")
        print("\nArenas por plano:")
        for r in await db.fetch("""SELECT p.tier, s.status, v.name, v.is_published, (SELECT count(*) FROM courts c WHERE c.venue_id = v.id) quadras
                 FROM venues v LEFT JOIN subscriptions s ON s.organization_id = v.organization_id LEFT JOIN plans p ON p.id = s.plan_id
                 WHERE v.is_deleted IS NOT TRUE ORDER BY p.monthly_price, v.name"""):
            print(f"  {r['tier'] or 'SEM ASSINATURA'} | {r['status'] or '-'} | {r['name']} | {r['quadras']} quadras | {'publicada' if r['is_published'] else 'não publicada'}")


async def main() -> None:
    p = argparse.ArgumentParser()
    acao = p.add_mutually_exclusive_group()
    acao.add_argument("--redefinir", metavar="EMAIL")
    acao.add_argument("--desativar", metavar="EMAIL")
    acao.add_argument("--planos", action="store_true")
    a = p.parse_args()
    url = os.getenv("AUDITORIA_DATABASE_URL") or getpass.getpass("URL do banco: ")
    url = re.sub(r"^postgres(ql)?(\+asyncpg)?://", "postgresql://", url.strip().strip("'\"")).split("?")[0]
    db = await asyncpg.connect(url, ssl="require" if "neon.tech" in url else None, statement_cache_size=0)
    try:
        if a.planos:
            return await planos(db)
        if not (a.redefinir or a.desativar):
            chave = os.getenv("AUDITORIA_ENCRYPTION_KEY")  # definida vazia, pula a pergunta
            if chave is None:
                chave = getpass.getpass("ENCRYPTION_KEY (Enter para pular): ")
            sys.exit(1 if await auditar(db, chave) else 0)
        email = (a.redefinir or a.desativar).strip().lower()
        conta = await db.fetchrow("SELECT id, role FROM users WHERE lower(email) = $1", email)
        if not conta:
            sys.exit("Conta não encontrada.")
        if input(f"Alterar a conta {conta['role']} {mascarar(email)}? Digite SIM: ") != "SIM":
            sys.exit("Nada foi alterado.")
        if a.desativar:
            await db.execute("UPDATE users SET is_active = false WHERE id = $1", conta["id"])
        else:
            nova = getpass.getpass("Nova senha (12 caracteres ou mais): ")
            if len(nova) < 12 or len(nova.encode()) > 72 or nova in PUBLICAS or nova != getpass.getpass("Repita: "):
                sys.exit("Senha curta, longa demais, pública ou diferente. Nada foi alterado.")
            await db.execute("UPDATE users SET hashed_password = $2 WHERE id = $1", conta["id"], bcrypt.hashpw(nova.encode(), bcrypt.gensalt()).decode())
        print("Conta atualizada.")
    finally:
        await db.close()


if __name__ == "__main__":
    asyncio.run(main())
