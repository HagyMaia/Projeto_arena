"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArenaGoLogo } from "@/components/ArenaGoLogo";
import { getOfficialSupportWhatsAppUrl, OFFICIAL_SUPPORT_PHONE_RAW } from "@/lib/utils";

const COLUMNS = [
  { title: "Atletas", links: [["Buscar arenas", "/"], ["Minhas reservas", "/player"], ["Entrar", "/login"]] },
  { title: "Arenas", links: [["Conheça o ArenaGo", "/sobre"], ["Planos", "/sobre#planos"], ["Cadastrar arena", "/cadastrar-arena"], ["Acesso ao painel", "/login?portal=admin"]] },
  { title: "Institucional", links: [["Termos de uso", "/termos"], ["Privacidade", "/privacidade"]] },
];

export default function Footer() {
  const pathname = usePathname() || "/";
  if (["/login", "/manager", "/admin", "/redefinir-senha", "/checkout"].some((p) => pathname.startsWith(p))) return null;
  return (
    <footer className="mt-16 border-t border-slate-200 bg-white pb-20 dark:border-slate-800 dark:bg-slate-900 md:pb-0">
      <div className="container-page grid grid-cols-2 gap-8 py-12 md:grid-cols-5">
        <div className="col-span-2">
          <ArenaGoLogo href="/" size="sm" />
          <p className="muted mt-4 max-w-xs text-sm">Reserva de quadras para atletas e gestão completa para arenas.</p>
          <a href={getOfficialSupportWhatsAppUrl()} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-semibold text-emerald-700 hover:underline dark:text-emerald-400">
            Suporte no WhatsApp: {OFFICIAL_SUPPORT_PHONE_RAW}
          </a>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-sm font-semibold">{c.title}</h2>
            <ul className="mt-3 space-y-2.5">
              {c.links.map(([label, href]) => (
                <li key={href}><Link href={href} className="muted text-sm hover:text-emerald-700 dark:hover:text-emerald-400">{label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container-page muted border-t border-slate-200 py-5 text-sm dark:border-slate-800">© {new Date().getFullYear()} ArenaGo</div>
    </footer>
  );
}
