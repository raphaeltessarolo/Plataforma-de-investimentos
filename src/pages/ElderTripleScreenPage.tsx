import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  RefreshCw,
  Search,
  ArrowUpDown,
  TrendingUp,
  TrendingDown,
  X,
  FileBarChart2,
  Loader2,
  AlertTriangle,
  SlidersHorizontal,
  Clock,
  Percent,
  CheckCircle2,
  Layers,
  ExternalLink,
  Play,
} from 'lucide-react';
import { ElderRadarResponse, ElderRadarRow } from '../types';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';
import { useElderScriptRunner } from '../hooks/useElderScriptRunner';

type SortField =
  | 'ticker'
  | 'precoAtual'
  | 'distMme26S'
  | 'estocLento'
  | 'pl'
  | 'pvp'
  | 'roe'
  | 'margemLiquida'
  | 'marketCap';

function formatMoney(val: number | null, currency: 'BRL' | 'USD', fallbackRaw = ''): string {
  if (val === null) return fallbackRaw || '—';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

function formatAbbreviatedCurrency(val: number | null, currency: 'BRL' | 'USD', fallbackRaw = ''): {
  short: string;
  exact: string;
} {
  if (val === null) return { short: fallbackRaw || '—', exact: fallbackRaw || 'Não disponível' };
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

function formatPctCell(val: number | null, raw: string, decimals = 1): string {
  if (val === null) return raw || '—';
  return `${val.toFixed(decimals).replace('.', ',')}%`;
}

function formatMultipleCell(val: number | null, raw: string, decimals = 2): string {
  if (val === null) return raw || '—';
  return `${val.toFixed(decimals).replace('.', ',')}x`;
}

function getTela1Badge(status: string): string {
  const up = status.toUpperCase();
  if (up.includes('(COMPRAR)') || up.includes('ALTA FORTE')) {
    return 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200';
  }
  if (up.includes('ATENTO') || up.includes('RECUO')) {
    return 'bg-amber-50 text-amber-800 ring-1 ring-amber-200';
  }
  if (up.includes('PROIBIDO') || up.includes('BAIXA')) {
    return 'bg-red-50 text-red-700 ring-1 ring-red-200';
  }
  return 'bg-slate-100 text-slate-700 ring-1 ring-slate-200';
}

function getVereditoBadge(veredito: string): string {
  const up = veredito
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (up.includes('PROXIMO') || up.includes('AGUARDAR')) {
    return 'bg-sky-50 text-sky-800 ring-1 ring-sky-200';
  }
  if (up.includes('ZONA DE VALOR')) {
    return 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300 font-bold';
  }
  if (up.includes('ESTICADO')) {
    return 'bg-orange-50 text-orange-800 ring-1 ring-orange-200';
  }
  if (up.includes('BAIXA')) {
    return 'bg-red-50 text-red-700 ring-1 ring-red-200';
  }
  return 'bg-slate-100 text-slate-700 ring-1 ring-slate-200';
}

function isZonaDeValorAportar(veredito: string): boolean {
  const up = veredito
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return up.includes('ZONA DE VALOR') && !up.includes('PROXIMO');
}

function isTela1AltaForte(status: string): boolean {
  const up = status.toUpperCase();
  return up.includes('ALTA FORTE') || up.includes('(COMPRAR)');
}

function formatClasseLabel(classe: string): string {
  switch (classe) {
    case 'ACAO_BR':
      return 'Ação BR';
    case 'FII':
      return 'FII';
    case 'ETF_BR':
      return 'ETF BR';
    case 'STOCK_EUA':
      return 'Stock EUA';
    case 'CRIPTO':
      return 'Cripto';
    default:
      return classe || '—';
  }
}

export function ElderTripleScreenPage() {
  const { openElderFundamentosForTicker, setActivePage, notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const [data, setData] = useState<ElderRadarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters & sorting
  const [classeFilter, setClasseFilter] = useState('Todas');
  const [tela1Filter, setTela1Filter] = useState('Todos');
  const [vereditoFilter, setVereditoFilter] = useState('Todos');
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<SortField>('ticker');
  const [sortAsc, setSortAsc] = useState(true);

  // Detail Drawer
  const [selectedRow, setSelectedRow] = useState<ElderRadarRow | null>(null);

  const fetchRadar = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const url = forceRefresh ? '/api/elder/radar?refresh=true' : '/api/elder/radar';
        const resp = await fetch(url);
        const json: ElderRadarResponse = await resp.json();
        setData(json);
        if (forceRefresh) {
          if (json.error) notify(json.error, 'error');
          else notify(`Planilha Radar_Elder atualizada (${json.rows.length} ativos)!`, 'success');
        }
      } catch (err: any) {
        const msg = err?.message || 'Erro ao conectar com /api/elder/radar.';
        setData({
          configured: false,
          source: 'unconfigured',
          cached: false,
          fetchedAt: new Date().toISOString(),
          metadata: { ultimaAtualizacao: '', selicMeta: null, selicMetaRaw: '' },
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
    fetchRadar(false);
  }, [fetchRadar]);

  const {
    isRunning: scriptRunning,
    isConfigured: scriptConfigured,
    elapsedSec: scriptElapsedSec,
    triggerScript,
  } = useElderScriptRunner({
    onCompleted: () => fetchRadar(true),
    notify,
  });

  const rows = useMemo(() => data?.rows || [], [data]);

  const classes = useMemo(
    () => Array.from(new Set(rows.map((r) => r.classe).filter(Boolean))).sort(),
    [rows]
  );
  const tela1Options = useMemo(
    () => Array.from(new Set(rows.map((r) => r.statusTela1).filter(Boolean))),
    [rows]
  );
  const vereditoOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.vereditoElder).filter(Boolean))),
    [rows]
  );

  const kpis = useMemo(() => {
    const zonaDeValor = rows.filter((r) => isZonaDeValorAportar(r.vereditoElder)).length;
    const altaForte = rows.filter((r) => isTela1AltaForte(r.statusTela1)).length;
    return { zonaDeValor, altaForte, total: rows.length };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toUpperCase();
    return rows
      .filter((r) => {
        if (classeFilter !== 'Todas' && r.classe !== classeFilter) return false;
        if (tela1Filter !== 'Todos' && r.statusTela1 !== tela1Filter) return false;
        if (vereditoFilter !== 'Todos' && r.vereditoElder !== vereditoFilter) return false;
        if (q && !r.ticker.includes(q) && !r.classe.includes(q) && !r.vereditoElder.toUpperCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortField === 'ticker') {
          return sortAsc ? a.ticker.localeCompare(b.ticker) : b.ticker.localeCompare(a.ticker);
        }
        const va = a[sortField];
        const vb = b[sortField];
        // Always keep nulls / N/A at the bottom regardless of asc/desc
        if (va === null && vb === null) return a.ticker.localeCompare(b.ticker);
        if (va === null) return 1;
        if (vb === null) return -1;
        const diff = va - vb;
        return sortAsc ? diff : -diff;
      });
  }, [rows, classeFilter, tela1Filter, vereditoFilter, search, sortField, sortAsc]);

  useEffect(() => {
    registerScreenContext({
      summary: `Triple Screen (Radar Elder — Google Sheets): ${filteredRows.length} de ${rows.length} ativos (${kpis.zonaDeValor} em Zona de Valor, ${kpis.altaForte} com Tela 1 Alta Forte).`,
      data: {
        ultimaAtualizacao: data?.metadata.ultimaAtualizacao,
        selicMeta: data?.metadata.selicMeta,
        zonaDeValorTickers: rows.filter((r) => isZonaDeValorAportar(r.vereditoElder)).map((r) => r.ticker),
        selectedTicker: selectedRow?.ticker,
      },
    });
  }, [filteredRows.length, rows, kpis, data?.metadata, selectedRow, registerScreenContext]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((v) => !v);
    } else {
      setSortField(field);
      setSortAsc(field === 'ticker' || field === 'distMme26S' || field === 'pl' || field === 'pvp');
    }
  };

  const hasActiveFilters =
    classeFilter !== 'Todas' || tela1Filter !== 'Todos' || vereditoFilter !== 'Todos' || search.trim() !== '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Triple Screen — Radar Elder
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
            Sistema Triple Screen de Alexander Elder (Tela 1 Mensal + Tela 2 Semanal + Múltiplos) alimentado pela planilha <span className="font-semibold text-slate-700">Radar_Elder_Investimentos</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActivePage('elder-fundamentos')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileBarChart2 className="h-3.5 w-3.5 text-teal-600" />
            Fundamentos 3 Anos
          </button>

          {scriptConfigured && (
            <button
              type="button"
              onClick={() => fetchRadar(true)}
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
            onClick={() => (scriptConfigured ? triggerScript() : fetchRadar(true))}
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Clock className="h-3.5 w-3.5 text-teal-600" /> Última Atualização (B2)
          </div>
          <div className="mt-1.5 font-mono-num text-base font-bold text-slate-900">
            {data?.metadata.ultimaAtualizacao || '—'}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {kpis.total} ativo(s) monitorado(s) na aba Radar_Elder
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Percent className="h-3.5 w-3.5 text-slate-600" /> Selic Meta (D2)
          </div>
          <div className="mt-1.5 font-mono-num text-xl font-bold text-slate-900">
            {data?.metadata.selicMeta !== null && data?.metadata.selicMeta !== undefined
              ? `${data.metadata.selicMeta.toFixed(2).replace('.', ',')}% a.a.`
              : data?.metadata.selicMetaRaw || '—'}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">Taxa básica vigente na planilha</div>
        </div>

        <button
          type="button"
          onClick={() => {
            const match = vereditoOptions.find((v) => isZonaDeValorAportar(v));
            if (match) setVereditoFilter((prev) => (prev === match ? 'Todos' : match));
          }}
          className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-left shadow-2xs transition hover:border-emerald-400"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Zona de Valor (Aportar)
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-extrabold text-emerald-900">
            {kpis.zonaDeValor}
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-emerald-700">
            Clique para filtrar oportunidades de aporte
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            const match = tela1Options.find((s) => isTela1AltaForte(s));
            if (match) setTela1Filter((prev) => (prev === match ? 'Todos' : match));
          }}
          className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 text-left shadow-2xs transition hover:border-teal-400"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-800">
            <TrendingUp className="h-3.5 w-3.5 text-teal-600" /> Tela 1 — Alta Forte (Comprar)
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-extrabold text-teal-900">
            {kpis.altaForte}
          </div>
          <div className="mt-0.5 text-[10px] font-medium text-teal-700">
            Tendência mensal favorável (maré de alta)
          </div>
        </button>
      </div>

      {/* Friendly Setup / Error Banner */}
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
              <div>• <strong>GOOGLE_SHEETS_ID</strong> — ID da planilha (trecho entre <code>/d/</code> e <code>/edit</code> na URL)</div>
              <div>• <strong>GOOGLE_SERVICE_ACCOUNT_EMAIL</strong> — e-mail da Service Account (compartilhe a planilha como <em>Leitor</em> com ele)</div>
              <div>• <strong>GOOGLE_PRIVATE_KEY</strong> — chave privada PEM da Service Account</div>
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
            Filtros Triple Screen ({filteredRows.length} de {rows.length} ativos)
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setClasseFilter('Todas');
                setTela1Filter('Todos');
                setVereditoFilter('Todos');
                setSearch('');
              }}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="text-[11px] font-semibold text-slate-600">Buscar Ticker</label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ex: ITUB4, NVDA, HGLG11..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs uppercase focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-600">Classe</label>
            <select
              value={classeFilter}
              onChange={(e) => setClasseFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="Todas">Todas as classes</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {formatClasseLabel(c)} ({c})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-600">Status Tela 1 (Mensal)</label>
            <select
              value={tela1Filter}
              onChange={(e) => setTela1Filter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="Todos">Todos os status</option>
              {tela1Options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-600">Veredito Técnico Elder</label>
            <select
              value={vereditoFilter}
              onChange={(e) => setVereditoFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="Todos">Todos os vereditos</option>
              {vereditoOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Radar Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">
                  <button type="button" onClick={() => toggleSort('ticker')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Ticker / Classe <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('precoAtual')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Preço <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3">Tela 1 (Mensal)</th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('distMme26S')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Dist. MME 26S <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3">Veredito Técnico Elder</th>
                <th className="px-3 py-3">Zona de Valor</th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('pl')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    P/L <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('pvp')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    P/VP <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('roe')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    ROE <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('marketCap')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Market Cap <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                      Lendo aba Radar_Elder no Google Sheets...
                    </span>
                  </td>
                </tr>
              )}
              {!loading && filteredRows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    {data?.configured
                      ? 'Nenhum ativo corresponde aos filtros selecionados.'
                      : 'Configure as credenciais do Google Sheets no Render para carregar o Radar Elder.'}
                  </td>
                </tr>
              )}
              {!loading &&
                filteredRows.map((row) => {
                  const mcap = formatAbbreviatedCurrency(row.marketCap, row.moeda, row.marketCapRaw);
                  return (
                    <tr
                      key={row.ticker}
                      onClick={() => setSelectedRow(row)}
                      className="cursor-pointer transition hover:bg-teal-50/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                            {row.ticker}
                          </span>
                          <div>
                            <div className="text-[11px] font-semibold text-slate-700">
                              {formatClasseLabel(row.classe)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {row.moeda} {row.dataRef ? `· ${row.dataRef}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-bold text-slate-900">
                        {formatMoney(row.precoAtual, row.moeda, row.precoAtualRaw)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ${getTela1Badge(
                            row.statusTela1
                          )}`}
                        >
                          {row.statusTela1 || '—'}
                        </span>
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono-num font-semibold ${
                          row.distMme26S !== null
                            ? row.distMme26S <= 2 && row.distMme26S >= -5
                              ? 'text-emerald-700'
                              : row.distMme26S > 12
                              ? 'text-orange-700'
                              : 'text-slate-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatPctCell(row.distMme26S, row.distMme26SRaw, 1)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${getVereditoBadge(
                            row.vereditoElder
                          )}`}
                        >
                          {row.vereditoElder || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono-num text-[11px] text-slate-700">
                        {row.zonaDeValor || '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                        {formatMultipleCell(row.pl, row.plRaw, 1)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono-num font-semibold ${
                          row.pvp !== null && row.pvp > 0 && row.pvp <= 1
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatMultipleCell(row.pvp, row.pvpRaw, 2)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-semibold text-slate-800">
                        {formatPctCell(row.roe, row.roeRaw, 1)}
                      </td>
                      <td
                        className="px-3 py-3 text-right font-mono-num text-slate-600"
                        title={mcap.exact}
                      >
                        {mcap.short}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Asset Detail Slide-over Drawer */}
      {selectedRow && (
        <div
          onClick={() => setSelectedRow(null)}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
          >
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-teal-500/20 px-2.5 py-0.5 font-mono-num text-base font-extrabold text-teal-300">
                    {selectedRow.ticker}
                  </span>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200">
                    {formatClasseLabel(selectedRow.classe)} · {selectedRow.moeda}
                  </span>
                  {selectedRow.dataRef && (
                    <span className="text-[11px] text-slate-400">Ref.: {selectedRow.dataRef}</span>
                  )}
                </div>
                <div className="mt-2 font-mono-num text-2xl font-bold">
                  {formatMoney(selectedRow.precoAtual, selectedRow.moeda, selectedRow.precoAtualRaw)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Top Verdicts */}
              <div className="flex flex-wrap gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${getTela1Badge(
                    selectedRow.statusTela1
                  )}`}
                >
                  Tela 1: {selectedRow.statusTela1 || '—'}
                </span>
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${getVereditoBadge(
                    selectedRow.vereditoElder
                  )}`}
                >
                  {selectedRow.vereditoElder || '—'}
                </span>
              </div>

              {/* Zona de Valor Highlight */}
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                  Zona de Valor (Faixa de Aporte Elder)
                </div>
                <div className="mt-1 font-mono-num text-lg font-extrabold text-teal-950">
                  {selectedRow.zonaDeValor || 'Não informada'}
                </div>
              </div>

              {/* Tela 1 — Mensal */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                  <Layers className="h-4 w-4 text-teal-600" /> Tela 1 — Tendência Mensal (Maré)
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">MME 26M</div>
                    <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">
                      {formatMoney(selectedRow.mme26M, selectedRow.moeda, selectedRow.mme26MRaw)}
                    </div>
                    {selectedRow.inclMme26M && (
                      <div
                        className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold ${
                          selectedRow.inclMme26M.includes('SUBINDO') ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {selectedRow.inclMme26M.includes('SUBINDO') ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {selectedRow.inclMme26M}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">MACD Histograma (M)</div>
                    <div className="mt-1 font-mono-num text-sm font-bold text-slate-900">
                      {selectedRow.macdHistMRaw || (selectedRow.macdHistM !== null ? selectedRow.macdHistM.toFixed(3) : '—')}
                    </div>
                    {selectedRow.inclMacdM && (
                      <div
                        className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold ${
                          selectedRow.inclMacdM.includes('SUBINDO') ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {selectedRow.inclMacdM.includes('SUBINDO') ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {selectedRow.inclMacdM}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Tela 2 — Semanal */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-800">
                  <Activity className="h-4 w-4 text-teal-600" /> Tela 2 — Semanal (Canal 95% &amp; Osciladores)
                </h3>

                {/* Visual Channel Position Bar when numeric bounds exist */}
                {selectedRow.canalInfS !== null &&
                  selectedRow.canalSupS !== null &&
                  selectedRow.precoAtual !== null &&
                  selectedRow.canalSupS > selectedRow.canalInfS && (
                    <div className="rounded-lg bg-slate-50 p-3">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
                        <span>Canal Inf: {formatMoney(selectedRow.canalInfS, selectedRow.moeda)}</span>
                        <span>MME 26S: {formatMoney(selectedRow.mme26S, selectedRow.moeda, selectedRow.mme26SRaw)}</span>
                        <span>Canal Sup: {formatMoney(selectedRow.canalSupS, selectedRow.moeda)}</span>
                      </div>
                      <div className="relative mt-2 h-2.5 w-full rounded-full bg-linear-to-r from-emerald-200 via-slate-200 to-orange-200">
                        <div
                          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-slate-900 shadow-sm"
                          style={{
                            left: `${Math.max(
                              2,
                              Math.min(
                                98,
                                ((selectedRow.precoAtual - selectedRow.canalInfS) /
                                  (selectedRow.canalSupS - selectedRow.canalInfS)) *
                                  100
                              )
                            )}%`,
                          }}
                          title={`Preço atual: ${formatMoney(selectedRow.precoAtual, selectedRow.moeda)}`}
                        />
                      </div>
                    </div>
                  )}

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
                  {[
                    { label: 'MME 26S', val: formatMoney(selectedRow.mme26S, selectedRow.moeda, selectedRow.mme26SRaw) },
                    { label: 'Dist. MME 26S', val: formatPctCell(selectedRow.distMme26S, selectedRow.distMme26SRaw, 2) },
                    { label: 'Coef. Canal', val: selectedRow.coefCanalRaw || (selectedRow.coefCanal !== null ? `${selectedRow.coefCanal}%` : '—') },
                    { label: 'Índice Força (2S)', val: selectedRow.indiceForca2SRaw || '—' },
                    { label: 'Poder Ursos (13S)', val: selectedRow.poderUrsos13SRaw || '—' },
                    { label: 'Estoc. Lento (5,3,3)', val: selectedRow.estocLentoRaw || '—' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                      <div className="text-[10px] font-semibold text-slate-500">{item.label}</div>
                      <div className="mt-1 font-mono-num text-xs font-bold text-slate-900">{item.val}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Current Multiples */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Múltiplos Fundamentais Atuais
                  </h3>
                  {selectedRow.fonteFundamentos && (
                    <span className="text-[10px] font-medium text-slate-400">
                      Fonte: {selectedRow.fonteFundamentos}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
                  {[
                    { label: 'P/L', val: formatMultipleCell(selectedRow.pl, selectedRow.plRaw, 2) },
                    { label: 'LPA', val: formatMoney(selectedRow.lpa, selectedRow.moeda, selectedRow.lpaRaw) },
                    { label: 'P/VP', val: formatMultipleCell(selectedRow.pvp, selectedRow.pvpRaw, 2) },
                    { label: 'ROE', val: formatPctCell(selectedRow.roe, selectedRow.roeRaw, 1) },
                    { label: 'Margem Líq.', val: formatPctCell(selectedRow.margemLiquida, selectedRow.margemLiquidaRaw, 1) },
                    {
                      label: 'Market Cap',
                      val: formatAbbreviatedCurrency(selectedRow.marketCap, selectedRow.moeda, selectedRow.marketCapRaw).short,
                      title: formatAbbreviatedCurrency(selectedRow.marketCap, selectedRow.moeda, selectedRow.marketCapRaw).exact,
                    },
                  ].map((m) => (
                    <div
                      key={m.label}
                      title={m.title}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5"
                    >
                      <div className="text-[10px] font-semibold text-slate-500">{m.label}</div>
                      <div className="mt-1 font-mono-num text-xs font-bold text-slate-900">{m.val}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = selectedRow.ticker;
                  setSelectedRow(null);
                  openElderFundamentosForTicker(t);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700"
              >
                <FileBarChart2 className="h-4 w-4" />
                Ver Fundamentos 3 Anos
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
