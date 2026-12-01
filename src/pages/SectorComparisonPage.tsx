import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  FileUp,
  BookOpen,
  GraduationCap,
  ArrowUpDown,
  Loader2,
  PlusCircle,
  SlidersHorizontal,
} from 'lucide-react';
import { CompanyStatementsBundle, MarketStatement, SectorBenchmark } from '../types';
import { formatPercent } from '../utils/formatters';
import { IndicatorTooltip } from '../components/IndicatorTooltip';
import { IndicatorGlossaryModal } from '../components/IndicatorGlossaryModal';
import { StatementUploadModal } from '../components/StatementUploadModal';
import { ScreenerAIAnalysisPanel } from '../components/ScreenerAIAnalysisPanel';
import { CompanyStatementDrawer } from '../components/CompanyStatementDrawer';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';

type SortKey = 'roe' | 'roic' | 'margemLiquida' | 'margemEbitda' | 'dividaLiquidaEbitda' | 'liquidezCorrente' | 'pl' | 'pvp' | 'dy';

export function SectorComparisonPage() {
  const { notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const [companies, setCompanies] = useState<MarketStatement[]>([]);
  const [benchmarks, setBenchmarks] = useState<SectorBenchmark[]>([]);
  const [sectors, setSectors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Lazy ingestion search
  const [ingestTicker, setIngestTicker] = useState('');
  const [ingesting, setIngesting] = useState(false);

  // Filters
  const [sector, setSector] = useState('Todos');
  const [search, setSearch] = useState('');
  const [minRoe, setMinRoe] = useState(0);
  const [minRoic, setMinRoic] = useState(0);
  const [maxDebtEbitda, setMaxDebtEbitda] = useState(6);
  const [minLiquidity, setMinLiquidity] = useState(0);
  const [minNetMargin, setMinNetMargin] = useState(0);
  const [maxPvp, setMaxPvp] = useState(15); // >= 15 means Sem limite
  const [sortKey, setSortKey] = useState<SortKey>('roe');
  const [sortAsc, setSortAsc] = useState(false);

  // UI overlays
  const [didacticMode, setDidacticMode] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedBundle, setSelectedBundle] = useState<CompanyStatementsBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);

  const loadScreener = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/statements/screener');
      if (resp.ok) {
        const data = await resp.json();
        setCompanies(data.companies || []);
        setBenchmarks(data.benchmarks || []);
        setSectors(data.sectors || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadScreener();
  }, [loadScreener]);

  const openCompanyDrawer = useCallback(async (ticker: string) => {
    setLoadingBundle(true);
    try {
      const resp = await fetch(`/api/statements/company/${encodeURIComponent(ticker)}`);
      if (resp.ok) {
        const bundle: CompanyStatementsBundle = await resp.json();
        setSelectedBundle(bundle);
      }
    } finally {
      setLoadingBundle(false);
    }
  }, []);

  // Lazy Batch Fetching for ANY B3 ticker
  const handleIngestTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = ingestTicker.trim().toUpperCase().replace(/\.SA$/, '');
    if (!clean) return;
    setIngesting(true);
    try {
      const resp = await fetch(`/api/statements/company/${encodeURIComponent(clean)}`);
      if (resp.ok) {
        const bundle: CompanyStatementsBundle = await resp.json();
        await loadScreener();
        setSelectedBundle(bundle);
        setIngestTicker('');
        notify(`Série histórica de ${bundle.ticker} (12T ITR + 5A DFP + LTM) carregada!`, 'success');
      }
    } finally {
      setIngesting(false);
    }
  };

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toUpperCase();
    return companies
      .filter((c) => {
        if (sector !== 'Todos' && c.sector !== sector) return false;
        if (q && !c.ticker.includes(q) && !c.companyName.toUpperCase().includes(q) && !c.sector.toUpperCase().includes(q)) {
          return false;
        }
        if (c.multiples.roe < minRoe) return false;
        if (c.multiples.roic < minRoic) return false;
        if (c.multiples.dividaLiquidaEbitda > maxDebtEbitda) return false;
        if (c.multiples.liquidezCorrente < minLiquidity) return false;
        if (c.multiples.margemLiquida < minNetMargin) return false;
        if (maxPvp < 15 && c.multiples.pvp > maxPvp) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = (a.multiples[sortKey] || 0) - (b.multiples[sortKey] || 0);
        return sortAsc ? diff : -diff;
      });
  }, [companies, sector, search, minRoe, minRoic, maxDebtEbitda, minLiquidity, minNetMargin, maxPvp, sortKey, sortAsc]);

  const activeBenchmark = useMemo<SectorBenchmark>(() => {
    if (sector !== 'Todos') {
      const found = benchmarks.find((b) => b.sector === sector);
      if (found) return found;
    }
    const list = filteredCompanies.length > 0 ? filteredCompanies : companies;
    const n = Math.max(1, list.length);
    const avg = (fn: (m: MarketStatement['multiples']) => number) =>
      Number((list.reduce((s, c) => s + fn(c.multiples), 0) / n).toFixed(2));
    return {
      sector: sector === 'Todos' ? 'Média da Seleção Atual' : sector,
      companyCount: list.length,
      roe: avg((m) => m.roe),
      roic: avg((m) => m.roic),
      margemLiquida: avg((m) => m.margemLiquida),
      margemEbitda: avg((m) => m.margemEbitda),
      dividaLiquidaEbitda: avg((m) => m.dividaLiquidaEbitda),
      liquidezCorrente: avg((m) => m.liquidezCorrente),
      pvp: avg((m) => m.pvp),
      updatedAt: new Date().toISOString(),
    };
  }, [sector, benchmarks, filteredCompanies, companies]);

  const filtersSignature = `${sector}|${search}|${minRoe}|${minRoic}|${maxDebtEbitda}|${minLiquidity}|${minNetMargin}|${maxPvp}|${filteredCompanies.length}`;

  useEffect(() => {
    if (selectedBundle) return;
    registerScreenContext({
      summary: `Screener (${sector}): ${filteredCompanies.length} empresas filtradas (ROE >= ${minRoe}%, ROIC >= ${minRoic}%, Dív/EBITDA <= ${maxDebtEbitda}x${maxPvp < 15 ? `, P/VP <= ${maxPvp.toFixed(1)}x` : ''}).`,
      data: {
        sector,
        filteredCount: filteredCompanies.length,
        topTickers: filteredCompanies.slice(0, 6).map((c) => c.ticker),
        filters: { minRoe, minRoic, maxDebtEbitda, minLiquidity, minNetMargin, maxPvp: maxPvp < 15 ? maxPvp : null },
      },
    });
  }, [sector, filteredCompanies, minRoe, minRoic, maxDebtEbitda, minLiquidity, minNetMargin, maxPvp, selectedBundle, registerScreenContext]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key === 'dividaLiquidaEbitda' || key === 'pl' || key === 'pvp');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Comparativo Setorial & Screener</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Ingestão sob demanda (12T ITR · 5A DFP · LTM), benchmarks setoriais, upload de Releases PDF e análise IA em 2 níveis
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDidacticMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              didacticMode
                ? 'border-teal-600 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <GraduationCap className="h-4 w-4 text-teal-600" />
            Modo Didático
          </button>

          <button
            type="button"
            onClick={() => setGlossaryOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <BookOpen className="h-4 w-4 text-slate-500" />
            Glossário
          </button>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-teal-700"
          >
            <FileUp className="h-4 w-4" />
            Upload Release PDF
          </button>
        </div>
      </div>

      {/* Lazy Batch Ingestion Bar */}
      <form
        onSubmit={handleIngestTicker}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
      >
        <div className="min-w-[240px] flex-1">
          <div className="text-xs font-semibold text-slate-900">
            Ingestão Histórica Sob Demanda (Lazy Batch Fetching B3)
          </div>
          <p className="text-[11px] text-slate-500">
            Digite qualquer ticker da B3 (ex: CMIG4, CPLE6, CXSE3, PSSA3, KEPL3) para gerar automaticamente 12T + 5A + LTM e abrir o raio-x.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={ingestTicker}
            onChange={(e) => setIngestTicker(e.target.value.toUpperCase())}
            placeholder="Ex: CMIG4, PSSA3..."
            className="w-44 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold uppercase focus:border-teal-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={ingesting || !ingestTicker.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {ingesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlusCircle className="h-3.5 w-3.5" />}
            Carregar Série B3
          </button>
        </div>
      </form>

      {/* Didactic Mode Panel (optional always-visible helper) */}
      {didacticMode && (
        <div className="grid gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4 text-xs text-teal-950 sm:grid-cols-3 animate-fade-in-up">
          <div>
            <div className="font-bold text-teal-900">1. Rentabilidade (ROE & ROIC)</div>
            <p className="mt-1 leading-relaxed text-teal-900/80">
              Busque empresas com ROE &gt; 15% e ROIC &gt; 12% consistentes por 5 anos. Quando o ROIC supera a taxa de juros, o negócio cria valor real.
            </p>
          </div>
          <div>
            <div className="font-bold text-teal-900">2. Saúde Financeira</div>
            <p className="mt-1 leading-relaxed text-teal-900/80">
              Dívida Líquida/EBITDA abaixo de 2,0x (ou negativa = caixa líquido) e Liquidez Corrente acima de 1,2x protegem a empresa em ciclos de Selic alta.
            </p>
          </div>
          <div>
            <div className="font-bold text-teal-900">3. Comparação Justa</div>
            <p className="mt-1 leading-relaxed text-teal-900/80">
              Compare margens e múltiplos sempre dentro do mesmo setor usando os 6 KPIs de benchmark abaixo antes de decidir o preço justo.
            </p>
          </div>
        </div>
      )}

      {/* Sector Benchmark KPIs */}
      <div>
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-700">
            Benchmarks Setoriais — {activeBenchmark.sector} ({activeBenchmark.companyCount} empresas)
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[
            { key: 'ROE' as const, label: 'ROE Médio', value: formatPercent(activeBenchmark.roe, 1) },
            { key: 'ROIC' as const, label: 'ROIC Médio', value: formatPercent(activeBenchmark.roic, 1) },
            { key: 'MARGEM_LIQUIDA' as const, label: 'Margem Líq.', value: formatPercent(activeBenchmark.margemLiquida, 1) },
            { key: 'MARGEM_EBITDA' as const, label: 'Margem EBITDA', value: formatPercent(activeBenchmark.margemEbitda, 1) },
            { key: 'DIV_LIQ_EBITDA' as const, label: 'Dív. Líq./EBITDA', value: `${activeBenchmark.dividaLiquidaEbitda.toFixed(2)}x` },
            { key: 'LIQUIDEZ_CORRENTE' as const, label: 'Liq. Corrente', value: `${activeBenchmark.liquidezCorrente.toFixed(2)}x` },
            {
              key: 'PVP' as const,
              label: 'P/VP Médio',
              value:
                typeof activeBenchmark.pvp === 'number' && activeBenchmark.pvp > 0
                  ? `${activeBenchmark.pvp.toFixed(2)}x`
                  : '—',
            },
          ].map((kpi) => (
            <div key={kpi.key} className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-medium text-slate-500">
                <IndicatorTooltip indicatorKey={kpi.key} label={kpi.label} />
              </div>
              <div className="mt-1.5 font-mono-num text-lg font-bold text-slate-900">{kpi.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Quantitative Filters & Sliders */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            <SlidersHorizontal className="h-4 w-4 text-teal-600" />
            Filtros Quantitativos ({filteredCompanies.length} de {companies.length})
          </div>
          <button
            type="button"
            onClick={() => {
              setSector('Todos');
              setSearch('');
              setMinRoe(0);
              setMinRoic(0);
              setMaxDebtEbitda(6);
              setMinLiquidity(0);
              setMinNetMargin(0);
              setMaxPvp(15);
            }}
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            Limpar filtros
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="text-[11px] font-semibold text-slate-600">Setor Econômico</label>
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="Todos">Todos os setores</option>
              {sectors.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-600">Buscar Ticker ou Empresa</label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ex: WEGE3, Energia..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs"
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>ROE Mínimo</span>
              <span className="font-mono-num text-teal-700">{minRoe}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={35}
              step={1}
              value={minRoe}
              onChange={(e) => setMinRoe(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>ROIC Mínimo</span>
              <span className="font-mono-num text-teal-700">{minRoic}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={30}
              step={1}
              value={minRoic}
              onChange={(e) => setMinRoic(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>Dív. Líq./EBITDA Máx.</span>
              <span className="font-mono-num text-teal-700">{maxDebtEbitda.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0}
              max={6}
              step={0.2}
              value={maxDebtEbitda}
              onChange={(e) => setMaxDebtEbitda(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>Liquidez Corrente Mín.</span>
              <span className="font-mono-num text-teal-700">{minLiquidity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0}
              max={3}
              step={0.1}
              value={minLiquidity}
              onChange={(e) => setMinLiquidity(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>Margem Líquida Mín.</span>
              <span className="font-mono-num text-teal-700">{minNetMargin}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={40}
              step={1}
              value={minNetMargin}
              onChange={(e) => setMinNetMargin(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>P/VP Máximo</span>
              <span className="font-mono-num text-teal-700">
                {maxPvp >= 15 ? 'Sem limite' : `${maxPvp.toFixed(1)}x`}
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={15}
              step={0.1}
              value={maxPvp}
              onChange={(e) => setMaxPvp(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Macro Screener AI Panel */}
      <ScreenerAIAnalysisPanel
        companies={filteredCompanies}
        filtersSignature={filtersSignature}
        filtersObject={{
          sector,
          minRoe,
          minRoic,
          maxDebtEbitda,
          minLiquidity,
          minNetMargin,
          maxPvp: maxPvp < 15 ? maxPvp : undefined,
        }}
        sectorBenchmark={activeBenchmark}
        onSelectTicker={openCompanyDrawer}
      />

      {/* Ranking Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Empresa</th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('roe')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="ROE" label="ROE" /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('roic')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="ROIC" label="ROIC" /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('margemLiquida')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    M. Líq. <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('dividaLiquidaEbitda')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Dív/EBITDA <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('pl')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="PL" label="P/L" /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('pvp')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="PVP" label="P/VP" /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('dy')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="DY" label="DY" /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Diagnóstico Automático</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    Carregando base fundamentalista...
                  </td>
                </tr>
              )}
              {!loading && filteredCompanies.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    Nenhuma empresa corresponde aos filtros selecionados.
                  </td>
                </tr>
              )}
              {filteredCompanies.map((c) => (
                <tr
                  key={c.ticker}
                  onClick={() => openCompanyDrawer(c.ticker)}
                  className="cursor-pointer transition hover:bg-teal-50/40"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                        {c.ticker}
                      </span>
                      <div>
                        <div className="font-semibold text-slate-900">{c.companyName}</div>
                        <div className="text-[11px] text-slate-500">{c.sector}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num font-semibold text-slate-900">
                    {formatPercent(c.multiples.roe, 1)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                    {formatPercent(c.multiples.roic, 1)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                    {formatPercent(c.multiples.margemLiquida, 1)}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                    {c.multiples.dividaLiquidaEbitda.toFixed(2)}x
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                    {c.multiples.pl > 0 ? `${c.multiples.pl.toFixed(1)}x` : '—'}
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-mono-num font-semibold ${
                      c.multiples.pvp > 0 && c.multiples.pvp <= 1
                        ? 'text-emerald-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {c.multiples.pvp > 0 ? `${c.multiples.pvp.toFixed(2)}x` : '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono-num font-medium text-teal-700">
                    {formatPercent(c.multiples.dy, 1)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.badges.slice(0, 2).map((b) => (
                        <span
                          key={b.id}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            b.tone === 'positive'
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : b.tone === 'danger'
                              ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                              : b.tone === 'warning'
                              ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {b.label}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {loadingBundle && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-xl">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
          Carregando série histórica (12T + 5A + LTM)...
        </div>
      )}

      <IndicatorGlossaryModal open={glossaryOpen} onClose={() => setGlossaryOpen(false)} />
      <StatementUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onPublished={(ticker) => {
          loadScreener();
          notify(`Release de ${ticker} publicado e benchmarks setoriais recalculados!`, 'success');
        }}
      />
      <CompanyStatementDrawer bundle={selectedBundle} onClose={() => setSelectedBundle(null)} />
    </div>
  );
}
