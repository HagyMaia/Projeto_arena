"use client";

import { FormEvent, useEffect, useState } from "react";
import { Badge, Modal, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { bookingState, formatCurrency, paymentMethodLabel, translateStatus, wallDate, wallRange } from "@/lib/utils";

export interface SlotTarget {
  venueId: string;
  courtId: string;
  courtName: string;
  start: string;
  end: string;
  rate?: number;
}

/** Ações sobre um horário livre: reserva de balcão, série semanal ou bloqueio. */
export function NewBookingDialog({ target, onClose, onDone }: { target: SlotTarget | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [mode, setMode] = useState<"single" | "weekly" | "block">("single");
  const [form, setForm] = useState({ name: "", phone: "", paid: false, method: "CASH_AT_VENUE", weeks: 4, reason: "", notes: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setMode("single");
    setError("");
    setForm({ name: "", phone: "", paid: false, method: "CASH_AT_VENUE", weeks: 4, reason: "", notes: "" });
  }, [target]);
  if (!target) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const base = { court_id: target.courtId, start_time: target.start, end_time: target.end };
    const customer = { customer_name: form.name.trim(), customer_phone: form.phone.trim() || undefined, notes: form.notes.trim() || undefined };
    try {
      if (mode === "block") {
        await api.createCourtBlock(target.venueId, target.courtId, { start_time: target.start, end_time: target.end, reason: form.reason.trim() || "Bloqueio administrativo" });
        onDone("Horário bloqueado.");
      } else if (mode === "weekly") {
        const r = await api.createRecurringBookings({ ...base, ...customer, weeks: form.weeks });
        onDone(`${r.created} reservas semanais criadas.`);
      } else {
        await api.createCounterBooking({ ...base, ...customer, payment_method: form.method, is_paid: form.paid });
        onDone("Reserva de balcão criada.");
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Novo lançamento">
      <p className="font-semibold">{target.courtName}</p>
      <p className="muted text-sm">{wallDate(target.start)}, {wallRange(target.start, target.end)}{target.rate !== undefined && `, ${formatCurrency(target.rate)}`}</p>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Tipo de lançamento">
        {([["single", "Balcão"], ["weekly", "Semanal"], ["block", "Bloquear"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`chip ${mode === id ? "chip-active" : ""}`}>{label}</button>
        ))}
      </div>
      <form onSubmit={submit} className="mt-4 space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        {mode === "block" ? (
          <label className="block"><span className="label">Motivo</span><input className="field" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Manutenção, evento interno" /></label>
        ) : (
          <>
            <label className="block"><span className="label">Cliente ou turma</span><input required minLength={2} className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="block"><span className="label">Telefone (opcional)</span><input type="tel" className="field" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            {mode === "weekly" ? (
              <label className="block"><span className="label">Número de semanas</span><input type="number" min={2} max={26} required className="field" value={form.weeks} onChange={(e) => setForm({ ...form, weeks: Number(e.target.value) })} /><span className="muted mt-1.5 block text-xs">Se alguma data estiver ocupada, nenhuma reserva é criada e as datas são informadas.</span></label>
            ) : (
              <>
                <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-emerald-700" checked={form.paid} onChange={(e) => setForm({ ...form, paid: e.target.checked })} /> Pagamento já recebido</label>
                {form.paid && <label className="block"><span className="label">Forma de pagamento</span><select className="field" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{["CASH_AT_VENUE", "PIX_AT_VENUE", "CARD_AT_VENUE"].map((m) => <option key={m} value={m}>{m === "CASH_AT_VENUE" ? "Dinheiro" : paymentMethodLabel(m)}</option>)}</select></label>}
              </>
            )}
          </>
        )}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Salvando" : mode === "block" ? "Bloquear horário" : mode === "weekly" ? "Criar série" : "Criar reserva"}</button>
      </form>
    </Modal>
  );
}

export interface BookingDetail {
  id: string;
  court: string;
  customer?: string | null;
  contact?: string | null;
  start: string;
  end: string;
  type?: string | null;
  status: string;
  paymentStatus: string;
  method?: string | null;
  amount: number;
  recurrenceId?: string | null;
  notes?: string | null;
}

export function BookingDialog({ booking, onClose, onDone }: { booking: BookingDetail | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [method, setMethod] = useState("CASH_AT_VENUE");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setError(""), [booking]);
  if (!booking) return null;
  const state = bookingState(booking.status, booking.paymentStatus);
  const active = booking.status === "CONFIRMED";
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError("");
    try {
      onDone(await fn());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const rows: [string, string | null | undefined][] = [
    ["Cliente", booking.customer],
    ["Contato", booking.contact],
    ["Quadra", booking.court],
    ["Data", wallDate(booking.start)],
    ["Horário", wallRange(booking.start, booking.end)],
    ["Origem", booking.type && translateStatus(booking.type)],
    ["Pagamento", booking.method && paymentMethodLabel(booking.method)],
    ["Valor", formatCurrency(booking.amount)],
    ["Observação", booking.notes],
  ];
  return (
    <Modal open onClose={onClose} title={`Reserva AG-${booking.id.slice(0, 8).toUpperCase()}`}>
      <Badge tone={state.tone}>{state.label}</Badge>
      <dl className="mt-4 space-y-2.5 text-sm">
        {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-6"><dt className="muted">{k}</dt><dd className="break-words text-right font-medium">{v}</dd></div>)}
      </dl>
      {error && <div className="mt-4"><Notice tone="danger">{error}</Notice></div>}
      <div className="mt-5 space-y-2">
        {active && booking.paymentStatus !== "PAID" && (
          <div className="flex gap-2">
            <select aria-label="Forma de pagamento" className="field" value={method} onChange={(e) => setMethod(e.target.value)}><option value="CASH_AT_VENUE">Dinheiro</option><option value="PIX_AT_VENUE">Pix na arena</option><option value="CARD_AT_VENUE">Cartão na arena</option></select>
            <button className="btn-primary" disabled={busy} onClick={() => run(async () => { await api.recordBookingPayment(booking.id, method); return "Pagamento registrado."; })}>Registrar pagamento</button>
          </div>
        )}
        {active && <button className="btn w-full text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50" disabled={busy} onClick={() => window.confirm(booking.paymentStatus === "PAID" ? "Cancelar esta reserva paga? O valor não é devolvido automaticamente: faça o estorno no Financeiro." : "Cancelar esta reserva?") && run(async () => { await api.cancelBooking(booking.id); return "Reserva cancelada."; })}>Cancelar reserva</button>}
        {active && booking.recurrenceId && <button className="btn w-full text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50" disabled={busy} onClick={() => window.confirm("Cancelar todas as próximas datas não pagas desta série?") && run(async () => `${(await api.cancelRecurringBookings(booking.recurrenceId!)).cancelled} datas canceladas.`)}>Cancelar próximas da série</button>}
      </div>
    </Modal>
  );
}
