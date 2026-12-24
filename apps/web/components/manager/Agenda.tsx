"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarX, ChevronLeft, ChevronRight, Lock, Repeat } from "lucide-react";
import { BookingDetail, BookingDialog, NewBookingDialog, SlotTarget } from "@/components/manager/BookingDialogs";
import { Closures } from "@/components/manager/Closures";
import { EmptyState, Notice, Skeleton } from "@/components/ui";
import { api, ManagerCourtTimeline, ManagerSlot } from "@/lib/api";
import { useLatest } from "@/lib/useLatest";
import { addDays, cn, formatCurrency, todayIn, wallDateLong } from "@/lib/utils";

type DayData = { date: string; courts: ManagerCourtTimeline[] };
const weekStart = (d: string) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));

function SlotCell({ slot, onClick, past }: { slot: ManagerSlot; onClick: () => void; past: boolean }) {
  const free = slot.status === "AVAILABLE";
  const hold = slot.status === "HOLD";
  const blocked = slot.status === "BLOCKED";
  const paid = slot.is_paid || slot.payment_status === "PAID";
  const text = free ? (past ? "Encerrado" : "Livre") : blocked ? slot.reason || "Bloqueado" : slot.customer_name || "Reservado";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={(free && past) || hold}
      title={`${slot.hour} às ${slot.end_hour}: ${text}`}
      className={cn(
        "flex min-h-[52px] w-full flex-col justify-center rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors",
        free && !past && "border-dashed border-slate-300 text-slate-600 hover:border-emerald-600 hover:bg-emerald-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-emerald-950",
        free && past && "border-transparent bg-slate-50 text-slate-500 dark:bg-slate-850 dark:text-slate-500",
        blocked && "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
        hold && "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
        slot.status === "BOOKED" && "border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800"
      )}
    >
      <span className="flex w-full items-center gap-1 truncate font-semibold">
        {blocked && <Lock className="h-3 w-3 shrink-0" />}
        {slot.recurrence_id && <Repeat className="h-3 w-3 shrink-0" />}
        <span className="truncate">{text}</span>
      </span>
      {slot.status === "BOOKED" && <span className="opacity-90">{paid ? "Pago" : "A pagar"}</span>}
      {hold && <span>Aguardando Pix</span>}
      {free && !past && slot.hourly_rate !== undefined && <span>{formatCurrency(slot.hourly_rate)}</span>}
    </button>
  );
}

export function Agenda({ venueId, timezone, notify, onChange, canClose }: { venueId: string; timezone?: string; notify: (t: "success" | "error", m: string) => void; onChange?: () => void; canClose?: boolean }) {
  const [view, setView] = useState<"day" | "week">("day");
  const [date, setDate] = useState(() => todayIn(timezone));
  const [court, setCourt] = useState("");
  const [days, setDays] = useState<DayData[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<SlotTarget | null>(null);
  const [booking, setBooking] = useState<BookingDetail | null>(null);

  const begin = useLatest();
  const load = useCallback(async () => {
    const current = begin();
    setFailed(false);
    const dates = view === "day" ? [date] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i));
    try {
      const list = await Promise.all(dates.map((d) => api.getManagerTimeline(d, venueId)));
      if (current()) setDays(list.map((t, i) => ({ date: dates[i], courts: (t.timeline.find((v) => v.venue_id === venueId) || t.timeline[0])?.courts || [] })));
    } catch {
      if (current()) setFailed(true);
    }
  }, [begin, view, date, venueId]);

  useEffect(() => {
    setDays(null);
    load();
  }, [load]);

  const courts = days?.find((d) => d.courts.length)?.courts || [];
  const weekCourt = courts.find((c) => c.court_id === court) || courts[0];
  // Colunas: quadras na visão do dia, dias da semana na visão semanal
  const columns = !days
    ? []
    : view === "day"
      ? days[0].courts.filter((c) => !court || c.court_id === court).map((c) => ({ key: c.court_id, title: c.court_name, courtId: c.court_id, courtName: c.court_name, slots: c.slots }))
      : days.map((d) => ({
          key: d.date,
          title: new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(`${d.date}T12:00:00Z`)),
          courtId: weekCourt?.court_id || "",
          courtName: weekCourt?.court_name || "",
          slots: d.courts.find((c) => c.court_id === weekCourt?.court_id)?.slots || [],
        }));
  const order = (s: ManagerSlot) => (Number(s.hour.slice(0, 2)) < 5 ? 24 : 0) + Number(s.hour.slice(0, 2)); // madrugada vem depois das 23h
  const hours = [...new Map(columns.flatMap((c) => c.slots).map((s) => [s.hour, s])).values()].sort((a, b) => order(a) - order(b));
  const nowWall = `${todayIn(timezone)}T${new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date())}`;

  const open = async (col: (typeof columns)[number], s: ManagerSlot) => {
    if (s.status === "AVAILABLE" && s.slot_start && s.slot_finish) setTarget({ venueId, courtId: col.courtId, courtName: col.courtName, start: s.slot_start, end: s.slot_finish, rate: s.hourly_rate });
    else if (s.status === "BLOCKED" && s.block_id) {
      if (!window.confirm(`Desbloquear ${s.hour} às ${s.end_hour}?`)) return;
      try {
        await api.deleteCourtBlock(venueId, col.courtId, s.block_id);
        notify("success", "Horário liberado.");
        load();
      } catch (e: any) {
        notify("error", e.message);
      }
    } else if (s.booking_id)
      setBooking({ id: s.booking_id, court: col.courtName, customer: s.customer_name, contact: s.customer_phone || s.customer_email, start: s.start_time || s.slot_start!, end: s.end_time || s.slot_finish!, type: s.booking_type, status: "CONFIRMED", paymentStatus: s.payment_status || "PENDING", amount: Number(s.total_amount || 0), recurrenceId: s.recurrence_id });
  };
  const done = (msg: string) => {
    setTarget(null);
    setBooking(null);
    notify("success", msg);
    load();
    onChange?.();
  };
  const [closing, setClosing] = useState(false);
  const step = view === "day" ? 1 : 7;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-xl border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
          <button className="p-3" aria-label="Anterior" onClick={() => setDate(addDays(date, -step))}><ChevronLeft className="h-4 w-4" /></button>
          <input type="date" aria-label="Data" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="min-h-[42px] bg-transparent text-sm font-semibold" />
          <button className="p-3" aria-label="Próximo" onClick={() => setDate(addDays(date, step))}><ChevronRight className="h-4 w-4" /></button>
        </div>
        <button className="btn-secondary" onClick={() => setDate(todayIn(timezone))}>Hoje</button>
        {([["day", "Dia"], ["week", "Semana"]] as const).map(([id, l]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)} className={cn("chip", view === id && "chip-active")}>{l}</button>)}
        {canClose && <button className="btn-secondary" onClick={() => setClosing(true)}>Fechar datas</button>}
        {courts.length > 1 && (
          <select aria-label="Quadra" value={view === "week" ? weekCourt?.court_id : court} onChange={(e) => setCourt(e.target.value)} className="field !w-auto max-w-full sm:ml-auto">
            {view === "day" && <option value="">Todas as quadras</option>}
            {courts.map((c) => <option key={c.court_id} value={c.court_id}>{c.court_name}</option>)}
          </select>
        )}
      </div>
      <p className="muted text-sm first-letter:uppercase">{view === "day" ? wallDateLong(`${date}T12:00:00Z`) : `Semana de ${wallDateLong(`${weekStart(date)}T12:00:00Z`)}`}</p>
      {failed ? (
        <Notice tone="danger">Não foi possível carregar a agenda. <button className="underline" onClick={load}>Tentar de novo</button></Notice>
      ) : !days ? (
        <Skeleton className="h-96" />
      ) : !hours.length ? (
        <div className="card"><EmptyState icon={CalendarX} title={courts.length ? "A arena não abre neste período" : "Nenhuma quadra ativa"} text="Ajuste em Quadras, horários e preços." /></div>
      ) : (
        <div className="card overflow-auto" style={{ maxHeight: "72vh" }}>
          <table className="w-full border-separate border-spacing-0" style={{ minWidth: 72 + columns.length * 132 }}>
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 w-[72px] border-b border-slate-200 bg-white p-2 text-left text-xs dark:border-slate-800 dark:bg-slate-900">Hora</th>
                {columns.map((c) => <th key={c.key} className="sticky top-0 z-10 border-b border-slate-200 bg-white p-2 text-left text-xs font-semibold dark:border-slate-800 dark:bg-slate-900">{c.title}</th>)}
              </tr>
            </thead>
            <tbody>
              {hours.map((h) => (
                <tr key={h.hour}>
                  <th className="sticky left-0 z-10 bg-white p-2 text-left align-top text-xs font-semibold tabular-nums dark:bg-slate-900">{h.hour}</th>
                  {columns.map((c) => {
                    const s = c.slots.find((x) => x.hour === h.hour);
                    return <td key={c.key} className="p-1 align-top">{s && <SlotCell slot={s} past={(s.slot_start || "").slice(0, 16) < nowWall} onClick={() => open(c, s)} />}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {closing && <Closures venueId={venueId} onClose={() => setClosing(false)} onChange={load} />}
      <NewBookingDialog target={target} onClose={() => setTarget(null)} onDone={done} />
      <BookingDialog booking={booking} onClose={() => setBooking(null)} onDone={done} />
    </div>
  );
}
