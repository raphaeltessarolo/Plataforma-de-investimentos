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
  RefreshCw,
  Briefcase,
  Building2,
  TrendingUp,
} from 'lucide-react';
import { CompanyStatementsBundle, MarketStatement, SectorBenchmark } from '../types';
import { formatCurrency, formatPercent } from '../utils/formatters';
import { IndicatorTooltip } from '../components/IndicatorTooltip';
import { IndicatorGlossaryModal } from '../components/IndicatorGlossaryModal';
import { StatementUploadModal } from '../components/StatementUploadModal';
import { ScreenerAIAnalysisPanel } from '../components/ScreenerAIAnalysisPanel';
import { CompanyStatementDrawer } from '../components/CompanyStatementDrawer';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';

type SortKey =
  | 'price'
  | 'roe'
  | 'roic'
  | 'margemLiquida'
  | 'margemEbitda'
  | 'dividaLiquidaEbitda'
  | 'liquidezCorrente'
  | 'pl'
  | 'pvp'
  | 'dy';

export function SectorComparisonPage() {
  const { assets } = usePortfolio();
  const { notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const [assetType, setAssetType] = useState<'stocks' | 'fiis'>('stocks');
  const [companies, setCompanies] = useState<MarketStatement[]>([]);
  const [benchmarks, setBenchmarks] = useState<SectorBenchmark[]>([]);
  const [sectors, setSectors] = useState<string[]>([]);
  const [dataSource, setDataSource] = useState('Fundamentus (B3 Ao Vivo)');
  const [lastUpdatedAt, setLastUpdatedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // On-demand ticker search
  const [ingestTicker, setIngestTicker] = useState('');
  const [ingesting, setIngesting] = useState(false);

  // Filters
  const [onlyMyPortfolio, setOnlyMyPortfolio] = useState(false);
  const [sector, setSector] = useState('Todos');
  const [search, setSearch] = useState('');
  const [minRoe, setMinRoe] = useState(0);
  const [minRoic, setMinRoic] = useState(0);
  const [maxDebtEbitda, setMaxDebtEbitda] = useState(6);
  const [minLiquidity, setMinLiquidity] = useState(0);
  const [minNetMargin, setMinNetMargin] = useState(0);
  const [maxPvp, setMaxPvp] = useState(15); // >= 15 means Sem limite
  const [minDy, setMinDy] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>('roe');
  const [sortAsc, setSortAsc] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);

  // UI overlays
  const [didacticMode, setDidacticMode] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedBundle, setSelectedBundle] = useState<CompanyStatementsBundle | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);

  const portfolioTickerSet = useMemo(() => {
    const s = new Set<string>();
    for (const a of assets) {
      const up = a.ticker.trim().toUpperCase().replace(/\.SA$/, '');
      s.add(up);
      if (/^[A-Z]{4}\d{1,2}F$/.test(up)) s.add(up.slice(0, -1));
    }
    return s;
  }, [assets]);

  const loadScreener = useCallback(async (type: 'stocks' | 'fiis', force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const qs = new URLSearchParams({ assetType: type });
      if (force) qs.set('refresh', '1');
      const resp = await fetch(`/api/statements/screener?${qs.toString()}`);
      if (resp.ok) {
        const data = await resp.json();
        setCompanies(data.companies || []);
        setBenchmarks(data.benchmarks || []);
        setSectors(data.sectors || []);
        setDataSource(data.dataSource || 'Fundamentus (B3 Ao Vivo)');
        setLastUpdatedAt(data.lastUpdatedAt || '');
        if (force) {
          notify(
            `Base real atualizada: ${(data.companies || []).length} ${type === 'fiis' ? 'FIIs' : 'ações'} da B3 (${data.dataSource || 'Fundamentus'}).`,
            'success'
          );
        }
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => {
    setSector('Todos');
    setShowAllRows(false);
    setSortKey(assetType === 'fiis' ? 'dy' : 'roe');
    setSortAsc(false);
    loadScreener(assetType, false);
  }, [assetType, loadScreener]);

  const openCompanyDrawer = useCallback(async (ticker: string) => {
    setLoadingBundle(true);
    try {
      const resp = await fetch(`/api/statements/company/${encodeURIComponent(ticker)}`);
      const json = await resp.json().catch(() => null);
      if (resp.ok && json) {
        setSelectedBundle(json);
      } else {
        notify(json?.error || `Ativo ${ticker} não encontrado na base real da B3.`, 'error');
      }
    } finally {
      setLoadingBundle(false);
    }
  }, [notify]);

  // Real live lookup for ANY B3 stock or FII on Fundamentus
  const handleIngestTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = ingestTicker.trim().toUpperCase().replace(/\.SA$/, '');
    if (!clean) return;
    setIngesting(true);
    try {
      const resp = await fetch(`/api/statements/company/${encodeURIComponent(clean)}`);
      const json = await resp.json().catch(() => null);
      if (resp.ok && json) {
        await loadScreener(assetType, false);
        setSelectedBundle(json);
        setIngestTicker('');
        notify(`Dados reais de ${json.ticker} (${json.ltm?.source || 'Fundamentus B3'}) carregados!`, 'success');
      } else {
        notify(json?.error || `Ativo "${clean}" não encontrado na B3/Fundamentus.`, 'error');
      }
    } finally {
      setIngesting(false);
    }
  };

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toUpperCase();
    return companies
      .filter((c) => {
        if (onlyMyPortfolio && !portfolioTickerSet.has(c.ticker.toUpperCase())) return false;
        if (sector !== 'Todos' && c.sector !== sector) return false;
        if (q && !c.ticker.includes(q) && !c.companyName.toUpperCase().includes(q) && !c.sector.toUpperCase().includes(q)) {
          return false;
        }
        if (minRoe > 0 && c.multiples.roe < minRoe) return false;
        if (minRoic > 0 && c.multiples.roic < minRoic) return false;
        if (assetType === 'stocks' && maxDebtEbitda < 6 && c.multiples.dividaLiquidaEbitda > maxDebtEbitda) return false;
        if (assetType === 'stocks' && minLiquidity > 0 && c.multiples.liquidezCorrente < minLiquidity) return false;
        if (minNetMargin > 0 && c.multiples.margemLiquida < minNetMargin) return false;
        if (maxPvp < 15 && (c.multiples.pvp <= 0 || c.multiples.pvp > maxPvp)) return false;
        if (minDy > 0 && c.multiples.dy < minDy) return false;
        return true;
      })
      .sort((a, b) => {
        const valA = sortKey === 'price' ? a.priceAtPeriod || 0 : a.multiples[sortKey] || 0;
        const valB = sortKey === 'price' ? b.priceAtPeriod || 0 : b.multiples[sortKey] || 0;
        // Push zero/N/A values to the bottom when sorting ascending (e.g. lowest P/L or P/VP)
        if (sortAsc) {
          if (valA <= 0 && valB > 0) return 1;
          if (valB <= 0 && valA > 0) return -1;
        }
        const diff = valA - valB;
        return sortAsc ? diff : -diff;
      });
  }, [
    companies,
    onlyMyPortfolio,
    portfolioTickerSet,
    sector,
    search,
    minRoe,
    minRoic,
    maxDebtEbitda,
    minLiquidity,
    minNetMargin,
    maxPvp,
    minDy,
    sortKey,
    sortAsc,
    assetType,
  ]);

  const activeBenchmark = useMemo<SectorBenchmark>(() => {
    if (!onlyMyPortfolio && sector !== 'Todos') {
      const found = benchmarks.find((b) => b.sector === sector);
      if (found) return found;
    }
    const list = filteredCompanies.length > 0 ? filteredCompanies : companies;
    const cleanAvg = (
      fn: (m: MarketStatement['multiples']) => number,
      predicate: (v: number) => boolean = (v) => Number.isFinite(v) && v !== 0
    ) => {
      const vals = list.map((c) => fn(c.multiples)).filter(predicate);
      if (vals.length === 0) return 0;
      return Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2));
    };
    return {
      sector: onlyMyPortfolio
        ? 'Média dos Ativos da Minha Carteira'
        : sector === 'Todos'
        ? 'Média da Seleção Atual'
        : sector,
      companyCount: list.length,
      roe: cleanAvg((m) => m.roe, (v) => v > -100 && v < 150 && v !== 0),
      roic: cleanAvg((m) => m.roic, (v) => v > -100 && v < 150 && v !== 0),
      margemLiquida: cleanAvg((m) => m.margemLiquida, (v) => v > -100 && v < 100 && v !== 0),
      margemEbitda: cleanAvg((m) => m.margemEbitda, (v) => v > -100 && v < 100 && v !== 0),
      dividaLiquidaEbitda: cleanAvg((m) => m.dividaLiquidaEbitda, (v) => v > -10 && v < 15 && v !== 0),
      liquidezCorrente: cleanAvg((m) => m.liquidezCorrente, (v) => v > 0 && v < 20),
      pvp: cleanAvg((m) => m.pvp, (v) => v > 0 && v < 25),
      updatedAt: new Date().toISOString(),
    };
  }, [onlyMyPortfolio, sector, benchmarks, filteredCompanies, companies]);

  const filtersSignature = `${assetType}|${onlyMyPortfolio}|${sector}|${search}|${minRoe}|${minRoic}|${maxDebtEbitda}|${minLiquidity}|${minNetMargin}|${maxPvp}|${minDy}|${filteredCompanies.length}`;

  useEffect(() => {
    if (selectedBundle) return;
    registerScreenContext({
      summary: `Screener B3 Ao Vivo (${assetType === 'fiis' ? 'FIIs' : 'Ações'} · ${sector}): ${filteredCompanies.length} ativos filtrados (${dataSource}).`,
      data: {
        assetType,
        onlyMyPortfolio,
        sector,
        dataSource,
        filteredCount: filteredCompanies.length,
        topTickers: filteredCompanies.slice(0, 6).map((c) => c.ticker),
        filters: {
          minRoe,
          minRoic,
          maxDebtEbitda,
          minLiquidity,
          minNetMargin,
          maxPvp: maxPvp < 15 ? maxPvp : null,
          minDy: minDy > 0 ? minDy : null,
        },
      },
    });
  }, [
    assetType,
    onlyMyPortfolio,
    sector,
    dataSource,
    filteredCompanies,
    minRoe,
    minRoic,
    maxDebtEbitda,
    minLiquidity,
    minNetMargin,
    maxPvp,
    minDy,
    selectedBundle,
    registerScreenContext,
  ]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key === 'dividaLiquidaEbitda' || key === 'pl' || key === 'pvp');
    }
  };

  const isFiiMode = assetType === 'fiis';
  const displayedCompanies = showAllRows ? filteredCompanies : filteredCompanies.slice(0, 60);
  const isLiveSource = dataSource.toLowerCase().includes('fundamentus');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Comparativo Setorial & Screener</h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                isLiveSource
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isLiveSource ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {dataSource}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Indicadores fundamentalistas reais e atualizados da B3 (Ações e FIIs líquidos via Fundamentus), benchmarks setoriais, upload de Releases PDF e análise IA
            {lastUpdatedAt ? ` · Sincronizado às ${new Date(lastUpdatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadScreener(assetType, true)}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-teal-600 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar B3
          </button>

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

      {/* Universe Switcher (Ações B3 / FIIs B3 + Apenas Minha Carteira) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setAssetType('stocks')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              assetType === 'stocks' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" /> Ações B3 (Reais)
          </button>
          <button
            type="button"
            onClick={() => setAssetType('fiis')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              assetType === 'fiis' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" /> FIIs B3 (Reais)
          </button>
        </div>

        <button
          type="button"
          onClick={() => setOnlyMyPortfolio((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
            onlyMyPortfolio
              ? 'border-teal-600 bg-teal-600 text-white shadow-2xs'
              : 'border-slate-200 bg-white text-slate-700 hover:border-teal-400 hover:text-teal-700'
          }`}
        >
          <Briefcase className="h-3.5 w-3.5" />
          {onlyMyPortfolio ? 'Mostrando apenas minha carteira ✓' : 'Filtrar apenas minha carteira'}
        </button>
      </div>

      {/* Live On-Demand Lookup Bar */}
      <form
        onSubmit={handleIngestTicker}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
      >
        <div className="min-w-[240px] flex-1">
          <div className="text-xs font-semibold text-slate-900">
            Consultar Qualquer Ativo da B3 ao Vivo (Balanço &amp; Múltiplos Reais)
          </div>
          <p className="text-[11px] text-slate-500">
            Digite qualquer ticker listado na B3 (ex: BBAS3, BEES3, UNIP6, CMIG4, CXSE3, HGLG11) para abrir DRE, Balanço Patrimonial e indicadores reais do último balanço publicado.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={ingestTicker}
            onChange={(e) => setIngestTicker(e.target.value.toUpperCase())}
            placeholder="Ex: BBAS3, UNIP6, HGLG11..."
            className="w-48 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold uppercase focus:border-teal-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={ingesting || !ingestTicker.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {ingesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlusCircle className="h-3.5 w-3.5" />}
            Consultar B3
          </button>
        </div>
      </form>

      {/* Didactic Mode Panel */}
      {didacticMode && (
        <div className="grid gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4 text-xs text-teal-950 sm:grid-cols-3 animate-fade-in-up">
          <div>
            <div className="font-bold text-teal-900">1. Rentabilidade (ROE &amp; ROIC)</div>
            <p className="mt-1 leading-relaxed text-teal-900/80">
              Busque empresas com ROE &gt; 15% e ROIC &gt; 12% consistentes. Para bancos, ROIC e Dív/EBITDA não se aplicam (exibidos como &ldquo;—&rdquo;).
            </p>
          </div>
          <div>
            <div className="font-bold text-teal-900">2. Saúde Financeira</div>
            <p className="mt-1 leading-relaxed text-teal-900/80">
              Dívida Líquida/EBITDA abaixo de 2,0x (ou negativa = caixa líquido) e Liquidez Corrente acima de 1,2x protegem a empresa em ciclos de Selic alta.
            </p>
          </div>
          <div>
            <div className="font-bold text-teal-900">3. Valuation (P/L &amp; P/VP)</div>
            <p className="mt-1 leading-relaxed text-teal-900/80">
              Compare P/L e P/VP sempre dentro do mesmo setor. P/VP ≤ 1,0x (em verde) indica negociação com desconto frente ao patrimônio líquido.
            </p>
          </div>
        </div>
      )}

      {/* Sector Benchmark KPIs */}
      <div>
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-700">
            Benchmarks Setoriais — {activeBenchmark.sector} ({activeBenchmark.companyCount}{' '}
            {isFiiMode ? 'FIIs' : 'empresas'})
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[
            {
              key: 'ROE' as const,
              label: isFiiMode ? 'FFO Yield Médio' : 'ROE Médio',
              value: activeBenchmark.roe !== 0 ? formatPercent(activeBenchmark.roe, 1) : '—',
            },
            {
              key: 'ROIC' as const,
              label: isFiiMode ? 'Cap Rate Médio' : 'ROIC Médio',
              value: activeBenchmark.roic !== 0 ? formatPercent(activeBenchmark.roic, 1) : '—',
            },
            {
              key: 'MARGEM_LIQUIDA' as const,
              label: isFiiMode ? 'Ocupação Média' : 'Margem Líq.',
              value: activeBenchmark.margemLiquida !== 0 ? formatPercent(activeBenchmark.margemLiquida, 1) : '—',
            },
            {
              key: 'MARGEM_EBITDA' as const,
              label: 'Margem EBITDA',
              value: !isFiiMode && activeBenchmark.margemEbitda !== 0 ? formatPercent(activeBenchmark.margemEbitda, 1) : '—',
            },
            {
              key: 'DIV_LIQ_EBITDA' as const,
              label: 'Dív. Líq./EBITDA',
              value: !isFiiMode && activeBenchmark.dividaLiquidaEbitda !== 0 ? `${activeBenchmark.dividaLiquidaEbitda.toFixed(2)}x` : '—',
            },
            {
              key: 'LIQUIDEZ_CORRENTE' as const,
              label: 'Liq. Corrente',
              value: !isFiiMode && activeBenchmark.liquidezCorrente > 0 ? `${activeBenchmark.liquidezCorrente.toFixed(2)}x` : '—',
            },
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
            Filtros Quantitativos ({filteredCompanies.length} de {companies.length}{' '}
            {isFiiMode ? 'FIIs líquidos' : 'ações líquidas'})
          </div>
          <button
            type="button"
            onClick={() => {
              setOnlyMyPortfolio(false);
              setSector('Todos');
              setSearch('');
              setMinRoe(0);
              setMinRoic(0);
              setMaxDebtEbitda(6);
              setMinLiquidity(0);
              setMinNetMargin(0);
              setMaxPvp(15);
              setMinDy(0);
            }}
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            Limpar filtros
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="text-[11px] font-semibold text-slate-600">
              {isFiiMode ? 'Segmento FII' : 'Setor Econômico'}
            </label>
            <select
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="Todos">{isFiiMode ? 'Todos os segmentos' : 'Todos os setores'}</option>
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
                placeholder={isFiiMode ? 'Ex: HGLG11, Logística...' : 'Ex: BBAS3, WEGE3, Energia...'}
                className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs"
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>{isFiiMode ? 'FFO Yield Mínimo' : 'ROE Mínimo'}</span>
              <span className="font-mono-num text-teal-700">{minRoe === 0 ? 'Todos' : `${minRoe}%`}</span>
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
              <span>{isFiiMode ? 'Cap Rate Mínimo' : 'ROIC Mínimo'}</span>
              <span className="font-mono-num text-teal-700">{minRoic === 0 ? 'Todos' : `${minRoic}%`}</span>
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
          {!isFiiMode && (
            <>
              <div>
                <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                  <span>Dív. Líq./EBITDA Máx.</span>
                  <span className="font-mono-num text-teal-700">
                    {maxDebtEbitda >= 6 ? 'Sem limite' : `${maxDebtEbitda.toFixed(1)}x`}
                  </span>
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
                  <span className="font-mono-num text-teal-700">
                    {minLiquidity === 0 ? 'Todas' : `${minLiquidity.toFixed(1)}x`}
                  </span>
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
            </>
          )}
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>{isFiiMode ? 'Ocupação Mínima' : 'Margem Líquida Mín.'}</span>
              <span className="font-mono-num text-teal-700">{minNetMargin === 0 ? 'Todas' : `${minNetMargin}%`}</span>
            </div>
            <input
              type="range"
              min={0}
              max={isFiiMode ? 100 : 40}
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
              min={0.3}
              max={15}
              step={0.1}
              value={maxPvp}
              onChange={(e) => setMaxPvp(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] font-semibold text-slate-600">
              <span>DY Mínimo</span>
              <span className="font-mono-num text-teal-700">
                {minDy === 0 ? 'Todos' : `${minDy.toFixed(1)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={20}
              step={0.5}
              value={minDy}
              onChange={(e) => setMinDy(Number(e.target.value))}
              className="mt-2 w-full accent-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Macro Screener AI Panel */}
      <ScreenerAIAnalysisPanel
        companies={filteredCompanies.slice(0, 40)}
        filtersSignature={filtersSignature}
        filtersObject={{
          assetType,
          onlyMyPortfolio,
          sector,
          minRoe,
          minRoic,
          maxDebtEbitda: maxDebtEbitda < 6 ? maxDebtEbitda : undefined,
          minLiquidity,
          minNetMargin,
          maxPvp: maxPvp < 15 ? maxPvp : undefined,
          minDy: minDy > 0 ? minDy : undefined,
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
                <th className="px-4 py-3">{isFiiMode ? 'FII / Segmento' : 'Empresa'}</th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('price')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    Cotação <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('roe')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="ROE" label={isFiiMode ? 'FFO Yield' : 'ROE'} /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('roic')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    <IndicatorTooltip indicatorKey="ROIC" label={isFiiMode ? 'Cap Rate' : 'ROIC'} /> <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button type="button" onClick={() => toggleSort('margemLiquida')} className="inline-flex items-center gap-1 hover:text-slate-900">
                    {isFiiMode ? 'Ocupação' : 'M. Líq.'} <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {!isFiiMode && (
                  <th className="px-3 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('dividaLiquidaEbitda')} className="inline-flex items-center gap-1 hover:text-slate-900">
                      Dív/EBITDA <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                )}
                {!isFiiMode && (
                  <th className="px-3 py-3 text-right">
                    <button type="button" onClick={() => toggleSort('pl')} className="inline-flex items-center gap-1 hover:text-slate-900">
                      <IndicatorTooltip indicatorKey="PL" label="P/L" /> <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                )}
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
                  <td colSpan={isFiiMode ? 8 : 10} className="px-4 py-12 text-center text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                      Carregando dados reais da B3 (Fundamentus Ao Vivo)...
                    </span>
                  </td>
                </tr>
              )}
              {!loading && filteredCompanies.length === 0 && (
                <tr>
                  <td colSpan={isFiiMode ? 8 : 10} className="px-4 py-10 text-center text-slate-500">
                    {onlyMyPortfolio
                      ? 'Nenhum ativo da sua carteira corresponde aos filtros nesta aba (tente alternar entre Ações B3 / FIIs B3 ou limpar os filtros).'
                      : 'Nenhum ativo corresponde aos filtros selecionados.'}
                  </td>
                </tr>
              )}
              {displayedCompanies.map((c) => {
                const inPortfolio = portfolioTickerSet.has(c.ticker.toUpperCase());
                return (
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
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                            <span>{c.companyName}</span>
                            {inPortfolio && (
                              <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[9px] font-bold text-teal-800">
                                Na carteira
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{c.sector}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num font-medium text-slate-800">
                      {c.priceAtPeriod > 0 ? formatCurrency(c.priceAtPeriod, 'BRL') : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num font-semibold text-slate-900">
                      {c.multiples.roe !== 0 ? formatPercent(c.multiples.roe, 1) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                      {c.multiples.roic !== 0 ? formatPercent(c.multiples.roic, 1) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                      {c.multiples.margemLiquida !== 0 ? formatPercent(c.multiples.margemLiquida, 1) : '—'}
                    </td>
                    {!isFiiMode && (
                      <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                        {c.multiples.dividaLiquidaEbitda !== 0
                          ? `${c.multiples.dividaLiquidaEbitda.toFixed(2)}x`
                          : '—'}
                      </td>
                    )}
                    {!isFiiMode && (
                      <td className="px-3 py-3 text-right font-mono-num text-slate-700">
                        {c.multiples.pl > 0 ? `${c.multiples.pl.toFixed(1)}x` : '—'}
                      </td>
                    )}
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
                      {c.multiples.dy > 0 ? formatPercent(c.multiples.dy, 1) : '—'}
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
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && filteredCompanies.length > 60 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
            <span>
              Exibindo {displayedCompanies.length} de {filteredCompanies.length} ativos reais da B3
            </span>
            <button
              type="button"
              onClick={() => setShowAllRows((v) => !v)}
              className="font-bold text-teal-700 hover:underline"
            >
              {showAllRows ? 'Mostrar apenas Top 60' : `Mostrar todos (${filteredCompanies.length})`}
            </button>
          </div>
        )}
      </div>

      {loadingBundle && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-xl">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-400" />
          Carregando balanço e indicadores reais (Fundamentus B3)...
        </div>
      )}

      <IndicatorGlossaryModal open={glossaryOpen} onClose={() => setGlossaryOpen(false)} />
      <StatementUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onPublished={(ticker) => {
          loadScreener(assetType, false);
          notify(`Release de ${ticker} publicado e benchmarks setoriais recalculados!`, 'success');
        }}
      />
      <CompanyStatementDrawer bundle={selectedBundle} onClose={() => setSelectedBundle(null)} />
    </div>
  );
}
