"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarSearch } from "lucide-react";
import { BookingDialog } from "@/components/manager/BookingDialogs";
import { Badge, EmptyState, Notice, Skeleton } from "@/components/ui";
import { api, VenueBooking } from "@/lib/api";
import { useLatest } from "@/lib/useLatest";
import { bookingState, formatCurrency, translateStatus, wallDate, wallRange } from "@/lib/utils";

const PAGE = 50;

/** Lista de reservas. Com `recurring`, mostra apenas séries semanais. */
export function Bookings({ venueId, recurring = false, notify }: { venueId: string; recurring?: boolean; notify: (t: "success" | "error", m: string) => void }) {
  const [filters, setFilters] = useState({ q: "", status: "", start_date: "", end_date: "" });
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; items: VenueBooking[] } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<VenueBooking | null>(null);

  const begin = useLatest();
  const load = useCallback(() => {
    const current = begin();
    setError("");
    return api.getVenueBookings({ venue_id: venueId, recurring: recurring || undefined, limit: PAGE, offset: page * PAGE, ...filters }).then((d) => { if (current()) setData(d); }).catch((e) => { if (current()) setError(e.message); });
  }, [begin, venueId, recurring, page, filters]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  const set = (k: keyof typeof filters, v: string) => {
    setPage(0);
    setFilters((f) => ({ ...f, [k]: v }));
  };

  return (
    <div className="space-y-4">
      {recurring && <p className="muted text-sm">Para criar uma série, abra a Agenda, escolha um horário livre e selecione Semanal.</p>}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_180px_160px_160px]">
        <input type="search" aria-label="Buscar" placeholder="Cliente, telefone ou código" className="field" value={filters.q} onChange={(e) => set("q", e.target.value)} />
        <select aria-label="Situação" className="field" value={filters.status} onChange={(e) => set("status", e.target.value)}><option value="">Todas as situações</option><option value="CONFIRMED">Confirmadas</option><option value="PENDING">Aguardando pagamento</option><option value="CANCELLED">Canceladas</option><option value="EXPIRED">Expiradas</option></select>
        <input type="date" aria-label="De" className="field" value={filters.start_date} onChange={(e) => set("start_date", e.target.value)} />
        <input type="date" aria-label="Até" className="field" value={filters.end_date} onChange={(e) => set("end_date", e.target.value)} />
      </div>
      {error ? <Notice tone="danger">{error}</Notice> : !data ? <Skeleton className="h-72" /> : (
        <div className="card overflow-hidden">
          {data.items.length === 0 ? <EmptyState icon={CalendarSearch} title={recurring ? "Nenhuma série recorrente" : "Nenhuma reserva encontrada"} /> : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead><tr><th>Cliente</th><th>Quadra</th><th>Data e horário</th><th>Origem</th><th>Situação</th><th className="text-right">Valor</th></tr></thead>
                <tbody>
                  {data.items.map((b) => {
                    const s = bookingState(b.status, b.payment_status);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-850">
                        <td><button className="text-left font-semibold hover:underline" onClick={() => setOpen(b)}>{b.customer_name || "Sem nome"}</button><span className="muted block text-xs">{b.code}</span></td>
                        <td>{b.court_name}</td>
                        <td className="tabular-nums">{wallDate(b.start_time)}<span className="muted block text-xs">{wallRange(b.start_time, b.end_time)}</span></td>
                        <td>{translateStatus(b.booking_type)}</td>
                        <td><Badge tone={s.tone}>{s.label}</Badge></td>
                        <td className="text-right font-medium tabular-nums">{formatCurrency(b.total_amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data.total > PAGE && (
            <div className="flex items-center justify-between p-4 text-sm">
              <button className="btn-secondary" disabled={!page} onClick={() => setPage(page - 1)}>Anterior</button>
              <span className="muted">{page * PAGE + 1} a {Math.min((page + 1) * PAGE, data.total)} de {data.total}</span>
              <button className="btn-secondary" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Próxima</button>
            </div>
          )}
        </div>
      )}
      <BookingDialog
        booking={open && { id: open.id, court: open.court_name, customer: open.customer_name, contact: open.customer_contact, start: open.start_time, end: open.end_time, type: open.booking_type, status: open.status, paymentStatus: open.payment_status, method: open.payment_method, amount: open.total_amount, recurrenceId: open.recurrence_id, notes: open.notes }}
        onClose={() => setOpen(null)}
        onDone={(m) => { setOpen(null); notify("success", m); load(); }}
      />
    </div>
  );
}
