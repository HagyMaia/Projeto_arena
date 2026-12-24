"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { CalendarX, ChevronLeft, ChevronRight, Clock, MapPin, MessageCircle, X } from "lucide-react";
import { SafeImage } from "@/components/SafeImage";
import { Badge, EmptyState, Modal, Notice, Skeleton, Spinner } from "@/components/ui";
import { api, CourtScheduleSlot, Venue, VenueScheduleResponse } from "@/lib/api";
import { addDays, cn, formatCurrency, formatWhatsAppUrl, todayIn, translateSportType, translateSurface, wallDateLong, wallRange, wallTime } from "@/lib/utils";

type Period = "" | "manha" | "tarde" | "noite";
const PERIODS: [Period, string][] = [["", "Dia inteiro"], ["manha", "Manhã"], ["tarde", "Tarde"], ["noite", "Noite"]];

const periodOf = (slot: CourtScheduleSlot, day: string): Period => {
  if (slot.start_time.slice(0, 10) > day) return "noite"; // horários após a meia-noite
  const h = Number(slot.start_time.slice(11, 13));
  return h < 12 ? "manha" : h < 18 ? "tarde" : "noite";
};

const slotState = (s: CourtScheduleSlot) =>
  s.is_available ? "Livre" : s.is_blocked ? "Bloqueado" : s.is_booked ? "Reservado" : "Encerrado";

function parseAmenities(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (Array.isArray(list)) return list.map(String);
  } catch {}
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function ArenaPage() {
  const params = useSearchParams();
  const router = useRouter();
  const slug = params.get("venue") || "";
  const [venue, setVenue] = useState<Venue | null>(null);
  const [gallery, setGallery] = useState<string[]>([]);
  const [whatsapp, setWhatsapp] = useState("");
  const [error, setError] = useState("");
  const [today, setToday] = useState("");
  const [date, setDate] = useState("");
  const [schedule, setSchedule] = useState<VenueScheduleResponse | null>(null);
  const [scheduleError, setScheduleError] = useState("");
  const [reload, setReload] = useState(0);
  const [courtId, setCourtId] = useState("");
  const [sport, setSport] = useState("");
  const [period, setPeriod] = useState<Period>("");
  const [selection, setSelection] = useState<{ courtId: string; slots: CourtScheduleSlot[] } | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);

  useEffect(() => {
    if (!slug) {
      router.replace("/");
      return;
    }
    api
      .getVenue(slug)
      .then((v) => {
        setVenue(v);
        const t = todayIn(v.timezone);
        setToday(t);
        const wanted = params.get("date");
        setDate(wanted && wanted >= t ? wanted : t);
        document.title = `${v.name} | ArenaGo`;
      })
      .catch((e) => setError(e.status === 404 ? "Esta arena não está disponível no momento." : "Não foi possível carregar a arena."));
    api.getPublicVenueGallery(slug).then((g) => setGallery(g.map((i) => i.url))).catch(() => {});
    api
      .getVenueWhatsAppContacts(slug)
      .then((list) => setWhatsapp((list.find((c) => c.is_primary) || list[0])?.phone_number || ""))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    if (!date || !slug) return;
    let alive = true;
    setSchedule(null);
    setSelection(null);
    setScheduleError("");
    api
      .getVenueSchedule(slug, date)
      .then((s) => alive && setSchedule(s))
      .catch(() => alive && setScheduleError("Não foi possível carregar os horários deste dia."));
    return () => {
      alive = false;
    };
  }, [slug, date, reload]);

  const photos = useMemo(() => {
    if (!venue) return [];
    const courtPhotos = venue.courts.flatMap((c) => [c.primary_image_url, ...(c.images || []).map((i) => (typeof i === "string" ? i : i.image_url))]);
    return [...new Set([venue.cover_image_url, ...gallery, ...courtPhotos].filter((u): u is string => Boolean(u)))];
  }, [venue, gallery]);

  const courtSports = (id: string, fallback: string) => {
    const c = venue?.courts.find((x) => x.id === id);
    return c?.sport_types?.length ? c.sport_types : [c?.sport_type || fallback];
  };
  const sports = useMemo(() => [...new Set((venue?.courts || []).flatMap((c) => (c.sport_types?.length ? c.sport_types : [c.sport_type])))], [venue]);
  const courts = (schedule?.courts || []).filter((c) => (!courtId || c.court_id === courtId) && (!sport || courtSports(c.court_id, c.sport_type).includes(sport)));
  const days = useMemo(() => (today ? Array.from({ length: 30 }, (_, i) => addDays(today, i)) : []), [today]);

  /** A seleção é sempre um intervalo contínuo: é assim que a reserva é gravada. */
  const toggle = (court: string, slot: CourtScheduleSlot) => {
    setSelection((cur) => {
      if (!cur || cur.courtId !== court) return { courtId: court, slots: [slot] };
      const list = cur.slots;
      const at = list.findIndex((s) => s.start_time === slot.start_time);
      if (at >= 0) {
        const next = at === 0 ? list.slice(1) : list.slice(0, at);
        return next.length ? { courtId: court, slots: next } : null;
      }
      if (slot.start_time === list[list.length - 1].end_time) return { courtId: court, slots: [...list, slot] };
      if (slot.end_time === list[0].start_time) return { courtId: court, slots: [slot, ...list] };
      return { courtId: court, slots: [slot] };
    });
  };

  if (error)
    return (
      <div className="container-page py-16">
        <div className="card"><EmptyState icon={CalendarX} title={error} action={<Link href="/" className="btn-primary">Ver outras arenas</Link>} /></div>
      </div>
    );
  if (!venue) return <Spinner label="Carregando arena" />;

  const address = [venue.address_street && `${venue.address_street}, ${venue.address_number || "s/n"}`, venue.neighborhood, `${venue.city}/${venue.state}`].filter(Boolean).join(", ");
  const amenities = parseAmenities(venue.amenities);
  const selectedCourt = schedule?.courts.find((c) => c.court_id === selection?.courtId);
  const first = selection?.slots[0];
  const last = selection?.slots[selection.slots.length - 1];
  const total = selection?.slots.reduce((n, s) => n + Number(s.hourly_rate), 0) || 0;

  const proceed = () => {
    if (!selection || !first || !last) return;
    const q = new URLSearchParams({ venue: venue.slug, court: selection.courtId, date, start: first.start_time, end: last.end_time });
    if (sport) q.set("sport", sport);
    router.push(`/checkout?${q}`);
  };

  return (
    <div className="container-page pb-40 pt-6 lg:pb-16">
      <Link href="/" className="muted inline-flex items-center gap-1 text-sm font-medium hover:text-emerald-700"><ChevronLeft className="h-4 w-4" /> Arenas</Link>

      <div className={cn("mt-4 grid gap-2 overflow-hidden rounded-2xl", photos.length > 1 && "md:grid-cols-[2fr_1fr]")}>
        <button type="button" disabled={!photos.length} onClick={() => setPhoto(0)} aria-label="Abrir fotos" className="aspect-[16/9] max-h-[380px] w-full overflow-hidden md:aspect-auto md:h-[320px]">
          <SafeImage src={photos[0]} alt={`Foto da ${venue.name}`} variant="venue" eager />
        </button>
        {photos.length > 1 && (
          <div className="hidden gap-2 md:grid">
            {photos.slice(1, 3).map((url, i) => (
              <button key={url} type="button" onClick={() => setPhoto(i + 1)} aria-label={`Abrir foto ${i + 2}`} className="relative h-full min-h-0 overflow-hidden" style={{ maxHeight: photos.length > 2 ? 156 : 320 }}>
                <SafeImage src={url} alt={`Foto ${i + 2} da ${venue.name}`} variant="venue" />
                {i === 1 && photos.length > 3 && <span className="absolute inset-0 flex items-center justify-center bg-black/50 font-semibold text-white">+{photos.length - 3} fotos</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-5 sm:flex-row sm:items-start">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700"><SafeImage src={venue.logo_url} alt={`Logo da ${venue.name}`} variant="logo" /></div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{venue.name}</h1>
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer" className="muted mt-1 inline-flex items-start gap-1.5 text-sm hover:text-emerald-700">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {address}
          </a>
          {venue.description && <p className="mt-3 max-w-3xl text-sm leading-relaxed">{venue.description}</p>}
          {amenities.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{amenities.map((a) => <Badge key={a}>{a}</Badge>)}</div>}
        </div>
        {(whatsapp || venue.phone) && (
          <a href={formatWhatsAppUrl(whatsapp || venue.phone, `Olá! Vim pelo ArenaGo e gostaria de informações sobre a ${venue.name}.`)} target="_blank" rel="noopener noreferrer" className="btn-secondary shrink-0">
            <MessageCircle className="h-4 w-4" /> Falar com a arena
          </a>
        )}
      </div>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1fr_320px]">
        <section aria-label="Horários" className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Escolha o horário</h2>
            <label className="text-sm">
              <span className="sr-only">Escolher outra data</span>
              <input type="date" min={today} value={date} onChange={(e) => e.target.value >= today && setDate(e.target.value)} className="field" />
            </label>
          </div>
          <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-2" role="group" aria-label="Dias">
            {days.map((d) => {
              const label = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short" }).format(new Date(`${d}T12:00:00Z`)).replace(".", "");
              return (
                <button key={d} type="button" aria-pressed={d === date} aria-label={wallDateLong(`${d}T12:00:00Z`)} onClick={() => setDate(d)} className={cn("flex h-[68px] w-[60px] shrink-0 flex-col items-center justify-center rounded-xl border text-sm", d === date ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-200 bg-white hover:border-emerald-600 dark:border-slate-800 dark:bg-slate-900")}>
                  <span className="text-xs">{d === today ? "hoje" : label}</span>
                  <span className="text-lg font-bold">{d.slice(8)}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {venue.courts.length > 1 && (
              <select aria-label="Quadra" value={courtId} onChange={(e) => setCourtId(e.target.value)} className="field !w-auto max-w-full">
                <option value="">Todas as quadras</option>
                {venue.courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {sports.length > 1 && (
              <select aria-label="Modalidade" value={sport} onChange={(e) => setSport(e.target.value)} className="field !w-auto">
                <option value="">Todas as modalidades</option>
                {sports.map((s) => <option key={s} value={s}>{translateSportType(s)}</option>)}
              </select>
            )}
            <select aria-label="Período" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="field !w-auto">
              {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>

          <div className="mt-6 space-y-5">
            {scheduleError ? (
              <Notice tone="danger">{scheduleError} <button className="underline" onClick={() => setReload((n) => n + 1)}>Tentar de novo</button></Notice>
            ) : !schedule ? (
              [0, 1].map((i) => <Skeleton key={i} className="h-56" />)
            ) : courts.length === 0 ? (
              <div className="card"><EmptyState icon={CalendarX} title="Nenhuma quadra com esses filtros" action={<button className="btn-secondary" onClick={() => { setCourtId(""); setSport(""); }}>Limpar filtros</button>} /></div>
            ) : (
              courts.map((court) => {
                const slots = court.slots.filter((s) => !period || periodOf(s, date) === period);
                const info = venue.courts.find((c) => c.id === court.court_id);
                return (
                  <article key={court.court_id} className="card overflow-hidden">
                    <div className="flex gap-4 p-4 sm:p-5">
                      {info?.primary_image_url && <div className="hidden h-16 w-24 shrink-0 overflow-hidden rounded-xl sm:block"><SafeImage src={info.primary_image_url} alt={court.court_name} variant="court" compact /></div>}
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold">{court.court_name}</h3>
                        <p className="muted text-sm">{[courtSports(court.court_id, court.sport_type).map(translateSportType).join(", "), translateSurface(court.surface), court.is_indoor ? "coberta" : "descoberta"].join(" · ")}</p>
                      </div>
                      {court.promo_badge && <Badge tone="success">{court.promo_badge}</Badge>}
                    </div>
                    {slots.length === 0 ? (
                      <p className="muted border-t border-slate-100 p-5 text-sm dark:border-slate-800">{court.slots.length ? "Sem horários neste período." : "A arena não abre neste dia."}</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 p-4 dark:border-slate-800 sm:grid-cols-3 sm:p-5 xl:grid-cols-4">
                        {slots.map((s) => {
                          const picked = selection?.courtId === court.court_id && selection.slots.some((x) => x.start_time === s.start_time);
                          return (
                            <button
                              key={s.start_time}
                              type="button"
                              disabled={!s.is_available}
                              aria-pressed={picked}
                              onClick={() => toggle(court.court_id, s)}
                              className={cn(
                                "min-h-[64px] rounded-xl border px-3 py-2 text-left text-sm transition-colors",
                                picked
                                  ? "border-emerald-700 bg-emerald-700 text-white"
                                  : s.is_available
                                    ? "border-slate-300 hover:border-emerald-600 hover:bg-emerald-50 dark:border-slate-700 dark:hover:bg-emerald-950"
                                    : "cursor-not-allowed border-transparent bg-slate-100 text-slate-500 dark:bg-slate-850 dark:text-slate-400"
                              )}
                            >
                              <span className={cn("block font-semibold tabular-nums", !s.is_available && "line-through")}>{wallRange(s.start_time, s.end_time)}</span>
                              <span className="mt-0.5 block text-xs">
                                {picked ? "Selecionado" : s.is_available ? (
                                  <>
                                    {s.has_discount && <s className="mr-1 opacity-70">{formatCurrency(s.original_rate)}</s>}
                                    {formatCurrency(s.hourly_rate)}
                                  </>
                                ) : slotState(s)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>

          <section className="mt-10">
            <h2 className="text-lg font-bold">Regras de cancelamento</h2>
            <p className="muted mt-2 whitespace-pre-line text-sm">{venue.cancellation_rules?.trim() || "A arena ainda não publicou suas regras de cancelamento. Consulte a arena antes de pagar."}</p>
          </section>
        </section>

        <aside className={cn("lg:sticky lg:top-24 lg:block", selection ? "fixed inset-x-0 bottom-0 z-30 lg:static lg:z-auto" : "hidden")}>
          <div className="card rounded-b-none p-4 shadow-overlay sm:p-5 lg:rounded-2xl lg:shadow-card">
            {!selection || !first || !last ? (
              <div className="flex items-center gap-3 text-sm"><Clock className="h-5 w-5 shrink-0 text-emerald-600" /><span className="muted">Selecione um ou mais horários seguidos para ver o resumo.</span></div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{selectedCourt?.court_name}</p>
                    <p className="muted text-sm"><span className="capitalize">{wallDateLong(first.start_time)}</span>, {wallTime(first.start_time)} às {wallTime(last.end_time)}</p>
                  </div>
                  <button type="button" aria-label="Limpar seleção" onClick={() => setSelection(null)} className="-m-2 p-2"><X className="h-5 w-5" /></button>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
                  <span className="muted text-sm">{selection.slots.length} {selection.slots.length === 1 ? "hora" : "horas"}</span>
                  <strong className="text-lg tabular-nums">{formatCurrency(total)}</strong>
                </div>
                <button type="button" onClick={proceed} className="btn-primary mt-3 w-full">Continuar</button>
              </>
            )}
          </div>
        </aside>
      </div>

      <Modal open={photo !== null} onClose={() => setPhoto(null)} title={`Fotos da ${venue.name}`} wide>
        {photo !== null && (
          <>
            <SafeImage src={photos[photo]} alt={`Foto ${photo + 1}`} variant="venue" className="max-h-[65vh] w-full rounded-xl object-contain" />
            {photos.length > 1 && (
              <div className="mt-4 flex items-center justify-between">
                <button className="btn-secondary" aria-label="Foto anterior" onClick={() => setPhoto((photo + photos.length - 1) % photos.length)}><ChevronLeft className="h-4 w-4" /></button>
                <span className="muted text-sm">{photo + 1} de {photos.length}</span>
                <button className="btn-secondary" aria-label="Próxima foto" onClick={() => setPhoto((photo + 1) % photos.length)}><ChevronRight className="h-4 w-4" /></button>
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}

export default function SchedulePage() {
  return <Suspense fallback={<Spinner />}><ArenaPage /></Suspense>;
}
