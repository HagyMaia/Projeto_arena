"use client";

import { useState } from "react";
import { FileText, MessageCircle } from "lucide-react";
import { InvoicesPanel } from "@/components/manager/InvoicesPanel";
import { Badge, Notice, Stat } from "@/components/ui";
import { api, ManagerSubscription } from "@/lib/api";
import { commissionLabel, commitmentLabel, contractDate, courtsLabel, lower, SUBSCRIPTION_STATUS } from "@/lib/plans";
import { formatCurrency, getOfficialSupportWhatsAppUrl } from "@/lib/utils";

/** Plano contratado e proposta aguardando aceite. O aceite é registrado no servidor com data, usuário e versão. */
export function PlanPanel({ subscription: s, venueId, onChanged }: { subscription: ManagerSubscription | null; venueId?: string | null; onChanged: (message?: string) => void }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!s) return <Notice tone="danger">Não foi possível carregar o plano. Atualize a página para tentar de novo.</Notice>;

  const { offer, contract } = s;
  const answer = async (accept: boolean) => {
    if (!offer) return;
    setBusy(true);
    setError("");
    try {
      await api.answerPlanOffer(offer.id, { accept, terms_version: offer.terms_version || "" }, venueId || undefined);
      setAgree(false);
      onChanged(accept ? `Plano ${offer.plan_name} contratado. Seu aceite foi registrado.` : "Proposta recusada. Seu plano atual continua igual.");
    } catch (e: any) {
      setError(e?.message || "Não foi possível registrar sua resposta.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-6">
      {error && <Notice tone="danger">{error}</Notice>}
      {offer && (
        <div className="card border-emerald-600 p-5 dark:border-emerald-500 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold">{offer.plan_tier === s.tier ? "Contrato" : "Proposta"} do plano {offer.plan_name}</h2>
            <Badge tone="warning">Aguardando seu aceite</Badge>
          </div>
          <p className="muted mt-1 text-sm">
            {formatCurrency(offer.monthly_price)}/mês, {lower(courtsLabel(offer.max_courts))}, {lower(commissionLabel(offer.commission_percentage))}, {lower(commitmentLabel(offer.commitment_months))}. Até o aceite, seu plano atual não muda.
          </p>
          <div className="mt-4 whitespace-pre-line rounded-xl border border-slate-200 p-4 text-sm leading-relaxed dark:border-slate-800">{offer.terms_text}</div>
          <label className="mt-4 flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>Li e aceito as condições acima{offer.commitment_months > 0 && `, incluindo a fidelidade de ${offer.commitment_months} meses`}.</span>
          </label>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button className="btn-primary" disabled={!agree || busy} onClick={() => answer(true)}>{busy ? "Registrando" : `Contratar plano ${offer.plan_name}`}</button>
            <button className="btn-secondary" disabled={busy} onClick={() => answer(false)}>Recusar proposta</button>
          </div>
        </div>
      )}
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold">{s.tier ? `Plano ${s.name.replace(/^Plano /, "")}` : s.name}</h2>
          {s.status && <Badge tone={s.status === "ACTIVE" ? "success" : s.status === "TRIAL" ? "neutral" : "warning"}>{SUBSCRIPTION_STATUS[s.status] || s.status}</Badge>}
          {s.is_custom_contract && <Badge>Condição especial</Badge>}
        </div>
        <div className="mt-5 grid gap-5 sm:grid-cols-3">
          <Stat label="Mensalidade contratada" value={formatCurrency(s.monthly_price)} hint={s.trial_end_date && new Date(s.trial_end_date) > new Date() ? `Teste até ${contractDate(s.trial_end_date)}` : undefined} />
          <Stat label="Quadras ativas" value={s.unlimited_courts ? s.active_courts : `${s.active_courts} de ${s.max_courts}`} hint={s.unlimited_courts ? "Sem limite de quadras" : s.can_add_court ? undefined : "Limite do plano atingido"} />
          <Stat label="Comissão ArenaGo" value={`${s.commission_percentage.toLocaleString("pt-BR")}%`} hint="Tarifas do Mercado Pago à parte" />
        </div>
        {contract?.accepted_at && (
          <div className="mt-5 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
            <p>{!contract.commitment_months ? "Sem fidelidade." : !contract.commitment_end ? `A fidelidade de ${contract.commitment_months} meses começa no primeiro mês pago.` : contract.committed ? `Fidelidade de ${contractDate(contract.commitment_start)} a ${contractDate(contract.commitment_end)}. Não há renovação automática.` : `Fidelidade encerrada em ${contractDate(contract.commitment_end)}. As próximas condições serão informadas antes de qualquer mudança.`}</p>
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold">Condições aceitas em {contractDate(contract.accepted_at)}</summary>
              <p className="mt-2 whitespace-pre-line leading-relaxed">{contract.terms_text}</p>
            </details>
            <button className="btn-secondary mt-3" onClick={() => api.downloadContractReceipt(contract.id, venueId || undefined).catch((e) => setError(e.message))}><FileText className="h-4 w-4" /> Baixar comprovante do aceite</button>
          </div>
        )}
        <a className="btn-secondary mt-5" href={getOfficialSupportWhatsAppUrl("Olá, quero conversar sobre o plano da minha arena.")} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" /> Falar sobre mudança de plano</a>
      </div>
      <InvoicesPanel venueId={venueId} commissionRate={s.commission_percentage} onPaid={onChanged} />
    </section>
  );
}
