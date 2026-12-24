"use client";

import { ReactNode, useCallback, useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { Notice, Skeleton } from "@/components/ui";
import { api, CourtDetail, ManagerAnalyticsKPICard, ManagerAnalyticsResponse } from "@/lib/api";
import { useLatest } from "@/lib/useLatest";
import { cn, downloadCsv, formatCurrency, STANDARD_SPORT_OPTIONS } from "@/lib/utils";

type Period = "today" | "week" | "month" | "year" | "custom";
const PERIODS: [Period, string][] = [["today", "Hoje"], ["week", "7 dias"], ["month", "30 dias"], ["year", "12 meses"], ["custom", "Personalizado"]];
const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function Kpi({ label, kpi, invert, compare }: { label: string; kpi: ManagerAnalyticsKPICard; invert?: boolean; compare: boolean }) {
  const g = kpi.growth_percentage;
  const good = invert ? g < 0 : g > 0;
  return (
    <div className="card p-4 sm:p-5">
      <p className="muted text-sm">{label}</p>
      <p className="mt-1.5 text-xl font-bold sm:text-2xl">{kpi.formatted_value.endsWith("%") ? kpi.formatted_value.replace(".", ",") : kpi.formatted_value}</p>
      {compare && <p className={cn("mt-1 text-xs", kpi.previous_value && g ? (good ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-300") : "muted")}>{kpi.previous_value ? `${g > 0 ? "+" : ""}${g.toLocaleString("pt-BR")}% no período` : "Sem base anterior"}</p>}
    </div>
  );
}

/** Gráfico com a mesma informação disponível em tabela. */
function Panel({ title, head, rows, children }: { title: string; head: string[]; rows: (string | number)[][]; children: ReactNode }) {
  const [table, setTable] = useState(false);
  return (
    <section className="card min-w-0 break-inside-avoid p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-bold">{title}</h2>
        {rows.length > 0 && <button className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400 print:hidden" onClick={() => setTable(!table)}>{table ? "Ver gráfico" : "Ver tabela"}</button>}
      </div>
      {!rows.length ? <p className="muted py-8 text-center text-sm">Sem dados neste período.</p> : table ? (
        <div className="max-h-72 overflow-auto"><table className="table-base !min-w-0"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="tabular-nums">{c}</td>)}</tr>)}</tbody></table></div>
      ) : children}
    </section>
  );
}

/** Colunas ao longo do tempo: série única, eixo desde zero e detalhe no foco ou no cursor. */
function Columns({ data, format }: { data: { label: string; value: number }[]; format: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const every = Math.ceil(data.length / 6);
  return (
    <div onMouseLeave={() => setHover(null)}>
      <p className="mb-2 h-5 text-sm" aria-live="polite">{hover === null ? <span className="muted">Máximo: {format(max)}</span> : <><strong>{format(data[hover].value)}</strong> <span className="muted">{data[hover].label}</span></>}</p>
      <div className="flex h-44 items-stretch border-b border-slate-300 dark:border-slate-700">
        {data.map((d, i) => (
          <button key={i} type="button" aria-label={`${d.label}: ${format(d.value)}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} className="flex min-w-0 flex-1 items-end justify-center px-px">
            <span className={cn("block w-full max-w-[24px] rounded-t bg-emerald-600 dark:bg-emerald-500", hover !== null && hover !== i && "opacity-50")} style={{ height: d.value ? `max(2px, ${(d.value / max) * 100}%)` : 0 }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex overflow-hidden">{data.map((d, i) => <span key={i} className="muted min-w-0 flex-1 whitespace-nowrap text-xs">{i % every === 0 ? d.label : ""}</span>)}</div>
    </div>
  );
}

function Bars({ data }: { data: { label: string; value: number; text: string }[] }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <ul className="space-y-3.5">
      {data.map((d) => (
        <li key={d.label} title={`${d.label}: ${d.text}`}>
          <div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate">{d.label}</span><span className="shrink-0 font-medium tabular-nums">{d.text}</span></div>
          <div className="h-2"><div className="h-full rounded-r bg-emerald-600 dark:bg-emerald-500" style={{ width: `${(d.value / max) * 100}%`, minWidth: d.value ? 2 : 0 }} /></div>
        </li>
      ))}
    </ul>
  );
}

export default function ManagerAnalyticsDashboard({ venueId }: { venueId: string }) {
  const [period, setPeriod] = useState<Period>("month");
  const [range, setRange] = useState({ start: "", end: "" });
  const [filters, setFilters] = useState({ court_id: "", sport_type: "", payment_method: "" });
  const [data, setData] = useState<ManagerAnalyticsResponse | null>(null);
  const [courts, setCourts] = useState<CourtDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.getCurrentCourts(venueId).then(setCourts).catch(() => setCourts([]));
  }, [venueId]);
  const begin = useLatest();
  const load = useCallback(async () => {
    const current = begin();
    if (period === "custom" && !(range.start && range.end && range.start <= range.end)) return;
    setLoading(true);
    setError("");
    try {
      const next = await api.getManagerAnalytics({ venue_id: venueId, period, start_date: period === "custom" ? range.start : undefined, end_date: period === "custom" ? range.end : undefined, court_id: filters.court_id || undefined, sport_type: filters.sport_type || undefined, payment_method: filters.payment_method || undefined, compare_previous: true });
      if (current()) setData(next);
    } catch (e: any) {
      if (current()) setError(e.message);
    } finally {
      if (current()) setLoading(false);
    }
  }, [begin, venueId, period, range, filters]);
  useEffect(() => {
    load();
  }, [load]);

  const k = data?.kpis;
  const c = data?.charts;
  const kpis: [string, ManagerAnalyticsKPICard, boolean?][] = k ? [
    ["Faturamento bruto", k.gross_revenue], ["Faturamento líquido", k.net_revenue], ["Reservas confirmadas", k.confirmed_bookings], ["Ocupação", k.occupancy_rate],
    ["Ticket médio", k.average_ticket], ["Taxas Mercado Pago", k.mercadopago_fees, true], ["Comissão ArenaGo", k.arenago_commissions, true], ["Reembolsos", k.refunds_total, true],
    ["Reservas canceladas", k.cancelled_bookings, true], ["Clientes novos", k.new_customers], ["Clientes recorrentes", k.recurring_customers],
  ] : [];
  const exportCsv = () => data && c && downloadCsv(`indicadores-${data.start_date}-a-${data.end_date}.csv`, [
    ["Arena", data.venue_name], ["Período", `${data.start_date} a ${data.end_date}`], [],
    ["Indicador", "Atual", "Anterior"], ...kpis.map(([l, x]) => [l, x.value, x.previous_value]), [],
    ["Data", "Bruto", "Líquido", "Reembolsos"], ...c.revenue_evolution.map((r) => [r.date, r.gross, r.net, r.refunds]), [],
    ["Quadra", "Reservas", "Horas", "Receita"], ...c.court_ranking.map((r) => [r.court_name, r.bookings_count, r.hours_used, r.revenue]), [],
    ["Forma de pagamento", "Transações", "Total"], ...c.payment_methods.map((r) => [r.label, r.count, r.total_amount]),
  ]);
  const heat = c?.demand_heatmap.filter((h) => h.bookings_count > 0) || [];
  const heatHours = [...new Set((c?.demand_heatmap || []).map((h) => h.hour))].sort((a, b) => a - b);
  const heatMax = Math.max(...heat.map((h) => h.bookings_count), 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {PERIODS.map(([id, l]) => <button key={id} aria-pressed={period === id} className={cn("chip", period === id && "chip-active")} onClick={() => setPeriod(id)}>{l}</button>)}
        <div className="flex gap-2 sm:ml-auto">
          <button className="btn-secondary" disabled={!data} onClick={exportCsv}><Download className="h-4 w-4" /> CSV</button>
          <button className="btn-secondary" disabled={!data} onClick={() => window.print()}><Printer className="h-4 w-4" /> PDF</button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5 print:hidden">
        <select aria-label="Quadra" className="field" value={filters.court_id} onChange={(e) => setFilters({ ...filters, court_id: e.target.value })}><option value="">Todas as quadras</option>{courts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select aria-label="Modalidade" className="field" value={filters.sport_type} onChange={(e) => setFilters({ ...filters, sport_type: e.target.value })}><option value="">Todas as modalidades</option>{STANDARD_SPORT_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        <select aria-label="Forma de pagamento" className="field" value={filters.payment_method} onChange={(e) => setFilters({ ...filters, payment_method: e.target.value })}><option value="">Todos os pagamentos</option><option value="PIX">Pix</option><option value="CREDIT_CARD">Cartão</option><option value="CASH">Na arena</option></select>
        {period === "custom" && (["start", "end"] as const).map((x) => <input key={x} type="date" aria-label={x === "start" ? "De" : "Até"} className="field" value={range[x]} onChange={(e) => setRange({ ...range, [x]: e.target.value })} />)}
      </div>
      {error && <Notice tone="danger">{error} <button className="underline" onClick={load}>Tentar de novo</button></Notice>}
      {data?.includes_test_payments && <Notice tone="warning">Os valores incluem pagamentos de teste, porque ainda não há pagamentos reais no período.</Notice>}
      {!data || !c ? loading && <Skeleton className="h-96" /> : (
        <div className={cn("space-y-5 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{kpis.map(([l, x, inv]) => <Kpi key={l} label={l} kpi={x} invert={inv} compare />)}</div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Faturamento bruto por dia" head={["Data", "Bruto", "Líquido"]} rows={c.revenue_evolution.some((r) => r.gross) ? c.revenue_evolution.map((r) => [r.label, formatCurrency(r.gross), formatCurrency(r.net)]) : []}><Columns data={c.revenue_evolution.map((r) => ({ label: r.label, value: r.gross }))} format={formatCurrency} /></Panel>
            <Panel title="Reservas confirmadas por dia" head={["Data", "Confirmadas", "Pendentes", "Canceladas"]} rows={c.bookings_by_period.some((r) => r.confirmed || r.cancelled || r.pending) ? c.bookings_by_period.map((r) => [r.label, r.confirmed, r.pending, r.cancelled]) : []}><Columns data={c.bookings_by_period.map((r) => ({ label: r.label, value: r.confirmed }))} format={(n) => `${n} ${n === 1 ? "reserva" : "reservas"}`} /></Panel>
            <Panel title="Receita por quadra" head={["Quadra", "Reservas", "Horas", "Receita"]} rows={c.court_ranking.map((r) => [r.court_name, r.bookings_count, r.hours_used, formatCurrency(r.revenue)])}><Bars data={c.court_ranking.map((r) => ({ label: r.court_name, value: r.revenue, text: formatCurrency(r.revenue) }))} /></Panel>
            <Panel title="Reservas por modalidade" head={["Modalidade", "Reservas"]} rows={c.most_booked_sports.map((r) => [r.label, r.bookings_count])}><Bars data={c.most_booked_sports.map((r) => ({ label: r.label, value: r.bookings_count, text: String(r.bookings_count) }))} /></Panel>
            <Panel title="Formas de pagamento" head={["Forma", "Transações", "Total"]} rows={c.payment_methods.filter((r) => r.count).map((r) => [r.label, r.count, formatCurrency(r.total_amount)])}><Bars data={c.payment_methods.filter((r) => r.count).map((r) => ({ label: r.label, value: r.total_amount, text: formatCurrency(r.total_amount) }))} /></Panel>
            <Panel title="Procura por dia e horário" head={["Dia", "Hora", "Reservas"]} rows={heat.map((h) => [h.day_name, h.hour_label, h.bookings_count])}>
              <div className="overflow-x-auto"><table className="w-full min-w-[440px] border-separate border-spacing-0.5 text-xs"><thead><tr><th />{heatHours.map((h) => <th key={h} className="muted font-normal">{h % 2 ? "" : h}</th>)}</tr></thead><tbody>
                {[...new Map(c.demand_heatmap.map((h) => [h.day_of_week, h.day_name])).entries()].map(([dow, name]) => <tr key={dow}><th className="muted pr-2 text-left font-normal">{name?.slice(0, 3) || DAYS[dow]}</th>{heatHours.map((h) => { const n = c.demand_heatmap.find((x) => x.day_of_week === dow && x.hour === h)?.bookings_count || 0; return <td key={h} title={`${name}, ${h}h: ${n} ${n === 1 ? "reserva" : "reservas"}`} className="h-6 rounded-sm bg-slate-100 dark:bg-slate-800"><div className="h-full w-full rounded-sm bg-emerald-600 dark:bg-emerald-500" style={{ opacity: n ? 0.25 + 0.75 * (n / heatMax) : 0 }} /></td>; })}</tr>)}
              </tbody></table></div>
              <p className="muted mt-2 text-xs">Tom mais intenso indica mais reservas. Máximo: {heatMax}.</p>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
