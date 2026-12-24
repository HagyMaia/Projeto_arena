"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Modal, Notice } from "@/components/ui";
import { api, VenueClosure } from "@/lib/api";
import { wallDate } from "@/lib/utils";

/** Feriados e recessos: bloqueia todas as quadras no período, sem cancelar reservas existentes. */
export function Closures({ venueId, onClose, onChange }: { venueId: string; onClose: () => void; onChange: () => void }) {
  const [items, setItems] = useState<VenueClosure[] | null>(null);
  const [form, setForm] = useState({ start_date: "", end_date: "", reason: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.getClosures(venueId).then(setItems).catch((e) => setError(e.message)), [venueId]);
  useEffect(() => {
    load();
  }, [load]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
      onChange();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api.createClosure(venueId, { ...form, end_date: form.end_date || form.start_date });
      setForm({ start_date: "", end_date: "", reason: "" });
    });
  };
  const label = (d: string) => wallDate(`${d}T12:00:00Z`);
  return (
    <Modal open onClose={onClose} title="Fechar datas">
      <p className="muted text-sm">Use em feriados e recessos. Todas as quadras ficam indisponíveis, inclusive a madrugada seguinte ao último dia.</p>
      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label">Primeiro dia</span><input type="date" required className="field" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></label>
        <label className="block"><span className="label">Último dia (opcional)</span><input type="date" min={form.start_date} className="field" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="label">Motivo</span><input required minLength={2} maxLength={120} className="field" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
        {error && <div className="sm:col-span-2"><Notice tone="danger">{error}</Notice></div>}
        <button className="btn-primary sm:col-span-2" disabled={busy}>Fechar arena no período</button>
      </form>
      {!!items?.length && (
        <ul className="mt-5 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {items.map((c) => (
            <li key={`${c.start_date}${c.end_date}${c.reason}`} className="flex items-center justify-between gap-3 py-3 text-sm">
              <div><p className="font-semibold">{c.reason}</p><p className="muted tabular-nums">{label(c.start_date)}{c.end_date !== c.start_date && ` a ${label(c.end_date)}`}</p></div>
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => api.deleteClosure(venueId, c))}>Reabrir</button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
