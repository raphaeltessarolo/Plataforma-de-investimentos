import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { Plus, Trash2, Upload, RotateCcw, Search } from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, formatQuantity, todayISO } from '../utils/formatters';

export function TransactionsPage() {
  const {
    assets,
    brokers,
    transactions,
    upsertAsset,
    upsertTransaction,
    bulkAddTransactions,
    deleteTransaction,
    resetTransactions,
    updateSettings,
  } = usePortfolio();
  const { maskCurrency, notify } = useUI();

  const [assetId, setAssetId] = useState(assets[0]?.id || '');
  const [brokerId, setBrokerId] = useState(brokers[0]?.id || '');
  const [type, setType] = useState<'buy' | 'sell'>('buy');
  const [date, setDate] = useState(todayISO());
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [costs, setCosts] = useState('0');

  const [filterSearch, setFilterSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'buy' | 'sell'>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const brokerMap = useMemo(() => new Map(brokers.map((b) => [b.id, b])), [brokers]);

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAsset = assetId || assets[0]?.id;
    const targetBroker = brokerId || brokers[0]?.id || 'brk_default';
    if (!targetAsset || !quantity || !price) return;

    await upsertTransaction({
      asset_id: targetAsset,
      broker_id: targetBroker,
      type,
      date,
      quantity: Number(quantity),
      price: Number(price),
      costs: Number(costs) || 0,
    });
    setQuantity('');
    setPrice('');
    setCosts('0');
    notify('Transação registrada com sucesso.', 'success');
  };

  const handleInlinePriceUpdate = async (targetAssetId: string, newPrice: number) => {
    const a = assetMap.get(targetAssetId);
    if (!a || !Number.isFinite(newPrice) || newPrice <= 0) return;
    await upsertAsset({ ...a, currentPrice: newPrice });
    notify(`Preço manual de ${a.ticker} atualizado.`, 'success');
  };

  // Batch Import Excel/CSV (B3 / CEI compatible)
  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const processRows = async (rows: any[]) => {
      const toAdd: Array<Omit<typeof transactions[0], 'id'>> = [];
      const existingByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));
      const defaultBroker = brokers[0]?.id || 'brk_btg';

      for (const row of rows) {
        const rawTicker = String(
          row.Ticker || row.ticker || row['Código de Negociação'] || row.Ativo || row.Codigo || ''
        )
          .trim()
          .toUpperCase()
          .replace(/F$/, '');
        if (!rawTicker) continue;

        let asset = existingByTicker.get(rawTicker);
        if (!asset) {
          asset = await upsertAsset({
            ticker: rawTicker,
            name: rawTicker,
            type: 'Ação',
            category: rawTicker.endsWith('11') ? 'FIIs' : 'Ações',
            sector: 'Outros',
            isEmergencyReserve: false,
            currency: 'BRL',
            currentPrice: Number(row.Preco || row.Preço || row.price || 0) || 0,
          });
          existingByTicker.set(rawTicker, asset);
        }

        const rawType = String(row.Tipo || row.type || row['Tipo de Movimentação'] || 'buy').toLowerCase();
        const txType: 'buy' | 'sell' = rawType.includes('vend') || rawType === 'sell' ? 'sell' : 'buy';
        const rawDate = String(row.Data || row.date || row['Data do Negócio'] || todayISO()).slice(0, 10);
        const qty = Number(String(row.Quantidade || row.quantity || row.Qtd || 0).replace(',', '.'));
        const prc = Number(String(row.Preco || row.Preço || row.price || row['Preço'] || 0).replace(',', '.'));
        const cst = Number(String(row.Custos || row.costs || row.Taxas || 0).replace(',', '.')) || 0;

        if (qty > 0 && prc > 0) {
          toAdd.push({
            asset_id: asset.id,
            broker_id: defaultBroker,
            type: txType,
            date: rawDate.includes('/')
              ? rawDate.split('/').reverse().join('-')
              : rawDate,
            quantity: qty,
            price: prc,
            costs: cst,
          });
        }
      }

      if (toAdd.length > 0) {
        await bulkAddTransactions(toAdd);
        await updateSettings({ lastTransactionsImport: new Date().toISOString() });
        notify(`${toAdd.length} transações importadas com sucesso!`, 'success');
      } else {
        notify('Nenhuma linha válida encontrada (colunas esperadas: Ticker, Data, Tipo, Quantidade, Preco).', 'error');
      }
    };

    if (file.name.endsWith('.csv')) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => processRows(res.data as any[]),
      });
    } else {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet);
      await processRows(rows);
    }
    e.target.value = '';
  };

  const filteredTxs = useMemo(() => {
    const q = filterSearch.trim().toUpperCase();
    return transactions
      .filter((tx) => {
        if (filterType !== 'all' && tx.type !== filterType) return false;
        const a = assetMap.get(tx.asset_id);
        if (q && !(a?.ticker.includes(q) || a?.name.toUpperCase().includes(q))) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, filterSearch, filterType, assetMap]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Transações & Movimentações</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Registro de compras e vendas com cálculo automático de preço médio, importação Excel/CSV (B3/CEI) e ajuste inline de preço
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5 text-teal-600" />
            Importar Excel / CSV (B3)
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileImport} className="hidden" />
          </label>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Limpar Histórico
            </button>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs">
              <span className="font-semibold text-red-800">Confirmar?</span>
              <button
                type="button"
                onClick={async () => {
                  await resetTransactions();
                  setConfirmReset(false);
                  notify('Transações resetadas.', 'info');
                }}
                className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white"
              >
                Sim
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700"
              >
                Não
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add Transaction Form */}
      <form
        onSubmit={handleAddTx}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:grid-cols-2 lg:grid-cols-7"
      >
        <div>
          <label className="text-[11px] font-semibold text-slate-600">Ativo</label>
          <select
            value={assetId || assets[0]?.id || ''}
            onChange={(e) => setAssetId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold"
          >
            {assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.ticker} — {a.category}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-600">Corretora</label>
          <select
            value={brokerId || brokers[0]?.id || ''}
            onChange={(e) => setBrokerId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          >
            {brokers.length === 0 && <option value="">Sem corretora (opcional)</option>}
            {brokers.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-600">Operação</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'buy' | 'sell')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold"
          >
            <option value="buy">Compra</option>
            <option value="sell">Venda</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-600">Data</label>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-600">Quantidade</label>
          <input
            type="number"
            step="any"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="100"
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono-num"
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-600">Preço Unit. / Custos</label>
          <div className="mt-1 flex gap-1.5">
            <input
              type="number"
              step="any"
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Preço"
              className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono-num"
            />
            <input
              type="number"
              step="any"
              value={costs}
              onChange={(e) => setCosts(e.target.value)}
              placeholder="Taxas"
              className="w-20 rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono-num"
            />
          </div>
        </div>

        <div className="flex items-end">
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Plus className="h-4 w-4" /> Lançar
          </button>
        </div>
      </form>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(['all', 'buy', 'sell'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                filterType === t ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              {t === 'all' ? 'Todas' : t === 'buy' ? 'Compras' : 'Vendas'}
            </button>
          ))}
        </div>
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            value={filterSearch}
            onChange={(e) => setFilterSearch(e.target.value)}
            placeholder="Buscar ticker..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Transactions Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Data</th>
                <th className="px-3 py-3">Ativo</th>
                <th className="px-3 py-3">Corretora</th>
                <th className="px-3 py-3">Tipo</th>
                <th className="px-3 py-3 text-right">Qtd.</th>
                <th className="px-3 py-3 text-right">Preço Exec.</th>
                <th className="px-3 py-3 text-right">Total (+Custos)</th>
                <th className="px-3 py-3 text-right">Preço Atual (Inline)</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTxs.map((tx) => {
                const a = assetMap.get(tx.asset_id);
                const b = brokerMap.get(tx.broker_id);
                const total = tx.quantity * tx.price + (tx.type === 'buy' ? tx.costs : -tx.costs);
                return (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono-num text-slate-600">{formatDateBR(tx.date)}</td>
                    <td className="px-3 py-2.5 font-mono-num font-bold text-slate-900">{a?.ticker || tx.asset_id}</td>
                    <td className="px-3 py-2.5 text-slate-600">{b?.name || '—'}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          tx.type === 'buy' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {tx.type === 'buy' ? 'Compra' : 'Venda'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num">{formatQuantity(tx.quantity)}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {maskCurrency(tx.price, a?.currency || 'BRL')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                      {maskCurrency(total, a?.currency || 'BRL')}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {a && (
                        <input
                          type="number"
                          step="0.01"
                          defaultValue={a.currentPrice}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val > 0 && val !== a.currentPrice) handleInlinePriceUpdate(a.id, val);
                          }}
                          className="w-24 rounded border border-slate-200 px-2 py-1 text-right font-mono-num text-xs focus:border-teal-500 focus:outline-none"
                        />
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteTransaction(tx.id);
                          notify('Transação excluída.', 'info');
                        }}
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
