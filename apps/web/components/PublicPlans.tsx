"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Notice, Skeleton } from "@/components/ui";
import { api, PublicPlan } from "@/lib/api";
import { commissionLabel, commitmentLabel, courtsLabel, invoiceDate } from "@/lib/plans";
import { cn, formatCurrency } from "@/lib/utils";

/** Planos lidos do cadastro do SuperAdmin. Nenhum valor é fixado no código. */
export function PublicPlans() {
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.getPublicPlans().then(setPlans).catch(() => setFailed(true));
  }, []);

  if (failed) return <div className="mt-6"><Notice>Não foi possível carregar os planos agora. Fale com nossa equipe pelo WhatsApp.</Notice></div>;
  if (!plans) return <div className="mt-8 grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div>;
  const pro = plans.find((p) => p.tier === "PRO");
  return (
    <>
      <p className="muted mt-2 max-w-2xl">Agenda, reservas online, clientes, financeiro e equipe estão em todos os planos. O que muda é o número de quadras e a forma de cobrança.</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
        {plans.map((p) => {
          const saving = p.commitment_months && pro && pro.max_courts === p.max_courts ? (pro.monthly_price - p.monthly_price) * p.commitment_months : 0;
          return (
            <div key={p.tier} className={cn("flex flex-col rounded-2xl border p-5", p.commitment_months ? "border-emerald-600 dark:border-emerald-500" : "border-slate-200 dark:border-slate-800")}>
              <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{p.name}</h3>
                {p.commitment_months > 0 && <Badge tone="success">Lançamento</Badge>}
              </div>
              <p className="mt-3 whitespace-nowrap text-2xl font-bold tabular-nums">
                {formatCurrency(p.monthly_price)}
                <span className="muted text-sm font-medium">/mês</span>
              </p>
              <ul className="mb-6 mt-4 space-y-1.5 text-sm">
                <li>{courtsLabel(p.max_courts)}</li>
                <li>{commissionLabel(p.commission_percentage)}</li>
                <li>{commitmentLabel(p.commitment_months)}</li>
                {saving > 0 && <li>Mesmos recursos do {pro!.name}, com economia de {formatCurrency(saving)} em {p.commitment_months} meses</li>}
                {p.sale_ends_on && <li>Contratação até {invoiceDate(p.sale_ends_on)}</li>}
                {p.trial_days > 0 && <li>{p.trial_days} dias de teste</li>}
                {p.setup_fee > 0 && <li>Implantação: {formatCurrency(p.setup_fee)}</li>}
              </ul>
              <Link href={`/cadastrar-arena?plano=${encodeURIComponent(p.tier)}`} className="btn-secondary mt-auto" aria-label={`Solicitar cadastro no plano ${p.name}`}>Solicitar cadastro</Link>
            </div>
          );
        })}
      </div>
      <p className="muted mt-4 text-sm">As tarifas do Mercado Pago são cobradas por ele em cada pagamento online e não fazem parte da comissão ArenaGo.</p>
    </>
  );
}
