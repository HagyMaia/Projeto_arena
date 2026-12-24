"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Download, RefreshCw } from "lucide-react";
import { Badge, Modal, Notice, Skeleton } from "@/components/ui";
import { api, ManagerInvoices, SubscriptionInvoice } from "@/lib/api";
import { invoiceDate, INVOICE_STATUS, invoiceTone } from "@/lib/plans";
import { formatCurrency } from "@/lib/utils";

/** Mensalidade ArenaGo, separada dos recebimentos da arena. A quitação só vem da confirmação do servidor. */
export function InvoicesPanel({ venueId, commissionRate, onPaid }: { venueId?: string | null; commissionRate: number; onPaid: () => void }) {
  const venue = venueId || undefined;
  const [data, setData] = useState<ManagerInvoices | null>(null);
  const [failed, setFailed] = useState(false);
  const [paying, setPaying] = useState<SubscriptionInvoice | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => api.getManagerInvoices(venue).then((d) => { setData(d); setFailed(false); }).catch(() => setFailed(true)), [venue]);
  useEffect(() => { load(); }, [load]);

  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setMessage(null);
    try {
      await fn();
    } catch (e: any) {
      setMessage({ tone: "danger", text: e?.message || "Não foi possível concluir. Tente novamente." });
    } finally {
      setBusy("");
    }
  };
  const settled = useCallback((invoice: SubscriptionInvoice) => {
    if (invoice.status !== "PAID") return false;
    setPaying(null);
    setMessage({ tone: "success", text: `Pagamento da fatura ${invoice.number} confirmado.` });
    load();
    onPaid();
    return true;
  }, [load, onPaid]);

  const payingId = paying?.id;
  useEffect(() => {
    if (!payingId) return;
    const t = setInterval(() => { api.refreshInvoice(payingId, venue).then(settled).catch(() => undefined); }, 12000);
    return () => clearInterval(t);
  }, [payingId, venue, settled]);

  if (failed) return <Notice tone="danger">Não foi possível carregar as faturas. <button className="underline" onClick={load}>Tentar de novo</button></Notice>;
  if (!data) return <Skeleton className="h-40" />;
  const { recurring, commission } = data;

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Faturas da mensalidade</h2>
        <button className="btn-secondary" disabled={Boolean(busy)} onClick={() => act("export", () => api.exportArenaData(venue))}><Download className="h-4 w-4" /> {busy === "export" ? "Preparando" : "Exportar dados da arena"}</button>
      </div>
      {message && !paying && <div className="mt-4"><Notice tone={message.tone} onClose={() => setMessage(null)}>{message.text}</Notice></div>}
      {data.suspended && <div className="mt-4"><Notice tone="danger">Novas reservas e novos cadastros estão suspensos. Eles voltam assim que o pagamento da fatura vencida for confirmado.</Notice></div>}

      {data.invoices.length === 0 ? <p className="muted mt-4 text-sm">Nenhuma fatura emitida.</p> : (
        <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
          {data.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-semibold tabular-nums">{formatCurrency(i.amount)} <span className="ml-1 align-middle"><Badge tone={invoiceTone(i)}>{i.overdue ? "Vencida" : INVOICE_STATUS[i.status]}</Badge></span></p>
                <p className="muted text-sm">{i.number}, plano {i.plan_name}, vencimento {invoiceDate(i.due_date)}</p>
              </div>
              {i.status === "OPEN" && data.active && recurring.status !== "AUTHORIZED" && (
                <button className="btn-primary" disabled={Boolean(busy)} onClick={() => act(i.id, async () => { const r = await api.payInvoice(i.id, venue); if (!settled(r)) setPaying(r); })}>{busy === i.id ? "Gerando Pix" : "Pagar com Pix"}</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {(recurring.available || recurring.status) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
          <p>{recurring.status === "AUTHORIZED" ? "Cobrança automática ativa no Mercado Pago." : recurring.status === "PENDING" ? "Cobrança automática aguardando sua autorização no Mercado Pago." : "Pague a mensalidade automaticamente pelo Mercado Pago."}</p>
          <div className="flex flex-wrap gap-2">
            {recurring.available && recurring.status !== "AUTHORIZED" && <button className="btn-secondary" disabled={Boolean(busy)} onClick={() => act("rec", async () => { window.location.href = (await api.startRecurring(venue)).url; })}>Ativar cobrança automática</button>}
            {recurring.status && <button className="btn-secondary" disabled={Boolean(busy)} onClick={() => act("stop", async () => { await api.stopRecurring(venue); await load(); })}>Cancelar cobrança automática</button>}
          </div>
        </div>
      )}
      {commissionRate > 0 && (
        <p className="muted mt-4 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
          Comissão registrada neste mês: {formatCurrency(commission.online)} em pagamentos online e {formatCurrency(commission.counter)} no balcão. Esses valores ainda não são cobrados.
        </p>
      )}

      <Modal open={Boolean(paying)} onClose={() => setPaying(null)} title={`Pagar ${paying?.number || ""}`}>
        {paying && (
          <div className="space-y-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{formatCurrency(paying.amount)}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {paying.pix_qr_code && <img src={paying.pix_qr_code} alt="QR Code do Pix" className="mx-auto h-52 w-52 rounded-xl bg-white p-2" />}
            <button className="btn-secondary w-full" onClick={() => act("copy", async () => { await navigator.clipboard.writeText(paying.pix_code || ""); setMessage({ tone: "success", text: "Código Pix copiado." }); })}><Copy className="h-4 w-4" /> Copiar código Pix</button>
            <button className="btn-primary w-full" disabled={Boolean(busy)} onClick={() => act("check", async () => { if (!settled(await api.refreshInvoice(paying.id, venue))) setMessage({ tone: "danger", text: "O pagamento ainda não foi confirmado pelo Mercado Pago." }); })}><RefreshCw className="h-4 w-4" /> Já paguei, conferir</button>
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
          </div>
        )}
      </Modal>
    </div>
  );
}
