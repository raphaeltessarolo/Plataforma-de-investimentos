import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
  Coins,
  Globe,
  ShieldCheck,
  Building2,
  Loader2,
  RefreshCw,
  Activity,
} from 'lucide-react';
import { PerformancePeriod } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';
import { buildWealthEvolutionSeries } from '../utils/performanceUtils';
import { getPeriodLabel } from '../utils/twrEngine';
import { formatPercent } from '../utils/formatters';

const CATEGORY_COLORS: Record<string, string> = {
  Ações: '#0f766e',
  FIIs: '#0284c7',
  Exterior: '#0f172a',
  'Renda Fixa': '#059669',
  'Reserva de Emergência': '#14b8a6',
  Cripto: '#d97706',
};

export function DashboardPage() {
  const {
    loading,
    reloadPortfolio,
    assets,
    transactions,
    dividends,
    brokers,
    activePositions,
    summary,
    effectiveExchangeRate,
  } = usePortfolio();
  const { maskCurrency, hideValues, setActivePage } = useUI();
  const { registerScreenContext } = useChatbot();

  const [period, setPeriod] = useState<PerformancePeriod>('12m');
  const [includeDividends, setIncludeDividends] = useState(true);

  const evolution = useMemo(
    () =>
      buildWealthEvolutionSeries({
        assets,
        transactions,
        dividends,
        currentTotalValueBRL: summary.totalNetWorthBRL,
        totalInvestedBRL: summary.totalInvestedBRL,
        totalReturnBRL: summary.totalReturnBRL,
        totalReturnWithoutDividendsBRL: summary.totalReturnWithoutDividendsBRL,
        totalReturnPercent: summary.totalReturnPercent,
        totalReturnWithoutDividendsPercent: summary.totalReturnWithoutDividendsPercent,
        exchangeRate: effectiveExchangeRate,
        period,
      }),
    [
      assets,
      transactions,
      dividends,
      summary.totalNetWorthBRL,
      summary.totalInvestedBRL,
      summary.totalReturnBRL,
      summary.totalReturnWithoutDividendsBRL,
      summary.totalReturnPercent,
      summary.totalReturnWithoutDividendsPercent,
      effectiveExchangeRate,
      period,
    ]
  );

  const displayReturnPct = includeDividends
    ? evolution.periodReturnWithDiv
    : evolution.periodReturnNoDiv;

  const displayReturnBRL = includeDividends
    ? evolution.periodReturnBRLWithDiv
    : evolution.periodReturnBRLNoDiv;

  const categoryData = useMemo(() => {
    return Object.entries(summary.categoryTotals)
      .filter(([, value]) => value > 0)
      .map(([name, value]) => ({
        name,
        value: Number(value.toFixed(2)),
        percent: summary.totalNetWorthBRL > 0 ? (value / summary.totalNetWorthBRL) * 100 : 0,
        color: CATEGORY_COLORS[name] || '#64748b',
      }))
      .sort((a, b) => b.value - a.value);
  }, [summary]);

  const brokerData = useMemo(() => {
    const brokerNameMap = new Map(brokers.map((b) => [b.id, b.name]));
    return Object.entries(summary.brokerTotals)
      .filter(([, value]) => value > 0)
      .map(([id, value]) => ({
        name: brokerNameMap.get(id) || 'Sem corretora',
        value: Number(value.toFixed(2)),
        percent: summary.totalNetWorthBRL > 0 ? (value / summary.totalNetWorthBRL) * 100 : 0,
      }))
      .sort((a, b) => b.value - a.value);
  }, [brokers, summary]);

  useEffect(() => {
    registerScreenContext({
      summary: `Dashboard (${getPeriodLabel(period)}): Patrimônio ${maskCurrency(summary.totalNetWorthBRL)}, variação do dia ${formatPercent(summary.totalDailyChangePercent, 2, true)} (${maskCurrency(summary.totalDailyChangeBRL)}), retorno ${formatPercent(displayReturnPct, 2, true)} (${includeDividends ? 'com proventos' : 'sem proventos'}).`,
      data: {
        period,
        includeDividends,
        totalNetWorthBRL: summary.totalNetWorthBRL,
        dailyChangePercent: summary.totalDailyChangePercent,
        dailyChangeBRL: summary.totalDailyChangeBRL,
        displayReturnPct,
      },
    });
  }, [
    period,
    includeDividends,
    summary.totalNetWorthBRL,
    summary.totalDailyChangePercent,
    summary.totalDailyChangeBRL,
    displayReturnPct,
    maskCurrency,
    registerScreenContext,
  ]);

  const periods: Array<{ id: PerformancePeriod; label: string }> = [
    { id: '30d', label: '30D' },
    { id: 'mes', label: 'Mês' },
    { id: '1ano', label: 'Ano' },
    { id: '12m', label: '12M' },
    { id: 'global', label: 'Global' },
  ];

  return (
    <div className="space-y-6">
      {loading && assets.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/80 px-4 py-3 text-xs text-teal-900">
          <div className="flex items-center gap-2 font-semibold">
            <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
            Sincronizando sua carteira no Cloud Firestore...
          </div>
          <button
            type="button"
            onClick={reloadPortfolio}
            className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
          >
            <RefreshCw className="h-3 w-3" /> Recarregar agora
          </button>
        </div>
      )}
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard Patrimonial</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Consolidação multi-ativos em tempo real (BRL + USD a R$ {effectiveExchangeRate.toFixed(2)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Include Dividends Toggle */}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs">
            <input
              type="checkbox"
              checked={includeDividends}
              onChange={(e) => setIncludeDividends(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            Incluir Dividendos no Retorno
          </label>

          {/* Period Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
            {periods.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                  period === p.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Patrimônio Total Consolidado</span>
            <Wallet className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-slate-900">
            {maskCurrency(summary.totalNetWorthBRL)}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
            <span>Investido: {maskCurrency(summary.totalInvestedBRL)}</span>
            <span className="font-mono-num">{activePositions.length} posições</span>
          </div>
        </div>

        {/* Separate Daily Return Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Rentabilidade do Dia</span>
            <Activity
              className={`h-4 w-4 ${
                summary.totalDailyChangeBRL > 0.005
                  ? 'text-emerald-600'
                  : summary.totalDailyChangeBRL < -0.005
                  ? 'text-red-600'
                  : 'text-slate-400'
              }`}
            />
          </div>
          <div
            className={`mt-2 font-mono-num text-2xl font-bold tracking-tight ${
              summary.totalDailyChangePercent > 0.0005
                ? 'text-emerald-600'
                : summary.totalDailyChangePercent < -0.0005
                ? 'text-red-600'
                : 'text-slate-700'
            }`}
          >
            {formatPercent(summary.totalDailyChangePercent, 2, true)}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Hoje:{' '}
              <span
                className={`font-mono-num font-semibold ${
                  summary.totalDailyChangeBRL >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {summary.totalDailyChangeBRL > 0 ? '+' : ''}
                {maskCurrency(summary.totalDailyChangeBRL)}
              </span>
            </span>
            <span className="text-[10px] text-slate-400">vs. fechamento</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Rentabilidade ({getPeriodLabel(period)})</span>
            {displayReturnPct >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingDown className="h-4 w-4 text-red-600" />
            )}
          </div>
          <div
            className={`mt-2 font-mono-num text-2xl font-bold tracking-tight ${
              displayReturnPct >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
          >
            {formatPercent(displayReturnPct, 2, true)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            {evolution.isFullHistoryPeriod ? 'Resultado global:' : 'Resultado no período:'}{' '}
            <span className="font-mono-num font-semibold text-slate-700">{maskCurrency(displayReturnBRL)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Proventos Acumulados</span>
            <Coins className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-slate-900">
            {maskCurrency(summary.totalDividendsBRL)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            Yield on Cost:{' '}
            <span className="font-mono-num font-semibold text-teal-700">
              {formatPercent(
                summary.totalInvestedBRL > 0 ? (summary.totalDividendsBRL / summary.totalInvestedBRL) * 100 : 0,
                2
              )}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Exterior (USD) & Reserva</span>
            <Globe className="h-4 w-4 text-slate-700" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold tracking-tight text-slate-900">
            {maskCurrency(summary.totalUSDAssetsValueUSD, 'USD')}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
            <span>≈ {maskCurrency(summary.totalUSDAssetsValueBRL)}</span>
            <span className="inline-flex items-center gap-1 text-teal-700">
              <ShieldCheck className="h-3 w-3" />
              {maskCurrency(summary.emergencyReserveBRL)}
            </span>
          </div>
        </div>
      </div>

      {/* Category Allocation Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {categoryData.map((cat) => (
          <div
            key={cat.name}
            className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs transition hover:border-slate-300"
          >
            <div className="flex items-center justify-between">
              <span className="truncate text-xs font-semibold text-slate-700">{cat.name}</span>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: cat.color }} />
            </div>
            <div className="mt-2 font-mono-num text-sm font-bold text-slate-900">
              {maskCurrency(cat.value)}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.min(100, cat.percent)}%`, backgroundColor: cat.color }}
              />
            </div>
            <div className="mt-1 text-right font-mono-num text-[11px] font-medium text-slate-500">
              {formatPercent(cat.percent, 1)}
            </div>
          </div>
        ))}
      </div>

      {/* Charts Row: Evolution + Allocation Donut */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Evolução Patrimonial vs. Capital Investido</h2>
              <p className="text-xs text-slate-500">Curva histórica consolidada com TWR ({getPeriodLabel(period)})</p>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={evolution.series}>
                <defs>
                  <linearGradient id="patrimonyFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0d9488" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0d9488" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickFormatter={(v) => (hideValues ? '•••' : `R$ ${(v / 1000).toFixed(0)}k`)}
                />
                <Tooltip
                  formatter={(value: any, name: any) => [
                    maskCurrency(Number(value)),
                    name === 'portfolioValue' ? 'Patrimônio' : 'Capital Investido',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="portfolioValue"
                  stroke="#0f766e"
                  strokeWidth={2.5}
                  fill="url(#patrimonyFill)"
                />
                <Area
                  type="monotone"
                  dataKey="investedCapital"
                  stroke="#94a3b8"
                  strokeWidth={1.75}
                  strokeDasharray="4 4"
                  fill="none"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900">Alocação por Classe</h2>
          <p className="text-xs text-slate-500">Distribuição percentual atual</p>
          <div className="mt-2 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={2}
                >
                  {categoryData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 space-y-1.5">
            {categoryData.map((c) => (
              <div key={c.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                  {c.name}
                </span>
                <span className="font-mono-num font-semibold text-slate-900">{formatPercent(c.percent, 1)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Row: Broker Distribution + Top Positions */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Distribuição por Corretora</h2>
              <p className="text-xs text-slate-500">Custódia consolidada em BRL</p>
            </div>
            <Building2 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={brokerData} layout="vertical" margin={{ left: 10, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
                <Bar dataKey="value" fill="#0f172a" radius={[0, 6, 6, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Maiores Posições da Carteira</h2>
              <p className="text-xs text-slate-500">Top 8 ativos por relevância patrimonial</p>
            </div>
            <button
              type="button"
              onClick={() => setActivePage('watchlist')}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Ver todos os ativos →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Ativo</th>
                  <th className="py-2 px-3">Classe</th>
                  <th className="py-2 px-3 text-right">Preço Atual</th>
                  <th className="py-2 px-3 text-right">Saldo (BRL)</th>
                  <th className="py-2 px-3 text-right">Peso</th>
                  <th className="py-2 px-3 text-right">Dia</th>
                  <th className="py-2 pl-3 text-right">Rentab.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activePositions.slice(0, 8).map((pos) => (
                  <tr key={pos.asset.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <div className="font-mono-num font-bold text-slate-900">{pos.asset.ticker}</div>
                      <div className="truncate text-[11px] text-slate-500 max-w-[160px]">{pos.asset.name}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {pos.asset.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                      {maskCurrency(pos.currentPriceOriginal, pos.asset.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900">
                      {maskCurrency(pos.currentValueBRL)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-slate-600">
                      {formatPercent(pos.weightPercent, 1)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-num font-medium ${
                        pos.dailyChangePercent > 0.0005
                          ? 'text-emerald-600'
                          : pos.dailyChangePercent < -0.0005
                          ? 'text-red-600'
                          : 'text-slate-400'
                      }`}
                    >
                      <div>{formatPercent(pos.dailyChangePercent, 2, true)}</div>
                      {Math.abs(pos.dailyChangeBRL) >= 0.01 && (
                        <div className="text-[10px] opacity-80">
                          {pos.dailyChangeBRL > 0 ? '+' : ''}
                          {maskCurrency(pos.dailyChangeBRL)}
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-2.5 pl-3 text-right font-mono-num font-semibold ${
                        pos.unrealizedPnlPercent >= 0 ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {formatPercent(pos.unrealizedPnlPercent, 2, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
