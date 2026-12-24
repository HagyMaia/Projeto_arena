"use client";

import Link from "next/link";
import { FormEvent, HTMLInputAutoCompleteAttribute, useEffect, useState } from "react";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { Notice } from "@/components/ui";
import { api, ArenaRequestSubmitResponse, PublicPlan } from "@/lib/api";
import { planOption } from "@/lib/plans";
import { cn, STANDARD_SPORT_OPTIONS } from "@/lib/utils";

const EMPTY = { arena_name: "", responsible_name: "", whatsapp: "", email: "", document_number: "", postal_code: "", address_street: "", address_number: "", address_complement: "", neighborhood: "", city: "", state: "", operating_hours_description: "", description: "" };

export default function CadastrarArenaPage() {
  const [form, setForm] = useState(EMPTY);
  const [courts, setCourts] = useState(1);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [plan, setPlan] = useState("");
  useEffect(() => {
    // O plano é só um interesse: se a lista não carregar, o cadastro continua sem ele.
    api.getPublicPlans().then((list) => {
      setPlans(list);
      const wanted = new URLSearchParams(window.location.search).get("plano");
      if (list.some((p) => p.tier === wanted)) setPlan(wanted!);
    }).catch(() => {});
  }, []);
  const [sports, setSports] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ArenaRequestSubmitResponse | null>(null);

  const input = (k: keyof typeof EMPTY, label: string, opts: { required?: boolean; type?: string; auto?: HTMLInputAutoCompleteAttribute; className?: string; maxLength?: number; onBlur?: () => void } = {}) => (
    <label className={cn("block", opts.className)}>
      <span className="label">{label}{!opts.required && " (opcional)"}</span>
      <input className="field" required={opts.required} type={opts.type || "text"} autoComplete={opts.auto} maxLength={opts.maxLength} value={form[k]} onBlur={opts.onBlur} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  );

  const lookupCep = async () => {
    const cep = form.postal_code.replace(/\D/g, "");
    if (cep.length !== 8) return;
    try {
      const d = await (await fetch(`https://viacep.com.br/ws/${cep}/json/`)).json();
      if (!d.erro) setForm((f) => ({ ...f, address_street: d.logradouro || f.address_street, neighborhood: d.bairro || f.neighborhood, city: d.localidade || f.city, state: d.uf || f.state }));
    } catch {
      /* a consulta de CEP é apenas uma ajuda: o endereço pode ser digitado */
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.whatsapp.replace(/\D/g, "").length < 10) return setError("Informe o WhatsApp com DDD.");
    if (!sports.length) return setError("Selecione pelo menos uma modalidade.");
    const doc = form.document_number.replace(/\D/g, "");
    if (doc && ![11, 14].includes(doc.length)) return setError("CPF ou CNPJ incompleto.");
    setBusy(true);
    try {
      const values = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || undefined])) as unknown as typeof EMPTY;
      setResult(await api.createArenaRequest({ ...values, state: form.state.trim().toUpperCase(), document_type: doc ? (doc.length === 11 ? "CPF" : "CNPJ") : undefined, court_count: courts, requested_plan_tier: plan || undefined, sports_modalities: sports }));
      window.scrollTo({ top: 0 });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (result)
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
        <h1 className="mt-4 text-2xl font-bold">Cadastro recebido</h1>
        <p className="muted mt-2">Vamos analisar os dados da {result.arena_name} e responder pelo WhatsApp ou e-mail informado.</p>
        <p className="mt-6 text-sm">Protocolo: <strong>{result.request_number}</strong></p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <a className="btn-primary" href={result.whatsapp_url} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-4 w-4" /> Avisar pelo WhatsApp</a>
          <Link href="/" className="btn-secondary">Voltar ao início</Link>
        </div>
      </div>
    );

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <h1 className="text-3xl font-extrabold tracking-tight">Cadastre sua arena</h1>
      <p className="muted mt-2">Envie os dados para análise. Depois da aprovação, você recebe o acesso ao painel.</p>
      <form onSubmit={submit} className="mt-8 space-y-6">
        <fieldset className="card p-5 sm:p-6">
          <legend className="sr-only">Responsável e arena</legend>
          <h2 className="font-bold">Arena e responsável</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {input("arena_name", "Nome da arena", { required: true, auto: "organization", className: "sm:col-span-2" })}
            {input("responsible_name", "Responsável", { required: true, auto: "name" })}
            {input("document_number", "CPF ou CNPJ")}
            {input("whatsapp", "WhatsApp com DDD", { required: true, type: "tel", auto: "tel" })}
            {input("email", "E-mail", { required: true, type: "email", auto: "email" })}
          </div>
        </fieldset>
        <fieldset className="card p-5 sm:p-6">
          <legend className="sr-only">Endereço</legend>
          <h2 className="font-bold">Endereço</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-6">
            {input("postal_code", "CEP", { required: true, auto: "postal-code", className: "sm:col-span-2", onBlur: lookupCep })}
            {input("address_street", "Rua ou avenida", { required: true, auto: "address-line1", className: "sm:col-span-4" })}
            {input("address_number", "Número", { required: true, className: "sm:col-span-2" })}
            {input("address_complement", "Complemento", { className: "sm:col-span-4" })}
            {input("neighborhood", "Bairro", { required: true, className: "sm:col-span-2" })}
            {input("city", "Cidade", { required: true, auto: "address-level2", className: "sm:col-span-3" })}
            {input("state", "UF", { required: true, maxLength: 2, auto: "address-level1", className: "sm:col-span-1" })}
          </div>
        </fieldset>
        <fieldset className="card p-5 sm:p-6">
          <legend className="sr-only">Estrutura</legend>
          <h2 className="font-bold">Estrutura</h2>
          <p className="label mt-4">Modalidades</p>
          <div className="flex flex-wrap gap-2">
            {STANDARD_SPORT_OPTIONS.map((s) => {
              const on = sports.includes(s.value);
              return <button key={s.value} type="button" aria-pressed={on} onClick={() => setSports(on ? sports.filter((x) => x !== s.value) : [...sports, s.value])} className={cn("chip", on && "chip-active")}>{s.label}</button>;
            })}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="block"><span className="label">Quadras</span><input type="number" min={1} max={50} required className="field" value={courts} onChange={(e) => setCourts(Number(e.target.value))} /></label>
            {input("operating_hours_description", "Horário de funcionamento", { className: "sm:col-span-2" })}
          </div>
          {plans.length > 0 && (
            <label className="mt-4 block">
              <span className="label">Plano de interesse (opcional)</span>
              <select className="field" value={plan} onChange={(e) => setPlan(e.target.value)}>
                <option value="">Decidir depois</option>
                {plans.map((p) => <option key={p.tier} value={p.tier}>{planOption(p)}</option>)}
              </select>
              <span className="muted mt-1 block text-xs">A contratação só acontece depois da análise. Planos com fidelidade pedem seu aceite no painel.</span>
            </label>
          )}
          <label className="mt-4 block"><span className="label">Sobre a arena (opcional)</span><textarea rows={3} className="field" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        </fieldset>
        {error && <Notice tone="danger">{error}</Notice>}
        <button className="btn-primary w-full sm:w-auto sm:px-8" disabled={busy}>{busy ? "Enviando" : "Enviar para análise"}</button>
      </form>
    </div>
  );
}
