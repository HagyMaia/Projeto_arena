"use client";

import { FormEvent, useEffect, useState } from "react";
import { Modal, Notice } from "@/components/ui";
import { AdminPlan, AdminSubscription, api, ContractHistory } from "@/lib/api";
import { CONTRACT_STATUS, contractDate, invoiceDate, planOption } from "@/lib/plans";
import { formatCurrency } from "@/lib/utils";

export type EndReason = "CUSTOMER_REQUEST" | "PLATFORM_FAULT";

export function EndReasonField({ value, onChange }: { value: string; onChange: (v: EndReason) => void }) {
  return (
    <label className="block">
      <span className="label">Motivo do encerramento da fidelidade</span>
      <select className="field" required value={value} onChange={(e) => onChange(e.target.value as EndReason)}>
        <option value="" disabled>Selecione</option>
        <option value="CUSTOMER_REQUEST">Pedido da arena</option>
        <option value="PLATFORM_FAULT">Falha da plataforma (isenta de multa)</option>
      </select>
    </label>
  );
}

/** Troca de plano. Limite de quadras, disponibilidade do plano e fidelidade são conferidos no servidor. */
export function ChangePlanModal({ venue, plans, subscription, onClose, onDone }: { venue: { id: string; name: string } | null; plans: AdminPlan[]; subscription?: AdminSubscription; onClose: () => void; onDone: (message: string) => void }) {
  const [tier, setTier] = useState("");
  const [price, setPrice] = useState("");
  const [commission, setCommission] = useState("");
  const [trial, setTrial] = useState("");
  const [reason, setReason] = useState<EndReason | "">("");
  const [history, setHistory] = useState<ContractHistory | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const venueId = venue?.id, subId = subscription?.id, current = subscription?.plan_tier || "";

  useEffect(() => {
    if (!venueId) return;
    setTier(current); setPrice(""); setCommission(""); setTrial(""); setReason(""); setError(""); setHistory(null); setHistoryError(false);
    if (subId) api.getSubscriptionContracts(subId).then(setHistory).catch(() => setHistoryError(true));
  }, [venueId, subId, current]);

  const options = plans.filter((p) => p.is_active || p.tier === current);
  const plan = options.find((p) => p.tier === tier);
  const committed = Boolean(subscription?.contract?.committed);
  const upgrade = Boolean(plan && subscription?.contract && (price ? Number(price) : plan.monthly_price) > subscription.contract.monthly_price && plan.max_courts >= subscription.contract.max_courts);
  const needsReason = committed && !upgrade && !plan?.commitment_months && (tier !== current || Boolean(price || commission));
  const estimate = needsReason && reason ? history?.termination?.[reason] : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!venue) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.updateVenueCommercialPlan(venue.id, {
        plan_tier: tier,
        custom_monthly_price: price === "" ? undefined : Number(price),
        custom_commission_percentage: commission === "" ? undefined : Number(commission),
        trial_days: trial === "" ? undefined : Number(trial),
        end_reason: needsReason ? reason || undefined : undefined,
      });
      onDone(r.message);
    } catch (err: any) {
      setError(err?.message || "Não foi possível alterar o plano.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(venue)} onClose={onClose} title={`Plano de ${venue?.name || ""}`} wide>
      <form onSubmit={submit} className="space-y-4">
        <p className="muted text-sm">
          {subscription ? `Hoje: ${subscription.plan_name}, ${formatCurrency(subscription.effective_monthly_price ?? subscription.mrr_amount)}/mês.` : "Esta arena ainda não tem assinatura."}
          {subscription?.offer && ` Há uma proposta do plano ${subscription.offer.plan_name} aguardando aceite.`}
        </p>
        <label className="block">
          <span className="label">Plano</span>
          <select className="field" required value={tier} onChange={(e) => setTier(e.target.value)}>
            <option value="" disabled>Selecione</option>
            {options.map((p) => <option key={p.id} value={p.tier}>{p.tier === current ? `${p.name} (atual, condições contratadas)` : planOption(p)}</option>)}
          </select>
        </label>
        <Notice>Mudança de plano ou de valor vira proposta. Só passa a valer quando o gestor aceitar o contrato no painel dele.{plan?.commitment_months && tier !== current ? ` Este plano tem fidelidade de ${plan.commitment_months} meses${plan.sale_starts_on && plan.sale_ends_on ? ` e só é vendido de ${invoiceDate(plan.sale_starts_on)} a ${invoiceDate(plan.sale_ends_on)}` : ""}.` : ""}</Notice>
        {plan?.commitment_months && tier !== current ? null : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="label">Mensalidade especial (opcional)</span><input className="field" type="number" min="0" step="0.01" placeholder="Valor do plano" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
            <label className="block"><span className="label">Comissão especial, % (opcional)</span><input className="field" type="number" min="0" max="100" step="0.01" placeholder="Comissão do plano" value={commission} onChange={(e) => setCommission(e.target.value)} /></label>
          </div>
        )}
        <label className="block"><span className="label">Dias de teste a partir de agora (opcional)</span><input className="field" type="number" min="0" max="365" placeholder="Sem novo período de teste" value={trial} onChange={(e) => setTrial(e.target.value)} /></label>
        {needsReason && <EndReasonField value={reason} onChange={setReason} />}
        {estimate && <Notice tone="warning">{estimate.exempt ? "Encerramento isento de multa." : `Multa estimada: ${formatCurrency(estimate.estimated_amount)}, sobre ${estimate.remaining_months} mensalidades restantes.`} Nenhum valor é cobrado: a cobrança depende de aprovação jurídica.</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="btn-primary" disabled={busy || !tier}>{busy ? "Salvando" : tier !== current || price || commission ? "Enviar proposta" : "Salvar plano"}</button>
        </div>
      </form>
      {historyError && <div className="mt-6"><Notice tone="danger">Não foi possível carregar o histórico de contratos.</Notice></div>}
      {history && history.contracts.length > 0 && (
        <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
          <h3 className="text-sm font-bold">Histórico de contratos</h3>
          <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto text-sm">
            {history.contracts.map((c) => (
              <li key={c.id}>
                <strong>{c.plan_name}</strong>, {formatCurrency(c.monthly_price)}/mês: {CONTRACT_STATUS[c.status].toLowerCase()} desde {contractDate(c.ended_at || c.accepted_at || c.created_at)}
                {c.accepted_at && `, aceite em ${contractDate(c.accepted_at)} (${c.terms_version}), fidelidade até ${contractDate(c.commitment_end)}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
