"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Notice, Skeleton } from "@/components/ui";
import { api, PublicPlan } from "@/lib/api";
import { formatCurrency } from "@/lib/utils";

/** Planos lidos do cadastro do SuperAdmin. Nenhum valor é fixado no código. */
export function PublicPlans() {
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.getPublicPlans().then(setPlans).catch(() => setFailed(true));
  }, []);

  if (failed) return <div className="mt-6"><Notice>Não foi possível carregar os planos agora. Fale com nossa equipe pelo WhatsApp.</Notice></div>;
  if (!plans) return <div className="mt-8 grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div>;
  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
      {plans.map((p) => (
        <div key={p.tier} className="flex flex-col rounded-2xl border border-slate-200 p-5 dark:border-slate-800">
          <h3 className="font-semibold">{p.name}</h3>
          <p className="mt-3 whitespace-nowrap text-2xl font-bold tabular-nums">
            {formatCurrency(p.monthly_price)}
            <span className="muted text-sm font-medium">/mês</span>
          </p>
          <ul className="mb-6 mt-4 space-y-1.5 text-sm">
            <li>{p.max_courts >= 999 ? "Quadras ilimitadas" : `Até ${p.max_courts} quadras`}</li>
            <li>{p.commission_percentage > 0 ? `${p.commission_percentage.toLocaleString("pt-BR")}% de comissão por reserva` : "Sem comissão por reserva"}</li>
            {p.trial_days > 0 && <li>{p.trial_days} dias de teste</li>}
            {p.setup_fee > 0 && <li>Implantação: {formatCurrency(p.setup_fee)}</li>}
          </ul>
          <Link href="/cadastrar-arena" className="btn-secondary mt-auto">Solicitar cadastro</Link>
        </div>
      ))}
    </div>
  );
}
