"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarDays, LayoutDashboard, LifeBuoy, LogOut, Menu, Search, User, X } from "lucide-react";
import { ArenaGoLogo } from "@/components/ArenaGoLogo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { clearStoredToken, getStoredUser, homeForRole, isStaffRole } from "@/lib/api";
import { cn, getOfficialSupportWhatsAppUrl } from "@/lib/utils";

export default function Navbar() {
  const pathname = usePathname() || "/";
  const [user, setUser] = useState<ReturnType<typeof getStoredUser>>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const sync = () => setUser(getStoredUser());
    sync();
    setOpen(false);
    window.addEventListener("arenago-auth-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("arenago-auth-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, [pathname]);

  if (pathname.startsWith("/manager") || pathname.startsWith("/admin")) return null;

  const staff = isStaffRole(user?.role);
  const links = [
    { href: "/", label: "Arenas" },
    { href: "/player", label: "Minhas reservas" },
    { href: "/sobre", label: "Conheça o ArenaGo" },
  ];
  const isActive = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/schedule") : pathname.startsWith(href));
  const logout = () => {
    clearStoredToken();
    window.location.href = "/";
  };
  const showBottomNav = !["/checkout", "/schedule", "/login", "/redefinir-senha"].some((p) => pathname.startsWith(p));

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="container-page flex h-16 items-center gap-4">
          <ArenaGoLogo href="/" size="sm" />
          <nav aria-label="Principal" className="ml-4 hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={isActive(l.href) ? "page" : undefined}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm font-medium",
                  isActive(l.href) ? "text-emerald-700 dark:text-emerald-400" : "text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                )}
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <div className="hidden items-center gap-2 md:flex">
              {user ? (
                <>
                  <Link href={homeForRole(user.role)} className="btn-secondary max-w-[220px]">
                    {staff ? <LayoutDashboard className="h-4 w-4" /> : <User className="h-4 w-4" />}
                    <span className="truncate">{staff ? "Painel" : user.name.split(" ")[0]}</span>
                  </Link>
                  <button type="button" onClick={logout} className="btn-ghost px-3" aria-label="Sair" title="Sair">
                    <LogOut className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <Link href="/login" className="btn-ghost">Entrar</Link>
                  <Link href="/cadastrar-arena" className="btn-primary">Cadastrar arena</Link>
                </>
              )}
            </div>
            <button type="button" className="-mr-2 p-2 md:hidden" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Fechar menu" : "Abrir menu"}>
              {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
        {open && (
          <nav aria-label="Menu" className="container-page space-y-1 border-t border-slate-200 py-3 dark:border-slate-800 md:hidden">
            {links.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="btn-ghost w-full !justify-start">{l.label}</Link>
            ))}
            {staff && user && <Link href={homeForRole(user.role)} className="btn-ghost w-full !justify-start">Painel</Link>}
            {user ? (
              <button type="button" onClick={logout} className="btn-ghost w-full !justify-start">Sair</button>
            ) : (
              <div className="grid grid-cols-2 gap-2 pt-2">
                <Link href="/login" className="btn-secondary">Entrar</Link>
                <Link href="/cadastrar-arena" className="btn-primary">Cadastrar arena</Link>
              </div>
            )}
          </nav>
        )}
      </header>
      {showBottomNav && (
        <nav aria-label="Atalhos" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-slate-800 dark:bg-slate-900 md:hidden">
          {[
            { href: "/", label: "Arenas", icon: Search },
            { href: "/player", label: "Reservas", icon: CalendarDays },
            { href: getOfficialSupportWhatsAppUrl(), label: "Suporte", icon: LifeBuoy },
            { href: user ? homeForRole(user.role) : "/login", label: user ? (staff ? "Painel" : "Conta") : "Entrar", icon: staff ? LayoutDashboard : User },
          ].map(({ href, label, icon: Icon }) => (
            <a
              key={label}
              href={href}
              {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className={cn("flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium", !href.startsWith("http") && label !== "Conta" && isActive(href) ? "text-emerald-700 dark:text-emerald-400" : "text-slate-600 dark:text-slate-400")}
            >
              <Icon className="h-5 w-5" /> {label}
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
