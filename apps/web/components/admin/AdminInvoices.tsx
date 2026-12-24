"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Badge, Modal, Notice, Skeleton } from "@/components/ui";
import { AdminInvoice, api } from "@/lib/api";
import { invoiceDate, INVOICE_STATUS, invoiceTone } from "@/lib/plans";
import { formatCurrency } from "@/lib/utils";

/** Mensalidades de todas as arenas. Baixa manual exige referência e fica na auditoria. */
export function AdminInvoices({ notify }: { notify: (type: "success" | "error", text: string) => void }) {
  const [data, setData] = useState<{ mode: string; invoices: AdminInvoice[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [closing, setClosing] = useState<{ invoice: AdminInvoice; action: "settle" | "waive" } | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.getAdminInvoices().then((d) => { setData(d); setFailed(false); }).catch(() => setFailed(true)), []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!closing) return;
    setBusy(true);
    setError("");
    try {
      const r = await api.closeInvoice(closing.invoice.id, { action: closing.action, note });
      notify("success", `Fatura ${r.number}: ${INVOICE_STATUS[r.status].toLowerCase()}.`);
      setClosing(null);
      load();
    } catch (err: any) {
      setError(err?.message || "Não foi possível concluir.");
    } finally {
      setBusy(false);
    }
  };
  const open = (invoice: AdminInvoice, action: "settle" | "waive") => { setClosing({ invoice, action }); setNote(""); setError(""); };

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-bold">Faturas das mensalidades</h3>
        {data && <Badge tone={data.mode === "live" ? "success" : "warning"}>{data.mode === "live" ? "Cobrança ativa" : data.mode === "sandbox" ? "Ambiente de teste" : "Cobrança desligada"}</Badge>}
      </div>
      <p className="muted mt-1 text-sm">Só recebe fatura quem aceitou o contrato online. Assinaturas antigas não são cobradas automaticamente.</p>
      {failed ? <div className="mt-4"><Notice tone="danger">Não foi possível carregar as faturas. <button className="underline" onClick={load}>Tentar de novo</button></Notice></div>
        : !data ? <Skeleton className="mt-4 h-24" />
        : data.invoices.length === 0 ? <p className="muted mt-4 text-sm">Nenhuma fatura emitida.</p> : (
          <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {data.invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold">{i.organization_name} <span className="ml-1"><Badge tone={invoiceTone(i)}>{i.overdue ? "Vencida" : INVOICE_STATUS[i.status]}</Badge></span></p>
                  <p className="muted tabular-nums">{i.number}, {i.plan_name}, {formatCurrency(i.amount)}, vencimento {invoiceDate(i.due_date)}{i.note ? `. ${i.note}` : ""}</p>
                </div>
                {i.status === "OPEN" && <div className="flex gap-2"><button className="btn-secondary" onClick={() => open(i, "settle")}>Dar baixa</button><button className="btn-secondary" onClick={() => open(i, "waive")}>Dispensar</button></div>}
              </li>
            ))}
          </ul>
        )}
      <Modal open={Boolean(closing)} onClose={() => setClosing(null)} title={closing?.action === "settle" ? "Baixa de pagamento recebido por fora" : "Dispensar fatura"}>
        {closing && (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm">{closing.invoice.organization_name}, {closing.invoice.number}, {formatCurrency(closing.invoice.amount)}</p>
            <label className="block"><span className="label">{closing.action === "settle" ? "Referência do pagamento" : "Motivo"}</span><input className="field" required minLength={5} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {error && <Notice tone="danger">{error}</Notice>}
            <div className="flex justify-end gap-3"><button type="button" className="btn-secondary" onClick={() => setClosing(null)}>Cancelar</button><button className="btn-primary" disabled={busy}>{busy ? "Salvando" : "Confirmar"}</button></div>
          </form>
        )}
      </Modal>
    </section>
  );
}
