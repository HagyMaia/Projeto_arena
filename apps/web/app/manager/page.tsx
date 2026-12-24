"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { BarChart3, Building2, CalendarDays, CalendarRange, ExternalLink, LayoutDashboard, LifeBuoy, ListChecks, Plug, Repeat, UserCog, Users, Wallet } from "lucide-react";
import { DashboardShell, ShellGroup } from "@/components/DashboardShell";
import ManagerAnalyticsDashboard from "@/components/ManagerAnalyticsDashboard";
import MinhaArenaSettings from "@/components/MinhaArenaSettings";
import { Agenda } from "@/components/manager/Agenda";
import { Bookings } from "@/components/manager/Bookings";
import { Customers } from "@/components/manager/Customers";
import { Financial } from "@/components/manager/Financial";
import { Overview } from "@/components/manager/Overview";
import { WhatsAppContacts } from "@/components/manager/WhatsAppContacts";
import { EmptyState, Notice, Spinner } from "@/components/ui";
import { api, getStoredUser, homeForRole, isStaffRole, ManagerVenue } from "@/lib/api";
import { getOfficialSupportWhatsAppUrl, OFFICIAL_SUPPORT_PHONE_RAW } from "@/lib/utils";

const GROUPS: ShellGroup[] = [
  { label: "Operação", items: [
    { id: "overview", label: "Visão geral", icon: LayoutDashboard },
    { id: "agenda", label: "Agenda", icon: CalendarDays },
    { id: "bookings", label: "Reservas", icon: ListChecks },
    { id: "recurring", label: "Recorrentes", icon: Repeat },
    { id: "customers", label: "Clientes", icon: Users },
  ] },
  { label: "Gestão", items: [
    { id: "financial", label: "Financeiro", icon: Wallet },
    { id: "analytics", label: "Indicadores", icon: BarChart3 },
    { id: "courts", label: "Quadras, horários e preços", icon: CalendarRange },
  ] },
  { label: "Configurações", items: [
    { id: "arena", label: "Minha Arena", icon: Building2 },
    { id: "team", label: "Equipe", icon: UserCog },
    { id: "integrations", label: "Mercado Pago e plano", icon: Plug },
  ] },
  { label: "Ajuda", items: [{ id: "support", label: "Suporte", icon: LifeBuoy }] },
];
const LEGACY_TABS: Record<string, string> = { timeline: "agenda", dashboard: "analytics", settings: "arena", "minha-arena": "arena", whatsapp: "arena" };
const ALL = GROUPS.flatMap((g) => g.items);
const VENUE_KEY = "arenago_selected_venue_id";

export default function ManagerPage() {
  const router = useRouter();
  const [user, setUser] = useState<ReturnType<typeof getStoredUser>>(null);
  const [venues, setVenues] = useState<ManagerVenue[] | null>(null);
  const [venueId, setVenueId] = useState("");
  const [timezone, setTimezone] = useState<string | undefined>();
  const [active, setActive] = useState("overview");
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [error, setError] = useState("");

  const notify = useCallback((type: "success" | "error", text: string) => setNotice({ type, text }), []);
  useEffect(() => {
    if (notice?.type !== "success") return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const go = useCallback((id: string) => {
    setActive(id);
    setNotice(null);
    window.history.replaceState({}, "", `/manager?tab=${id}`);
    window.scrollTo({ top: 0 });
  }, []);

  const loadVenues = useCallback(async () => {
    try {
      const list = await api.getManagerVenues();
      setVenues(list);
      setVenueId((cur) => {
        const wanted = [cur, new URLSearchParams(window.location.search).get("venue_id"), localStorage.getItem(VENUE_KEY)];
        return wanted.find((id) => id && list.some((v) => v.id === id)) || list[0]?.id || "";
      });
    } catch (e: any) {
      if (e.status === 401) router.replace("/login?redirect=/manager");
      else setError(e.message);
    }
  }, [router]);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const u = getStoredUser();
    if (!u) return router.replace(q.has("fatura") || q.has("plano") ? `/login?redirect=${encodeURIComponent(`/manager${window.location.search}`)}` : "/login?redirect=/manager");
    if (!isStaffRole(u.role)) return router.replace(homeForRole(u.role));
    setUser(u);
    const tab = q.get("tab") || "";
    const id = LEGACY_TABS[tab] || tab;
    if (ALL.some((i) => i.id === id)) setActive(id);
    // Retorno da autorização do Mercado Pago
    const code = q.get("code");
    const target = q.get("venue_id");
    if (q.get("error")) notify("error", `Mercado Pago: ${q.get("error_description") || q.get("error")}`);
    if (q.get("connected") === "true") {
      setActive("integrations");
      notify("success", "Conta Mercado Pago conectada.");
    } else if (code && target) {
      setActive("integrations");
      api.connectManagerPaymentAccount(target, code).then((r) => notify("success", r.message)).catch((e) => notify("error", e.message));
    }
    loadVenues();
  }, [router, loadVenues, notify]);

  useEffect(() => {
    if (!venueId) return;
    localStorage.setItem(VENUE_KEY, venueId);
    const slug = venues?.find((v) => v.id === venueId)?.slug;
    if (slug) api.getVenue(slug).then((v) => setTimezone(v.timezone)).catch(() => setTimezone(undefined));
  }, [venueId, venues]);

  if (error) return <div className="mx-auto max-w-lg px-4 py-20"><Notice tone="danger">{error} <button className="underline" onClick={() => { setError(""); loadVenues(); }}>Tentar de novo</button></Notice></div>;
  if (!user || !venues) return <Spinner label="Carregando painel" />;

  const isManager = user.role !== "EMPLOYEE";
  const groups = isManager ? GROUPS : GROUPS.filter((g) => ["Operação", "Ajuda"].includes(g.label));
  const allowed = groups.some((g) => g.items.some((i) => i.id === active)) ? active : "overview";
  const venue = venues.find((v) => v.id === venueId);

  return (
    <DashboardShell
      groups={groups}
      active={allowed}
      onSelect={go}
      userName={user.name}
      title={ALL.find((i) => i.id === allowed)!.label}
      links={user.role === "SUPERADMIN" ? [{ href: "/admin", label: "Administração" }] : []}
      context={venues.length > 1 ? (
        <select aria-label="Arena" className="field font-semibold" value={venueId} onChange={(e) => setVenueId(e.target.value)}>{venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
      ) : venue && <p className="truncate rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold dark:bg-slate-800">{venue.name}</p>}
      actions={venue && <a href={`/schedule?venue=${venue.slug}`} target="_blank" rel="noopener noreferrer" className="btn-secondary hidden sm:inline-flex"><ExternalLink className="h-4 w-4" /> Página pública</a>}
    >
      <div className="mx-auto max-w-7xl space-y-5">
        {notice && <Notice tone={notice.type === "success" ? "success" : "danger"} onClose={() => setNotice(null)}>{notice.text}</Notice>}
        {venue?.suspended && <Notice tone="danger">Novas reservas estão suspensas por mensalidade em atraso. As reservas existentes continuam valendo. {isManager ? <button className="font-semibold underline" onClick={() => { window.location.href = "/manager?tab=integrations&plano=1"; }}>Regularizar</button> : "Fale com o gestor da arena."}</Notice>}
        {!venue ? (
          <div className="card"><EmptyState icon={Building2} title="Nenhuma arena vinculada à sua conta" text="Peça ao proprietário para adicionar você à equipe ou fale com o suporte." /></div>
        ) : (
          <div key={venueId}>
            {allowed === "overview" && <Overview venueId={venueId} timezone={timezone} isManager={isManager} go={go} />}
            {allowed === "agenda" && <Agenda venueId={venueId} timezone={timezone} notify={notify} canClose={isManager} />}
            {allowed === "bookings" && <Bookings venueId={venueId} notify={notify} />}
            {allowed === "recurring" && <Bookings venueId={venueId} recurring notify={notify} />}
            {allowed === "customers" && <Customers venueId={venueId} />}
            {allowed === "financial" && <Financial venueId={venueId} notify={notify} />}
            {allowed === "analytics" && <ManagerAnalyticsDashboard venueId={venueId} />}
            {allowed === "courts" && <MinhaArenaSettings key="courts" venueId={venueId} tabs={["courts", "hours", "pricing"]} onNavigate={go} onVenueUpdated={loadVenues} />}
            {allowed === "arena" && (
              <div className="space-y-6">
                <MinhaArenaSettings key="arena" venueId={venueId} tabs={["general", "visual", "contact", "rules"]} showStatus onNavigate={go} onVenueUpdated={loadVenues} />
                <WhatsAppContacts venueId={venueId} initial={venue.whatsapp_contacts} notify={notify} />
              </div>
            )}
            {allowed === "team" && <MinhaArenaSettings key="team" venueId={venueId} tabs={["employees"]} onNavigate={go} onVenueUpdated={loadVenues} />}
            {allowed === "integrations" && <MinhaArenaSettings key="integrations" venueId={venueId} tabs={["payments", "plan"]} onNavigate={go} onVenueUpdated={loadVenues} />}
            {allowed === "support" && (
              <div className="card max-w-xl p-6">
                <h2 className="font-bold">Fale com o suporte ArenaGo</h2>
                <p className="muted mt-1 text-sm">Atendimento pelo WhatsApp {OFFICIAL_SUPPORT_PHONE_RAW}.</p>
                <a className="btn-primary mt-5" href={getOfficialSupportWhatsAppUrl(`Olá, preciso de ajuda com a arena ${venue.name}.`)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
              </div>
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
