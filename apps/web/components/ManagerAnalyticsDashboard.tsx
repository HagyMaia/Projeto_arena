"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  TrendingUp,
  DollarSign,
  CreditCard,
  Percent,
  RotateCcw,
  Calendar,
  Users,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Download,
  Printer,
  RefreshCw,
  Filter,
  AlertCircle,
  Clock,
  Award,
  Flame,
  CheckCircle2,
  ShieldCheck,
  ChevronDown
} from "lucide-react";
import { api, ManagerAnalyticsResponse, CourtDetail } from "@/lib/api";
import { formatCurrency, translateSportType } from "@/lib/utils";

interface ManagerAnalyticsDashboardProps {
  venueId?: string;
}

export default function ManagerAnalyticsDashboard({ venueId }: ManagerAnalyticsDashboardProps) {
  const [period, setPeriod] = useState<"today" | "week" | "month" | "year" | "custom">("month");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [selectedCourtId, setSelectedCourtId] = useState<string>("ALL");
  const [selectedSport, setSelectedSport] = useState<string>("ALL");
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>("ALL");
  const [comparePrevious, setComparePrevious] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ManagerAnalyticsResponse | null>(null);
  const [courts, setCourts] = useState<CourtDetail[]>([]);

  // Load available courts for filtering
  useEffect(() => {
    api.getCurrentCourts(venueId)
      .then((c) => setCourts(c || []))
      .catch(() => setCourts([]));
  }, [venueId]);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getManagerAnalytics({
        venue_id: venueId,
        period,
        start_date: period === "custom" && startDate ? startDate : undefined,
        end_date: period === "custom" && endDate ? endDate : undefined,
        court_id: selectedCourtId !== "ALL" ? selectedCourtId : undefined,
        sport_type: selectedSport !== "ALL" ? selectedSport : undefined,
        payment_method: selectedPaymentMethod !== "ALL" ? selectedPaymentMethod : undefined,
        compare_previous: comparePrevious
      });
      setData(res);
    } catch (err: any) {
      setError(err?.message || "Falha ao carregar indicadores analíticos.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [venueId, period, selectedCourtId, selectedSport, selectedPaymentMethod, comparePrevious]);

  // Export CSV
  const handleExportCSV = () => {
    if (!data) return;
    const rows = [
      ["Relatório Analítico ArenaGo", data.venue_name || "Arena"],
      ["Período", `${data.start_date} até ${data.end_date}`],
      ["Fuso Horário", data.timezone || "America/Sao_Paulo"],
      ["Ambiente", data.environment || "LIVE"],
      [],
      ["INDICADORES GERAIS (KPIs)", "Valor Atual", "Período Anterior", "Crescimento (%)"],
      ["Faturamento Bruto", data.kpis.gross_revenue.formatted_value, formatCurrency(data.kpis.gross_revenue.previous_value), `${data.kpis.gross_revenue.growth_percentage}%`],
      ["Faturamento Líquido", data.kpis.net_revenue.formatted_value, formatCurrency(data.kpis.net_revenue.previous_value), `${data.kpis.net_revenue.growth_percentage}%`],
      ["Taxas Mercado Pago", data.kpis.mercadopago_fees.formatted_value, formatCurrency(data.kpis.mercadopago_fees.previous_value), `${data.kpis.mercadopago_fees.growth_percentage}%`],
      ["Comissões ArenaGo", data.kpis.arenago_commissions.formatted_value, formatCurrency(data.kpis.arenago_commissions.previous_value), `${data.kpis.arenago_commissions.growth_percentage}%`],
      ["Reembolsos Efetivos", data.kpis.refunds_total.formatted_value, formatCurrency(data.kpis.refunds_total.previous_value), `${data.kpis.refunds_total.growth_percentage}%`],
      ["Reservas Confirmadas", data.kpis.confirmed_bookings.value, data.kpis.confirmed_bookings.previous_value, `${data.kpis.confirmed_bookings.growth_percentage}%`],
      ["Reservas Pendentes", data.kpis.pending_bookings.value, data.kpis.pending_bookings.previous_value, `${data.kpis.pending_bookings.growth_percentage}%`],
      ["Reservas Canceladas", data.kpis.cancelled_bookings.value, data.kpis.cancelled_bookings.previous_value, `${data.kpis.cancelled_bookings.growth_percentage}%`],
      ["Taxa de Ocupação", data.kpis.occupancy_rate.formatted_value, `${data.kpis.occupancy_rate.previous_value}%`, `${data.kpis.occupancy_rate.growth_percentage}%`],
      ["Ticket Médio", data.kpis.average_ticket.formatted_value, formatCurrency(data.kpis.average_ticket.previous_value), `${data.kpis.average_ticket.growth_percentage}%`],
      ["Novos Clientes", data.kpis.new_customers.value, data.kpis.new_customers.previous_value, `${data.kpis.new_customers.growth_percentage}%`],
      ["Clientes Recorrentes", data.kpis.recurring_customers.value, data.kpis.recurring_customers.previous_value, `${data.kpis.recurring_customers.growth_percentage}%`],
      [],
      ["RECEITA POR QUADRA", "Receita (R$)", "Participação (%)"],
      ...data.charts.revenue_by_court.map((c) => [c.court_name, formatCurrency(c.revenue), `${c.percentage}%`]),
      [],
      ["MODALIDADES MAIS RESERVADAS", "Reservas", "Participação (%)"],
      ...data.charts.most_booked_sports.map((s) => [s.label, s.bookings_count, `${s.percentage}%`]),
      [],
      ["FORMAS DE PAGAMENTO", "Total (R$)", "Transações", "Participação (%)"],
      ...data.charts.payment_methods.map((p) => [p.label, formatCurrency(p.total_amount), p.count, `${p.percentage}%`])
    ];

    const csvContent = "data:text/csv;charset=utf-8," + rows.map((r) => r.join(";")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `ArenaGo_Dashboard_${data.venue_name || "Arena"}_${data.start_date}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export PDF / Print
  const handlePrintPDF = () => {
    window.print();
  };

  const kpis = data?.kpis;
  const charts = data?.charts;
  const safeKpi = (kpi?: { value?: number; previous_value?: number; growth_percentage?: number; formatted_value?: string }, fallbackFormatted = "R$ 0,00") => ({
    value: kpi?.value ?? 0,
    previous_value: kpi?.previous_value ?? 0,
    growth_percentage: kpi?.growth_percentage ?? 0,
    formatted_value: kpi?.formatted_value ?? fallbackFormatted,
  });

  return (
    <div className="space-y-6 print:m-0 print:p-0">
      {/* TOOLBAR SUPERIOR: FILTROS E EXPORTAÇÕES */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900 dark:text-white">
                  Dashboard & Indicadores Gerenciais
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Métricas em tempo real calculadas exclusivamente sobre dados reais do Neon PostgreSQL.
                </p>
              </div>
            </div>
          </div>

          {/* Exportações e Botão Atualizar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={!data || loading}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition flex items-center gap-2 disabled:opacity-50"
              title="Exportar planilha CSV"
            >
              <Download className="w-3.5 h-3.5 text-emerald-500" />
              <span>Exportar CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrintPDF}
              disabled={!data || loading}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-200 dark:border-slate-700 transition flex items-center gap-2 disabled:opacity-50"
              title="Imprimir ou Salvar em PDF"
            >
              <Printer className="w-3.5 h-3.5 text-emerald-500" />
              <span>Imprimir / PDF</span>
            </button>

            <button
              type="button"
              onClick={loadAnalytics}
              disabled={loading}
              className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition shadow-sm shadow-emerald-600/30 disabled:opacity-50"
              title="Atualizar dados agora"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Linha de Filtros: Período, Quadra, Modalidade, Pagamento */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
          {/* Seletor de Período Rápido */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700/60">
            {(["today", "week", "month", "year", "custom"] as const).map((p) => {
              const labels: Record<string, string> = {
                today: "Hoje",
                week: "Esta Semana",
                month: "Este Mês",
                year: "Este Ano",
                custom: "Personalizado"
              };
              const isSelected = period === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    isSelected
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {labels[p]}
                </button>
              );
            })}
          </div>

          {/* Range Personalizado de Datas */}
          {period === "custom" && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white"
              />
              <span className="text-xs text-slate-400">até</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white"
              />
              <button
                type="button"
                onClick={loadAnalytics}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500"
              >
                Filtrar
              </button>
            </div>
          )}

          {/* Filtro por Quadra */}
          <select
            value={selectedCourtId}
            onChange={(e) => setSelectedCourtId(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white font-medium"
          >
            <option value="ALL">Todas as Quadras</option>
            {courts.map((court) => (
              <option key={court.id} value={court.id}>
                {court.name}
              </option>
            ))}
          </select>

          {/* Filtro por Modalidade Exclusiva */}
          <select
            value={selectedSport}
            onChange={(e) => setSelectedSport(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white font-medium"
          >
            <option value="ALL">Todas as Modalidades</option>
            <option value="FOOTBALL">⚽ Futebol</option>
            <option value="SAND_VOLLEYBALL">🏐 Vôlei de Areia</option>
            <option value="FOOTVOLLEY">🏖️ Futevôlei</option>
          </select>

          {/* Filtro por Forma de Pagamento */}
          <select
            value={selectedPaymentMethod}
            onChange={(e) => setSelectedPaymentMethod(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white font-medium"
          >
            <option value="ALL">Todas as Formas de Pagamento</option>
            <option value="PIX">PIX (Mercado Pago)</option>
            <option value="CREDIT_CARD">Cartão de Crédito</option>
            <option value="CASH">Dinheiro / Balcão</option>
          </select>

          {/* Comparativo de Período Toggle */}
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer ml-auto">
            <input
              type="checkbox"
              checked={comparePrevious}
              onChange={(e) => setComparePrevious(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-0"
            />
            <span>Comparar c/ período anterior</span>
          </label>
        </div>

        {/* Status de Integridade Neon */}
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className={`w-2 h-2 rounded-full ${data.environment === "LIVE" ? "bg-emerald-500" : "bg-amber-400"}`} />
                Ambiente: <strong className={data.environment === "LIVE" ? "text-emerald-500 font-black" : "text-amber-400 font-black"}>{data.environment}</strong>
              </span>
              <span>•</span>
              <span>Fuso: <strong className="text-slate-700 dark:text-slate-300">{data.timezone}</strong></span>
              <span>•</span>
              <span>Intervalo: <strong className="text-slate-700 dark:text-slate-300">{data.start_date}</strong> a <strong className="text-slate-700 dark:text-slate-300">{data.end_date}</strong></span>
            </div>
            {comparePrevious && (
              <span className="text-slate-400">
                Comparando com: {data.comparison_start_date} a {data.comparison_end_date}
              </span>
            )}
          </div>
        )}
      </div>

      {/* FEEDBACK DE ERRO OU CARREGAMENTO */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={loadAnalytics}
            className="underline font-bold hover:text-rose-400"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {loading && !data && (
        <div className="py-24 text-center space-y-3">
          <RefreshCw className="w-8 h-8 animate-spin text-emerald-500 mx-auto" />
          <p className="text-xs font-bold text-slate-400">Calculando métricas analíticas e financeiras...</p>
        </div>
      )}

      {/* CONTEÚDO PRINCIPAL: KPIS E GRÁFICOS */}
      {data && kpis && charts && (
        <div className="space-y-6">
          {/* SEÇÃO 1: 9 CARDS DE KPIS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {/* KPI 1: Faturamento Bruto */}
            <KPICard
              title="Faturamento Bruto"
              value={safeKpi(kpis.gross_revenue).formatted_value}
              previousValue={formatCurrency(safeKpi(kpis.gross_revenue).previous_value)}
              growth={safeKpi(kpis.gross_revenue).growth_percentage}
              icon={<DollarSign className="w-4 h-4 text-emerald-500" />}
              description="Pagamentos confirmados"
            />

            {/* KPI 2: Faturamento Líquido */}
            <KPICard
              title="Faturamento Líquido"
              value={safeKpi(kpis.net_revenue).formatted_value}
              previousValue={formatCurrency(safeKpi(kpis.net_revenue).previous_value)}
              growth={safeKpi(kpis.net_revenue).growth_percentage}
              icon={<TrendingUp className="w-4 h-4 text-emerald-500" />}
              description="Livre de taxas e comissões"
            />

            {/* KPI 3: Taxas Mercado Pago */}
            <KPICard
              title="Taxas Mercado Pago"
              value={safeKpi(kpis.mercadopago_fees).formatted_value}
              previousValue={formatCurrency(safeKpi(kpis.mercadopago_fees).previous_value)}
              growth={safeKpi(kpis.mercadopago_fees).growth_percentage}
              icon={<CreditCard className="w-4 h-4 text-slate-400" />}
              description="Tarifas reais do gateway"
              invertGrowthColor
            />

            {/* KPI 4: Comissões ArenaGo */}
            <KPICard
              title="Comissões ArenaGo"
              value={safeKpi(kpis.arenago_commissions).formatted_value}
              previousValue={formatCurrency(safeKpi(kpis.arenago_commissions).previous_value)}
              growth={safeKpi(kpis.arenago_commissions).growth_percentage}
              icon={<Percent className="w-4 h-4 text-slate-400" />}
              description="Taxa de intermediação"
              invertGrowthColor
            />

            {/* KPI 5: Total de Reembolsos */}
            <KPICard
              title="Total de Reembolsos"
              value={safeKpi(kpis.refunds_total).formatted_value}
              previousValue={formatCurrency(safeKpi(kpis.refunds_total).previous_value)}
              growth={safeKpi(kpis.refunds_total).growth_percentage}
              icon={<RotateCcw className="w-4 h-4 text-rose-400" />}
              description="Estornos deduzidos reais"
              invertGrowthColor
            />

            {/* KPI 6: Reservas Confirmadas */}
            <KPICard
              title="Reservas Confirmadas"
              value={`${safeKpi(kpis.confirmed_bookings, "0").value}`}
              previousValue={`${safeKpi(kpis.confirmed_bookings, "0").previous_value}`}
              growth={safeKpi(kpis.confirmed_bookings, "0").growth_percentage}
              icon={<CheckCircle2 className="w-4 h-4 text-emerald-500" />}
              description={`${safeKpi(kpis.pending_bookings, "0").value} pendentes / ${safeKpi(kpis.cancelled_bookings, "0").value} canceladas`}
            />

            {/* KPI 7: Taxa de Ocupação */}
            <KPICard
              title="Taxa de Ocupação"
              value={safeKpi(kpis.occupancy_rate, "0%").formatted_value}
              previousValue={`${safeKpi(kpis.occupancy_rate, "0%").previous_value}%`}
              growth={safeKpi(kpis.occupancy_rate, "0%").growth_percentage}
              icon={<Flame className="w-4 h-4 text-emerald-500" />}
              description="Horários reservados da grade"
            />

            {/* KPI 8: Ticket Médio */}
            <KPICard
              title="Ticket Médio"
              value={safeKpi(kpis.average_ticket).formatted_value}
              previousValue={formatCurrency(safeKpi(kpis.average_ticket).previous_value)}
              growth={safeKpi(kpis.average_ticket).growth_percentage}
              icon={<Award className="w-4 h-4 text-emerald-500" />}
              description="Valor médio por reserva"
            />

            {/* KPI 9: Clientes Novos vs Recorrentes */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between text-slate-400 mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Clientes Atendidos
                  </span>
                  <Users className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-black text-slate-900 dark:text-white">
                    {safeKpi(kpis.new_customers, "0").value + safeKpi(kpis.recurring_customers, "0").value}
                  </span>
                  <span className="text-xs text-slate-500">jogadores</span>
                </div>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="text-emerald-500 font-bold">{safeKpi(kpis.new_customers, "0").value} novos</span>
                <span className="text-slate-400">•</span>
                <span className="text-slate-600 dark:text-slate-300 font-semibold">{safeKpi(kpis.recurring_customers, "0").value} recorrentes</span>
              </div>
            </div>
          </div>

          {/* SEÇÃO 2: GRÁFICOS DE RECEITA E RESERVAS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gráfico 1: Evolução do Faturamento */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-500" />
                    <span>Evolução do Faturamento</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Receita bruta diária realizada vs deduções
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Bruto
                  </span>
                  <span className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-300" /> Líquido
                  </span>
                </div>
              </div>

              {charts.revenue_evolution.length === 0 ? (
                <div className="py-16 text-center text-xs text-slate-400">Sem movimentações financeiras no período.</div>
              ) : (
                <div className="space-y-3 pt-2">
                  {/* SVG Bar Chart */}
                  <div className="h-48 flex items-end gap-1.5 sm:gap-2 px-2 border-b border-slate-200 dark:border-slate-800">
                    {charts.revenue_evolution.map((item, idx) => {
                      const maxVal = Math.max(...charts.revenue_evolution.map((i) => i.gross), 100);
                      const heightPercent = Math.max((item.gross / maxVal) * 100, 4);
                      const netPercent = Math.max((item.net / maxVal) * 100, 2);

                      return (
                        <div key={idx} className="flex-1 flex flex-col items-center h-full justify-end group relative">
                          {/* Tooltip */}
                          <div className="absolute -top-12 bg-slate-900 text-white text-[10px] py-1 px-2 rounded shadow-lg whitespace-nowrap opacity-0 group-hover:opacity-100 transition pointer-events-none z-20">
                            {item.label}: Bruto {formatCurrency(item.gross)} | Líq {formatCurrency(item.net)}
                          </div>
                          {/* Stacked bars */}
                          <div className="w-full max-w-[28px] flex items-end justify-center">
                            <div
                              style={{ height: `${heightPercent}%` }}
                              className="w-full rounded-t bg-emerald-500/30 group-hover:bg-emerald-500/50 transition relative overflow-hidden"
                            >
                              <div
                                style={{ height: `${(netPercent / heightPercent) * 100}%` }}
                                className="w-full absolute bottom-0 bg-emerald-500 rounded-t"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {/* Labels X Axis */}
                  <div className="flex justify-between text-[10px] text-slate-400 px-2">
                    <span>{charts.revenue_evolution[0]?.label}</span>
                    <span>{charts.revenue_evolution[Math.floor(charts.revenue_evolution.length / 2)]?.label}</span>
                    <span>{charts.revenue_evolution[charts.revenue_evolution.length - 1]?.label}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Gráfico 2: Reservas por Período */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-500" />
                    <span>Reservas por Período</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Volume de reservas confirmadas vs cancelamentos
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Confirmadas
                  </span>
                  <span className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400" /> Canceladas
                  </span>
                </div>
              </div>

              {charts.bookings_by_period.length === 0 ? (
                <div className="py-16 text-center text-xs text-slate-400">Nenhuma reserva registrada no período.</div>
              ) : (
                <div className="space-y-3 pt-2">
                  <div className="h-48 flex items-end gap-1.5 sm:gap-2 px-2 border-b border-slate-200 dark:border-slate-800">
                    {charts.bookings_by_period.map((item, idx) => {
                      const maxBookings = Math.max(...charts.bookings_by_period.map((i) => i.confirmed + i.cancelled), 5);
                      const confHeight = (item.confirmed / maxBookings) * 100;
                      const cancHeight = (item.cancelled / maxBookings) * 100;

                      return (
                        <div key={idx} className="flex-1 flex flex-col items-center h-full justify-end group relative">
                          <div className="absolute -top-10 bg-slate-900 text-white text-[10px] py-1 px-2 rounded shadow-lg whitespace-nowrap opacity-0 group-hover:opacity-100 transition pointer-events-none z-20">
                            {item.label}: {item.confirmed} conf. / {item.cancelled} canc.
                          </div>
                          <div className="w-full max-w-[28px] flex items-end justify-center gap-0.5">
                            <div
                              style={{ height: `${Math.max(confHeight, 4)}%` }}
                              className="w-1/2 rounded-t bg-emerald-500 transition"
                            />
                            {item.cancelled > 0 && (
                              <div
                                style={{ height: `${Math.max(cancHeight, 4)}%` }}
                                className="w-1/2 rounded-t bg-rose-400 transition"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400 px-2">
                    <span>{charts.bookings_by_period[0]?.label}</span>
                    <span>{charts.bookings_by_period[Math.floor(charts.bookings_by_period.length / 2)]?.label}</span>
                    <span>{charts.bookings_by_period[charts.bookings_by_period.length - 1]?.label}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* SEÇÃO 3: RECEITA POR QUADRA E MODALIDADES */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Gráfico 3: Receita por Quadra */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-500" />
                  <span>Receita por Quadra</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Distribuição do faturamento por espaço</p>
              </div>

              {charts.revenue_by_court.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">Sem dados para este período.</div>
              ) : (
                <div className="space-y-3">
                  {charts.revenue_by_court.map((court) => (
                    <div key={court.court_id} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{court.court_name}</span>
                        <span className="font-black text-emerald-500">{formatCurrency(court.revenue)} ({court.percentage}%)</span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${court.percentage}%` }}
                          className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Gráfico 4: Modalidades Mais Reservadas */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-500" />
                  <span>Modalidades Mais Reservadas</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Futebol, Vôlei de Areia e Futevôlei</p>
              </div>

              {charts.most_booked_sports.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">Sem reservas para modalidades no período.</div>
              ) : (
                <div className="space-y-3">
                  {charts.most_booked_sports.map((sport) => {
                    const icon = sport.sport === "FOOTBALL" ? "⚽" : sport.sport === "SAND_VOLLEYBALL" ? "🏐" : "🏖️";
                    return (
                      <div key={sport.sport} className="space-y-1 text-xs">
                        <div className="flex justify-between items-center">
                          <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <span>{icon}</span> {sport.label}
                          </span>
                          <span className="font-bold text-slate-700 dark:text-slate-300">
                            {sport.bookings_count} reservas ({sport.percentage}%)
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            style={{ width: `${sport.percentage}%` }}
                            className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Gráfico 5: Formas de Pagamento */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-emerald-500" />
                  <span>Formas de Pagamento</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">PIX vs Cartão de Crédito vs Balcão</p>
              </div>

              {charts.payment_methods.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">Sem pagamentos confirmados no período.</div>
              ) : (
                <div className="space-y-3">
                  {charts.payment_methods.map((pm) => (
                    <div key={pm.method} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{pm.label}</span>
                        <span className="font-black text-emerald-500">{formatCurrency(pm.total_amount)} ({pm.percentage}%)</span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${pm.percentage}%` }}
                          className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                        />
                      </div>
                      <p className="text-[10px] text-slate-400 text-right">{pm.count} transações</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* SEÇÃO 4: MAPA DE CALOR (HEATMAP 7x17) DE DIAS X HORÁRIOS */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Flame className="w-4 h-4 text-emerald-500" />
                  <span>Mapa de Calor de Demanda (Dias x Horários)</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Intensidade de reservas confirmadas por dia da semana e faixa horária (07:00 às 23:00)
                </p>
              </div>

              {/* Legenda de Intensidade Verde */}
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                <span>Menor procura</span>
                <span className="w-3 h-3 rounded bg-slate-100 dark:bg-slate-800" />
                <span className="w-3 h-3 rounded bg-emerald-500/20" />
                <span className="w-3 h-3 rounded bg-emerald-500/50" />
                <span className="w-3 h-3 rounded bg-emerald-500" />
                <span>Pico</span>
              </div>
            </div>

            {/* Heatmap Grid */}
            <div className="overflow-x-auto pb-2">
              <div className="min-w-[640px]">
                {/* Horários Header (07h às 23h) */}
                <div className="grid grid-cols-[80px_repeat(17,1fr)] gap-1 text-[10px] font-bold text-slate-400 text-center mb-1">
                  <span className="text-left pl-1">Dia</span>
                  {Array.from({ length: 17 }).map((_, i) => (
                    <span key={i}>{String(i + 7).padStart(2, "0")}h</span>
                  ))}
                </div>

                {/* Linhas de Dias da Semana (Dom a Sáb) */}
                {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((dayName, dIdx) => (
                  <div key={dIdx} className="grid grid-cols-[80px_repeat(17,1fr)] gap-1 mb-1 items-center">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 pl-1">{dayName}</span>
                    {Array.from({ length: 17 }).map((_, hIdx) => {
                      const hour = hIdx + 7;
                      const cell = charts.demand_heatmap.find((c) => c.day_of_week === dIdx && c.hour === hour);
                      const count = cell?.bookings_count || 0;
                      const intensity = cell?.intensity || 0;

                      let bgClass = "bg-slate-100 dark:bg-slate-800/60 text-transparent";
                      if (intensity > 0.75) bgClass = "bg-emerald-600 text-white font-bold";
                      else if (intensity > 0.4) bgClass = "bg-emerald-500 text-white font-bold";
                      else if (intensity > 0.15) bgClass = "bg-emerald-500/40 text-emerald-950 dark:text-emerald-200 font-bold";
                      else if (count > 0) bgClass = "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300";

                      return (
                        <div
                          key={hIdx}
                          title={`${dayName} às ${hour}:00 - ${count} reserva(s)`}
                          className={`h-7 rounded flex items-center justify-center text-[10px] transition cursor-default hover:ring-1 hover:ring-emerald-400 ${bgClass}`}
                        >
                          {count > 0 ? count : ""}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* SEÇÃO 5: RANKING DE QUADRAS E COMPARATIVO */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gráfico 8 / Tabela: Ranking de Quadras Mais Utilizadas */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-500" />
                  <span>Ranking de Desempenho das Quadras</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ordenadas por volume de reservas e faturamento
                </p>
              </div>

              {charts.court_ranking.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">Sem histórico no período selecionado.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {charts.court_ranking.map((court, idx) => (
                    <div key={court.court_id} className="py-3 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-3">
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center font-black text-xs ${
                            idx === 0
                              ? "bg-emerald-500 text-white"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white">{court.court_name}</p>
                          <p className="text-[11px] text-slate-400">{court.hours_used} horas de jogos realizados</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-emerald-500">{formatCurrency(court.revenue)}</p>
                        <p className="text-[11px] text-slate-400">{court.bookings_count} reservas</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Gráfico 7 & 9: Comparativo de Períodos e Cancelamentos */}
            <div className="space-y-6">
              {/* Comparativo de Períodos */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-500" />
                  <span>Comparativo vs Período Anterior</span>
                </h3>

                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400">Receita Atual</span>
                    <p className="text-base font-black text-slate-900 dark:text-white">
                      {formatCurrency(charts.period_comparison.current_gross)}
                    </p>
                    <span className="text-[10px] text-slate-400">
                      Anterior: {formatCurrency(charts.period_comparison.previous_gross)}
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400">Crescimento Bruto</span>
                    <div className="flex items-center gap-1">
                      {charts.period_comparison.growth_rate >= 0 ? (
                        <ArrowUpRight className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <ArrowDownRight className="w-4 h-4 text-rose-500" />
                      )}
                      <p
                        className={`text-base font-black ${
                          charts.period_comparison.growth_rate >= 0 ? "text-emerald-500" : "text-rose-500"
                        }`}
                      >
                        {charts.period_comparison.growth_rate > 0 ? "+" : ""}
                        {charts.period_comparison.growth_rate}%
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {charts.period_comparison.current_bookings} vs {charts.period_comparison.previous_bookings} reservas
                    </span>
                  </div>
                </div>
              </div>

              {/* Cancelamentos & Reembolsos */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-rose-400" />
                  <span>Índice de Cancelamentos & Reembolsos</span>
                </h3>

                <div className="grid grid-cols-2 gap-4 pt-1">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400">Taxa de Cancelamento</span>
                    <p className="text-base font-black text-rose-400">
                      {charts.cancellations_refunds.cancellation_rate}%
                    </p>
                    <span className="text-[10px] text-slate-400">
                      {charts.cancellations_refunds.cancelled_count} reservas canceladas
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="text-[11px] text-slate-400">Valor Reembolsado</span>
                    <p className="text-base font-black text-slate-900 dark:text-white">
                      {formatCurrency(charts.cancellations_refunds.refunded_amount)}
                    </p>
                    <span className="text-[10px] text-slate-400">
                      {charts.cancellations_refunds.refunded_count} estornos efetivados
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Subcomponente de Card de KPI com cálculo de crescimento
function KPICard({
  title,
  value,
  previousValue,
  growth,
  icon,
  description,
  invertGrowthColor = false
}: {
  title: string;
  value: string;
  previousValue?: string;
  growth: number;
  icon: React.ReactNode;
  description?: string;
  invertGrowthColor?: boolean;
}) {
  const isPositive = growth > 0;
  const isNeutral = growth === 0;

  let badgeColor = "text-emerald-500 bg-emerald-500/10 border-emerald-500/20";
  if (isNeutral) {
    badgeColor = "text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700";
  } else if (invertGrowthColor) {
    badgeColor = isPositive
      ? "text-rose-500 bg-rose-500/10 border-rose-500/20"
      : "text-emerald-500 bg-emerald-500/10 border-emerald-500/20";
  } else {
    badgeColor = isPositive
      ? "text-emerald-500 bg-emerald-500/10 border-emerald-500/20"
      : "text-rose-500 bg-rose-500/10 border-rose-500/20";
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between text-slate-400 mb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {title}
          </span>
          <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800">{icon}</div>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">{value}</span>
          {!isNeutral && (
            <span
              className={`inline-flex items-center text-[10px] font-black px-1.5 py-0.5 rounded-md border ${badgeColor}`}
            >
              {isPositive ? "+" : ""}
              {growth}%
            </span>
          )}
        </div>
      </div>

      <div className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
        <span>{description || "No período"}</span>
        {previousValue && <span className="text-[10px]">Ant: {previousValue}</span>}
      </div>
    </div>
  );
}
