"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { MessageCircle, Plus } from "lucide-react";
import { Badge, EmptyState, Modal, Notice, Skeleton } from "@/components/ui";
import { api, WhatsAppContact } from "@/lib/api";
import { formatWhatsAppUrl } from "@/lib/utils";

const EMPTY = { department: "Reservas", label: "", phone_number: "", custom_message: "", is_primary: false, is_active: true };

export function WhatsAppContacts({ venueId, initial, notify }: { venueId: string; initial: WhatsAppContact[]; notify: (t: "success" | "error", m: string) => void }) {
  const [list, setList] = useState<WhatsAppContact[] | null>(null);
  const [form, setForm] = useState<(typeof EMPTY & { id?: string }) | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setList((await api.getManagerVenues()).find((v) => v.id === venueId)?.whatsapp_contacts || []);
    } catch {
      setList(initial);
    }
  }, [venueId, initial]);
  useEffect(() => {
    load();
  }, [load]);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      setForm(null);
      notify("success", msg);
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!form) return;
    if (form.phone_number.replace(/\D/g, "").length < 10) return setError("Informe o número com DDD.");
    const { id, ...payload } = form;
    run(() => (id ? api.updateManagerWhatsAppContact(id, payload) : api.createManagerWhatsAppContact(venueId, payload)), "Contato salvo.");
  };
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
        <div><h2 className="font-bold">Contatos de WhatsApp</h2><p className="muted text-sm">O contato principal aparece na página pública da arena.</p></div>
        <button className="btn-secondary" onClick={() => { setError(""); setForm({ ...EMPTY }); }}><Plus className="h-4 w-4" /> Adicionar</button>
      </div>
      {!list ? <div className="p-5"><Skeleton className="h-24" /></div> : !list.length ? <EmptyState icon={MessageCircle} title="Nenhum contato cadastrado" /> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 p-5 text-sm">
              <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 font-semibold">{c.label || c.department} {c.is_primary && <Badge tone="success">Principal</Badge>} {!c.is_active && <Badge>Inativo</Badge>}</p><a className="muted hover:underline" href={formatWhatsAppUrl(c.phone_number, c.custom_message || "")} target="_blank" rel="noopener noreferrer">{c.phone_number}</a></div>
              <button className="btn-ghost" onClick={() => { setError(""); setForm({ id: c.id, department: c.department, label: c.label || "", phone_number: c.phone_number, custom_message: c.custom_message || "", is_primary: c.is_primary, is_active: c.is_active }); }}>Editar</button>
              <button className="btn text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50" onClick={() => window.confirm("Excluir este contato?") && run(() => api.deleteManagerWhatsAppContact(c.id), "Contato excluído.")}>Excluir</button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? "Editar contato" : "Novo contato"}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            {error && <Notice tone="danger">{error}</Notice>}
            <label className="block"><span className="label">Setor</span><select className="field" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>{[...new Set(["Reservas", "Atendimento", "Financeiro", form.department])].map((d) => <option key={d}>{d}</option>)}</select></label>
            <label className="block"><span className="label">Nome do contato</span><input className="field" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
            <label className="block"><span className="label">WhatsApp com DDD</span><input required type="tel" className="field" value={form.phone_number} onChange={(e) => setForm({ ...form, phone_number: e.target.value })} /></label>
            <label className="block"><span className="label">Mensagem inicial (opcional)</span><textarea rows={2} className="field" value={form.custom_message} onChange={(e) => setForm({ ...form, custom_message: e.target.value })} /></label>
            {([["is_primary", "Contato principal"], ["is_active", "Ativo"]] as const).map(([k, l]) => <label key={k} className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 accent-emerald-700" checked={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} /> {l}</label>)}
            <button className="btn-primary w-full">Salvar</button>
          </form>
        )}
      </Modal>
    </section>
  );
}
