"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Receipt } from "lucide-react";
import { Badge, EmptyState, Notice, Skeleton, Stat, type Tone } from "@/components/ui";
import { api, ManagerFinancialOverview } from "@/lib/api";
import { useLatest } from "@/lib/useLatest";
import { cn, downloadCsv, formatCurrency, paymentMethodLabel, wallDate, wallRange } from "@/lib/utils";

const STATUS: Record<string, [string, Tone]> = {
  PAID: ["Pago", "success"], CONFIRMED: ["Pago", "success"], PENDING: ["Aguardando", "warning"], PENDING_PAYMENT: ["Aguardando", "warning"],
  REFUNDED: ["Estornado", "neutral"], EXPIRED: ["Expirado", "neutral"], CANCELLED: ["Cancelado", "neutral"],
  PENDING_RECONCILIATION: ["Em conciliação", "warning"], REFUND_FAILED: ["Estorno recusado", "danger"], ENVIRONMENT_MISMATCH: ["Verificar ambiente", "danger"],
};
const FILTERS = [["", "Todas"], ["PAID", "Pagas"], ["PENDING", "Pendentes"], ["REFUNDED", "Estornadas"]];

export function Financial({ venueId, notify }: { venueId: string; notify: (t: "success" | "error", m: string) => void }) {
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<ManagerFinancialOverview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const begin = useLatest();
  const load = useCallback(() => {
    const current = begin();
    setError("");
    return api.getManagerFinancialOverview(venueId, filter || undefined).then((d) => { if (current()) setData(d); }).catch((e) => { if (current()) setError(e.message); });
  }, [begin, venueId, filter]);
  useEffect(() => {
    load();
  }, [load]);

  const refund = async (id: string, amount: number) => {
    if (!window.confirm(`Estornar ${formatCurrency(amount)} ao cliente? O valor sai da conta Mercado Pago da arena e a ação não pode ser desfeita.`)) return;
    setBusy(id);
    try {
      notify("success", (await api.refundPayment(id)).message);
      await load();
    } catch (e: any) {
      notify("error", e.message);
    } finally {
      setBusy("");
    }
  };
  if (error) return <Notice tone="danger">{error} <button className="underline" onClick={load}>Tentar de novo</button></Notice>;
  if (!data) return <Skeleton className="h-96" />;
  const m = data.metrics;
  const exportCsv = () =>
    downloadCsv("financeiro-arenago.csv", [
      ["Código", "Cliente", "Quadra", "Data", "Horário", "Forma", "Situação", "Bruto", "Taxas", "Líquido", "ID Mercado Pago"],
      ...data.transactions.map((t) => [t.booking_code, t.payer_name, t.court_name, wallDate(t.start_time), wallRange(t.start_time, t.end_time), paymentMethodLabel(t.payment_method), STATUS[t.status]?.[0] || t.status, t.amount, (t.gateway_fee ?? 0) + (t.platform_fee ?? 0), t.net_amount, t.mp_payment_id || ""]),
    ]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Recebido (bruto)" value={formatCurrency(m.gross_revenue)} hint={`${m.count_paid} pagamentos`} />
        <Stat label="Taxas" value={formatCurrency(m.platform_fees)} />
        <Stat label="Líquido" value={formatCurrency(m.net_revenue)} />
        <Stat label="Pendentes" value={m.count_pending} hint={`${m.count_refunded} estornados`} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([v, l]) => <button key={v} aria-pressed={filter === v} className={cn("chip", filter === v && "chip-active")} onClick={() => setFilter(v)}>{l}</button>)}
        <button className="btn-secondary sm:ml-auto" onClick={exportCsv} disabled={!data.transactions.length}><Download className="h-4 w-4" /> Exportar CSV</button>
      </div>
      <div className="card overflow-hidden">
        {!data.transactions.length ? <EmptyState icon={Receipt} title="Nenhuma transação encontrada" /> : (
          <div className="overflow-x-auto">
            <table className="table-base !min-w-[900px]">
              <thead><tr><th>Reserva</th><th>Cliente</th><th>Quadra e horário</th><th>Forma</th><th>Situação</th><th className="text-right">Bruto</th><th className="text-right">Taxas</th><th className="text-right">Líquido</th><th /></tr></thead>
              <tbody>
                {data.transactions.map((t) => {
                  const [label, tone] = STATUS[t.status] || [t.status, "neutral" as Tone];
                  const fees = (t.gateway_fee ?? 0) + (t.platform_fee ?? 0);
                  return (
                    <tr key={t.payment_id}>
                      <td className="font-semibold">{t.booking_code}{t.mp_payment_id && <span className="muted block text-xs font-normal">MP {t.mp_payment_id}</span>}</td>
                      <td>{t.payer_name}</td>
                      <td>{t.court_name}<span className="muted block text-xs tabular-nums">{wallDate(t.start_time)}, {wallRange(t.start_time, t.end_time)}</span></td>
                      <td>{paymentMethodLabel(t.payment_method)}</td>
                      <td><Badge tone={tone}>{label}</Badge>{t.is_sandbox && <span className="muted mt-1 block text-xs">Teste</span>}</td>
                      <td className="text-right tabular-nums">{formatCurrency(t.amount)}</td>
                      <td className="text-right tabular-nums">{formatCurrency(fees)}{t.fee_status === "ESTIMATED" && <span className="muted block text-xs">estimada</span>}</td>
                      <td className="text-right font-medium tabular-nums">{label === "Pago" ? formatCurrency(t.net_amount) : ""}</td>
                      <td className="text-right">{label === "Pago" && t.mp_payment_id && <button className="text-sm font-medium text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-300" disabled={busy === t.booking_id} onClick={() => refund(t.booking_id, t.amount)}>{busy === t.booking_id ? "Estornando" : "Estornar"}</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
