import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { Plus, Trash2, Upload, RotateCcw, Search, Loader2, Coins, Camera, Pencil, X, Check, Landmark } from 'lucide-react';
import { Asset, AssetCategory, Broker, Transaction } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, formatQuantity, todayISO, uid } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';
import { isBinanceSpreadsheet, parseBinanceSpreadsheet } from '../utils/binanceImport';
import { BinanceSyncModal } from '../components/BinanceSyncModal';
import { PluggySyncModal } from '../components/PluggySyncModal';
import { TradeScreenshotImportModal } from '../components/TradeScreenshotImportModal';
import {
  SpreadsheetImportMeta,
  SpreadsheetImportPreviewModal,
  StagedImportRow,
} from '../components/SpreadsheetImportPreviewModal';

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
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number' && val > 20000) {
    // Use SheetJS native calendar parser first (exact day regardless of timezone/DST)
    const parsedCode = (XLSX as any).SSF?.parse_date_code?.(val);
    if (parsedCode && parsedCode.y && parsedCode.m && parsedCode.d) {
      return `${parsedCode.y}-${String(parsedCode.m).padStart(2, '0')}-${String(parsedCode.d).padStart(2, '0')}`;
    }
    const utcDays = Math.floor(val - 25569);
    return new Date(utcDays * 86_400_000).toISOString().slice(0, 10);
  }
  const str = String(val ?? '').trim();
  if (!str) return todayISO();

  const brFull = str.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (brFull) {
    return `${brFull[3]}-${brFull[2].padStart(2, '0')}-${brFull[1].padStart(2, '0')}`;
  }
  const brShort = str.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2})(?:\s|$)/);
  if (brShort) {
    return `20${brShort[3]}-${brShort[2].padStart(2, '0')}-${brShort[1].padStart(2, '0')}`;
  }
  const iso = str.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  return todayISO();
}

function absDaysDiffISO(a: string, b: string): number {
  const ta = Date.parse(`${a.slice(0, 10)}T12:00:00Z`);
  const tb = Date.parse(`${b.slice(0, 10)}T12:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 9999;
  return Math.round(Math.abs(ta - tb) / 86_400_000);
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

function normalizeKey(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function pickCol(row: Record<string, any>, aliases: string[]): any {
  for (const key of aliases) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return row[key];
    }
  }
  const normalizedMap = new Map<string, any>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(normalizeKey(k), v);
  }
  for (const alias of aliases) {
    const val = normalizedMap.get(normalizeKey(alias));
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return undefined;
}

function pickDateValue(row: Record<string, any>): any {
  const exact = pickCol(row, [
    'Data do Negócio',
    'Data do Negocio',
    'Data da operação',
    'Data da Operação',
    'Data da operacao',
    'Data Operação',
    'Data Operacao',
    'Data de Execução',
    'Data de Execucao',
    'Data Execução',
    'Data Execucao',
    'Data Pregão',
    'Data Pregao',
    'Data do Pregão',
    'Data do Pregao',
    'Data da Solicitação',
    'Data da Solicitacao',
    'Data Solicitação',
    'Data Solicitacao',
    'Solicitação',
    'Solicitacao',
    'Data/Hora',
    'Data e Hora',
    'Data',
    'date',
  ]);
  if (exact !== undefined) return exact;

  // Fallback scanner: find any column whose header indicates trade/order date (skipping Validade/Vencimento/Liquidação/Emissão)
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined || v === null || String(v).trim() === '') continue;
    const nk = normalizeKey(k);
    if (/(validade|vencimento|liquidacao|emissao|nascimento)/.test(nk)) continue;
    if (/(data|dt\.?|solicit|pregao|execuc|negoci|horario)/.test(nk)) {
      if (typeof v === 'number' && v > 20000 && v < 80000) return v;
      if (v instanceof Date) return v;
      if (typeof v === 'string' && /\d{1,4}[\/-]\d{1,2}[\/-]\d{2,4}/.test(v)) return v;
    }
  }
  return undefined;
}

function parseTesouroOrProduct(rawProduct: string, tesouroTitles: Array<{ code: string; name: string; indexer: any; annualRate: number; unitPrice: number; maturityDate: string }>) {
  const trimmed = rawProduct.trim();
  const upper = trimmed.toUpperCase();

  // 1. Tesouro Direto (e.g. "Tesouro Selic 2031", "Tesouro IPCA+ 2050", "Tesouro Prefixado 2029")
  if (upper.startsWith('TESOURO')) {
    const yearMatch = trimmed.match(/(20\d{2})/);
    const year = yearMatch ? yearMatch[1] : '';
    const isSelic = upper.includes('SELIC');
    const isIpca = upper.includes('IPCA') || upper.includes('RENDA') || upper.includes('EDUCA');
    const indexer = isSelic ? 'SELIC' : isIpca ? 'IPCA' : 'PRE';
    const shortType = isSelic ? 'SELIC' : isIpca ? (upper.includes('RENDA') ? 'RENDA' : 'IPCA') : 'PRE';
    const ticker = year ? `TESOURO-${shortType}-${year}` : upper.replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');

    const liveMatch = tesouroTitles.find(
      (t) =>
        normalizeKey(t.name) === normalizeKey(trimmed) ||
        t.code === ticker ||
        (year && normalizeKey(t.name).includes(shortType.toLowerCase()) && t.name.includes(year))
    );

    const maturityDate =
      liveMatch?.maturityDate ||
      (year ? (isSelic ? `${year}-03-01` : isIpca ? `${year}-05-15` : `${year}-01-01`) : undefined);

    return {
      ticker,
      name: trimmed,
      category: (isSelic ? 'Reserva de Emergência' : 'Renda Fixa') as AssetCategory,
      type: 'Tesouro Direto',
      sector: isSelic ? 'Liquidez / Reserva' : 'Títulos Públicos (Tesouro)',
      isEmergencyReserve: isSelic,
      isFixedIncome: true,
      indexer: (liveMatch?.indexer || indexer) as 'SELIC' | 'IPCA' | 'PRE' | 'CDI',
      indexerRate: liveMatch?.annualRate ?? (isSelic ? 0.15 : isIpca ? 6.8 : 13.9),
      maturityDate,
      institution: 'Tesouro Nacional',
      tesouroTitle: trimmed,
      taxExempt: false,
      liveUnitPrice: liveMatch?.unitPrice,
    };
  }

  // 2. Renda Fixa Privada (CDB, LCI, LCA, CRI, CRA, Debênture)
  if (/^(CDB|LCI|LCA|CRI|CRA|DEB|LC\s|RDB)/i.test(trimmed)) {
    const isExempt = /^(LCI|LCA|CRI|CRA)/i.test(trimmed);
    const ticker = upper.replace(/[^A-Z0-9]+/g, '-').slice(0, 24).replace(/^-|-$/g, '');
    return {
      ticker,
      name: trimmed,
      category: 'Renda Fixa' as AssetCategory,
      type: trimmed.split(/\s+/)[0].toUpperCase(),
      sector: 'Crédito Privado / Bancário',
      isEmergencyReserve: false,
      isFixedIncome: true,
      indexer: (upper.includes('IPCA') ? 'IPCA' : upper.includes('PRE') ? 'PRE' : 'CDI') as 'CDI' | 'IPCA' | 'PRE',
      indexerRate: upper.includes('IPCA') ? 6.5 : upper.includes('PRE') ? 13.0 : 100,
      taxExempt: isExempt,
      institution: 'Emissor Bancário',
    };
  }

  // 3. Standard B3 Movimentação format: "WEGE3 - WEG S.A." or plain ticker "WEGE3F"
  const dashSplit = trimmed.split(/\s+-\s+/);
  const rawCode = dashSplit[0].trim().toUpperCase();
  const cleanTicker = /^[A-Z]{4}\d{1,2}F$/.test(rawCode) ? rawCode.slice(0, -1) : rawCode;
  const companyName = dashSplit.length > 1 ? dashSplit.slice(1).join(' - ').trim() : cleanTicker;
  const cat = inferB3Category(cleanTicker);

  return {
    ticker: cleanTicker,
    name: companyName,
    category: cat,
    type: cat,
    sector: inferAssetSector(cleanTicker, cat),
    isEmergencyReserve: false,
    isFixedIncome: false,
  };
}

export function TransactionsPage() {
  const {
    assets,
    brokers,
    transactions,
    positions,
    upsertAsset,
    bulkUpsertAssets,
    upsertBroker,
    upsertTransaction,
    bulkAddTransactions,
    deleteTransaction,
    resetTransactions,
    updateSettings,
    effectiveExchangeRate,
  } = usePortfolio();
  const { quotes, tesouroTitles, refreshQuotes } = useQuotes();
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
  const [showBinanceModal, setShowBinanceModal] = useState(false);
  const [showPluggyModal, setShowPluggyModal] = useState(false);
  const [showScreenshotModal, setShowScreenshotModal] = useState(false);
  const [importPreviewMeta, setImportPreviewMeta] = useState<SpreadsheetImportMeta | null>(null);
  const [stagedImportRows, setStagedImportRows] = useState<StagedImportRow[]>([]);
  const [savingPreview, setSavingPreview] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editForm, setEditForm] = useState({
    asset_id: '',
    broker_id: '',
    type: 'buy' as 'buy' | 'sell',
    date: todayISO(),
    quantity: '',
    price: '',
    costs: '0',
  });

  const [filterSearch, setFilterSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'buy' | 'sell'>('all');
  const [filterAssetId, setFilterAssetId] = useState<string>('all');
  const [filterBrokerId, setFilterBrokerId] = useState<string>('all');
  const [confirmReset, setConfirmReset] = useState(false);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const brokerMap = useMemo(() => new Map(brokers.map((b) => [b.id, b])), [brokers]);
  const positionMap = useMemo(() => new Map(positions.map((p) => [p.asset.id, p])), [positions]);

  const openEditModal = (tx: Transaction) => {
    setEditingTx(tx);
    setEditForm({
      asset_id: tx.asset_id,
      broker_id: tx.broker_id || '',
      type: tx.type,
      date: tx.date || todayISO(),
      quantity: String(tx.quantity),
      price: String(tx.price),
      costs: String(tx.costs ?? 0),
    });
  };

  const handleSaveEditTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    const qtyNum = Number(editForm.quantity);
    const priceNum = Number(editForm.price);
    const costsNum = Math.max(0, Number(editForm.costs) || 0);
    if (!editForm.asset_id || !editForm.date || !(qtyNum > 0) || !(priceNum > 0)) {
      notify('Preencha ativo, data, quantidade e preço unitário válidos.', 'error');
      return;
    }

    await upsertTransaction({
      ...editingTx,
      id: editingTx.id,
      asset_id: editForm.asset_id,
      broker_id: editForm.broker_id,
      type: editForm.type,
      date: editForm.date,
      quantity: qtyNum,
      price: priceNum,
      costs: costsNum,
    });
    setEditingTx(null);
    notify('Transação atualizada com sucesso!', 'success');
  };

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
    await upsertAsset({ ...a, currentPrice: newPrice, manualPriceOverride: true });
    notify(`Preço manual de ${a.ticker} salvo (para voltar ao automático, abra o ativo em Meus Ativos).`, 'success');
  };

  // Batch Import Excel/CSV (B3 / Área do Investidor / CEI + Binance CSV/Excel auto-detected)
  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);

    const processRows = async (rows: any[]) => {
      try {
        // Auto-detect official Binance CSV/Excel exports (Spot Trades, All Statements, Convert, Fiat/Pix)
        if (isBinanceSpreadsheet(rows)) {
          const parsed = parseBinanceSpreadsheet(rows, effectiveExchangeRate, {
            includeStablecoins: true,
            liveQuotes: quotes,
          });
          if (parsed.trades.length === 0) {
            notify('Arquivo Binance reconhecido, mas nenhuma compra/venda válida encontrada.', 'error');
            return;
          }

          let binanceBroker = brokers.find((b) => b.name.toLowerCase().includes('binance'));
          if (!binanceBroker) {
            binanceBroker = await upsertBroker({ name: 'Binance' });
          }

          const existingByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));
          const existingExtIds = new Set(transactions.map((t) => t.externalId).filter(Boolean) as string[]);
          const existingFps = new Map<string, number>();
          for (const t of transactions) {
            const fp = `${t.date}|${t.asset_id}|${t.type}|${Number(t.quantity).toFixed(6)}|${Number(t.price).toFixed(4)}`;
            existingFps.set(fp, (existingFps.get(fp) || 0) + 1);
          }

          const newAssets: Asset[] = [];
          const toAddBinance: Array<Omit<typeof transactions[0], 'id'>> = [];
          let skippedDuplicates = 0;

          for (const tr of parsed.trades) {
            const ticker = tr.coin.toUpperCase();
            if (tr.externalId && existingExtIds.has(tr.externalId)) {
              skippedDuplicates += 1;
              continue;
            }
            let asset = existingByTicker.get(ticker);
            if (!asset) {
              const isStable = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'DAI', 'TUSD', 'USDE', 'RLUSD'].includes(ticker);
              asset = {
                id: uid('ast'),
                ticker,
                name: isStable ? `${ticker} (Stablecoin USD)` : `${ticker} (Cripto)`,
                type: isStable ? 'Stablecoin' : 'Criptomoeda',
                category: 'Cripto',
                sector: isStable ? 'Stablecoin / Caixa USD' : 'Criptoativos',
                isEmergencyReserve: false,
                currency: 'USD',
                currentPrice: quotes[ticker]?.price || tr.priceUSD,
              };
              existingByTicker.set(ticker, asset);
              newAssets.push(asset);
            }
            const fp = `${tr.date}|${asset.id}|${tr.type}|${Number(tr.quantity).toFixed(6)}|${Number(tr.priceUSD).toFixed(4)}`;
            const existingCount = existingFps.get(fp) || 0;
            if (existingCount > 0) {
              existingFps.set(fp, existingCount - 1);
              skippedDuplicates += 1;
              continue;
            }
            toAddBinance.push({
              asset_id: asset.id,
              broker_id: binanceBroker.id,
              type: tr.type,
              date: tr.date,
              quantity: tr.quantity,
              price: tr.priceUSD,
              costs: tr.costsUSD,
              externalId: tr.externalId,
            });
          }

          if (newAssets.length > 0) await bulkUpsertAssets(newAssets);
          if (toAddBinance.length > 0) {
            await bulkAddTransactions(toAddBinance);
            await updateSettings({ lastTransactionsImport: new Date().toISOString() });
            refreshQuotes(Array.from(new Set(parsed.trades.map((t) => t.coin.toUpperCase()))));
            notify(
              `Planilha Binance importada: ${toAddBinance.length} operação(ões)!${
                skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicada(s) evitada(s))` : ''
              }`,
              'success'
            );
          } else if (skippedDuplicates > 0) {
            notify(`Todas as ${skippedDuplicates} operações desta planilha Binance já estavam importadas.`, 'info');
          }
          return;
        }

        // Build normalized existing asset index (prevents duplicate assets across tickers, F suffix, and Tesouro names)
        const existingByKey = new Map<string, Asset>();
        for (const a of assets) {
          const up = a.ticker.trim().toUpperCase();
          existingByKey.set(up, a);
          if (/^[A-Z]{4}\d{1,2}F$/.test(up)) existingByKey.set(up.slice(0, -1), a);
          if (a.name) existingByKey.set(normalizeKey(a.name), a);
          if (a.tesouroTitle) existingByKey.set(normalizeKey(a.tesouroTitle), a);
        }

        const matchedExistingIds = new Set<string>();
        const staged: StagedImportRow[] = [];

        let skippedFutures = 0;
        let adjustedFutures = 0;
        let skippedNonTrades = 0;
        let skippedCancelled = 0;

        for (const row of rows) {
          const rawProductVal = pickCol(row, [
            'Código de Negociação',
            'Codigo de Negociacao',
            'Produto',
            'Título',
            'Titulo',
            'Nome do Título',
            'Nome do Titulo',
            'Ticker',
            'Ativo',
            'Codigo',
            'Código',
          ]);
          if (!rawProductVal) continue;
          const rawProductStr = String(rawProductVal).trim();
          if (!rawProductStr || rawProductStr === '-') continue;

          // Skip cancelled/rejected/open unexecuted orders from broker reports (e.g. "Status" / "Situação")
          const rawStatus = normalizeKey(
            String(pickCol(row, ['Situação', 'Situacao', 'Status', 'status']) || '')
          );
          if (
            rawStatus.includes('cancelad') ||
            rawStatus.includes('rejeitad') ||
            rawStatus.includes('expirad') ||
            rawStatus.includes('estornad') ||
            rawStatus.includes('nao executad') ||
            rawStatus === 'aberta' ||
            rawStatus === 'pendente'
          ) {
            skippedCancelled += 1;
            continue;
          }

          // Check movement type (supports B3 Negociação, B3 Movimentação & broker order/Tesouro Direto exports)
          const rawMov = String(
            pickCol(row, [
              'Tipo de Movimentação',
              'Tipo de Movimentacao',
              'Movimentação',
              'Movimentacao',
              'Tipo',
              'Operação',
              'Operacao',
              'type',
            ]) || ''
          ).trim();
          const movNorm = normalizeKey(rawMov);
          const rawEntradaSaida = normalizeKey(
            String(pickCol(row, ['Entrada/Saída', 'Entrada/Saida', 'Direção', 'Direcao']) || '')
          );

          // Skip dividend/income/event lines when importing into Transactions
          if (
            movNorm.includes('dividendo') ||
            movNorm.includes('juros sobre capital') ||
            movNorm.includes('jcp') ||
            movNorm.includes('rendimento') ||
            movNorm.includes('reembolso') ||
            movNorm.includes('bonificacao') ||
            movNorm.includes('fracao') ||
            movNorm.includes('direito de subscricao') ||
            movNorm.includes('cupom')
          ) {
            skippedNonTrades += 1;
            continue;
          }

          const mercado = String(pickCol(row, ['Mercado', 'mercado']) || '').trim();
          const parsedProduct = parseTesouroOrProduct(rawProductStr, tesouroTitles);
          const cleanTicker = parsedProduct.ticker;
          const isFuture = !parsedProduct.isFixedIncome && isFutureContract(cleanTicker, mercado);

          if (isFuture && skipFuturesOnImport) {
            skippedFutures += 1;
            continue;
          }

          const isSell =
            movNorm.includes('vend') ||
            movNorm === 'sell' ||
            movNorm.includes('resgate') ||
            movNorm.includes('retirada') ||
            movNorm.includes('vencimento') ||
            (!movNorm && rawEntradaSaida.includes('debit'));
          const txType: 'buy' | 'sell' = isSell ? 'sell' : 'buy';

          const txDate = parseB3Date(pickDateValue(row));
          const qty = parseB3Number(pickCol(row, ['Quantidade', 'quantity', 'Qtd', 'Qtd.']));
          const rawUnitPrice = parseB3Number(
            pickCol(row, [
              'Preço unitário',
              'Preco unitario',
              'Preço Unitário',
              'Valor unitário',
              'Valor Unitário',
              'Valor unitario',
              'PU',
              'Preço',
              'Preco',
              'price',
            ])
          );
          const rawTotalValue = parseB3Number(
            pickCol(row, [
              'Valor da Operação',
              'Valor da Operacao',
              'Valor operação',
              'Valor Operação',
              'Valor operacao',
              'Valor Líquido',
              'Valor Liquido',
              'Valor Bruto',
              'Valor',
              'valor',
              'Total',
              'total',
            ])
          );
          const cst = parseB3Number(
            pickCol(row, ['Custos', 'costs', 'Taxas', 'Taxa CBLC', 'Taxa B3', 'Taxa']) ?? 0
          );
          const contractedRate = parseB3Number(
            pickCol(row, ['Taxa pactuada', 'Taxa Pactuada', 'Taxa Contratada']) ?? 0
          );
          const rawOrderNum = String(
            pickCol(row, ['Número da ordem', 'Numero da ordem', 'Ordem', 'Order ID', 'ID']) || ''
          ).trim();
          const externalId = rawOrderNum ? `order:${rawOrderNum}` : undefined;

          if (qty <= 0) continue;

          // Compute exact unit price in BRL (handles Futures points->BRL and Valor/Quantidade fallback)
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
            const ratio = rawTotalValue / (qty * rawUnitPrice);
            if (ratio < 0.85 || ratio > 1.15) {
              unitPrice = Number((rawTotalValue / qty).toFixed(4));
            }
          }

          if (unitPrice <= 0) continue;

          const rawInst = String(pickCol(row, ['Instituição', 'Instituicao', 'Corretora', 'broker']) || '');
          const normBrokerName = normalizeBrokerName(rawInst);

          // Check if asset already exists (never create duplicate Asset)
          const existingAsset =
            existingByKey.get(cleanTicker) ||
            existingByKey.get(normalizeKey(parsedProduct.name)) ||
            existingByKey.get(normalizeKey(rawProductStr));

          const newAssetPayload: Asset | undefined = existingAsset
            ? undefined
            : {
                id: uid('ast'),
                ticker: cleanTicker,
                name: parsedProduct.name,
                type: isFuture ? 'Contrato Futuro' : parsedProduct.type,
                category: parsedProduct.category,
                sector: parsedProduct.sector,
                isEmergencyReserve: parsedProduct.isEmergencyReserve,
                currency: 'BRL',
                currentPrice: parsedProduct.liveUnitPrice || unitPrice,
                ...(parsedProduct.isFixedIncome
                  ? {
                      indexer: parsedProduct.indexer,
                      indexerRate: contractedRate > 0 ? contractedRate : parsedProduct.indexerRate,
                      issueDate: txDate,
                      maturityDate: parsedProduct.maturityDate,
                      taxExempt: parsedProduct.taxExempt,
                      institution: parsedProduct.institution,
                      tesouroTitle: parsedProduct.tesouroTitle,
                    }
                  : {}),
              };

          // Multi-layer duplicate detection against existing transactions
          let duplicateStatus: StagedImportRow['duplicateStatus'] = 'new';
          let matchedExistingTx: Transaction | undefined;

          if (existingAsset) {
            // Layer 1: Exact Order ID match
            const byExternal = externalId
              ? transactions.find(
                  (t) => !matchedExistingIds.has(t.id) && t.externalId && t.externalId === externalId
                )
              : undefined;

            // Layer 2: Exact date + asset + type + qty + price match
            const byExact =
              byExternal ||
              transactions.find(
                (t) =>
                  !matchedExistingIds.has(t.id) &&
                  t.asset_id === existingAsset.id &&
                  t.type === txType &&
                  t.date === txDate &&
                  Math.abs(t.quantity - qty) < 0.0005 &&
                  Math.abs(t.price - unitPrice) <= Math.max(0.02, unitPrice * 0.005)
              );

            if (byExact) {
              matchedExistingIds.add(byExact.id);
              matchedExistingTx = byExact;
              duplicateStatus = byExact.date !== txDate ? 'date_mismatch_duplicate' : 'exact_duplicate';
            } else {
              // Layer 3: Same asset + type + qty + price within ±2 days (catches previous wrong-date imports!)
              const byNearDate = transactions.find(
                (t) =>
                  !matchedExistingIds.has(t.id) &&
                  t.asset_id === existingAsset.id &&
                  t.type === txType &&
                  Math.abs(t.quantity - qty) < 0.0005 &&
                  Math.abs(t.price - unitPrice) <= Math.max(0.02, unitPrice * 0.005) &&
                  absDaysDiffISO(t.date, txDate) <= 2
              );
              if (byNearDate) {
                matchedExistingIds.add(byNearDate.id);
                matchedExistingTx = byNearDate;
                duplicateStatus = 'date_mismatch_duplicate';
              }
            }
          }

          // Also check intra-file duplicate orderId
          if (
            duplicateStatus === 'new' &&
            externalId &&
            staged.some((s) => s.externalId && s.externalId === externalId)
          ) {
            duplicateStatus = 'exact_duplicate';
          }

          const defaultAction: StagedImportRow['action'] =
            duplicateStatus === 'exact_duplicate'
              ? 'skip'
              : duplicateStatus === 'date_mismatch_duplicate'
              ? 'update_date'
              : 'import';

          staged.push({
            rowId: uid('imp'),
            ticker: existingAsset ? existingAsset.ticker : cleanTicker,
            assetName: existingAsset ? existingAsset.name : parsedProduct.name,
            category: existingAsset ? existingAsset.category : parsedProduct.category,
            assetAlreadyExists: Boolean(existingAsset),
            existingAssetId: existingAsset?.id,
            newAssetPayload,
            brokerName: normBrokerName,
            type: txType,
            date: txDate,
            quantity: qty,
            unitPrice,
            costs: cst,
            currency: existingAsset?.currency || 'BRL',
            externalId,
            duplicateStatus,
            matchedExistingTx,
            action: defaultAction,
          });
        }

        if (staged.length > 0) {
          setStagedImportRows(staged);
          setImportPreviewMeta({
            fileName: file.name,
            skippedFutures,
            adjustedFutures,
            skippedNonTrades,
            skippedCancelled,
          });
        } else if (skippedNonTrades > 0) {
          notify(
            `Este arquivo contém apenas ${skippedNonTrades} evento(s) de proventos. Importe-o na aba Dividendos!`,
            'info'
          );
        } else if (skippedCancelled > 0) {
          notify(
            `Todas as ${skippedCancelled} ordens deste arquivo estavam canceladas, rejeitadas ou ainda abertas.`,
            'info'
          );
        } else {
          notify(
            'Nenhuma linha válida encontrada (suporta planilhas B3, Relatório de Ordens, Tesouro Direto e Binance).',
            'error'
          );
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

  const handleConfirmStagedImport = async () => {
    const actionable = stagedImportRows.filter((r) => r.action !== 'skip');
    if (actionable.length === 0) {
      setImportPreviewMeta(null);
      setStagedImportRows([]);
      return;
    }

    setSavingPreview(true);
    try {
      const brokersByName = new Map<string, Broker>(brokers.map((b) => [b.name.toLowerCase(), b]));
      const stagedNewAssetsByTicker = new Map<string, Asset>();
      const newAssetsToPersist: Asset[] = [];
      const txsToAdd: Array<Omit<Transaction, 'id'>> = [];
      let updatedDatesCount = 0;
      let createdBrokersCount = 0;
      const importedTickers = new Set<string>();

      for (const row of actionable) {
        if (row.action === 'update_date' && row.matchedExistingTx) {
          await upsertTransaction({
            ...row.matchedExistingTx,
            id: row.matchedExistingTx.id,
            date: row.date,
            ...(row.externalId ? { externalId: row.externalId } : {}),
          });
          updatedDatesCount += 1;
          continue;
        }

        // Resolve broker
        let resolvedBrokerId = brokers[0]?.id || '';
        if (row.brokerName) {
          let foundBroker = brokersByName.get(row.brokerName.toLowerCase());
          if (!foundBroker) {
            foundBroker = await upsertBroker({ name: row.brokerName });
            brokersByName.set(row.brokerName.toLowerCase(), foundBroker);
            createdBrokersCount += 1;
          }
          resolvedBrokerId = foundBroker.id;
        }

        // Resolve existing asset or deduplicate newly staged asset
        let assetIdToUse = row.existingAssetId;
        if (!assetIdToUse) {
          let created = stagedNewAssetsByTicker.get(row.ticker.toUpperCase());
          if (!created && row.newAssetPayload) {
            created = row.newAssetPayload;
            stagedNewAssetsByTicker.set(row.ticker.toUpperCase(), created);
            newAssetsToPersist.push(created);
          }
          assetIdToUse = created?.id;
        }
        if (!assetIdToUse) continue;

        importedTickers.add(row.ticker);
        txsToAdd.push({
          asset_id: assetIdToUse,
          broker_id: resolvedBrokerId,
          type: row.type,
          date: row.date,
          quantity: row.quantity,
          price: row.unitPrice,
          costs: row.costs,
          ...(row.externalId ? { externalId: row.externalId } : {}),
        });
      }

      if (newAssetsToPersist.length > 0) {
        await bulkUpsertAssets(newAssetsToPersist);
      }
      if (txsToAdd.length > 0) {
        await bulkAddTransactions(txsToAdd);
      }
      if (txsToAdd.length > 0 || updatedDatesCount > 0) {
        await updateSettings({ lastTransactionsImport: new Date().toISOString() });
        if (importedTickers.size > 0) refreshQuotes(Array.from(importedTickers));
      }

      const parts: string[] = [];
      if (txsToAdd.length > 0) parts.push(`${txsToAdd.length} transação(ões) importada(s)`);
      if (updatedDatesCount > 0) parts.push(`${updatedDatesCount} data(s) corrigida(s) sem duplicar`);
      if (newAssetsToPersist.length > 0) parts.push(`${newAssetsToPersist.length} novo(s) ativo(s)`);
      if (createdBrokersCount > 0) parts.push(`${createdBrokersCount} corretora(s)`);

      const skippedCount = stagedImportRows.filter((r) => r.action === 'skip').length;
      if (skippedCount > 0) parts.push(`${skippedCount} duplicada(s) ignorada(s)`);

      notify(parts.join(' · ') || 'Importação concluída!', 'success');
      setImportPreviewMeta(null);
      setStagedImportRows([]);
    } finally {
      setSavingPreview(false);
    }
  };

  const assetsInTransactions = useMemo(() => {
    const ids = new Set(transactions.map((t) => t.asset_id));
    return Array.from(ids)
      .map((id) => {
        const a = assetMap.get(id);
        return { id, ticker: a?.ticker || id, name: a?.name || '' };
      })
      .sort((a, b) => a.ticker.localeCompare(b.ticker));
  }, [transactions, assetMap]);

  const brokersInTransactions = useMemo(() => {
    const ids = new Set(transactions.map((t) => t.broker_id).filter(Boolean));
    return Array.from(ids)
      .map((id) => ({ id, name: brokerMap.get(id)?.name || id }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [transactions, brokerMap]);

  const hasUnassignedBroker = useMemo(
    () => transactions.some((t) => !t.broker_id || !brokerMap.has(t.broker_id)),
    [transactions, brokerMap]
  );

  const filteredTxs = useMemo(() => {
    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
    const q = norm(filterSearch.trim());
    return transactions
      .filter((tx) => {
        if (filterType !== 'all' && tx.type !== filterType) return false;
        if (filterAssetId !== 'all' && tx.asset_id !== filterAssetId) return false;
        if (filterBrokerId === '__none__') {
          if (tx.broker_id && brokerMap.has(tx.broker_id)) return false;
        } else if (filterBrokerId !== 'all' && tx.broker_id !== filterBrokerId) {
          return false;
        }
        if (q) {
          const a = assetMap.get(tx.asset_id);
          const b = brokerMap.get(tx.broker_id);
          const haystack = norm(
            `${a?.ticker || tx.asset_id} ${a?.name || ''} ${a?.category || ''} ${b?.name || ''}`
          );
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, filterSearch, filterType, filterAssetId, filterBrokerId, assetMap, brokerMap]);

  const hasActiveFilters =
    filterType !== 'all' ||
    filterAssetId !== 'all' ||
    filterBrokerId !== 'all' ||
    filterSearch.trim().length > 0;

  const filteredSummary = useMemo(() => {
    let buyTotal = 0;
    let sellTotal = 0;
    for (const tx of filteredTxs) {
      const a = assetMap.get(tx.asset_id);
      const fx = a?.currency === 'USD' ? effectiveExchangeRate : 1;
      const total = (tx.quantity * tx.price + (tx.type === 'buy' ? tx.costs : -tx.costs)) * fx;
      if (tx.type === 'buy') buyTotal += total;
      else sellTotal += total;
    }
    return { buyTotal, sellTotal };
  }, [filteredTxs, assetMap, effectiveExchangeRate]);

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

          <button
            type="button"
            onClick={() => setShowScreenshotModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700"
          >
            <Camera className="h-3.5 w-3.5" />
            Importar Print / Nota (IA)
          </button>

          <button
            type="button"
            onClick={() => setShowPluggyModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700"
          >
            <Landmark className="h-3.5 w-3.5 text-teal-300" />
            Pluggy (Open Finance)
          </button>

          <button
            type="button"
            onClick={() => setShowBinanceModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-2xs hover:bg-amber-300"
          >
            <Coins className="h-3.5 w-3.5" />
            Sincronizar Binance
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            {importing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-teal-600" />
            )}
            {importing ? 'Importando...' : 'Importar Excel / CSV (B3 / Binance)'}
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
      <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'buy', 'sell'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  filterType === t
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {t === 'all' ? `Todas (${transactions.length})` : t === 'buy' ? 'Compras' : 'Vendas'}
              </button>
            ))}
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            {/* Filtro por Ativo */}
            <select
              value={filterAssetId}
              onChange={(e) => setFilterAssetId(e.target.value)}
              aria-label="Filtrar por ativo"
              className="max-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-teal-500 focus:outline-none"
            >
              <option value="all">Todos os ativos ({assetsInTransactions.length})</option>
              {assetsInTransactions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ticker}
                  {a.name && a.name.toUpperCase() !== a.ticker.toUpperCase() ? ` — ${a.name.slice(0, 22)}` : ''}
                </option>
              ))}
            </select>

            {/* Filtro por Corretora */}
            <select
              value={filterBrokerId}
              onChange={(e) => setFilterBrokerId(e.target.value)}
              aria-label="Filtrar por corretora"
              className="max-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-teal-500 focus:outline-none"
            >
              <option value="all">Todas as corretoras ({brokersInTransactions.length})</option>
              {brokersInTransactions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              {hasUnassignedBroker && <option value="__none__">Sem corretora</option>}
            </select>

            {/* Busca livre por ativo, nome ou corretora */}
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
                placeholder="Buscar ativo, nome ou corretora..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs focus:border-teal-500 focus:outline-none"
              />
              {filterSearch && (
                <button
                  type="button"
                  onClick={() => setFilterSearch('')}
                  aria-label="Limpar busca"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setFilterType('all');
                  setFilterAssetId('all');
                  setFilterBrokerId('all');
                  setFilterSearch('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        {/* Summary strip when filters are active */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
            <span>
              Exibindo <strong className="text-slate-800">{filteredTxs.length}</strong> de{' '}
              <strong className="text-slate-800">{transactions.length}</strong> transação(ões)
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono-num">
              {filteredSummary.buyTotal > 0 && (
                <span>
                  Compras:{' '}
                  <strong className="text-emerald-700">{maskCurrency(filteredSummary.buyTotal)}</strong>
                </span>
              )}
              {filteredSummary.sellTotal > 0 && (
                <span>
                  Vendas:{' '}
                  <strong className="text-rose-700">{maskCurrency(filteredSummary.sellTotal)}</strong>
                </span>
              )}
            </div>
          </div>
        )}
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
              {filteredTxs.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-xs text-slate-400">
                    Nenhuma transação encontrada para os filtros selecionados.
                  </td>
                </tr>
              )}
              {filteredTxs.map((tx) => {
                const a = assetMap.get(tx.asset_id);
                const b = brokerMap.get(tx.broker_id);
                const pos = positionMap.get(tx.asset_id);
                const total = tx.quantity * tx.price + (tx.type === 'buy' ? tx.costs : -tx.costs);
                const liveQuote = a ? quotes[a.ticker.toUpperCase()] : undefined;
                const livePrice =
                  pos && pos.currentPriceOriginal > 0
                    ? pos.currentPriceOriginal
                    : liveQuote && liveQuote.price > 0
                    ? liveQuote.price
                    : a?.currentPrice ?? 0;
                const pricingSource = pos?.pricingSource || (liveQuote && liveQuote.price > 0 ? 'live-quote' : 'manual');
                const isAuto = pricingSource !== 'manual';
                const sourceTooltip =
                  pricingSource === 'tesouro-oficial'
                    ? `PU Oficial Tesouro Transparente${pos?.tesouroBaseDate ? ` (${formatDateBR(pos.tesouroBaseDate)})` : ''}`
                    : pricingSource === 'cdb-bcb-auto'
                    ? `Cálculo automático via BCB (${a?.indexer || 'CDI'} ${a?.indexerRate || 100}%)`
                    : pricingSource === 'live-quote'
                    ? `Cotação ao vivo (${liveQuote?.source || 'mercado'})`
                    : 'Preço manual';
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
                            title={sourceTooltip}
                            className={`h-2 w-2 rounded-full ${isAuto ? 'bg-emerald-500' : 'bg-amber-400'}`}
                          />
                          <input
                            key={`${a.id}-${livePrice.toFixed(2)}`}
                            type="number"
                            step="0.01"
                            defaultValue={Number(livePrice.toFixed(2))}
                            onBlur={(e) => {
                              const val = Number(e.target.value);
                              if (val > 0 && Math.abs(val - livePrice) > 0.009) handleInlinePriceUpdate(a.id, val);
                            }}
                            className="w-28 rounded border border-slate-200 px-2 py-1 text-right font-mono-num text-xs focus:border-teal-500 focus:outline-none"
                          />
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(tx)}
                          title="Editar transação"
                          className="rounded p-1 text-slate-400 hover:bg-teal-50 hover:text-teal-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteTransaction(tx.id);
                            notify('Transação excluída.', 'info');
                          }}
                          title="Excluir transação"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Transaction Modal */}
      {editingTx && (
        <div
          onClick={() => setEditingTx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <Pencil className="h-4 w-4 text-teal-400" />
                <h3 className="text-sm font-bold">Editar Transação</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditTx} className="space-y-4 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Ativo</label>
                  <select
                    value={editForm.asset_id}
                    onChange={(e) => setEditForm((f) => ({ ...f, asset_id: e.target.value }))}
                    required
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
                    value={editForm.broker_id}
                    onChange={(e) => setEditForm((f) => ({ ...f, broker_id: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Sem corretora</option>
                    {brokers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Operação</label>
                  <select
                    value={editForm.type}
                    onChange={(e) => setEditForm((f) => ({ ...f, type: e.target.value as 'buy' | 'sell' }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="buy">Compra</option>
                    <option value="sell">Venda</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Data da Operação</label>
                  <input
                    type="date"
                    required
                    value={editForm.date}
                    onChange={(e) => setEditForm((f) => ({ ...f, date: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono-num text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Quantidade</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editForm.quantity}
                    onChange={(e) => setEditForm((f) => ({ ...f, quantity: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono-num text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Preço Unitário</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editForm.price}
                    onChange={(e) => setEditForm((f) => ({ ...f, price: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono-num text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-600">Custos / Taxas</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editForm.costs}
                    onChange={(e) => setEditForm((f) => ({ ...f, costs: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono-num text-xs"
                  />
                </div>

                <div className="flex flex-col justify-end rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <span className="text-[10px] font-semibold uppercase text-slate-500">Total Calculado</span>
                  <span className="font-mono-num text-sm font-bold text-slate-900">
                    {maskCurrency(
                      (Number(editForm.quantity) || 0) * (Number(editForm.price) || 0) +
                        (editForm.type === 'buy'
                          ? Number(editForm.costs) || 0
                          : -(Number(editForm.costs) || 0)),
                      assetMap.get(editForm.asset_id)?.currency || 'BRL'
                    )}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700"
                >
                  <Check className="h-3.5 w-3.5" /> Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PluggySyncModal open={showPluggyModal} onClose={() => setShowPluggyModal(false)} />
      <BinanceSyncModal open={showBinanceModal} onClose={() => setShowBinanceModal(false)} />
      <TradeScreenshotImportModal open={showScreenshotModal} onClose={() => setShowScreenshotModal(false)} />
      <SpreadsheetImportPreviewModal
        open={Boolean(importPreviewMeta)}
        meta={importPreviewMeta}
        rows={stagedImportRows}
        saving={savingPreview}
        onUpdateRow={(rowId, patch) =>
          setStagedImportRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)))
        }
        onConfirm={handleConfirmStagedImport}
        onClose={() => {
          setImportPreviewMeta(null);
          setStagedImportRows([]);
        }}
      />
    </div>
  );
}
