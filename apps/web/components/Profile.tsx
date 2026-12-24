"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Notice } from "@/components/ui";
import { api, getStoredToken, setStoredToken, User } from "@/lib/api";

type Msg = { tone: "success" | "danger"; text: string } | null;

export function Profile({ me, onSaved }: { me: User; onSaved: (u: User) => void }) {
  const [name, setName] = useState(me.full_name);
  const [phone, setPhone] = useState(me.phone || "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [dataMsg, setDataMsg] = useState<Msg>(null);
  const [passMsg, setPassMsg] = useState<Msg>(null);

  const send = async (e: FormEvent, action: () => Promise<string>, show: (m: Msg) => void) => {
    e.preventDefault();
    setBusy(true);
    show(null);
    try {
      show({ tone: "success", text: await action() });
    } catch (err: any) {
      show({ tone: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <form className="card space-y-4 p-6" onSubmit={(e) => send(e, async () => { const u = await api.updateMe({ full_name: name, phone }); onSaved(u); setStoredToken(getStoredToken() || "", undefined, u.full_name); return "Dados atualizados."; }, setDataMsg)}>
        <h2 className="font-bold">Dados pessoais</h2>
        <label className="block"><span className="label">Nome completo</span><input className="field" required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="block"><span className="label">Telefone com DDD</span><input className="field" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <div><p className="label">E-mail</p><p className="break-words text-sm">{me.email}</p></div>
        {dataMsg && <Notice tone={dataMsg.tone}>{dataMsg.text}</Notice>}
        <button className="btn-primary" disabled={busy}>Salvar dados</button>
      </form>
      <form className="card space-y-4 p-6" onSubmit={(e) => send(e, async () => { await api.changePassword(current, next); setCurrent(""); setNext(""); return "Senha alterada. As outras sessões foram encerradas."; }, setPassMsg)}>
        <h2 className="font-bold">Senha</h2>
        <label className="block"><span className="label">Senha atual</span><input className="field" type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
        <label className="block"><span className="label">Nova senha, com 8 caracteres ou mais</span><input className="field" type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
        {passMsg && <Notice tone={passMsg.tone}>{passMsg.text}</Notice>}
        <div className="flex flex-wrap items-center gap-4">
          <button className="btn-secondary" disabled={busy}>Alterar senha</button>
          <Link href="/login" className="text-sm font-medium text-emerald-700 underline dark:text-emerald-400">Entrou com Google ou esqueceu a senha?</Link>
        </div>
      </form>
    </div>
  );
}
