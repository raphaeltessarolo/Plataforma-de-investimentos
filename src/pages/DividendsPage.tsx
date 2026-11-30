import React, { useMemo, useState } from 'react';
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
} from 'recharts';
import { Plus, Trash2, Upload, Sparkles, CalendarClock, Loader2 } from 'lucide-react';
import { DividendType } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { daysBetween, formatDateBR, todayISO } from '../utils/formatters';

export function DividendsPage() {
  const { assets, activePositions, dividends, upsertAsset, upsertDividend, bulkAddDividends, deleteDividend, updateSettings } = usePortfolio();
  const { maskCurrency, hideValues, notify } = useUI();

  const [assetId, setAssetId] = useState(assets[0]?.id || '');
  const [date, setDate] = useState(todayISO());
  const [type, setType] = useState<DividendType>('Dividendo');
  const [value, setValue] = useState('');
  const [capturing, setCapturing] = useState(false);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const today = todayISO();

  const upcoming = useMemo(
    () => dividends.filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    [dividends, today]
  );

  const history = useMemo(
    () => dividends.slice().sort((a, b) => b.date.localeCompare(a.date)),
    [dividends]
  );

  const monthlyChart = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of dividends) {
      const ym = d.date.slice(0, 7);
      map.set(ym, (map.get(ym) || 0) + d.value);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([ym, total]) => ({
        month: ym.slice(5, 7) + '/' + ym.slice(2, 4),
        total: Number(total.toFixed(2)),
      }));
  }, [dividends]);

  const totalReceived = useMemo(
    () => dividends.filter((d) => d.date <= today).reduce((s, d) => s + d.value, 0),
    [dividends, today]
  );
  const totalUpcoming = useMemo(
    () => upcoming.reduce((s, d) => s + d.value, 0),
    [upcoming]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAsset = assetId || assets[0]?.id;
    if (!targetAsset || !value) return;
    await upsertDividend({
      asset_id: targetAsset,
      date,
      type,
      value: Number(value),
    });
    setValue('');
    notify('Provento lançado com sucesso.', 'success');
  };

  const handleAutoCapture = async () => {
    setCapturing(true);
    try {
      const resp = await fetch('/api/auto-dividends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          positions: activePositions.map((p) => ({
            asset_id: p.asset.id,
            ticker: p.asset.ticker,
            quantity: p.quantity,
            category: p.asset.category,
          })),
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const found: any[] = json.dividends || [];
        // Deduplicate against existing asset_id + date
        const existingKeys = new Set(dividends.map((d) => `${d.asset_id}::${d.date}`));
        const fresh = found
          .filter((f) => !existingKeys.has(`${f.asset_id}::${f.date}`))
          .map((f) => ({
            asset_id: f.asset_id,
            date: f.date,
            type: f.type as DividendType,
            value: f.value,
          }));

        if (fresh.length > 0) {
          await bulkAddDividends(fresh);
          notify(`${fresh.length} proventos capturados automaticamente!`, 'success');
        } else {
          notify('Nenhum novo provento pendente encontrado no período.', 'info');
        }
      }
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
      const existingKeys = new Set(
        dividends.map((d) => `${d.asset_id}|${d.date}|${d.type}|${d.value.toFixed(2)}`)
      );
      const toAdd: Array<Omit<typeof dividends[0], 'id'>> = [];
      let skippedDuplicates = 0;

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

        const dType: DividendType =
          movNorm.includes('jcp') || movNorm.includes('juros sobre capital')
            ? 'JCP'
            : movNorm.includes('rend')
            ? 'Rendimento'
            : 'Dividendo';

        // Find existing asset or register it so historical dividends (e.g. CMIG4 already sold) are preserved
        let a = byTicker.get(tickerClean);
        if (!a) {
          const isFii = /^[A-Z]{4}11$/.test(tickerClean) && !['TAEE11', 'SAPR11', 'KLBN11', 'SANB11', 'BPAC11', 'SULA11', 'GOLD11', 'IVVB11', 'BOVA11'].includes(tickerClean);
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

        const key = `${a.id}|${dt}|${dType}|${val.toFixed(2)}`;
        if (existingKeys.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        existingKeys.add(key);
        toAdd.push({ asset_id: a.id, date: dt, type: dType, value: val });
      }

      if (toAdd.length > 0) {
        await bulkAddDividends(toAdd);
        await updateSettings({ lastDividendsImport: new Date().toISOString() });
        notify(
          `${toAdd.length} proventos importados!${skippedDuplicates ? ` (${skippedDuplicates} duplicado(s) ignorado(s))` : ''}`,
          'success'
        );
      } else if (skippedDuplicates > 0) {
        notify(`Todos os ${skippedDuplicates} proventos desta planilha já estavam cadastrados.`, 'info');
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
            Histórico, agenda de pagamentos futuros com contagem regressiva, importação Excel/CSV e captura automática
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoCapture}
            disabled={capturing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {capturing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-teal-300" />}
            Capturar Proventos Automáticos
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
          <div className="mt-1 text-[11px] text-slate-500">{dividends.length} lançamentos registrados</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Provisionado (Agenda Futura)</div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-teal-700">{maskCurrency(totalUpcoming)}</div>
          <div className="mt-1 text-[11px] text-slate-500">{upcoming.length} pagamento(s) a receber</div>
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
          <h2 className="mb-3 text-sm font-bold text-slate-900">Evolução Mensal de Proventos</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => (hideValues ? '••' : `R$${v}`)} />
                <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
                <Bar dataKey="total" name="Proventos" fill="#0f766e" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
            <CalendarClock className="h-4 w-4 text-teal-600" />
            Agenda de Proventos Futuros
          </div>
          <div className="space-y-2.5 max-h-64 overflow-y-auto">
            {upcoming.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-500">Nenhum provento futuro provisionado.</p>
            )}
            {upcoming.map((d) => {
              const a = assetMap.get(d.asset_id);
              const daysLeft = daysBetween(today, d.date);
              return (
                <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs">
                  <div>
                    <div className="font-mono-num font-bold text-slate-900">{a?.ticker || d.asset_id}</div>
                    <div className="text-[11px] text-slate-500">
                      {formatDateBR(d.date)} · {d.type}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-num font-bold text-emerald-700">{maskCurrency(d.value)}</div>
                    <div className="text-[10px] font-semibold text-teal-700">
                      {daysLeft === 0 ? 'Hoje!' : `Em ${daysLeft} dia(s)`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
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

      {/* History Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Data</th>
              <th className="px-3 py-3">Ativo</th>
              <th className="px-3 py-3">Tipo</th>
              <th className="px-3 py-3 text-right">Valor</th>
              <th className="px-4 py-3 text-right">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {history.map((d) => {
              const a = assetMap.get(d.asset_id);
              return (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono-num text-slate-600">{formatDateBR(d.date)}</td>
                  <td className="px-3 py-2.5 font-mono-num font-bold text-slate-900">{a?.ticker || d.asset_id}</td>
                  <td className="px-3 py-2.5">
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                      {d.type}
                    </span>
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
  );
}
