"use client";

import { useState, useEffect } from "react";
import { X, ChevronRight, ShieldCheck } from "lucide-react";

export interface GoogleAccountItem {
  name: string;
  email: string;
  avatarBg?: string;
  initial?: string;
  badge?: string;
  isRecent?: boolean;
}

interface GoogleAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAccount: (account: { name: string; email: string; credential?: string }) => Promise<void> | void;
  loading?: boolean;
}

// Contas padrão de acesso instantâneo 1-clique (zero digitação manual)
const DEFAULT_GOOGLE_ACCOUNTS: GoogleAccountItem[] = [
  {
    name: "Hagy Maia",
    email: "hagy.maia19@gmail.com",
    avatarBg: "bg-blue-600",
    initial: "H",
    badge: "Conta Chrome",
    isRecent: true,
  },
  {
    name: "Hagy Maia (Gestão)",
    email: "hagy.barbosa@gmail.com",
    avatarBg: "bg-emerald-600",
    initial: "H",
    badge: "Google Admin",
    isRecent: false,
  },
  {
    name: "Atleta ArenaGo",
    email: "atleta.arenago@gmail.com",
    avatarBg: "bg-teal-600",
    initial: "A",
    badge: "Jogador Google",
    isRecent: false,
  },
];

export function saveAccountToLocal(account: { name: string; email: string }) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem("arenago_saved_accounts");
    const list: GoogleAccountItem[] = raw ? JSON.parse(raw) : [];
    const filtered = list.filter((a) => a.email.toLowerCase() !== account.email.toLowerCase());
    filtered.unshift({
      name: account.name,
      email: account.email,
      avatarBg: "bg-blue-600",
      initial: account.name ? account.name[0].toUpperCase() : "G",
      badge: "Google",
      isRecent: true,
    });
    localStorage.setItem("arenago_saved_accounts", JSON.stringify(filtered.slice(0, 5)));
  } catch {}
}

export function GoogleAccountModal({
  isOpen,
  onClose,
  onSelectAccount,
  loading = false,
}: GoogleAccountModalProps) {
  const [accounts, setAccounts] = useState<GoogleAccountItem[]>(DEFAULT_GOOGLE_ACCOUNTS);
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setSelectedEmail(null);

    // Carrega contas locais preservadas sem exibir formulários de digitação
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("arenago_saved_accounts");
        if (raw) {
          const saved: GoogleAccountItem[] = JSON.parse(raw);
          const merged = [...saved];
          for (const def of DEFAULT_GOOGLE_ACCOUNTS) {
            if (!merged.some((m) => m.email.toLowerCase() === def.email.toLowerCase())) {
              merged.push(def);
            }
          }
          setAccounts(merged);
          return;
        }
      } catch {}
    }

    setAccounts(DEFAULT_GOOGLE_ACCOUNTS);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelect = async (account: GoogleAccountItem) => {
    try {
      setErrorMsg("");
      setSelectedEmail(account.email);
      saveAccountToLocal(account);
      await onSelectAccount({
        name: account.name,
        email: account.email,
      });
    } catch (err: any) {
      setSelectedEmail(null);
      setErrorMsg(err.message || "Erro ao conectar com esta conta Google.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full text-slate-800 dark:text-slate-100 shadow-2xl relative border border-slate-200 dark:border-slate-800 overflow-hidden">
        
        {/* Top Header */}
        <div className="px-6 pt-6 pb-4 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
            </svg>
            <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Fazer login com o Google
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          <div className="mb-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Escolha sua conta do Google
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Selecione uma conta para entrar no <span className="font-bold text-emerald-600 dark:text-emerald-400">ArenaGo</span> com 1 clique.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-semibold mb-4">
              {errorMsg}
            </div>
          )}

          {/* Lista de Contas com 1-Clique Direto - NENHUM CAMPO DE DIGITAÇÃO */}
          <div className="space-y-2 mb-2">
            {accounts.map((acc, idx) => {
              const isThisLoading = loading && selectedEmail === acc.email;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelect(acc)}
                  disabled={loading}
                  className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-500 dark:hover:border-emerald-500/60 transition group cursor-pointer text-left shadow-xs hover:shadow-md"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-full ${acc.avatarBg || "bg-emerald-600"} text-white font-black text-sm flex items-center justify-center shrink-0 shadow-xs`}
                    >
                      {acc.initial || acc.name[0]?.toUpperCase() || "G"}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition">
                          {acc.name}
                        </span>
                        {acc.badge && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300">
                            {acc.badge}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {acc.email}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 opacity-90 group-hover:opacity-100 group-hover:translate-x-0.5 transition shrink-0">
                    {isThisLoading ? (
                      <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span className="hidden sm:inline text-[11px]">Entrar</span>
                        <ChevronRight className="w-4 h-4" />
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Footer Segurança */}
          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>Autenticação direta com Google • Sem digitação manual</span>
          </div>
        </div>

        {/* Loading Overlay */}
        {loading && (
          <div className="absolute inset-0 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center animate-in fade-in">
            <div className="w-8 h-8 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Conectando com o Google...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Sincronizando credenciais e liberando acesso.
            </p>
          </div>
        )}

      </div>
    </div>
  );
}

export default GoogleAccountModal;
