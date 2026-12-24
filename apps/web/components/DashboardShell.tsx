"use client";

import Link from "next/link";
import { ReactNode, useEffect, useState } from "react";
import { ExternalLink, LogOut, Menu, X, type LucideIcon } from "lucide-react";
import { ArenaGoLogo } from "@/components/ArenaGoLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { clearStoredToken } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface ShellItem {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}
export interface ShellGroup {
  label: string;
  items: ShellItem[];
}

interface Props {
  groups: ShellGroup[];
  active: string;
  onSelect: (id: string) => void;
  userName: string;
  /** Contexto no topo da barra lateral, como a arena selecionada. */
  context?: ReactNode;
  links?: { href: string; label: string }[];
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function DashboardShell({ groups, active, onSelect, userName, context, links = [], title, actions, children }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
    };
  }, [open]);

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between px-5">
        <ArenaGoLogo href="/" size="sm" />
        <button type="button" onClick={() => setOpen(false)} aria-label="Fechar menu" className="p-2 lg:hidden">
          <X className="h-5 w-5" />
        </button>
      </div>
      {context && <div className="px-4 pb-3">{context}</div>}
      <nav aria-label="Módulos" className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {groups.map((g) => (
          <div key={g.label}>
            <p className="px-3 pb-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">{g.label}</p>
            {g.items.map(({ id, label, icon: Icon, badge }) => (
              <button
                key={id}
                type="button"
                aria-current={active === id ? "page" : undefined}
                onClick={() => {
                  onSelect(id);
                  setOpen(false);
                }}
                className={cn(
                  "flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium transition-colors",
                  active === id
                    ? "bg-emerald-50 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className="flex-1">{label}</span>
                {!!badge && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{badge}</span>}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="space-y-0.5 border-t border-slate-200 p-3 dark:border-slate-800">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="flex min-h-[40px] items-center gap-3 rounded-xl px-3 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <ExternalLink className="h-4 w-4" /> {l.label}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => {
            clearStoredToken();
            window.location.href = "/login";
          }}
          className="flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span className="truncate">Sair ({userName})</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside role="dialog" aria-modal="true" aria-label="Menu" className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white dark:bg-slate-900">
            {sidebar}
          </aside>
        </div>
      )}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex min-h-[64px] items-center gap-3 px-4 sm:px-6">
          <button type="button" onClick={() => setOpen(true)} aria-label="Abrir menu" className="-ml-2 p-2 lg:hidden">
            <Menu className="h-6 w-6" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h1>
          {actions}
          <ThemeToggle />
        </div>
      </header>
      <div className="px-4 py-6 sm:px-6">{children}</div>
    </div>
  );
}
