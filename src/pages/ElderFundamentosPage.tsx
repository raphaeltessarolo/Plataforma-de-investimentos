import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  FileBarChart2,
  RefreshCw,
  Search,
  ArrowUpDown,
  Loader2,
  AlertTriangle,
  Activity,
  LayoutList,
  BarChart3,
  Info,
  Play,
} from 'lucide-react';
import { ElderFundamentoRow, ElderFundamentosResponse } from '../types';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';
import { useElderScriptRunner } from '../hooks/useElderScriptRunner';

type OverviewSortField =
  | 'ticker'
  | 'receitaLiquida'
  | 'ebitdaEbit'
  | 'lucroLiquido'
  | 'margemLiquida'
  | 'roe'
  | 'divLiqEbitda'
  | 'dy';

function formatAbbreviatedMoney(
  val: number | null,
  currency: 'BRL' | 'USD',
  fallbackRaw = ''
): { short: string; exact: string } {
  if (val === null) {
    return {
      short: fallbackRaw || '—',
      exact: fallbackRaw || 'Não informado',
    };
  }
  const prefix = currency === 'USD' ? 'US$ ' : 'R$ ';
  const exact = `${prefix}${new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val)}`;
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';

  if (abs >= 1_000_000_000_000) {
    return { short: `${sign}${prefix}${(abs / 1_000_000_000_000).toFixed(2).replace('.', ',')} tri`, exact };
  }
  if (abs >= 1_000_000_000) {
    return { short: `${sign}${prefix}${(abs / 1_000_000_000).toFixed(1).replace('.', ',')} bi`, exact };
  }
  if (abs >= 1_000_000) {
    return { short: `${sign}${prefix}${(abs / 1_000_000).toFixed(1).replace('.', ',')} mi`, exact };
  }
  if (abs >= 1_000) {
    return { short: `${sign}${prefix}${(abs / 1_000).toFixed(1).replace('.', ',')} mil`, exact };
  }
  return { short: exact, exact };
}

function formatAxisCompact(val: number, currency: 'BRL' | 'USD'): string {
  const prefix = currency === 'USD' ? 'US$' : 'R$';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000_000) return `${sign}${prefix}${(abs / 1_000_000_000_000).toFixed(1)}T`;
  if (abs >= 1_000_000_000) return `${sign}${prefix}${(abs / 1_000_000_000).toFixed(0)}B`;
  if (abs >= 1_000_000) return `${sign}${prefix}${(abs / 1_000_000).toFixed(0)}M`;
  if (abs >= 1_000) return `${sign}${prefix}${(abs / 1_000).toFixed(0)}k`;
  return `${sign}${prefix}${abs}`;
}

function formatPct(val: number | null, raw: string): string {
  if (val === null) return raw || '—';
  return `${val.toFixed(1).replace('.', ',')}%`;
}

function formatRatio(val: number | null, raw: string): string {
  if (val === null) return raw || '—';
  return `${val.toFixed(2).replace('.', ',')}x`;
}

export function ElderFundamentosPage() {
  const { elderSelectedTicker, setElderSelectedTicker, setActivePage, notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const [data, setData] = useState<ElderFundamentosResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [viewMode, setViewMode] = useState<'asset' | 'overview'>(
    elderSelectedTicker ? 'asset' : 'overview'
  );
  const [selectedTicker, setSelectedTicker] = useState<string>(elderSelectedTicker || '');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<OverviewSortField>('ticker');
  const [sortAsc, setSortAsc] = useState(true);

  // Sync incoming ticker when user clicks "Ver Fundamentos 3 Anos" from Triple Screen drawer
  useEffect(() => {
    if (elderSelectedTicker) {
      setSelectedTicker(elderSelectedTicker);
      setViewMode('asset');
    }
  }, [elderSelectedTicker]);

  const fetchFundamentos = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const url = forceRefresh ? '/api/elder/fundamentos?refresh=true' : '/api/elder/fundamentos';
        const resp = await fetch(url);
        const json: ElderFundamentosResponse = await resp.json();
        setData(json);
        if (forceRefresh) {
          if (json.error) notify(json.error, 'error');
          else notify(`Planilha Fundamentos_3Anos atualizada (${json.rows.length} registros)!`, 'success');
        }
      } catch (err: any) {
        const msg = err?.message || 'Erro ao conectar com /api/elder/fundamentos.';
        setData({
          configured: false,
          source: 'unconfigured',
          cached: false,
          fetchedAt: new Date().toISOString(),
          rows: [],
          error: msg,
        });
        if (forceRefresh) notify(msg, 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    fetchFundamentos(false);
  }, [fetchFundamentos]);

  const {
    isRunning: scriptRunning,
    isConfigured: scriptConfigured,
    elapsedSec: scriptElapsedSec,
    triggerScript,
  } = useElderScriptRunner({
    onCompleted: () => fetchFundamentos(true),
    notify,
  });

  const rows = useMemo(() => data?.rows || [], [data]);

  // Group rows by ticker (sorted newest -> oldest inside each ticker)
  const groupedByTicker = useMemo(() => {
    const map = new Map<string, ElderFundamentoRow[]>();
    for (const r of rows) {
      const arr = map.get(r.ticker) || [];
      arr.push(r);
      map.set(r.ticker, arr);
    }
    for (const [t, arr] of map.entries()) {
      arr.sort((a, b) => b.anoSortKey - a.anoSortKey || b.anoRef.localeCompare(a.anoRef));
      map.set(t, arr);
    }
    return map;
  }, [rows]);

  const allTickers = useMemo(
    () => Array.from(groupedByTicker.keys()).sort((a, b) => a.localeCompare(b)),
    [groupedByTicker]
  );

  // Pick first available ticker if in asset mode without a valid ticker
  useEffect(() => {
    if (allTickers.length > 0 && (!selectedTicker || !groupedByTicker.has(selectedTicker))) {
      setSelectedTicker(allTickers[0]);
    }
  }, [allTickers, selectedTicker, groupedByTicker]);

  // Latest year per ticker for Comparative Overview
  const latestPerTicker = useMemo(() => {
    const q = search.trim().toUpperCase();
    const list: ElderFundamentoRow[] = [];
    for (const arr of groupedByTicker.values()) {
      if (arr.length > 0) list.push(arr[0]);
    }
    return list
      .filter((r) => {
        if (!q) return true;
        return (
          r.ticker.includes(q) ||
          r.observacaoOrigem.toUpperCase().includes(q) ||
          r.anoRef.toUpperCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortField === 'ticker') {
          return sortAsc ? a.ticker.localeCompare(b.ticker) : b.ticker.localeCompare(a.ticker);
        }
        const va = a[sortField];
        const vb = b[sortField];
        if (va === null && vb === null) return a.ticker.localeCompare(b.ticker);
        if (va === null) return 1;
        if (vb === null) return -1;
        const diff = va - vb;
        return sortAsc ? diff : -diff;
      });
  }, [groupedByTicker, search, sortField, sortAsc]);

  // Selected asset 3-year series
  const activeAssetRows = useMemo(
    () => (selectedTicker ? groupedByTicker.get(selectedTicker) || [] : []),
    [groupedByTicker, selectedTicker]
  );

  const activeCurrency: 'BRL' | 'USD' = activeAssetRows[0]?.moeda || 'BRL';

  // Chronological data (oldest -> newest) for Grouped Bar Chart (Receita Líquida vs Lucro Líquido)
  const chartData = useMemo(() => {
    return activeAssetRows
      .slice()
      .reverse()
      .map((r) => ({
        ano: r.anoRef,
        receita: r.receitaLiquida,
        lucro: r.lucroLiquido,
      }));
  }, [activeAssetRows]);

  // Only display chart when there is actual numeric operational revenue/net income (cleanly hides for FIIs & holdings)
  const hasChartableRevenueOrProfit = useMemo(() => {
    return chartData.some(
      (d) => (d.receita !== null && d.receita !== 0) || (d.lucro !== null && d.lucro !== 0)
    );
  }, [chartData]);

  useEffect(() => {
    registerScreenContext({
      summary: `Fundamentos 3 Anos + DY (Google Sheets): ${allTickers.length} ativos (${
        viewMode === 'asset' && selectedTicker ? `vendo ${selectedTicker}` : 'visão comparativa'
      }).`,
      data: {
        viewMode,
        selectedTicker,
        tickerCount: allTickers.length,
      },
    });
  }, [allTickers.length, viewMode, selectedTicker, registerScreenContext]);

  const toggleOverviewSort = (field: OverviewSortField) => {
    if (sortField === field) {
      setSortAsc((v) => !v);
    } else {
      setSortField(field);
      setSortAsc(field === 'ticker' || field === 'divLiqEbitda');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Fundamentos (3 Anos + DY)
            </h1>
            {data?.configured && !data?.error && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {data.source === 'sheets-api-v4' ? 'Google Sheets API v4' : 'Google Sheets CSV'}
                {data.cached ? ' · Cache 15m' : ' · Ao vivo'}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Evolução dos últimos 3 exercícios (Receita, EBITDA/EBIT, Lucro, Margem, ROE, Alavancagem e DY informativo) da aba <span className="font-semibold text-slate-700">Fundamentos_3Anos</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActivePage('elder-triple-screen')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Activity className="h-3.5 w-3.5 text-teal-600" />
            Triple Screen
          </button>

          {scriptConfigured && (
            <button
              type="button"
              onClick={() => fetchFundamentos(true)}
              disabled={refreshing || loading || scriptRunning}
              title="Apenas re-ler os dados atuais da planilha sem rodar o script (~1s)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Só re-ler
            </button>
          )}

          <button
            type="button"
            onClick={() => (scriptConfigured ? triggerScript() : fetchFundamentos(true))}
            disabled={refreshing || loading || scriptRunning}
            title={
              scriptConfigured
                ? 'Executa o script da planilha no Google Drive (~1 min) e importa os dados novos automaticamente'
                : 'Re-lê os dados atuais da planilha sem cache'
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-60"
          >
            {scriptRunning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Recalculando... {scriptElapsedSec}s
              </>
            ) : scriptConfigured ? (
              <>
                <Play className="h-3.5 w-3.5" />
                Atualizar Planilha
              </>
            ) : (
              <>
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Atualizar Planilha
              </>
            )}
          </button>
        </div>
      </div>

      {/* Live Apps Script Execution Progress Banner */}
      {scriptRunning && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/90 px-4 py-3 text-xs text-teal-950 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-600" />
            <div>
              <span className="font-bold">
                Executando script da planilha Radar_Elder_Investimentos no Google Drive...
              </span>{' '}
              <span className="text-teal-800">
                (geralmente ~1 min · decorrido{' '}
                <strong className="font-mono-num">{scriptElapsedSec}s</strong>). Os dados serão importados automaticamente assim que concluir.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setViewMode('asset')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              viewMode === 'asset' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Por Ativo (3 Anos)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('overview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              viewMode === 'overview' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <LayoutList className="h-3.5 w-3.5" /> Visão Geral Comparativa ({allTickers.length})
          </button>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
          <Info className="h-3.5 w-3.5 text-slate-400" />
          Passe o mouse sobre valores abreviados (bi/mi) para ver o número exato · DY exibido como dado informativo
        </div>
      </div>

      {/* Error / Setup Banner */}
      {data?.error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-xs text-amber-950 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-1">
              <div className="font-bold text-amber-900">Integração com Google Sheets pendente ou indisponível</div>
              <p>{data.error}</p>
            </div>
          </div>
          {!data.configured && (
            <div className="rounded-lg border border-amber-200 bg-white/80 p-3 font-mono-num text-[11px] text-slate-700 space-y-1">
              <div className="font-sans font-bold text-slate-800">
                Cadastre no painel Environment do Render.com:
              </div>
              <div>• <strong>GOOGLE_SHEETS_ID</strong></div>
              <div>• <strong>GOOGLE_SERVICE_ACCOUNT_EMAIL</strong></div>
              <div>• <strong>GOOGLE_PRIVATE_KEY</strong></div>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white py-14 text-center text-xs text-slate-500 shadow-2xs">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
            Lendo aba Fundamentos_3Anos no Google Sheets...
          </span>
        </div>
      ) : allTickers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center text-xs text-slate-400">
          Nenhum dado de fundamentos disponível no momento.
        </div>
      ) : viewMode === 'asset' ? (
        /* ============================ VIEW 1: PER ASSET (3 YEARS) ============================ */
        <div className="space-y-5">
          {/* Ticker Selector Card */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Selecionar Ativo
                </label>
                <select
                  value={selectedTicker}
                  onChange={(e) => {
                    setSelectedTicker(e.target.value);
                    setElderSelectedTicker(e.target.value);
                  }}
                  className="mt-1 min-w-[180px] rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-xs font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {allTickers.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {activeAssetRows[0] && (
                <div className="flex flex-wrap items-center gap-2 pt-3 sm:pt-4">
                  <span className="rounded-full bg-slate-900 px-2.5 py-1 font-mono-num text-[11px] font-bold text-white">
                    {activeAssetRows[0].moeda}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                    DY ({activeAssetRows[0].anoRef}):{' '}
                    <span className="font-mono-num font-bold text-slate-900">
                      {formatPct(activeAssetRows[0].dy, activeAssetRows[0].dyRaw)}
                    </span>
                  </span>
                  {activeAssetRows[0].observacaoOrigem && (
                    <span className="text-[11px] text-slate-500">
                      {activeAssetRows[0].observacaoOrigem}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {allTickers.slice(0, 10).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setSelectedTicker(t);
                    setElderSelectedTicker(t);
                  }}
                  className={`rounded-lg px-2.5 py-1 font-mono-num text-[11px] font-bold transition ${
                    selectedTicker === t
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Grouped Bar Chart (Receita Líquida & Lucro Líquido) — hidden cleanly when FII/Holding has no operational revenue */}
          {hasChartableRevenueOrProfit && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                  <FileBarChart2 className="h-4 w-4 text-teal-600" />
                  Evolução de Receita Líquida e Lucro Líquido — {selectedTicker} ({activeCurrency})
                </h2>
                <span className="text-[11px] text-slate-400">
                  Últimos {chartData.length} exercício(s) reportado(s)
                </span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="ano" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickFormatter={(v) => formatAxisCompact(Number(v), activeCurrency)}
                      width={68}
                    />
                    <Tooltip
                      formatter={(value: any, name: string) => {
                        const num = typeof value === 'number' ? value : null;
                        const fmt = formatAbbreviatedMoney(num, activeCurrency);
                        return [`${fmt.short} (${fmt.exact})`, name];
                      }}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="receita"
                      name="Receita Líquida"
                      fill="#0f766e"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={54}
                    />
                    <Bar
                      dataKey="lucro"
                      name="Lucro Líquido"
                      fill="#10b981"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={54}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* 3-Year Detail Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Histórico Fundamentalista (3 Anos) — {selectedTicker}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ano Ref.</th>
                    <th className="px-3 py-3 text-right">Receita Líquida</th>
                    <th className="px-3 py-3 text-right">EBITDA / EBIT</th>
                    <th className="px-3 py-3 text-right">Lucro Líquido</th>
                    <th className="px-3 py-3 text-right">Margem Líq.</th>
                    <th className="px-3 py-3 text-right">ROE</th>
                    <th className="px-3 py-3 text-right">Dív. Líq. / EBITDA</th>
                    <th className="px-3 py-3 text-right">DY (12M / Ano)</th>
                    <th className="px-4 py-3">Observação / Origem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeAssetRows.map((r, idx) => {
                    const rec = formatAbbreviatedMoney(r.receitaLiquida, r.moeda, r.receitaLiquidaRaw);
                    const ebit = formatAbbreviatedMoney(r.ebitdaEbit, r.moeda, r.ebitdaEbitRaw);
                    const luc = formatAbbreviatedMoney(r.lucroLiquido, r.moeda, r.lucroLiquidoRaw);
                    return (
                      <tr key={`${r.ticker}-${r.anoRef}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono-num font-bold text-slate-900">{r.anoRef}</td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-800" title={rec.exact}>
                          {rec.short}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700" title={ebit.exact}>
                          {ebit.short}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono-num font-semibold ${
                            r.lucroLiquido !== null && r.lucroLiquido < 0 ? 'text-red-600' : 'text-slate-900'
                          }`}
                          title={luc.exact}
                        >
                          {luc.short}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                          {formatPct(r.margemLiquida, r.margemLiquidaRaw)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num font-semibold text-slate-900">
                          {formatPct(r.roe, r.roeRaw)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                          {formatRatio(r.divLiqEbitda, r.divLiqEbitdaRaw)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {/* Neutral informational DY badge — never flagged red/bad for growth stocks */}
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 font-mono-num text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                            {formatPct(r.dy, r.dyRaw)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-500">
                          {r.observacaoOrigem || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* ============================ VIEW 2: COMPARATIVE OVERVIEW (LATEST YEAR) ============================ */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-700">
              Exibindo o exercício mais recente de cada ativo ({latestPerTicker.length} ativos) · clique na linha para ver os 3 anos e o gráfico
            </div>
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar ticker ou origem..."
                className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">
                      <button type="button" onClick={() => toggleOverviewSort('ticker')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        Ticker / Ano <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('receitaLiquida')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        Receita Líq. <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('ebitdaEbit')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        EBITDA / EBIT <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('lucroLiquido')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        Lucro Líq. <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('margemLiquida')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        Margem Líq. <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('roe')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        ROE <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('divLiqEbitda')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        Dív.Líq/EBITDA <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <button type="button" onClick={() => toggleOverviewSort('dy')} className="inline-flex items-center gap-1 hover:text-slate-900">
                        DY <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Observação / Origem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {latestPerTicker.map((r) => {
                    const rec = formatAbbreviatedMoney(r.receitaLiquida, r.moeda, r.receitaLiquidaRaw);
                    const ebit = formatAbbreviatedMoney(r.ebitdaEbit, r.moeda, r.ebitdaEbitRaw);
                    const luc = formatAbbreviatedMoney(r.lucroLiquido, r.moeda, r.lucroLiquidoRaw);
                    return (
                      <tr
                        key={`${r.ticker}-${r.anoRef}`}
                        onClick={() => {
                          setSelectedTicker(r.ticker);
                          setElderSelectedTicker(r.ticker);
                          setViewMode('asset');
                        }}
                        className="cursor-pointer transition hover:bg-teal-50/40"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                              {r.ticker}
                            </span>
                            <span className="font-mono-num text-[11px] font-semibold text-slate-600">
                              {r.anoRef}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-800" title={rec.exact}>
                          {rec.short}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700" title={ebit.exact}>
                          {ebit.short}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono-num font-semibold ${
                            r.lucroLiquido !== null && r.lucroLiquido < 0 ? 'text-red-600' : 'text-slate-900'
                          }`}
                          title={luc.exact}
                        >
                          {luc.short}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                          {formatPct(r.margemLiquida, r.margemLiquidaRaw)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num font-semibold text-slate-900">
                          {formatPct(r.roe, r.roeRaw)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                          {formatRatio(r.divLiqEbitda, r.divLiqEbitdaRaw)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 font-mono-num text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                            {formatPct(r.dy, r.dyRaw)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-500">
                          {r.observacaoOrigem || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
