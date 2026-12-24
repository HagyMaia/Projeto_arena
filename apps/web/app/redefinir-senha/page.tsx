"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { Notice, Spinner } from "@/components/ui";
import { api } from "@/lib/api";

function ResetForm() {
  const token = useSearchParams().get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(token ? null : { tone: "danger", text: "Link inválido. Solicite uma nova redefinição de senha." });
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setState({ tone: "danger", text: "As senhas não são iguais." });
    setBusy(true);
    try {
      setState({ tone: "success", text: (await api.resetPassword(token, password)).message });
    } catch (err: any) {
      setState({ tone: "danger", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="card p-6 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">Redefinir senha</h1>
        {state && <div className="mt-5"><Notice tone={state.tone}>{state.text}</Notice></div>}
        {token && state?.tone !== "success" && (
          <form onSubmit={submit} className="mt-5 space-y-4">
            <label className="block"><span className="label">Nova senha</span><input required minLength={8} type="password" autoComplete="new-password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <label className="block"><span className="label">Repita a nova senha</span><input required minLength={8} type="password" autoComplete="new-password" className="field" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
            <button className="btn-primary w-full" disabled={busy}>{busy ? "Salvando" : "Salvar nova senha"}</button>
          </form>
        )}
        <Link href="/login" className="mt-5 inline-block text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">Ir para o login</Link>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<Spinner />}><ResetForm /></Suspense>;
}
