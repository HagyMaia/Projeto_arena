"use client";

import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Badge, EmptyState, Notice, Skeleton, Stat } from "@/components/ui";
import { api, ManagerPaymentAccount, ManagerStats, PublicationChecklist, VenueBooking } from "@/lib/api";
import { bookingState, formatCurrency, todayIn, wallRange } from "@/lib/utils";

export function Overview({ venueId, timezone, isManager, go }: { venueId: string; timezone?: string; isManager: boolean; go: (module: string) => void }) {
  const [stats, setStats] = useState<ManagerStats | null>(null);
  const [today, setToday] = useState<VenueBooking[] | null>(null);
  const [checklist, setChecklist] = useState<PublicationChecklist | null>(null);
  const [account, setAccount] = useState<ManagerPaymentAccount | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const d = todayIn(timezone);
    setToday(null);
    setStats(null);
    setError("");
    api.getVenueBookings({ venue_id: venueId, start_date: d, end_date: d, limit: 200 }).then((r) => setToday(r.items.filter((b) => ["CONFIRMED", "PENDING"].includes(b.status)).reverse())).catch((e) => setError(e.message));
    if (isManager) {
      api.getManagerStats(venueId).then(setStats).catch((e) => setError(e.message));
      api.getPublicationChecklist(venueId).then(setChecklist).catch(() => {});
      api.getManagerPaymentAccount(venueId).then(setAccount).catch(() => {});
    }
  }, [venueId, timezone, isManager]);
  const missing = checklist?.items.filter((i) => !i.completed) || [];
  const due = (today || []).filter((b) => b.status === "CONFIRMED" && b.payment_status !== "PAID");

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger">{error}</Notice>}
      {isManager && account && !account.connected && <Notice tone="warning">O Mercado Pago não está conectado, então a arena não recebe pagamentos online. <button className="font-semibold underline" onClick={() => go("integrations")}>Conectar conta</button></Notice>}
      {isManager && checklist && !checklist.is_published && <Notice tone="warning">A arena não está publicada{missing.length > 0 && `. Falta: ${missing.map((i) => i.title.toLowerCase()).join(", ")}`}. <button className="font-semibold underline" onClick={() => go("arena")}>Abrir Minha Arena</button></Notice>}
      {isManager && (stats ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Reservas hoje" value={stats.total_bookings_today} />
          <Stat label="Pago nas reservas de hoje" value={formatCurrency(stats.revenue_today)} />
          <Stat label="Ocupação hoje" value={`${stats.occupancy_rate_percentage.toLocaleString("pt-BR")}%`} />
          <Stat label="A receber na arena hoje" value={formatCurrency(due.reduce((n, b) => n + b.total_amount, 0))} hint={`${due.length} ${due.length === 1 ? "reserva" : "reservas"}`} />
        </div>
      ) : !error && <Skeleton className="h-28" />)}
      <section className="card">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800 sm:px-5"><h2 className="font-bold">Reservas de hoje</h2><button className="btn-secondary" onClick={() => go("agenda")}>Abrir agenda</button></div>
        {!today ? !error && <div className="p-5"><Skeleton className="h-32" /></div> : !today.length ? <EmptyState icon={CalendarDays} title="Nenhuma reserva para hoje" /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {today.map((b) => { const s = bookingState(b.status, b.payment_status); return (
              <li key={b.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3 text-sm sm:px-5"><span className="w-full font-semibold tabular-nums sm:w-28">{wallRange(b.start_time, b.end_time)}</span><span className="min-w-0 flex-1"><span className="font-medium">{b.customer_name}</span><span className="muted block text-xs">{b.court_name}</span></span><Badge tone={s.tone}>{s.label}</Badge></li>
            ); })}
          </ul>
        )}
      </section>
    </div>
  );
}
