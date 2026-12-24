"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, MapPin, Search, SearchX, WifiOff } from "lucide-react";
import { SafeImage } from "@/components/SafeImage";
import { EmptyState, Skeleton } from "@/components/ui";
import { api, Venue } from "@/lib/api";
import { cn, formatCurrency, todayIn, translateSportType } from "@/lib/utils";

const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const sportsOf = (v: Venue) => [...new Set(v.courts.flatMap((c) => (c.sport_types?.length ? c.sport_types : [c.sport_type])).map(translateSportType))];
const minPrice = (v: Venue) => {
  const rates = v.courts.map((c) => Number(c.default_hourly_rate) * (1 - Number(c.discount_percentage || 0) / 100)).filter((n) => n > 0);
  return rates.length ? Math.min(...rates) : null;
};

function VenueCard({ venue, freeToday }: { venue: Venue; freeToday?: number }) {
  const price = minPrice(venue);
  return (
    <Link href={`/schedule?venue=${venue.slug}`} className="card group flex flex-col overflow-hidden transition-colors hover:border-emerald-600">
      <div className="relative aspect-[16/9] overflow-hidden">
        <SafeImage src={venue.cover_image_url} alt={`Foto da ${venue.name}`} variant="venue" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
            <SafeImage src={venue.logo_url} alt={`Logo da ${venue.name}`} variant="logo" compact />
          </div>
          <div className="min-w-0">
            <h3 className="truncate font-bold">{venue.name}</h3>
            <p className="muted flex items-center gap-1 text-sm">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{[venue.neighborhood, `${venue.city}/${venue.state}`].filter(Boolean).join(", ")}</span>
            </p>
          </div>
        </div>
        <p className="muted mt-3 text-sm">{sportsOf(venue).join(", ") || "Modalidades não informadas"}</p>
        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <div>
            {price !== null && (
              <p className="text-sm">
                <span className="muted">A partir de </span>
                <strong className="text-base">{formatCurrency(price)}</strong>
                <span className="muted">/hora</span>
              </p>
            )}
            {freeToday !== undefined && (
              <p className={cn("mt-0.5 text-sm font-medium", freeToday ? "text-emerald-700 dark:text-emerald-400" : "muted")}>
                {freeToday ? `${freeToday} ${freeToday === 1 ? "horário livre" : "horários livres"} hoje` : "Sem horários livres hoje"}
              </p>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            Reservar <ArrowRight className="h-4 w-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function HomePage() {
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [free, setFree] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [sport, setSport] = useState("");
  const [city, setCity] = useState("");

  const load = () => {
    setFailed(false);
    setVenues(null);
    api
      .getVenues()
      .then((list) => {
        setVenues(list);
        // Disponibilidade real do dia, apenas para as primeiras arenas listadas
        list.slice(0, 9).forEach((v) =>
          api
            .getVenueSchedule(v.slug, todayIn(v.timezone))
            .then((s) => setFree((f) => ({ ...f, [v.id]: s.courts.reduce((n, c) => n + c.slots.filter((x) => x.is_available).length, 0) })))
            .catch(() => {})
        );
      })
      .catch(() => setFailed(true));
  };
  useEffect(load, []);

  const cities = useMemo(() => [...new Set((venues || []).map((v) => `${v.city}/${v.state}`))].sort(), [venues]);
  const sports = useMemo(() => [...new Set((venues || []).flatMap(sportsOf))].sort(), [venues]);
  const results = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    return (venues || []).filter((v) => {
      const text = normalize([v.name, v.neighborhood, v.city, v.state, ...sportsOf(v)].join(" "));
      return words.every((w) => text.includes(w)) && (!sport || sportsOf(v).includes(sport)) && (!city || `${v.city}/${v.state}` === city);
    });
  }, [venues, query, sport, city]);

  return (
    <>
      <section className="relative overflow-hidden bg-emerald-900 text-white">
        {/* Linhas de quadra: círculo central e linha do meio */}
        <svg aria-hidden viewBox="0 0 800 400" className="absolute -right-40 top-0 h-full opacity-[0.14]" fill="none" stroke="currentColor" strokeWidth="3">
          <rect x="60" y="30" width="680" height="340" />
          <path d="M400 30V370M60 130H150V270H60M740 130H650V270H740" />
          <circle cx="400" cy="200" r="70" />
        </svg>
        <div className="container-page relative py-14 sm:py-20">
          <h1 className="max-w-2xl text-3xl font-extrabold tracking-tight sm:text-5xl">Reserve sua quadra e entre em jogo</h1>
          <p className="mt-4 max-w-xl text-base text-emerald-100 sm:text-lg">Veja os horários livres das arenas e reserve online, sem trocar mensagens.</p>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              document.getElementById("arenas")?.scrollIntoView();
            }}
            className="mt-8 grid max-w-3xl gap-2 rounded-2xl bg-white p-2 dark:bg-slate-900 sm:grid-cols-[1fr_200px_auto]"
          >
            <label className="relative block">
              <span className="sr-only">Buscar por arena, bairro, cidade ou modalidade</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Arena, bairro ou modalidade" className="field !min-h-[48px] !pl-11" />
            </label>
            <label>
              <span className="sr-only">Cidade</span>
              <select value={city} onChange={(e) => setCity(e.target.value)} className="field !min-h-[48px]">
                <option value="">Todas as cidades</option>
                {cities.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <button className="btn-primary !min-h-[48px] px-6">Buscar</button>
          </form>
        </div>
      </section>

      <section id="arenas" className="container-page scroll-mt-20 py-10 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-2xl font-bold tracking-tight">Arenas disponíveis</h2>
          {venues && <p className="muted text-sm" aria-live="polite">{results.length} {results.length === 1 ? "arena encontrada" : "arenas encontradas"}</p>}
        </div>
        {sports.length > 1 && (
          <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-2" role="group" aria-label="Filtrar por modalidade">
            {["", ...sports].map((s) => (
              <button key={s || "todas"} type="button" aria-pressed={sport === s} onClick={() => setSport(s)} className={cn("chip", sport === s && "chip-active")}>{s || "Todas"}</button>
            ))}
          </div>
        )}
        <div className="mt-6">
          {failed ? (
            <div className="card"><EmptyState icon={WifiOff} title="Não foi possível carregar as arenas" text="Verifique sua conexão e tente de novo." action={<button className="btn-primary" onClick={load}>Tentar de novo</button>} /></div>
          ) : !venues ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-80" />)}</div>
          ) : results.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={SearchX}
                title={venues.length ? "Nenhuma arena corresponde à busca" : "Ainda não há arenas publicadas"}
                action={venues.length > 0 && <button className="btn-secondary" onClick={() => { setQuery(""); setSport(""); setCity(""); }}>Limpar filtros</button>}
              />
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{results.map((v) => <VenueCard key={v.id} venue={v} freeToday={free[v.id]} />)}</div>
          )}
        </div>
      </section>

      <section className="container-page">
        <div className="card flex flex-col gap-6 p-6 sm:p-10 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight">Tem uma arena?</h2>
            <p className="muted mt-2">Receba reservas online, organize a agenda das quadras e acompanhe os recebimentos em um só painel.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href="/cadastrar-arena" className="btn-primary">Cadastrar arena</Link>
            <Link href="/sobre" className="btn-secondary">Conhecer recursos e planos</Link>
          </div>
        </div>
      </section>
    </>
  );
}
