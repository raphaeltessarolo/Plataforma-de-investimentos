import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Plus,
  Trash2,
  Upload,
  Sparkles,
  CalendarClock,
  Loader2,
  ChevronDown,
  ChevronRight,
  Search,
  Wallet,
  Award,
  Filter,
  X,
} from 'lucide-react';
import { DividendType } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { daysBetween, formatDateBR, formatPercent, todayISO } from '../utils/formatters';
import {
  DividendCandidate,
  findDuplicateDividendIds,
  reconcileAutoDividends,
  reconcileImportedDividends,
} from '../utils/dividendDedupe';
import {
  buildReceivedByAssetSummary,
  ReceivedPeriodFilter,
  ReceivedSortBy,
} from '../utils/dividendSummary';

const SOURCE_LABELS: Record<string, string> = {
  auto: 'Automático',
  import: 'Planilha',
  manual: 'Manual',
};

export function DividendsPage() {
  const {
    assets,
    transactions,
    activePositions,
    dividends,
    upsertAsset,
    upsertDividend,
    bulkUpsertDividends,
    deleteDividend,
    bulkDeleteDividends,
    updateSettings,
  } = usePortfolio();
  const { maskCurrency, hideValues, notify } = useUI();

  const [assetId, setAssetId] = useState(assets[0]?.id || '');
  const [date, setDate] = useState(todayISO());
  const [type, setType] = useState<DividendType>('Dividendo');
  const [value, setValue] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [cleaningDups, setCleaningDups] = useState(false);

  // Filters for "Recebidos por Ativo"
  const [receivedPeriod, setReceivedPeriod] = useState<ReceivedPeriodFilter>('all');
  const [receivedCategory, setReceivedCategory] = useState<string>('all');
  const [receivedSearch, setReceivedSearch] = useState('');
  const [receivedSort, setReceivedSort] = useState<ReceivedSortBy>('total_desc');
  const [expandedAssetIds, setExpandedAssetIds] = useState<Record<string, boolean>>({});

  // Filters for full ledger table
  const [filterMode, setFilterMode] = useState<'all' | 'received' | 'future'>('all');
  const [tableAssetFilter, setTableAssetFilter] = useState<string>('all');
  const ledgerRef = useRef<HTMLDivElement | null>(null);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const today = todayISO();
  const duplicateIds = useMemo(() => findDuplicateDividendIds(dividends), [dividends]);

  const handleCleanDuplicates = async () => {
    if (duplicateIds.length === 0) return;
    setCleaningDups(true);
    try {
      const count = duplicateIds.length;
      await bulkDeleteDividends(duplicateIds);
      notify(`${count} lançamento(s) duplicado(s) removido(s) com sucesso.`, 'success');
    } finally {
      setCleaningDups(false);
    }
  };

  const upcoming = useMemo(
    () => dividends.filter((d) => d.date > today).sort((a, b) => a.date.localeCompare(b.date)),
    [dividends, today]
  );

  const receivedList = useMemo(
    () => dividends.filter((d) => d.date <= today),
    [dividends, today]
  );

  const receivedByAsset = useMemo(
    () =>
      buildReceivedByAssetSummary({
        dividends,
        assets,
        activePositions,
        todayIso: today,
        period: receivedPeriod,
        categoryFilter: receivedCategory,
        searchQuery: receivedSearch,
        sortBy: receivedSort,
      }),
    [dividends, assets, activePositions, today, receivedPeriod, receivedCategory, receivedSearch, receivedSort]
  );

  const topPayersChart = useMemo(
    () =>
      receivedByAsset.items.slice(0, 8).map((item) => ({
        ticker: item.ticker,
        total: Number(item.totalReceived.toFixed(2)),
        sharePct: Number(item.sharePct.toFixed(1)),
      })),
    [receivedByAsset.items]
  );

  const assetsWithDividends = useMemo(() => {
    const ids = new Set(dividends.map((d) => d.asset_id));
    return Array.from(ids)
      .map((id) => ({ id, ticker: assetMap.get(id)?.ticker || id }))
      .sort((a, b) => a.ticker.localeCompare(b.ticker));
  }, [dividends, assetMap]);

  const history = useMemo(() => {
    const base =
      filterMode === 'future'
        ? upcoming
        : filterMode === 'received'
        ? receivedList.slice().sort((a, b) => b.date.localeCompare(a.date))
        : dividends.slice().sort((a, b) => b.date.localeCompare(a.date));
    if (tableAssetFilter === 'all') return base;
    return base.filter((d) => d.asset_id === tableAssetFilter);
  }, [dividends, upcoming, receivedList, filterMode, tableAssetFilter]);

  const historyTotal = useMemo(
    () => history.reduce((s, d) => s + d.value, 0),
    [history]
  );

  const monthlyChart = useMemo(() => {
    const map = new Map<string, { received: number; future: number }>();
    for (const d of dividends) {
      const ym = d.date.slice(0, 7);
      const entry = map.get(ym) || { received: 0, future: 0 };
      if (d.date > today) entry.future += d.value;
      else entry.received += d.value;
      map.set(ym, entry);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([ym, vals]) => ({
        month: ym.slice(5, 7) + '/' + ym.slice(2, 4),
        received: Number(vals.received.toFixed(2)),
        future: Number(vals.future.toFixed(2)),
        total: Number((vals.received + vals.future).toFixed(2)),
      }));
  }, [dividends, today]);

  const totalReceived = useMemo(
    () => receivedList.reduce((s, d) => s + d.value, 0),
    [receivedList]
  );
  const totalUpcoming = useMemo(
    () => upcoming.reduce((s, d) => s + d.value, 0),
    [upcoming]
  );

  const toggleAssetExpand = (id: string) => {
    setExpandedAssetIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleJumpToLedger = (targetAssetId: string) => {
    setFilterMode('received');
    setTableAssetFilter(targetAssetId);
    ledgerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAsset = assetId || assets[0]?.id;
    if (!targetAsset || !value) return;
    await upsertDividend({
      asset_id: targetAsset,
      date,
      type,
      value: Number(value),
      source: 'manual',
    });
    setValue('');
    notify('Provento lançado com sucesso.', 'success');
  };

  const handleAutoCapture = async () => {
    if (activePositions.length === 0) {
      notify('Nenhum ativo em carteira para capturar proventos.', 'info');
      return;
    }
    setCapturing(true);
    try {
      const txByAsset = new Map<string, Array<{ date: string; type: 'buy' | 'sell'; quantity: number }>>();
      for (const tx of transactions) {
        const arr = txByAsset.get(tx.asset_id) || [];
        arr.push({ date: tx.date, type: tx.type, quantity: tx.quantity });
        txByAsset.set(tx.asset_id, arr);
      }

      const resp = await fetch('/api/auto-dividends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          positions: activePositions.map((p) => ({
            asset_id: p.asset.id,
            ticker: p.asset.ticker,
            quantity: p.quantity,
            category: p.asset.category,
            transactions: txByAsset.get(p.asset.id) || [],
          })),
        }),
      });
      if (!resp.ok) {
        notify('Erro ao consultar fontes de proventos. Tente novamente em instantes.', 'error');
        return;
      }

      const json = await resp.json();
      const found: any[] = Array.isArray(json.dividends) ? json.dividends : [];
      const candidates: DividendCandidate[] = found.map((f) => ({
        asset_id: f.asset_id,
        date: f.date,
        type: f.type as DividendType,
        value: Number(f.value),
        ...(f.dataCom ? { dataCom: String(f.dataCom) } : {}),
        ...(typeof f.perShare === 'number' && f.perShare > 0 ? { perShare: f.perShare } : {}),
        ...(f.eventKey ? { eventKey: String(f.eventKey) } : {}),
        source: 'auto',
      }));

      const reconciled = reconcileAutoDividends(dividends, candidates, today);
      const batchPayload = [...reconciled.toUpdate, ...reconciled.toInsert];

      if (batchPayload.length > 0) {
        await bulkUpsertDividends(batchPayload);
        const parts: string[] = [];
        if (reconciled.toInsert.length > 0) {
          const detail = [
            reconciled.newFutureCount > 0 ? `${reconciled.newFutureCount} futuro(s)` : '',
            reconciled.newPastCount > 0 ? `${reconciled.newPastCount} recebido(s)` : '',
          ]
            .filter(Boolean)
            .join(' + ');
          parts.push(`${reconciled.toInsert.length} novo(s) (${detail})`);
        }
        if (reconciled.updatedFutureCount > 0) {
          parts.push(`${reconciled.updatedFutureCount} futuro(s) atualizado(s)`);
        }
        if (reconciled.skippedDuplicates > 0) {
          parts.push(`${reconciled.skippedDuplicates} já existente(s) ignorado(s)`);
        }
        notify(`Captura automática: ${parts.join(' · ')}.`, 'success');
      } else if (reconciled.skippedDuplicates > 0) {
        notify(
          `Análise concluída: todos os ${reconciled.skippedDuplicates} provento(s) encontrados (passados e futuros) já estavam cadastrados — nenhuma duplicação.`,
          'info'
        );
      } else {
        notify('Nenhum provento anunciado (passado ou futuro) encontrado para os ativos elegíveis no período.', 'info');
      }
    } catch {
      notify('Falha de conexão ao capturar proventos automáticos.', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const byTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));

    const normKey = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const pickCol = (row: Record<string, any>, aliases: string[]) => {
      for (const k of aliases) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return row[k];
      }
      const map = new Map<string, any>();
      for (const [k, v] of Object.entries(row)) map.set(normKey(k), v);
      for (const k of aliases) {
        const v = map.get(normKey(k));
        if (v !== undefined && v !== null && String(v).trim() !== '') return v;
      }
      return undefined;
    };

    const parseMoney = (rawVal: unknown): number => {
      if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : 0;
      const str = String(rawVal || '').trim().replace(/[R$\s]/g, '');
      if (!str || str === '-' || str.toLowerCase() === 'total') return 0;
      const n = Number(
        str.includes(',') && str.includes('.')
          ? str.replace(/\./g, '').replace(',', '.')
          : str.replace(',', '.')
      );
      return Number.isFinite(n) ? n : 0;
    };

    const parseDate = (rawDt: unknown): string => {
      if (typeof rawDt === 'number' && rawDt > 20000) {
        const utcDays = Math.floor(rawDt - 25569);
        return new Date(utcDays * 86_400_000).toISOString().slice(0, 10);
      }
      const str = String(rawDt || todayISO()).trim();
      const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (br) return `${br[3]}-${br[2]}-${br[1]}`;
      return str.slice(0, 10);
    };

    const processRows = async (rows: any[]) => {
      const parsedCandidates: DividendCandidate[] = [];

      for (const row of rows) {
        const rawProdVal = pickCol(row, ['Produto', 'Ticker', 'Ativo', 'Código de Negociação', 'Codigo']);
        if (!rawProdVal) continue;
        const rawProd = String(rawProdVal).trim();
        if (!rawProd || rawProd.toLowerCase() === 'total') continue;

        const rawMov = String(
          pickCol(row, ['Tipo de Evento', 'Movimentação', 'Movimentacao', 'Tipo', 'Evento', 'type']) || ''
        ).trim();
        const movNorm = normKey(rawMov);

        // If this is a B3 Movimentação file (has Movimentação column), keep only proventos lines
        if (pickCol(row, ['Movimentação', 'Movimentacao']) && !pickCol(row, ['Tipo de Evento'])) {
          const isProvento =
            movNorm.includes('dividendo') ||
            movNorm.includes('juros sobre capital') ||
            movNorm.includes('jcp') ||
            movNorm.includes('rendimento');
          if (!isProvento) continue;
        }

        const dashParts = rawProd.split(/\s+-\s+/);
        const tickerRaw = dashParts[0].trim().toUpperCase();
        const tickerClean = /^[A-Z]{4}\d{1,2}F$/.test(tickerRaw) ? tickerRaw.slice(0, -1) : tickerRaw;
        const assetName = dashParts.length > 1 ? dashParts.slice(1).join(' - ').trim() : tickerClean;

        const val = parseMoney(
          pickCol(row, ['Valor líquido', 'Valor Líquido', 'Valor liquido', 'Valor da Operação', 'Valor da Operacao', 'Valor', 'Total', 'value'])
        );
        if (val <= 0) continue;

        const dt = parseDate(
          pickCol(row, ['Pagamento', 'Data de Pagamento', 'Data', 'date'])
        );
        const unitVal = parseMoney(pickCol(row, ['Preço unitário', 'Preco unitario', 'Valor unitário']));

        const dType: DividendType =
          movNorm.includes('jcp') || movNorm.includes('juros sobre capital')
            ? 'JCP'
            : movNorm.includes('rend')
            ? 'Rendimento'
            : 'Dividendo';

        // Find existing asset or register it so historical dividends (e.g. CMIG4 already sold) are preserved
        let a = byTicker.get(tickerClean);
        if (!a) {
          const isFii =
            /^[A-Z]{4}11$/.test(tickerClean) &&
            !['TAEE11', 'SAPR11', 'KLBN11', 'SANB11', 'BPAC11', 'SULA11', 'GOLD11', 'IVVB11', 'BOVA11'].includes(tickerClean);
          a = await upsertAsset({
            ticker: tickerClean,
            name: assetName,
            type: isFii ? 'FII' : 'Ação',
            category: isFii ? 'FIIs' : 'Ações',
            sector: 'Outros',
            isEmergencyReserve: false,
            currency: 'BRL',
            currentPrice: 0,
          });
          byTicker.set(tickerClean, a);
        }

        parsedCandidates.push({
          asset_id: a.id,
          date: dt,
          type: dType,
          value: val,
          ...(unitVal > 0 ? { perShare: unitVal } : {}),
          source: 'import',
        });
      }

      const reconciled = reconcileImportedDividends(dividends, parsedCandidates);
      const batchPayload = [...reconciled.toUpdate, ...reconciled.toInsert];

      if (batchPayload.length > 0) {
        await bulkUpsertDividends(batchPayload);
        await updateSettings({ lastDividendsImport: new Date().toISOString() });
        const parts: string[] = [];
        if (reconciled.toInsert.length > 0) parts.push(`${reconciled.toInsert.length} importado(s)`);
        if (reconciled.toUpdate.length > 0) parts.push(`${reconciled.toUpdate.length} conciliado(s) com previsão automática`);
        if (reconciled.skippedDuplicates > 0) parts.push(`${reconciled.skippedDuplicates} duplicado(s) ignorado(s)`);
        notify(`Planilha processada: ${parts.join(' · ')}.`, 'success');
      } else if (reconciled.skippedDuplicates > 0) {
        notify(`Todos os ${reconciled.skippedDuplicates} provento(s) desta planilha já estavam cadastrados.`, 'info');
      } else {
        notify('Nenhum provento encontrado (suporta B3 Proventos Recebidos, B3 Movimentação ou Ticker/Data/Tipo/Valor).', 'error');
      }
    };

    if (file.name.endsWith('.csv')) {
      Papa.parse(file, { header: true, skipEmptyLines: true, complete: (r) => processRows(r.data as any[]) });
    } else {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      await processRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]));
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dividendos & Proventos</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Histórico, agenda de pagamentos futuros anunciados (com Data Com e anti-duplicação), importação Excel/CSV e captura automática
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {duplicateIds.length > 0 && (
            <button
              type="button"
              onClick={handleCleanDuplicates}
              disabled={cleaningDups}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
            >
              {cleaningDups ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Limpar {duplicateIds.length} duplicado(s)
            </button>
          )}

          <button
            type="button"
            onClick={handleAutoCapture}
            disabled={capturing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {capturing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-teal-300" />}
            {capturing ? 'Buscando passados e futuros...' : 'Capturar Proventos (Passados + Futuros)'}
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5 text-teal-600" />
            Importar Excel / CSV
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleImport} className="hidden" />
          </label>
        </div>
      </div>

      {/* KPIs + Upcoming */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Total Recebido</div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-slate-900">{maskCurrency(totalReceived)}</div>
          <div className="mt-1 text-[11px] text-slate-500">{receivedList.length} pagamento(s) efetivado(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Provisionado (Agenda Futura)</div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-teal-700">{maskCurrency(totalUpcoming)}</div>
          <div className="mt-1 text-[11px] text-slate-500">{upcoming.length} pagamento(s) futuro(s) anunciado(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Média Mensal (Últimos Meses)</div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-slate-900">
            {maskCurrency(monthlyChart.length > 0 ? (totalReceived + totalUpcoming) / monthlyChart.length : 0)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Fluxo recorrente de renda passiva</div>
        </div>
      </div>

      {/* Monthly Chart + Upcoming Agenda */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Evolução Mensal de Proventos</h2>
            <span className="text-[11px] text-slate-500">Últimos 12 meses (Recebidos vs Futuros)</span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => (hideValues ? '••' : `R$${v}`)} />
                <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="received" name="Recebidos" stackId="prov" fill="#0f766e" radius={[0, 0, 0, 0]} />
                <Bar dataKey="future" name="Provisionados (Futuros)" stackId="prov" fill="#38bdf8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <CalendarClock className="h-4 w-4 text-teal-600" />
              Agenda de Proventos Futuros
            </div>
            {upcoming.length > 0 && (
              <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-teal-700">
                {upcoming.length}
              </span>
            )}
          </div>
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {upcoming.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-500">
                Nenhum provento futuro provisionado. Clique em <strong>Capturar Proventos</strong> para buscar anúncios futuros.
              </p>
            )}
            {upcoming.map((d) => {
              const a = assetMap.get(d.asset_id);
              const daysLeft = daysBetween(today, d.date);
              const dataComPending = Boolean(d.dataCom && d.dataCom > today);
              return (
                <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-num font-bold text-slate-900">{a?.ticker || d.asset_id}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                          dataComPending
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-teal-100 text-teal-800'
                        }`}
                      >
                        {dataComPending ? 'Data Com aberta' : 'Garantido'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Pgto: {formatDateBR(d.date)} · {d.type}
                    </div>
                    {d.dataCom && (
                      <div className="text-[10px] text-slate-400">
                        Data Com: {formatDateBR(d.dataCom)}
                        {d.perShare ? ` · R$ ${d.perShare.toFixed(4)}/cota` : ''}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="font-mono-num font-bold text-emerald-700">{maskCurrency(d.value)}</div>
                    <div className="text-[10px] font-semibold text-teal-700">
                      {daysLeft === 1 ? 'Amanhã' : `Em ${daysLeft} dia(s)`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* NEW: Proventos Recebidos por Ativo (Discriminação Completa) */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="border-b border-slate-200 px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-900">Proventos Recebidos por Ativo</h2>
                {receivedByAsset.items.length > 0 && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    {receivedByAsset.items.length} ativo(s)
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Discriminação do total já recebido por ativo · Clique em qualquer ativo para expandir todos os pagamentos
              </p>
            </div>

            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Recebido no período
              </div>
              <div className="font-mono-num text-lg font-bold text-emerald-700">
                {maskCurrency(receivedByAsset.totalReceivedPeriod)}
              </div>
              <div className="text-[11px] text-slate-500">
                {receivedByAsset.totalPaymentsPeriod} pagamento(s) efetivado(s)
              </div>
            </div>
          </div>

          {/* Period Pills + Search / Category / Sort */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'all', label: 'Tudo' },
                  { id: '12m', label: '12M' },
                  { id: '6m', label: '6M' },
                  { id: 'month', label: 'Mês Atual' },
                ] as Array<{ id: ReceivedPeriodFilter; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setReceivedPeriod(opt.id)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    receivedPeriod === opt.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {receivedByAsset.availableYears.slice(0, 4).map((yr) => {
                const yrKey = `year:${yr}` as ReceivedPeriodFilter;
                return (
                  <button
                    key={yrKey}
                    type="button"
                    onClick={() => setReceivedPeriod(yrKey)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      receivedPeriod === yrKey
                        ? 'bg-white text-emerald-800 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={receivedSearch}
                  onChange={(e) => setReceivedSearch(e.target.value)}
                  placeholder="Buscar ativo..."
                  className="w-36 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none sm:w-44"
                />
                {receivedSearch && (
                  <button
                    type="button"
                    onClick={() => setReceivedSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Limpar busca"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {receivedByAsset.availableCategories.length > 1 && (
                <select
                  value={receivedCategory}
                  onChange={(e) => setReceivedCategory(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-500 focus:outline-none"
                >
                  <option value="all">Todas as classes</option>
                  {receivedByAsset.availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={receivedSort}
                onChange={(e) => setReceivedSort(e.target.value as ReceivedSortBy)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-500 focus:outline-none"
              >
                <option value="total_desc">Maior valor recebido</option>
                <option value="yoc_desc">Maior retorno s/ custo</option>
                <option value="recent">Pagamento mais recente</option>
                <option value="count_desc">Mais pagamentos</option>
                <option value="ticker_asc">Ordem alfabética (A-Z)</option>
              </select>
            </div>
          </div>
        </div>

        {receivedByAsset.items.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            Nenhum provento recebido encontrado para os filtros selecionados.
            {receivedList.length === 0 && (
              <span>
                {' '}
                Clique em <strong>Capturar Proventos</strong> ou <strong>Importar Excel / CSV</strong> para carregar seu histórico.
              </span>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {/* Top Payers Horizontal Bar Chart (shown when >= 2 assets) */}
            {topPayersChart.length >= 2 && (
              <div className="bg-slate-50/50 px-5 py-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Award className="h-3.5 w-3.5 text-teal-600" />
                    Maiores Pagadores no Período (Top {topPayersChart.length})
                  </div>
                  <span className="text-[11px] text-slate-500">Total líquido já recebido</span>
                </div>
                <div style={{ height: Math.max(150, topPayersChart.length * 32 + 24) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={topPayersChart}
                      layout="vertical"
                      margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickFormatter={(v) => (hideValues ? '••' : `R$${v}`)}
                      />
                      <YAxis
                        type="category"
                        dataKey="ticker"
                        width={68}
                        tick={{ fontSize: 11, fill: '#0f172a', fontWeight: 700 }}
                      />
                      <Tooltip
                        formatter={(val: any, _name: any, item: any) => [
                          `${maskCurrency(Number(val))} (${formatPercent(item?.payload?.sharePct || 0, 1)})`,
                          'Total Recebido',
                        ]}
                      />
                      <Bar dataKey="total" name="Recebido" fill="#0d9488" radius={[0, 6, 6, 0]} barSize={18} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Expandable Per-Asset Received List */}
            {receivedByAsset.items.map((item) => {
              const isExpanded = Boolean(expandedAssetIds[item.assetId]);
              const typeEntries = (['Dividendo', 'JCP', 'Rendimento'] as DividendType[]).filter(
                (t) => item.byType[t] > 0
              );

              return (
                <div key={item.assetId} className="transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleAssetExpand(item.assetId)}
                    className="flex w-full flex-col gap-2.5 px-5 py-3.5 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-teal-600" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                        <span className="font-mono-num text-sm font-bold text-slate-900">{item.ticker}</span>
                        <span className="truncate text-xs text-slate-500 max-w-[200px] sm:max-w-[260px]">
                          {item.name}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {item.category}
                        </span>
                        {!item.inPortfolio && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            Posição encerrada
                          </span>
                        )}
                      </div>

                      {/* Share progress bar + metadata */}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-6 text-[11px] text-slate-500">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-teal-600"
                              style={{ width: `${Math.min(100, Math.max(2, item.sharePct))}%` }}
                            />
                          </div>
                          <span className="font-mono-num font-semibold text-slate-700">
                            {formatPercent(item.sharePct, 1)}
                          </span>
                        </div>

                        <span>
                          <strong className="text-slate-700">{item.paymentCount}</strong> pagamento(s)
                        </span>

                        <span>
                          Último:{' '}
                          <strong className="font-mono-num text-slate-700">
                            {formatDateBR(item.lastPaymentDate)}
                          </strong>{' '}
                          ({maskCurrency(item.lastPaymentValue)})
                        </span>

                        {item.yieldOnCostPct !== null && (
                          <span
                            title="Total recebido no período dividido pelo custo total atual na carteira"
                            className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-emerald-700"
                          >
                            Retorno s/ custo: {formatPercent(item.yieldOnCostPct, 2)}
                          </span>
                        )}
                      </div>

                      {/* Type composition pills */}
                      {typeEntries.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-6">
                          {typeEntries.map((t) => (
                            <span
                              key={t}
                              className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-600"
                            >
                              {t}: <strong className="font-mono-num text-slate-800">{maskCurrency(item.byType[t])}</strong>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pl-6 sm:block sm:pl-0 sm:text-right">
                      <div className="font-mono-num text-base font-bold text-emerald-700">
                        {maskCurrency(item.totalReceived)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Média: <span className="font-mono-num">{maskCurrency(item.avgPaymentValue)}</span>/pgto
                      </div>
                    </div>
                  </button>

                  {/* Expanded per-asset payments drawer */}
                  {isExpanded && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                          Pagamentos recebidos de {item.ticker} ({item.payments.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleJumpToLedger(item.assetId)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50"
                        >
                          <Filter className="h-3 w-3" />
                          Ver na tabela completa
                        </button>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Pagamento</th>
                              <th className="px-3 py-2">Data Com</th>
                              <th className="px-3 py-2">Tipo</th>
                              <th className="px-3 py-2">Origem</th>
                              <th className="px-3 py-2 text-right">Valor/Cota</th>
                              <th className="px-3 py-2 text-right">Valor Recebido</th>
                              <th className="px-3 py-2 text-right">Ação</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {item.payments.map((p) => (
                              <tr key={p.id} className="hover:bg-slate-50">
                                <td className="px-3 py-2 font-mono-num text-slate-700">{formatDateBR(p.date)}</td>
                                <td className="px-3 py-2 font-mono-num text-slate-500">
                                  {p.dataCom ? formatDateBR(p.dataCom) : '—'}
                                </td>
                                <td className="px-3 py-2">
                                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                                    {p.type}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-[11px] text-slate-500">
                                  {SOURCE_LABELS[p.source || 'manual'] || 'Manual'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num text-slate-500">
                                  {p.perShare && p.perShare > 0
                                    ? hideValues
                                      ? 'R$ •••'
                                      : `R$ ${p.perShare.toFixed(4).replace('.', ',')}`
                                    : '—'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num font-semibold text-emerald-700">
                                  {maskCurrency(p.value)}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => deleteDividend(p.id)}
                                    title="Excluir lançamento"
                                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Form */}
      <form
        onSubmit={handleAdd}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs sm:grid-cols-5"
      >
        <select
          value={assetId || assets[0]?.id || ''}
          onChange={(e) => setAssetId(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
        >
          {assets.map((a) => (
            <option key={a.id} value={a.id}>{a.ticker}</option>
          ))}
        </select>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as DividendType)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
        >
          <option value="Dividendo">Dividendo</option>
          <option value="JCP">JCP</option>
          <option value="Rendimento">Rendimento</option>
        </select>
        <input
          type="number"
          step="0.01"
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Valor líquido (R$)"
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-num"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" /> Lançar Provento
        </button>
      </form>

      {/* History & Future Table */}
      <div ref={ledgerRef} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 px-4 py-3">
          <div>
            <div className="text-xs font-bold text-slate-800">Lançamentos de Proventos</div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {history.length} lançamento(s) · Subtotal:{' '}
              <strong className="font-mono-num text-emerald-700">{maskCurrency(historyTotal)}</strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={tableAssetFilter}
              onChange={(e) => setTableAssetFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-teal-500 focus:outline-none"
            >
              <option value="all">Todos os ativos ({assetsWithDividends.length})</option>
              {assetsWithDividends.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ticker}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`rounded-md px-2.5 py-1 transition ${
                  filterMode === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos ({dividends.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('received')}
                className={`rounded-md px-2.5 py-1 transition ${
                  filterMode === 'received' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Recebidos ({receivedList.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('future')}
                className={`rounded-md px-2.5 py-1 transition ${
                  filterMode === 'future' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Futuros ({upcoming.length})
              </button>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Pagamento</th>
                <th className="px-3 py-3">Data Com</th>
                <th className="px-3 py-3">Ativo</th>
                <th className="px-3 py-3">Tipo</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Valor</th>
                <th className="px-4 py-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                    Nenhum provento nesta visualização.
                  </td>
                </tr>
              )}
              {history.map((d) => {
                const a = assetMap.get(d.asset_id);
                const isFuture = d.date > today;
                const dataComPending = Boolean(d.dataCom && d.dataCom > today);
                return (
                  <tr key={d.id} className={isFuture ? 'bg-teal-50/30 hover:bg-teal-50/60' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-2.5 font-mono-num text-slate-700">{formatDateBR(d.date)}</td>
                    <td className="px-3 py-2.5 font-mono-num text-slate-500">
                      {d.dataCom ? formatDateBR(d.dataCom) : '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num font-bold text-slate-900">{a?.ticker || d.asset_id}</td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                        {d.type}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {isFuture ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            dataComPending
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {dataComPending ? 'Futuro · Data Com aberta' : 'Futuro · Provisionado'}
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Recebido
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-emerald-700">
                      {maskCurrency(d.value)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => deleteDividend(d.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
