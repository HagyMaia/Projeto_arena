"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Notice, Spinner } from "@/components/ui";
import { api, getStoredUser, homeForRole } from "@/lib/api";
import { getGoogleClientId, initGoogleAuth } from "@/lib/googleAuth";
import { getOfficialSupportWhatsAppUrl } from "@/lib/utils";

type Mode = "login" | "register" | "forgot";

/** Aceita apenas caminhos internos, para impedir redirecionamento a outro site após o login. */
const safePath = (raw: string | null) => (raw && /^\/(?![\/\\])/.test(raw) && !raw.startsWith("/login") ? raw : "");

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const redirect = safePath(params.get("redirect"));
  const isPanel = params.get("portal") === "admin" || redirect.startsWith("/manager") || redirect.startsWith("/admin");
  const [mode, setMode] = useState<Mode>("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const googleRef = useRef<HTMLDivElement>(null);
  const google = Boolean(getGoogleClientId());

  const goHome = useCallback((role: string) => router.replace(redirect || homeForRole(role)), [redirect, router]);

  useEffect(() => {
    const user = getStoredUser();
    if (user) {
      goHome(user.role);
      return;
    }
    initGoogleAuth((data) => goHome(data.role), setError, googleRef.current);
  }, [goHome]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const email = form.email.trim();
      if (mode === "forgot") {
        setSuccess((await api.forgotPassword(email)).message);
        return;
      }
      if (mode === "register") await api.register({ email, password: form.password, full_name: form.name.trim() });
      goHome((await api.login(email, form.password)).role);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const change = (m: Mode) => {
    setMode(m);
    setError("");
    setSuccess("");
  };
  const title = mode === "register" ? "Criar conta" : mode === "forgot" ? "Recuperar senha" : isPanel ? "Acessar o painel" : "Entrar";

  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-16">
      <div className="card p-6 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {redirect.startsWith("/checkout") && <p className="muted mt-1.5 text-sm">Seu horário continua selecionado para concluir a reserva.</p>}
        {mode === "forgot" && <p className="muted mt-1.5 text-sm">Informe o e-mail da conta para receber o link de redefinição.</p>}
        <div className="mt-5 space-y-3">
          {error && <Notice tone="danger">{error}</Notice>}
          {success && <Notice tone="success">{success}</Notice>}
        </div>
        <div className={mode === "forgot" || !google ? "hidden" : "mt-5"}>
          <div ref={googleRef} className="flex min-h-[44px] justify-center" />
          <div className="muted my-5 flex items-center gap-3 text-xs before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200 dark:before:bg-slate-800 dark:after:bg-slate-800">ou com e-mail</div>
        </div>
        <form onSubmit={submit} className="mt-5 space-y-4">
          {mode === "register" && (
            <label className="block"><span className="label">Nome completo</span><input required minLength={2} autoComplete="name" className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          )}
          <label className="block"><span className="label">E-mail</span><input required type="email" autoComplete="email" className="field" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          {mode !== "forgot" && (
            <div>
              <label htmlFor="senha" className="label">Senha</label>
              <div className="relative">
                <input id="senha" required minLength={mode === "register" ? 8 : undefined} type={show ? "text" : "password"} autoComplete={mode === "register" ? "new-password" : "current-password"} className="field !pr-12" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Ocultar senha" : "Mostrar senha"} className="absolute inset-y-0 right-0 px-3.5 text-slate-500">{show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button>
              </div>
              {mode === "register" && <p className="muted mt-1.5 text-xs">Mínimo de 8 caracteres.</p>}
            </div>
          )}
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Aguarde" : mode === "forgot" ? "Enviar link" : title}</button>
        </form>
        <div className="mt-5 flex flex-wrap justify-between gap-3 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          {mode === "login" ? (
            <>
              {isPanel ? <Link href="/cadastrar-arena" className="hover:underline">Cadastrar arena</Link> : <button type="button" className="hover:underline" onClick={() => change("register")}>Criar conta</button>}
              <button type="button" className="hover:underline" onClick={() => change("forgot")}>Esqueci a senha</button>
            </>
          ) : (
            <button type="button" className="hover:underline" onClick={() => change("login")}>Voltar para o login</button>
          )}
        </div>
      </div>
      <p className="muted mt-6 text-center text-sm">
        Precisa de ajuda? <a href={getOfficialSupportWhatsAppUrl()} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400">Fale com o suporte</a>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Spinner />}><LoginForm /></Suspense>;
}
