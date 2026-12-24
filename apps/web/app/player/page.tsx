"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, LifeBuoy, Mail, Printer, WifiOff } from "lucide-react";
import { Voucher } from "@/components/Voucher";
import { Badge, EmptyState, Modal, Notice, Skeleton } from "@/components/ui";
import { api, Booking, getStoredUser, User } from "@/lib/api";
import { bookingState, cn, formatCurrency, getOfficialSupportWhatsAppUrl, paymentMethodLabel, translateSportType, wallDate, wallRange } from "@/lib/utils";

const TABS = [["upcoming", "Próximas"], ["history", "Histórico"], ["profile", "Meus dados"]] as const;

export default function PlayerPage() {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("upcoming");
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [me, setMe] = useState<User | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [list, user] = await Promise.all([api.getMyBookings(), api.getMe()]);
      setBookings(list);
      setMe(user);
    } catch (e: any) {
      if (e.status === 401) router.replace("/login?redirect=/player");
      else setFailed(true);
    }
  }, [router]);

  useEffect(() => {
    if (!getStoredUser()) router.replace("/login?redirect=/player");
    else load();
  }, [load, router]);

  // Comparação no relógio da arena: horas gravadas como "hora local com rótulo UTC"
  const nowWall = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();
  const isUpcoming = (b: Booking) => ["PENDING", "CONFIRMED"].includes(b.status) && b.end_time > nowWall;
  const upcoming = (bookings || []).filter(isUpcoming).sort((a, b) => a.start_time.localeCompare(b.start_time));
  const history = (bookings || []).filter((b) => !isUpcoming(b)).sort((a, b) => b.start_time.localeCompare(a.start_time));
  const list = tab === "upcoming" ? upcoming : history;

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      setNotice({ tone: "success", text: await action() });
      await load();
      setOpen(null);
    } catch (e: any) {
      setNotice({ tone: "danger", text: e.message });
      setOpen(null);
    } finally {
      setBusy(false);
    }
  };

  const cancel = (b: Booking) => {
    const paid = b.payment_status === "PAID";
    if (!window.confirm(paid ? "Cancelar esta reserva paga? O reembolso será analisado pela arena conforme as regras dela." : "Cancelar esta reserva?")) return;
    run(async () => {
      await api.cancelBooking(b.id);
      return paid ? "Reserva cancelada. O reembolso está em análise pela arena." : "Reserva cancelada.";
    });
  };

  return (
    <div className="container-page max-w-4xl py-8">
      <h1 className="text-2xl font-extrabold tracking-tight">{me ? `Olá, ${me.full_name.split(" ")[0]}` : "Minhas reservas"}</h1>
      <div role="tablist" aria-label="Conta" className="mt-5 flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn("chip", tab === id && "chip-active")}>{label}</button>
        ))}
      </div>
      <div className="mt-5 space-y-4">
        {notice && <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice>}
        {failed ? (
          <div className="card"><EmptyState icon={WifiOff} title="Não foi possível carregar sua conta" action={<button className="btn-primary" onClick={load}>Tentar de novo</button>} /></div>
        ) : !bookings || !me ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-28" />)
        ) : tab === "profile" ? (
          <div className="card p-6">
            <dl className="grid gap-5 text-sm sm:grid-cols-2">
              {[["Nome", me.full_name], ["E-mail", me.email], ["Telefone", me.phone || "Não informado"]].map(([k, v]) => <div key={k}><dt className="muted">{k}</dt><dd className="mt-0.5 break-words font-medium">{v}</dd></div>)}
            </dl>
            <a href={getOfficialSupportWhatsAppUrl("Olá, preciso atualizar meus dados no ArenaGo.")} target="_blank" rel="noopener noreferrer" className="btn-secondary mt-6"><LifeBuoy className="h-4 w-4" /> Pedir alteração ao suporte</a>
          </div>
        ) : list.length === 0 ? (
          <div className="card"><EmptyState icon={CalendarDays} title={tab === "upcoming" ? "Você não tem reservas futuras" : "Seu histórico está vazio"} action={<Link href="/" className="btn-primary">Buscar arenas</Link>} /></div>
        ) : (
          list.map((b) => {
            const state = bookingState(b.status, b.payment_status);
            return (
              <button key={b.id} type="button" onClick={() => setOpen(b)} className="card flex w-full flex-col gap-3 p-5 text-left transition-colors hover:border-emerald-600 sm:flex-row sm:items-center">
                <div className="flex-1">
                  <p className="font-semibold">{b.venue_name}</p>
                  <p className="muted text-sm">{[b.court_name, b.sport_type && translateSportType(b.sport_type)].filter(Boolean).join(" · ")}</p>
                  <p className="mt-1.5 text-sm font-medium tabular-nums">{wallDate(b.start_time)}, {wallRange(b.start_time, b.end_time)}</p>
                </div>
                <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end"><Badge tone={state.tone}>{state.label}</Badge><span className="text-sm font-semibold tabular-nums">{formatCurrency(b.total_amount)}</span></div>
              </button>
            );
          })
        )}
      </div>

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.status === "CONFIRMED" || open?.status === "COMPLETED" ? "Voucher" : "Detalhes da reserva"}>
        {open && (
          <>
            <Voucher data={{ id: open.id, venue: open.venue_name || "", court: open.court_name || "", address: open.venue_address, sport: open.sport_type, start: open.start_time, end: open.end_time, amount: open.total_amount, method: open.payment_method, status: open.status, paymentStatus: open.payment_status }} />
            {open.status === "CANCELLED" && open.payment_status === "PAID" && <div className="mt-4"><Notice tone="warning">O pagamento por {paymentMethodLabel(open.payment_method)} foi recebido e o reembolso está em análise pela arena.</Notice></div>}
            <div className="mt-4 grid gap-2">
              {open.status === "CONFIRMED" && (
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn-secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Imprimir</button>
                  <button className="btn-secondary" disabled={busy} onClick={() => run(async () => (await api.sendBookingConfirmationEmail(open.id)).message)}><Mail className="h-4 w-4" /> Enviar e-mail</button>
                </div>
              )}
              <a className="btn-ghost" target="_blank" rel="noopener noreferrer" href={getOfficialSupportWhatsAppUrl(`Olá, preciso de ajuda com a reserva AG-${open.id.slice(0, 8).toUpperCase()}.`)}><LifeBuoy className="h-4 w-4" /> Suporte</a>
              {isUpcoming(open) && open.start_time > nowWall && <button className="btn text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50" disabled={busy} onClick={() => cancel(open)}>Cancelar reserva</button>}
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
