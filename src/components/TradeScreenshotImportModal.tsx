import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Plus,
  Image as ImageIcon,
  FileText,
  ZoomIn,
  Camera,
} from 'lucide-react';
import { Asset, AssetCategory, AssetCurrency } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { todayISO, uid } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';

const CATEGORIES: AssetCategory[] = [
  'Ações',
  'FIIs',
  'Exterior',
  'Renda Fixa',
  'Reserva de Emergência',
  'Cripto',
];

const B3_ETF_TICKERS = new Set([
  'BOVA11', 'IVVB11', 'SMAL11', 'GOLD11', 'HASH11', 'QBTC11', 'QETH11', 'WRLD11',
  'SPXI11', 'DIVO11', 'NDIV11', 'NASD11', 'XFIX11', 'IMAB11', 'IRFM11', 'B5P211',
  'LFTS11', 'LFTB11', 'USDB11', 'EURP11', 'ACWI11',
]);

const B3_UNIT_TICKERS = new Set([
  'TAEE11', 'SAPR11', 'KLBN11', 'SANB11', 'BPAC11', 'ENGI11', 'ALUP11', 'SULA11', 'IGTI11', 'BRBI11',
]);

const COMMON_BROKERS = [
  'Itaú Corretora',
  'Banco Inter',
  'XP Investimentos',
  'BTG Pactual',
  'NuInvest',
  'Rico Investimentos',
  'Clear Corretora',
  'Avenue',
  'Nomad',
  'Binance',
  'BB Investimentos',
  'Ágora / Bradesco',
  'Santander Corretora',
];

interface QueuedFile {
  id: string;
  file: File;
  previewUrl: string | null;
  isPdf: boolean;
}

interface EditableExtractedTrade {
  rowId: string;
  selected: boolean;
  sourceFile: string;
  sourceFileIndex: number;
  ticker: string;
  productName: string;
  type: 'buy' | 'sell';
  date: string;
  time: string;
  quantity: number;
  unitPrice: number;
  totalValue: number;
  fees: number;
  currency: AssetCurrency;
  category: AssetCategory;
  broker: string;
  status: string;
  needsTickerReview: boolean;
  confidence: 'high' | 'medium' | 'low';
  observation: string;
  isPossibleDuplicate: boolean;
}

interface FileSummary {
  fileName: string;
  brokerDetected: string;
  tradeCount: number;
  notes: string;
  error?: string;
}

function normalizeStr(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function buildAssetMetadataFromInput(
  rawTickerInput: string,
  chosenCategory: AssetCategory,
  chosenCurrency: AssetCurrency,
  unitPrice: number,
  txDate: string,
  productNameHint: string,
  tesouroTitles: Array<{
    code: string;
    name: string;
    indexer: any;
    annualRate: number;
    unitPrice: number;
    maturityDate: string;
  }>
): {
  cleanTicker: string;
  assetPayload: Asset;
} {
  const trimmed = rawTickerInput.trim();
  const upper = trimmed.toUpperCase();

  // 1. Tesouro Direto (either by name "Tesouro Selic 2029" or ticker "TESOURO-SELIC-2029")
  if (upper.startsWith('TESOURO')) {
    const yearMatch = trimmed.match(/(20\d{2})/);
    const year = yearMatch ? yearMatch[1] : '';
    const isSelic = upper.includes('SELIC');
    const isIpca = upper.includes('IPCA') || upper.includes('RENDA') || upper.includes('EDUCA');
    const indexer = isSelic ? 'SELIC' : isIpca ? 'IPCA' : 'PRE';
    const shortType = isSelic ? 'SELIC' : isIpca ? (upper.includes('RENDA') ? 'RENDA' : 'IPCA') : 'PRE';
    const cleanTicker = year
      ? `TESOURO-${shortType}-${year}`
      : upper.replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');

    const liveMatch = tesouroTitles.find(
      (t) =>
        normalizeStr(t.name) === normalizeStr(trimmed) ||
        t.code === cleanTicker ||
        (year && normalizeStr(t.name).includes(shortType.toLowerCase()) && t.name.includes(year))
    );

    const maturityDate =
      liveMatch?.maturityDate ||
      (year ? (isSelic ? `${year}-03-01` : isIpca ? `${year}-05-15` : `${year}-01-01`) : undefined);

    const displayName = liveMatch?.name || (trimmed.includes('-') ? trimmed.replace(/-/g, ' ') : trimmed);
    const cat: AssetCategory =
      chosenCategory === 'Reserva de Emergência' || chosenCategory === 'Renda Fixa'
        ? chosenCategory
        : isSelic
        ? 'Reserva de Emergência'
        : 'Renda Fixa';

    return {
      cleanTicker,
      assetPayload: {
        id: uid('ast'),
        ticker: cleanTicker,
        name: displayName,
        type: 'Tesouro Direto',
        category: cat,
        sector: cat === 'Reserva de Emergência' ? 'Liquidez / Reserva' : 'Títulos Públicos (Tesouro)',
        isEmergencyReserve: cat === 'Reserva de Emergência',
        currency: 'BRL',
        currentPrice: liveMatch?.unitPrice || unitPrice,
        indexer: (liveMatch?.indexer || indexer) as 'SELIC' | 'IPCA' | 'PRE' | 'CDI',
        indexerRate: liveMatch?.annualRate ?? (isSelic ? 0.15 : isIpca ? 6.8 : 13.9),
        issueDate: txDate,
        maturityDate,
        taxExempt: false,
        institution: 'Tesouro Nacional',
        tesouroTitle: displayName,
      },
    };
  }

  // 2. Renda Fixa Privada (CDB, LCI, LCA, CRI, CRA, Debênture)
  if (/^(CDB|LCI|LCA|CRI|CRA|DEB|RDB)/i.test(trimmed)) {
    const isExempt = /^(LCI|LCA|CRI|CRA)/i.test(trimmed);
    const cleanTicker = upper.replace(/[^A-Z0-9]+/g, '-').slice(0, 24).replace(/^-|-$/g, '');
    return {
      cleanTicker,
      assetPayload: {
        id: uid('ast'),
        ticker: cleanTicker,
        name: productNameHint || trimmed,
        type: trimmed.split(/[\s-]+/)[0].toUpperCase(),
        category: chosenCategory === 'Reserva de Emergência' ? 'Reserva de Emergência' : 'Renda Fixa',
        sector: 'Crédito Privado / Bancário',
        isEmergencyReserve: chosenCategory === 'Reserva de Emergência',
        currency: 'BRL',
        currentPrice: unitPrice,
        indexer: (upper.includes('IPCA') ? 'IPCA' : upper.includes('PRE') ? 'PRE' : 'CDI') as 'CDI' | 'IPCA' | 'PRE',
        indexerRate: upper.includes('IPCA') ? 6.5 : upper.includes('PRE') ? 13.0 : 100,
        issueDate: txDate,
        taxExempt: isExempt,
        institution: 'Emissor Bancário',
      },
    };
  }

  // 3. Standard Ticker (Ações, FIIs, ETFs, Exterior, Cripto)
  let cleanTicker = upper.replace(/\.SA$/, '').replace(/\s+/g, '');
  if (/^[A-Z]{4}\d{1,2}F$/.test(cleanTicker)) {
    cleanTicker = cleanTicker.slice(0, -1);
  }

  const sector = inferAssetSector(cleanTicker, chosenCategory);
  return {
    cleanTicker,
    assetPayload: {
      id: uid('ast'),
      ticker: cleanTicker,
      name: productNameHint && productNameHint.toUpperCase() !== cleanTicker ? productNameHint : cleanTicker,
      type: chosenCategory,
      category: chosenCategory,
      sector,
      isEmergencyReserve: chosenCategory === 'Reserva de Emergência',
      currency: chosenCurrency,
      currentPrice: unitPrice,
    },
  };
}

function inferCategoryQuick(ticker: string, fallback: AssetCategory, currency: AssetCurrency): AssetCategory {
  const up = ticker.trim().toUpperCase();
  if (!up) return fallback;
  if (up.startsWith('TESOURO')) return up.includes('SELIC') ? 'Reserva de Emergência' : 'Renda Fixa';
  if (/^(CDB|LCI|LCA|CRI|CRA|DEB|RDB)/i.test(up)) return 'Renda Fixa';
  if (B3_ETF_TICKERS.has(up)) {
    return ['IVVB11', 'WRLD11', 'SPXI11', 'NASD11', 'ACWI11', 'EURP11'].includes(up) ? 'Exterior' : 'Ações';
  }
  if (B3_UNIT_TICKERS.has(up)) return 'Ações';
  if (/^[A-Z]{4}11$/.test(up)) return 'FIIs';
  if (/^[A-Z]{4}[3456]$/.test(up)) return 'Ações';
  if (currency === 'USD') return 'Exterior';
  return fallback;
}

export function TradeScreenshotImportModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    assets,
    brokers,
    transactions,
    upsertBroker,
    bulkUpsertAssets,
    bulkAddTransactions,
    updateSettings,
  } = usePortfolio();
  const { tesouroTitles, refreshQuotes } = useQuotes();
  const { notify } = useUI();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [modelUsed, setModelUsed] = useState('');
  const [fileSummaries, setFileSummaries] = useState<FileSummary[]>([]);
  const [rows, setRows] = useState<EditableExtractedTrade[]>([]);
  const [zoomedPreview, setZoomedPreview] = useState<{ url: string; name: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const assetByTicker = useMemo(() => {
    const map = new Map<string, Asset>();
    for (const a of assets) {
      const up = a.ticker.trim().toUpperCase();
      map.set(up, a);
      if (/^[A-Z]{4}\d{1,2}F$/.test(up)) map.set(up.slice(0, -1), a);
      if (a.name) map.set(normalizeStr(a.name), a);
      if (a.tesouroTitle) map.set(normalizeStr(a.tesouroTitle), a);
    }
    return map;
  }, [assets]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      queuedFiles.forEach((qf) => {
        if (qf.previewUrl) URL.revokeObjectURL(qf.previewUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Support Ctrl+V paste while modal is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f && (f.type.startsWith('image/') || f.type === 'application/pdf')) {
            pasted.push(f);
          }
        }
      }
      if (pasted.length > 0) {
        e.preventDefault();
        addFiles(pasted);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, queuedFiles.length]);

  const addFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming).filter(
      (f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(png|jpe?g|webp|gif|heic|heif|pdf)$/i.test(f.name)
    );
    if (arr.length === 0) {
      notify('Selecione arquivos de imagem (PNG, JPG, WEBP) ou PDF de nota de corretagem.', 'error');
      return;
    }

    setQueuedFiles((prev) => {
      const remainingSlots = Math.max(0, 10 - prev.length);
      const accepted = arr.slice(0, remainingSlots).map((file) => {
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        return {
          id: uid('img'),
          file,
          previewUrl: isPdf ? null : URL.createObjectURL(file),
          isPdf,
        };
      });
      if (arr.length > remainingSlots) {
        notify('Limite de 10 arquivos por lote atingido.', 'info');
      }
      return [...prev, ...accepted];
    });
    setErrorMsg('');
  };

  const removeQueuedFile = (id: string) => {
    setQueuedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const checkPossibleDuplicate = (ticker: string, date: string, type: 'buy' | 'sell', qty: number, unitPrice: number) => {
    let clean = ticker.trim().toUpperCase().replace(/\.SA$/, '');
    if (/^[A-Z]{4}\d{1,2}F$/.test(clean)) clean = clean.slice(0, -1);
    if (!clean) return false;
    const asset = assetByTicker.get(clean) || assetByTicker.get(normalizeStr(ticker));
    if (!asset) return false;
    const tDateMs = Date.parse(`${date.slice(0, 10)}T12:00:00Z`);
    return transactions.some((t) => {
      if (t.asset_id !== asset.id || t.type !== type) return false;
      if (Math.abs(t.quantity - qty) >= 0.0005) return false;
      if (Math.abs(t.price - unitPrice) > Math.max(0.05, unitPrice * 0.005)) return false;
      if (t.date === date) return true;
      const existingMs = Date.parse(`${t.date.slice(0, 10)}T12:00:00Z`);
      if (!Number.isFinite(tDateMs) || !Number.isFinite(existingMs)) return false;
      return Math.round(Math.abs(tDateMs - existingMs) / 86_400_000) <= 2;
    });
  };

  const handleAnalyze = async () => {
    if (queuedFiles.length === 0) return;
    setExtracting(true);
    setErrorMsg('');
    try {
      const fd = new FormData();
      queuedFiles.forEach((qf) => fd.append('files', qf.file, qf.file.name));
      fd.append(
        'knownAssets',
        JSON.stringify(
          assets.map((a) => ({
            ticker: a.ticker,
            name: a.name,
            category: a.category,
          }))
        )
      );

      const resp = await fetch('/api/ai/extract-trades-from-media', {
        method: 'POST',
        body: fd,
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(json.error || `Erro ao analisar imagens (HTTP ${resp.status}).`);
      }

      const summaries: FileSummary[] = Array.isArray(json.fileSummaries) ? json.fileSummaries : [];
      const extracted: any[] = Array.isArray(json.trades) ? json.trades : [];
      setFileSummaries(summaries);
      setModelUsed(json.modelUsed || '');

      const mapped: EditableExtractedTrade[] = extracted.map((t) => {
        const dup = checkPossibleDuplicate(t.ticker || '', t.date || todayISO(), t.type || 'buy', Number(t.quantity) || 0, Number(t.unitPrice) || 0);
        return {
          rowId: uid('ext'),
          selected: !dup,
          sourceFile: t.sourceFile || '',
          sourceFileIndex: typeof t.sourceFileIndex === 'number' ? t.sourceFileIndex : 0,
          ticker: String(t.ticker || ''),
          productName: String(t.productName || ''),
          type: t.type === 'sell' ? 'sell' : 'buy',
          date: t.date || todayISO(),
          time: String(t.time || ''),
          quantity: Number(t.quantity) || 0,
          unitPrice: Number(t.unitPrice) || 0,
          totalValue: Number(t.totalValue) || Number(((Number(t.quantity) || 0) * (Number(t.unitPrice) || 0)).toFixed(2)),
          fees: Number(t.fees) || 0,
          currency: t.currency === 'USD' ? 'USD' : 'BRL',
          category: CATEGORIES.includes(t.category) ? t.category : 'Ações',
          broker: String(t.broker || ''),
          status: String(t.status || 'Confirmada'),
          needsTickerReview: Boolean(t.needsTickerReview) || !String(t.ticker || '').trim(),
          confidence: t.confidence || 'high',
          observation: String(t.observation || ''),
          isPossibleDuplicate: dup,
        };
      });

      setRows(mapped);
      if (mapped.length === 0) {
        setErrorMsg(
          'Nenhuma ordem de compra/venda foi identificada nesses arquivos. Você pode adicionar manualmente ou enviar outro print mais legível.'
        );
      } else {
        notify(`${mapped.length} operação(ões) extraída(s) com IA! Revise os dados antes de importar.`, 'success');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao processar os prints com IA.');
    } finally {
      setExtracting(false);
    }
  };

  const updateRow = (rowId: string, patch: Partial<EditableExtractedTrade>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const next: EditableExtractedTrade = { ...r, ...patch };

        // Auto-infer category & currency when user fills/selects a ticker
        if (patch.ticker !== undefined) {
          const raw = patch.ticker.trim();
          next.needsTickerReview = !raw;
          const existing = assetByTicker.get(raw.toUpperCase()) || assetByTicker.get(normalizeStr(raw));
          if (existing) {
            next.category = existing.category;
            next.currency = existing.currency;
            next.productName = existing.name;
          } else if (raw) {
            next.category = inferCategoryQuick(raw, next.category, next.currency);
          }
        }

        // Keep quantity / unitPrice / totalValue mathematically synced
        if (patch.quantity !== undefined || patch.unitPrice !== undefined) {
          if (next.quantity > 0 && next.unitPrice > 0) {
            next.totalValue = Number((next.quantity * next.unitPrice).toFixed(2));
          }
        } else if (patch.totalValue !== undefined) {
          if (next.quantity > 0 && next.totalValue > 0) {
            next.unitPrice = Number((next.totalValue / next.quantity).toFixed(4));
          }
        }

        next.isPossibleDuplicate = checkPossibleDuplicate(
          next.ticker,
          next.date,
          next.type,
          next.quantity,
          next.unitPrice
        );
        return next;
      })
    );
  };

  const handleAddBlankRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: uid('ext'),
        selected: true,
        sourceFile: queuedFiles[0]?.file.name || 'Manual',
        sourceFileIndex: 0,
        ticker: '',
        productName: '',
        type: 'buy',
        date: todayISO(),
        time: '',
        quantity: 1,
        unitPrice: 0,
        totalValue: 0,
        fees: 0,
        currency: 'BRL',
        category: 'Ações',
        broker: brokers[0]?.name || '',
        status: 'Manual',
        needsTickerReview: true,
        confidence: 'medium',
        observation: 'Linha adicionada manualmente',
        isPossibleDuplicate: false,
      },
    ]);
  };

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);
  const missingTickerCount = useMemo(
    () => selectedRows.filter((r) => !r.ticker.trim()).length,
    [selectedRows]
  );
  const invalidValuesCount = useMemo(
    () => selectedRows.filter((r) => r.quantity <= 0 || r.unitPrice <= 0).length,
    [selectedRows]
  );

  const handleConfirmImport = async () => {
    if (selectedRows.length === 0) {
      notify('Selecione ao menos uma operação para importar.', 'info');
      return;
    }
    if (missingTickerCount > 0) {
      notify(`Informe o ativo/ticker nas ${missingTickerCount} operação(ões) destacada(s) em amarelo.`, 'error');
      return;
    }
    if (invalidValuesCount > 0) {
      notify('Verifique quantidade e preço unitário (devem ser maiores que zero).', 'error');
      return;
    }

    setSaving(true);
    try {
      const existingByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));
      const existingByNormName = new Map(assets.map((a) => [normalizeStr(a.name), a]));
      const brokersByName = new Map(brokers.map((b) => [b.name.toLowerCase(), b]));

      const newAssetsToPersist: Asset[] = [];
      const txsToAdd: Array<{
        asset_id: string;
        broker_id: string;
        type: 'buy' | 'sell';
        date: string;
        quantity: number;
        price: number;
        costs: number;
      }> = [];
      const importedTickers = new Set<string>();
      let createdBrokers = 0;

      for (const row of selectedRows) {
        // Resolve broker
        let resolvedBrokerId = brokers[0]?.id || '';
        const brokerName = row.broker.trim();
        if (brokerName) {
          let foundBroker = brokersByName.get(brokerName.toLowerCase());
          if (!foundBroker) {
            foundBroker = await upsertBroker({ name: brokerName });
            brokersByName.set(brokerName.toLowerCase(), foundBroker);
            createdBrokers += 1;
          }
          resolvedBrokerId = foundBroker.id;
        }

        // Resolve existing asset or stage a new one
        const rawInput = row.ticker.trim();
        let asset =
          existingByTicker.get(rawInput.toUpperCase()) ||
          existingByNormName.get(normalizeStr(rawInput));

        if (!asset) {
          const { cleanTicker, assetPayload } = buildAssetMetadataFromInput(
            rawInput,
            row.category,
            row.currency,
            row.unitPrice,
            row.date,
            row.productName,
            tesouroTitles
          );
          asset = existingByTicker.get(cleanTicker);
          if (!asset) {
            asset = assetPayload;
            existingByTicker.set(cleanTicker, asset);
            existingByNormName.set(normalizeStr(asset.name), asset);
            newAssetsToPersist.push(asset);
          }
        }

        importedTickers.add(asset.ticker);
        txsToAdd.push({
          asset_id: asset.id,
          broker_id: resolvedBrokerId,
          type: row.type,
          date: row.date || todayISO(),
          quantity: Number(row.quantity),
          price: Number(row.unitPrice),
          costs: Math.max(0, Number(row.fees) || 0),
        });
      }

      if (newAssetsToPersist.length > 0) {
        await bulkUpsertAssets(newAssetsToPersist);
      }

      await bulkAddTransactions(txsToAdd);
      await updateSettings({ lastTransactionsImport: new Date().toISOString() });
      refreshQuotes(Array.from(importedTickers));

      const extras: string[] = [];
      if (newAssetsToPersist.length > 0) extras.push(`${newAssetsToPersist.length} novo(s) ativo(s)`);
      if (createdBrokers > 0) extras.push(`${createdBrokers} corretora(s)`);
      notify(
        `${txsToAdd.length} negociação(ões) importada(s) dos prints!${extras.length ? ` (${extras.join(' · ')})` : ''}`,
        'success'
      );

      // Reset & close
      queuedFiles.forEach((qf) => {
        if (qf.previewUrl) URL.revokeObjectURL(qf.previewUrl);
      });
      setQueuedFiles([]);
      setRows([]);
      setFileSummaries([]);
      setErrorMsg('');
      onClose();
    } catch (err: any) {
      notify(err?.message || 'Erro ao salvar negociações importadas.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold sm:text-base">Importar Negociações por Print / Nota (IA)</h2>
              <p className="text-[11px] text-slate-300">
                Envie 1 ou vários prints de corretoras (Inter, Itaú/Íon, XP, BTG, Rico, Binance) ou Notas de Corretagem em PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
              dragOver
                ? 'border-teal-500 bg-teal-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-teal-400'
            }`}
          >
            <div className="flex flex-col items-center justify-center gap-2 text-center sm:flex-row sm:justify-between sm:text-left">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    Arraste seus prints aqui, clique para escolher ou cole com Ctrl+V
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Aceita PNG, JPG, WEBP e PDF (até 10 arquivos por vez · lê múltiplas ordens por print e calcula preço unitário automaticamente)
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) addFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-teal-600" />
                  Selecionar Prints / PDFs
                </button>
                <button
                  type="button"
                  onClick={handleAnalyze}
                  disabled={queuedFiles.length === 0 || extracting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-50"
                >
                  {extracting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {extracting ? 'Analisando com IA...' : `Analisar ${queuedFiles.length || ''} Arquivo(s)`}
                </button>
              </div>
            </div>

            {/* Queued File Thumbnails */}
            {queuedFiles.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2.5 border-t border-slate-200/80 pt-3.5">
                {queuedFiles.map((qf) => (
                  <div
                    key={qf.id}
                    className="group relative flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1.5 pr-7 shadow-2xs"
                  >
                    {qf.previewUrl ? (
                      <button
                        type="button"
                        onClick={() => setZoomedPreview({ url: qf.previewUrl!, name: qf.file.name })}
                        className="relative h-11 w-11 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100"
                        title="Ampliar imagem"
                      >
                        <img
                          src={qf.previewUrl}
                          alt={qf.file.name}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-slate-900/0 opacity-0 transition group-hover:bg-slate-900/35 group-hover:opacity-100">
                          <ZoomIn className="h-3.5 w-3.5 text-white" />
                        </span>
                      </button>
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-slate-200 bg-red-50 text-red-600">
                        <FileText className="h-5 w-5" />
                      </div>
                    )}
                    <div className="max-w-[140px]">
                      <div className="truncate text-[11px] font-semibold text-slate-800">{qf.file.name}</div>
                      <div className="text-[10px] text-slate-400">
                        {(qf.file.size / 1024).toFixed(0)} KB
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQueuedFile(qf.id)}
                      title="Remover arquivo"
                      className="absolute right-1 top-1 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>{errorMsg}</div>
            </div>
          )}

          {/* Per-file summary pills & errors */}
          {fileSummaries.length > 0 && (
            <div className="space-y-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                {fileSummaries
                  .filter((fs) => !fs.error)
                  .map((fs, i) => (
                    <div
                      key={`ok-${fs.fileName}-${i}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700"
                    >
                      <span className="font-semibold">{fs.fileName}:</span>
                      <span>
                        {fs.tradeCount} ordem(ns)
                        {fs.brokerDetected ? ` · ${fs.brokerDetected}` : ''}
                      </span>
                    </div>
                  ))}
                {modelUsed && (
                  <span className="ml-auto text-[10px] text-slate-400">IA: {modelUsed}</span>
                )}
              </div>
              {fileSummaries
                .filter((fs) => Boolean(fs.error))
                .map((fs, i) => (
                  <div
                    key={`err-${fs.fileName}-${i}`}
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-800"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                    <div className="min-w-0 break-words">
                      <span className="font-bold">{fs.fileName}:</span> {fs.error}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* Datalists for fast autocomplete */}
          <datalist id="screenshot-import-assets">
            {assets.map((a) => (
              <option key={a.id} value={a.ticker}>
                {a.name !== a.ticker ? `${a.name} (${a.category})` : a.category}
              </option>
            ))}
            {tesouroTitles.map((t) => (
              <option key={t.code} value={t.name}>
                Tesouro Direto · PU R$ {t.unitPrice.toFixed(2)}
              </option>
            ))}
          </datalist>
          <datalist id="screenshot-import-brokers">
            {Array.from(new Set([...brokers.map((b) => b.name), ...COMMON_BROKERS])).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>

          {/* Editable Review Table */}
          {rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Revisão das Operações Extraídas ({selectedRows.length} de {rows.length} selecionada(s))
                  </h3>
                  {missingTickerCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                      <AlertTriangle className="h-3 w-3" />
                      {missingTickerCount} precisa(m) informar o ativo
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddBlankRow}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Adicionar linha manual
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-2.5 py-2.5 text-center">Imp.</th>
                      <th className="px-2.5 py-2.5">Print</th>
                      <th className="px-2.5 py-2.5">Ativo / Ticker</th>
                      <th className="px-2.5 py-2.5">Op.</th>
                      <th className="px-2.5 py-2.5">Classe</th>
                      <th className="px-2.5 py-2.5">Data</th>
                      <th className="px-2.5 py-2.5 text-right">Qtd.</th>
                      <th className="px-2.5 py-2.5 text-right">Preço Unit.</th>
                      <th className="px-2.5 py-2.5 text-right">Total</th>
                      <th className="px-2.5 py-2.5 text-right">Taxas</th>
                      <th className="px-2.5 py-2.5">Moeda</th>
                      <th className="px-2.5 py-2.5">Corretora</th>
                      <th className="px-2.5 py-2.5 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r) => {
                      const srcFile = queuedFiles[r.sourceFileIndex];
                      const needsTicker = r.selected && !r.ticker.trim();
                      return (
                        <React.Fragment key={r.rowId}>
                          <tr
                            className={
                              !r.selected
                                ? 'bg-slate-50/70 opacity-60'
                                : needsTicker
                                ? 'bg-amber-50/60'
                                : 'bg-white hover:bg-slate-50/50'
                            }
                          >
                            <td className="px-2.5 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={r.selected}
                                onChange={(e) => updateRow(r.rowId, { selected: e.target.checked })}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              {srcFile?.previewUrl ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomedPreview({ url: srcFile.previewUrl!, name: srcFile.file.name })
                                  }
                                  title={`Ampliar ${r.sourceFile}`}
                                  className="relative h-9 w-9 overflow-hidden rounded border border-slate-200 bg-slate-100 hover:border-teal-500"
                                >
                                  <img
                                    src={srcFile.previewUrl}
                                    alt={r.sourceFile}
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">{r.sourceFile.slice(0, 12)}</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="text"
                                list="screenshot-import-assets"
                                value={r.ticker}
                                onChange={(e) => updateRow(r.rowId, { ticker: e.target.value })}
                                placeholder="Ex: ITUB4 ou Tesouro..."
                                className={`w-36 rounded border px-2 py-1 font-mono-num text-xs font-bold uppercase focus:outline-none ${
                                  needsTicker
                                    ? 'border-amber-400 bg-white ring-1 ring-amber-300 focus:border-amber-600'
                                    : 'border-slate-300 bg-white focus:border-teal-600'
                                }`}
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                value={r.type}
                                onChange={(e) => updateRow(r.rowId, { type: e.target.value as 'buy' | 'sell' })}
                                className={`rounded border border-slate-300 px-1.5 py-1 text-xs font-semibold ${
                                  r.type === 'buy' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'
                                }`}
                              >
                                <option value="buy">Compra</option>
                                <option value="sell">Venda</option>
                              </select>
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                value={r.category}
                                onChange={(e) => updateRow(r.rowId, { category: e.target.value as AssetCategory })}
                                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-700"
                              >
                                {CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="date"
                                value={r.date}
                                onChange={(e) => updateRow(r.rowId, { date: e.target.value })}
                                className="rounded border border-slate-300 bg-white px-1.5 py-1 font-mono-num text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                value={r.quantity}
                                onChange={(e) => updateRow(r.rowId, { quantity: Number(e.target.value) || 0 })}
                                className="w-20 rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono-num text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="any"
                                min={0}
                                value={r.unitPrice}
                                onChange={(e) => updateRow(r.rowId, { unitPrice: Number(e.target.value) || 0 })}
                                className="w-24 rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono-num text-xs font-semibold"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                value={r.totalValue}
                                onChange={(e) => updateRow(r.rowId, { totalValue: Number(e.target.value) || 0 })}
                                className="w-24 rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-right font-mono-num text-xs text-slate-700"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                value={r.fees}
                                onChange={(e) => updateRow(r.rowId, { fees: Number(e.target.value) || 0 })}
                                className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono-num text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                value={r.currency}
                                onChange={(e) => updateRow(r.rowId, { currency: e.target.value as AssetCurrency })}
                                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                              >
                                <option value="BRL">BRL</option>
                                <option value="USD">USD</option>
                              </select>
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="text"
                                list="screenshot-import-brokers"
                                value={r.broker}
                                onChange={(e) => updateRow(r.rowId, { broker: e.target.value })}
                                placeholder="Opcional"
                                className="w-32 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => setRows((prev) => prev.filter((item) => item.rowId !== r.rowId))}
                                title="Remover linha"
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                          {(r.observation || r.status || r.isPossibleDuplicate || r.time) && (
                            <tr className={!r.selected ? 'bg-slate-50/50 opacity-60' : 'bg-slate-50/40'}>
                              <td colSpan={13} className="px-3 py-1.5 text-[11px] text-slate-500">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono-num text-[10px] text-slate-400">
                                    {r.sourceFile}
                                    {r.time ? ` · ${r.time}` : ''}
                                  </span>
                                  {r.status && (
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        /liquida/i.test(r.status)
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {r.status}
                                    </span>
                                  )}
                                  {r.isPossibleDuplicate && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                      <AlertTriangle className="h-2.5 w-2.5" /> Possível duplicata (já existe na carteira)
                                    </span>
                                  )}
                                  {r.observation && <span>{r.observation}</span>}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-[11px] text-slate-500">
            Dica: Se o print estiver com o nome do produto recolhido (ex.: Tesouro Direto em liquidação), basta escolher ou digitar o ativo na coluna <strong>Ativo / Ticker</strong>.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={saving || selectedRows.length === 0 || missingTickerCount > 0 || invalidValuesCount > 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {saving
                ? 'Importando...'
                : `Importar ${selectedRows.length} Operação(ões)`}
            </button>
          </div>
        </div>
      </div>

      {/* Lightbox Image Zoom */}
      {zoomedPreview && (
        <div
          onClick={() => setZoomedPreview(null)}
          className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/85 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl bg-slate-900 p-2 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between px-2 text-xs text-slate-200">
              <span className="font-semibold">{zoomedPreview.name}</span>
              <button
                type="button"
                onClick={() => setZoomedPreview(null)}
                className="rounded p-1 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomedPreview.url}
              alt={zoomedPreview.name}
              className="max-h-[82vh] w-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
