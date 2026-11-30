import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { Plus, Trash2, Upload, RotateCcw, Search, Loader2 } from 'lucide-react';
import { Asset, AssetCategory, Broker } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, formatQuantity, todayISO, uid } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';

const B3_ETF_TICKERS = new Set([
  'BOVA11', 'IVVB11', 'SMAL11', 'GOLD11', 'HASH11', 'QBTC11', 'QETH11', 'WRLD11',
  'SPXI11', 'DIVO11', 'NDIV11', 'NASD11', 'XFIX11', 'IMAB11', 'IRFM11', 'B5P211',
  'LFTS11', 'LFTB11', 'USDB11', 'EURP11', 'ACWI11', 'MATB11', 'FIND11', 'BRAX11',
  'PIBB11', 'ECOO11', 'ISUS11', 'BOVV11', 'BOVB11', 'TECK11', 'CHIP11', 'META11',
]);

const B3_UNIT_TICKERS = new Set([
  'TAEE11', 'SAPR11', 'KLBN11', 'SANB11', 'BPAC11', 'ENGI11', 'ALUP11', 'SULA11',
  'IGTI11', 'BIDI11', 'PARD11', 'RNEW11', 'TIET11', 'TRPL11', 'VAMO11', 'MODL11', 'BRBI11',
]);

function parseB3Number(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/[R$\s]/g, '');
    if (!cleaned || cleaned === '-') return 0;
    const normalized =
      cleaned.includes(',') && cleaned.includes('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.includes(',')
        ? cleaned.replace(',', '.')
        : cleaned;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function parseB3Date(val: unknown): string {
  if (typeof val === 'number' && val > 20000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    return new Date(utcDays * 86_400_000).toISOString().slice(0, 10);
  }
  const str = String(val || todayISO()).trim();
  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  return str.slice(0, 10);
}

function normalizeBrokerName(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (!upper) return '';
  if (upper.includes('CLEAR')) return 'Clear Corretora';
  if (upper.includes('XP INVEST')) return 'XP Investimentos';
  if (upper.includes('ITAU') || upper.includes('ITAÚ')) return 'Itaú Corretora';
  if (upper.includes('BTG')) return 'BTG Pactual';
  if (upper.includes('TORO')) return 'Toro Investimentos';
  if (upper.includes('NU INVEST') || upper.includes('NUINVEST') || upper.includes('EASYNVEST')) return 'NuInvest';
  if (upper.includes('RICO')) return 'Rico Investimentos';
  if (upper.includes('INTER')) return 'Banco Inter';
  if (upper.includes('AVENUE')) return 'Avenue';
  if (upper.includes('GENIAL')) return 'Genial Investimentos';
  if (upper.includes('AGORA') || upper.includes('ÁGORA') || upper.includes('BRADESCO')) return 'Ágora / Bradesco';
  if (upper.includes('SANTANDER')) return 'Santander Corretora';
  if (upper.includes('BB ') || upper.includes('BANCO DO BRASIL')) return 'BB Investimentos';
  return raw.trim();
}

function isFutureContract(ticker: string, mercado: string): boolean {
  if (mercado.toLowerCase().includes('futur')) return true;
  return /^(WIN|WDO|IND|DOL|CCM|BGI|DI1)[A-Z]\d{2}$/.test(ticker);
}

function getFutureMultiplier(ticker: string): number {
  if (ticker.startsWith('WIN')) return 0.2; // Mini-Índice: R$ 0,20 por ponto
  if (ticker.startsWith('IND')) return 1.0; // Índice Cheio: R$ 1,00 por ponto
  if (ticker.startsWith('WDO')) return 10.0; // Mini-Dólar: R$ 10,00 por ponto
  if (ticker.startsWith('DOL')) return 50.0; // Dólar Cheio: R$ 50,00 por ponto
  return 1.0;
}

function inferB3Category(ticker: string): AssetCategory {
  if (B3_ETF_TICKERS.has(ticker)) {
    return ticker === 'IVVB11' || ticker === 'WRLD11' || ticker === 'SPXI11' || ticker === 'NASD11'
      ? 'Exterior'
      : 'Ações';
  }
  if (B3_UNIT_TICKERS.has(ticker)) return 'Ações';
  if (/^[A-Z]{4}11$/.test(ticker)) return 'FIIs';
  return 'Ações';
}

export function TransactionsPage() {
  const {
    assets,
    brokers,
    transactions,
    upsertAsset,
    bulkUpsertAssets,
    upsertBroker,
    upsertTransaction,
    bulkAddTransactions,
    deleteTransaction,
    resetTransactions,
    updateSettings,
  } = usePortfolio();
  const { quotes, refreshQuotes } = useQuotes();
  const { maskCurrency, notify } = useUI();

  const [assetId, setAssetId] = useState(assets[0]?.id || '');
  const [brokerId, setBrokerId] = useState(brokers[0]?.id || '');
  const [type, setType] = useState<'buy' | 'sell'>('buy');
  const [date, setDate] = useState(todayISO());
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [costs, setCosts] = useState('0');

  const [skipFuturesOnImport, setSkipFuturesOnImport] = useState(true);
  const [importing, setImporting] = useState(false);

  const [filterSearch, setFilterSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'buy' | 'sell'>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const brokerMap = useMemo(() => new Map(brokers.map((b) => [b.id, b])), [brokers]);

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAsset = assetId || assets[0]?.id;
    const targetBroker = brokerId || brokers[0]?.id || '';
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

  // Batch Import Excel/CSV (B3 / Área do Investidor / CEI compatible)
  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);

    const processRows = async (rows: any[]) => {
      try {
        const toAdd: Array<Omit<typeof transactions[0], 'id'>> = [];
        const newAssetsToPersist: Asset[] = [];
        const existingByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));
        const brokersByName = new Map<string, Broker>(brokers.map((b) => [b.name.toLowerCase(), b]));

        // Deduplicate against already stored transactions
        const existingTxFingerprints = new Map<string, number>();
        for (const t of transactions) {
          const fp = `${t.date}|${t.asset_id}|${t.type}|${t.quantity}|${t.price.toFixed(4)}`;
          existingTxFingerprints.set(fp, (existingTxFingerprints.get(fp) || 0) + 1);
        }

        let skippedFutures = 0;
        let adjustedFutures = 0;
        let skippedDuplicates = 0;
        let createdBrokersCount = 0;

        for (const row of rows) {
          const rawCode = String(
            row['Código de Negociação'] || row.Ticker || row.ticker || row.Ativo || row.Codigo || ''
          )
            .trim()
            .toUpperCase();
          if (!rawCode) continue;

          const mercado = String(row.Mercado || row.mercado || '').trim();
          // Strip fractional suffix F only on standard B3 equities (e.g. WEGE3F -> WEGE3)
          const cleanTicker = /^[A-Z]{4}\d{1,2}F$/.test(rawCode) ? rawCode.slice(0, -1) : rawCode;
          const isFuture = isFutureContract(cleanTicker, mercado);

          if (isFuture && skipFuturesOnImport) {
            skippedFutures += 1;
            continue;
          }

          const rawType = String(row['Tipo de Movimentação'] || row.Tipo || row.type || 'buy').toLowerCase();
          const txType: 'buy' | 'sell' = rawType.includes('vend') || rawType === 'sell' ? 'sell' : 'buy';
          const txDate = parseB3Date(row['Data do Negócio'] || row.Data || row.date);
          const qty = parseB3Number(row.Quantidade ?? row.quantity ?? row.Qtd);
          const rawUnitPrice = parseB3Number(row['Preço'] ?? row.Preco ?? row.price);
          const rawTotalValue = parseB3Number(row.Valor ?? row.valor ?? row.Total ?? row.total);
          const cst = parseB3Number(row.Custos ?? row.costs ?? row.Taxas ?? 0);

          if (qty <= 0) continue;

          // CRITICAL FIX FOR B3 FUTURES (WIN/WDO) & REAL PAID UNIT PRICE:
          // On B3 spreadsheets, Mini-Índice (WIN) "Preço" is in Ibovespa POINTS (e.g. 167,960 pts),
          // while "Valor" is the real BRL financial amount (qty * pts * R$ 0.20 = R$ 33,592).
          // Always derive real BRL unit price from Valor/Quantidade when it differs from raw points or for futures!
          let unitPrice = rawUnitPrice;
          if (isFuture) {
            if (rawTotalValue > 0) {
              unitPrice = Number((rawTotalValue / qty).toFixed(4));
            } else {
              unitPrice = Number((rawUnitPrice * getFutureMultiplier(cleanTicker)).toFixed(4));
            }
            adjustedFutures += 1;
          } else if (rawUnitPrice <= 0 && rawTotalValue > 0) {
            unitPrice = Number((rawTotalValue / qty).toFixed(4));
          } else if (rawTotalValue > 0 && rawUnitPrice > 0) {
            // Protect against any other unit-scale discrepancy (e.g. price per 1000 shares)
            const ratio = rawTotalValue / (qty * rawUnitPrice);
            if (ratio < 0.85 || ratio > 1.15) {
              unitPrice = Number((rawTotalValue / qty).toFixed(4));
            }
          }

          if (unitPrice <= 0) continue;

          // Resolve / auto-create broker from B3 "Instituição" column
          const rawInst = String(row['Instituição'] || row.Instituicao || row.Corretora || row.broker || '');
          const normBrokerName = normalizeBrokerName(rawInst);
          let resolvedBrokerId = brokers[0]?.id || '';
          if (normBrokerName) {
            let foundBroker = brokersByName.get(normBrokerName.toLowerCase());
            if (!foundBroker) {
              foundBroker = await upsertBroker({ name: normBrokerName });
              brokersByName.set(normBrokerName.toLowerCase(), foundBroker);
              createdBrokersCount += 1;
            }
            resolvedBrokerId = foundBroker.id;
          }

          // Resolve or stage new asset
          let asset = existingByTicker.get(cleanTicker);
          if (!asset) {
            const cat = inferB3Category(cleanTicker);
            asset = {
              id: uid('ast'),
              ticker: cleanTicker,
              name: cleanTicker,
              type: isFuture ? 'Contrato Futuro' : cat,
              category: cat,
              sector: inferAssetSector(cleanTicker, cat),
              isEmergencyReserve: false,
              currency: 'BRL',
              currentPrice: unitPrice,
            };
            existingByTicker.set(cleanTicker, asset);
            newAssetsToPersist.push(asset);
          }

          const fp = `${txDate}|${asset.id}|${txType}|${qty}|${unitPrice.toFixed(4)}`;
          const existingCount = existingTxFingerprints.get(fp) || 0;
          if (existingCount > 0) {
            existingTxFingerprints.set(fp, existingCount - 1);
            skippedDuplicates += 1;
            continue;
          }

          toAdd.push({
            asset_id: asset.id,
            broker_id: resolvedBrokerId,
            type: txType,
            date: txDate,
            quantity: qty,
            price: unitPrice,
            costs: cst,
          });
        }

        if (newAssetsToPersist.length > 0) {
          await bulkUpsertAssets(newAssetsToPersist);
        }

        if (toAdd.length > 0) {
          await bulkAddTransactions(toAdd);
          await updateSettings({ lastTransactionsImport: new Date().toISOString() });
          const importedTickers = Array.from(existingByTicker.keys());
          refreshQuotes(importedTickers);

          const extras: string[] = [];
          if (skippedFutures > 0) extras.push(`${skippedFutures} futuro(s) WIN/WDO ignorado(s)`);
          if (adjustedFutures > 0) extras.push(`${adjustedFutures} futuro(s) convertido(s) p/ R$`);
          if (createdBrokersCount > 0) extras.push(`${createdBrokersCount} corretora(s) vinculada(s)`);
          if (skippedDuplicates > 0) extras.push(`${skippedDuplicates} duplicada(s) evitada(s)`);

          notify(
            `${toAdd.length} transações importadas!${extras.length ? ` (${extras.join(' · ')})` : ''}`,
            'success'
          );
        } else if (skippedDuplicates > 0) {
          notify(`Todas as ${skippedDuplicates} transações deste arquivo já estavam importadas.`, 'info');
        } else {
          notify('Nenhuma linha válida encontrada (colunas esperadas: Código de Negociação/Ticker, Data, Tipo, Quantidade, Preço/Valor).', 'error');
        }
      } finally {
        setImporting(false);
      }
    };

    if (file.name.endsWith('.csv')) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => {
          processRows(res.data as any[]);
        },
        error: () => setImporting(false),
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
            Registro de compras e vendas com preço médio, importação B3/CEI (com conversão automática de Futuros e Corretoras) e edição inline
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-medium text-slate-700"
            title="Contratos futuros (WIN/WDO) são derivativos de day-trade cotados em pontos. Marque para não misturar com sua carteira de longo prazo."
          >
            <input
              type="checkbox"
              checked={skipFuturesOnImport}
              onChange={(e) => setSkipFuturesOnImport(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
            />
            Ignorar Futuros (WIN/WDO)
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {importing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-teal-600" />
            )}
            {importing ? 'Importando...' : 'Importar Excel / CSV (B3)'}
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileImport} disabled={importing} className="hidden" />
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
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs">
              <span className="font-semibold text-red-800">Limpar:</span>
              <button
                type="button"
                onClick={async () => {
                  await resetTransactions(false);
                  setConfirmReset(false);
                  notify('Transações removidas.', 'info');
                }}
                className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white"
              >
                Só Transações
              </button>
              <button
                type="button"
                onClick={async () => {
                  await resetTransactions(true);
                  setConfirmReset(false);
                  notify('Transações e ativos zerados para nova importação limpa.', 'info');
                }}
                className="rounded bg-red-800 px-2 py-0.5 font-semibold text-white"
              >
                Transações + Ativos
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700"
              >
                Cancelar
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
            {assets.length === 0 && <option value="">Cadastre ou importe um ativo</option>}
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
        <div className="flex items-center gap-1.5">
          {(['all', 'buy', 'sell'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                filterType === t ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
              }`}
            >
              {t === 'all' ? `Todas (${transactions.length})` : t === 'buy' ? 'Compras' : 'Vendas'}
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
                const liveQuote = a ? quotes[a.ticker.toUpperCase()] : undefined;
                const livePrice = liveQuote && liveQuote.price > 0 ? liveQuote.price : a?.currentPrice ?? 0;
                const isLive = Boolean(liveQuote && liveQuote.price > 0);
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
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span
                            title={isLive ? `Cotação ao vivo (${liveQuote?.source || 'mercado'})` : 'Preço manual / referência'}
                            className={`h-2 w-2 rounded-full ${isLive ? 'bg-emerald-500' : 'bg-slate-300'}`}
                          />
                          <input
                            key={`${a.id}-${livePrice}`}
                            type="number"
                            step="0.01"
                            defaultValue={Number(livePrice.toFixed(2))}
                            onBlur={(e) => {
                              const val = Number(e.target.value);
                              if (val > 0 && Math.abs(val - livePrice) > 0.001) handleInlinePriceUpdate(a.id, val);
                            }}
                            className="w-24 rounded border border-slate-200 px-2 py-1 text-right font-mono-num text-xs focus:border-teal-500 focus:outline-none"
                          />
                        </div>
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
