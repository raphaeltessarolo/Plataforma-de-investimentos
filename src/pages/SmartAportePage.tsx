import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Scale,
  Sliders,
  Plus,
  Trash2,
  FolderPlus,
  Search,
  PauseCircle,
  PlayCircle,
  Activity,
  RefreshCw,
  ShieldAlert,
  X,
  ArrowRight,
  FileSpreadsheet,
  UploadCloud,
} from 'lucide-react';
import {
  Asset,
  AssetCategory,
  AssetCurrency,
  ConsolidatedPosition,
  ElderRadarResponse,
  ElderRadarRow,
} from '../types';
import { useAuth } from '../contexts/AuthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';
import { formatPercent } from '../utils/formatters';
import { inferAssetSector } from '../utils/sectorCatalog';
import { buildSheetsMirrorPayload } from '../utils/sheetsMirrorBuilder';
import { markSheetsMirrorSignatureSynced } from '../components/SheetsMirrorSyncer';

function normalizeTickerKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/\.SA$/, '');
}

function parseZonaRangeFallback(raw: string): { min: number | null; max: number | null } {
  const s = String(raw || '')
    .trim()
    .replace(/\u2212/g, '-');
  if (!s || /n\/a/i.test(s)) return { min: null, max: null };
  const matches = s.match(/\d[\d.,]*/g) || [];
  const nums = matches
    .map((token) => {
      let norm = token;
      if (token.includes(',') && token.includes('.')) {
        norm = token.lastIndexOf(',') > token.lastIndexOf('.') ? token.replace(/\./g, '').replace(',', '.') : token.replace(/,/g, '');
      } else if (token.includes(',')) {
        norm = (token.match(/,/g) || []).length > 1 ? token.replace(/,/g, '') : token.replace(',', '.');
      } else if (token.includes('.')) {
        const dots = (token.match(/\./g) || []).length;
        norm = dots > 1 || /^\d{1,3}\.\d{3}$/.test(token) ? token.replace(/\./g, '') : token;
      }
      const v = Number(norm);
      return Number.isFinite(v) && v > 0 ? v : null;
    })
    .filter((v): v is number => v !== null);
  if (nums.length >= 2) return { min: Math.min(...nums), max: Math.max(...nums) };
  if (nums.length === 1) return { min: nums[0], max: nums[0] };
  return { min: null, max: null };
}

interface ResolvedElderCeiling {
  ceiling: number;
  min: number | null;
  converted: boolean;
  sourceCurrency: 'BRL' | 'USD';
}

function resolveElderCeilingForAsset(
  asset: Asset,
  elderRow: ElderRadarRow | undefined,
  usdBrlRate: number
): ResolvedElderCeiling | null {
  if (!elderRow) return null;
  const fallback =
    elderRow.zonaDeValorMax && elderRow.zonaDeValorMax > 0
      ? { min: elderRow.zonaDeValorMin ?? null, max: elderRow.zonaDeValorMax }
      : parseZonaRangeFallback(elderRow.zonaDeValor);
  if (!fallback.max || fallback.max <= 0) return null;

  let ceiling = fallback.max;
  let min = fallback.min;
  let converted = false;

  if (elderRow.moeda !== asset.currency && usdBrlRate > 0) {
    if (elderRow.moeda === 'USD' && asset.currency === 'BRL') {
      ceiling = ceiling * usdBrlRate;
      min = min !== null ? min * usdBrlRate : null;
      converted = true;
    } else if (elderRow.moeda === 'BRL' && asset.currency === 'USD') {
      ceiling = ceiling / usdBrlRate;
      min = min !== null ? min / usdBrlRate : null;
      converted = true;
    }
  }

  return {
    ceiling: Number(ceiling.toFixed(2)),
    min: min !== null ? Number(min.toFixed(2)) : null,
    converted,
    sourceCurrency: elderRow.moeda,
  };
}

function isElderTela1Proibido(row?: ElderRadarRow): boolean {
  return Boolean(row && row.statusTela1.toUpperCase().includes('PROIBIDO'));
}

function getElderTela1BadgeStyle(statusTela1: string): {
  label: string;
  className: string;
  isProibido: boolean;
} {
  const up = statusTela1.toUpperCase();
  if (up.includes('PROIBIDO')) {
    return {
      label: 'Tela 1: PROIBIDO',
      className: 'bg-red-100 text-red-800 border border-red-200',
      isProibido: true,
    };
  }
  if (up.includes('ATENTO')) {
    return {
      label: 'Tela 1: Atento',
      className: 'bg-amber-100 text-amber-900 border border-amber-200',
      isProibido: false,
    };
  }
  if (up.includes('COMPRAR')) {
    return {
      label: 'Tela 1: Alta Forte',
      className: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
      isProibido: false,
    };
  }
  return {
    label: statusTela1 || 'Tela 1',
    className: 'bg-slate-100 text-slate-700 border border-slate-200',
    isProibido: false,
  };
}

function isElderZonaDeValorAportar(row?: ElderRadarRow): boolean {
  if (!row) return false;
  const up = row.vereditoElder.toUpperCase();
  return up.includes('ZONA DE VALOR') && !up.includes('PRÓXIMO') && !up.includes('PROXIMO');
}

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

const KNOWN_CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'AVAX', 'LINK', 'TRX',
  'DOT', 'TON', 'SHIB', 'SUI', 'LTC', 'BCH', 'UNI', 'AAVE', 'NEAR', 'APT',
  'POL', 'MATIC', 'ARB', 'OP', 'ATOM', 'XLM', 'HBAR', 'PEPE', 'USDT', 'USDC', 'FDUSD',
]);

function inferCategoryFromTicker(raw: string): { category: AssetCategory; currency: AssetCurrency } {
  const t = raw.trim().toUpperCase().replace(/\.SA$/, '');
  if (!t) return { category: 'Ações', currency: 'BRL' };
  if (KNOWN_CRYPTO_TICKERS.has(t)) return { category: 'Cripto', currency: 'USD' };
  if (t.startsWith('TESOURO-SELIC')) return { category: 'Reserva de Emergência', currency: 'BRL' };
  if (t.startsWith('TESOURO') || t.startsWith('CDB') || t.startsWith('LCI') || t.startsWith('LCA')) {
    return { category: 'Renda Fixa', currency: 'BRL' };
  }
  if (B3_ETF_TICKERS.has(t)) {
    return {
      category: ['IVVB11', 'WRLD11', 'SPXI11', 'NASD11', 'ACWI11'].includes(t) ? 'Exterior' : 'Ações',
      currency: 'BRL',
    };
  }
  if (B3_UNIT_TICKERS.has(t)) return { category: 'Ações', currency: 'BRL' };
  if (/^[A-Z]{4}11$/.test(t)) return { category: 'FIIs', currency: 'BRL' };
  if (/^[A-Z]{4}\d{1,2}$/.test(t)) return { category: 'Ações', currency: 'BRL' };
  if (/^[A-Z]{1,5}$/.test(t)) return { category: 'Exterior', currency: 'USD' };
  return { category: 'Ações', currency: 'BRL' };
}

export function SmartAportePage() {
  const { user } = useAuth();
  const {
    assets,
    activePositions,
    brokers,
    summary,
    settings,
    effectiveExchangeRate,
    upsertAsset,
    updateSettings,
  } = usePortfolio();
  const { quotes, tesouroTitles, fixedIncomeRates, refreshQuotes } = useQuotes();
  const { maskCurrency, notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const targets = settings.targets;
  const [aporte, setAporte] = useState<number>(targets.defaultAporte || 5000);
  const [onlyBelowCeiling, setOnlyBelowCeiling] = useState<boolean>(Boolean(targets.onlyBelowCeiling));
  const [autoSyncElderCeilings, setAutoSyncElderCeilings] = useState<boolean>(
    Boolean(targets.autoSyncElderCeilings)
  );
  const [blockElderProibido, setBlockElderProibido] = useState<boolean>(
    Boolean(targets.blockElderProibido)
  );
  const [autoMirrorSheets, setAutoMirrorSheets] = useState<boolean>(
    Boolean(targets.autoMirrorSheets)
  );
  const [configTab, setConfigTab] = useState<'plan' | 'macro' | 'meso-micro'>('plan');

  // Keep local toggles synced when Firestore settings load asynchronously
  useEffect(() => {
    setOnlyBelowCeiling(Boolean(targets.onlyBelowCeiling));
    setAutoSyncElderCeilings(Boolean(targets.autoSyncElderCeilings));
    setBlockElderProibido(Boolean(targets.blockElderProibido));
    setAutoMirrorSheets(Boolean(targets.autoMirrorSheets));
  }, [
    targets.onlyBelowCeiling,
    targets.autoSyncElderCeilings,
    targets.blockElderProibido,
    targets.autoMirrorSheets,
  ]);

  // Elder Radar (Google Sheets) state
  const [elderRows, setElderRows] = useState<ElderRadarRow[]>([]);
  const [elderUpdatedAt, setElderUpdatedAt] = useState<string>('');
  const [elderConfigured, setElderConfigured] = useState<boolean>(true);
  const [elderLoading, setElderLoading] = useState<boolean>(false);
  const [elderError, setElderError] = useState<string>('');
  const [elderSyncModalOpen, setElderSyncModalOpen] = useState<boolean>(false);
  const [elderSyncSelectedIds, setElderSyncSelectedIds] = useState<Record<string, boolean>>({});
  const [elderSyncApplying, setElderSyncApplying] = useState<boolean>(false);
  const lastAutoSyncSigRef = useRef<string>('');

  // Add new asset to Smart Aporte (Meso, Micro & Teto)
  const [newTicker, setNewTicker] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Ações');
  const [newWallet, setNewWallet] = useState('Geral');
  const [newMicro, setNewMicro] = useState('25');
  const [newCeiling, setNewCeiling] = useState('');
  const [addingAsset, setAddingAsset] = useState(false);

  // Add new Subcarteira (Meso)
  const [walletCat, setWalletCat] = useState<AssetCategory>('Ações');
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletPct, setNewWalletPct] = useState('50');

  // Filter table in Meso, Micro & Teto
  const [categoryFilter, setCategoryFilter] = useState<string>('Todas');

  const [aiLoading, setAiLoading] = useState(false);
  const [aiDiagnostic, setAiDiagnostic] = useState('');
  const [aiInsight, setAiInsight] = useState('');

  const ignoredSet = useMemo(() => new Set(targets.ignoredAssets || []), [targets.ignoredAssets]);
  const suspendedCatSet = useMemo(
    () => new Set(targets.suspendedCategories || []),
    [targets.suspendedCategories]
  );
  const suspendedWalletSet = useMemo(
    () => new Set(targets.suspendedWallets || []),
    [targets.suspendedWallets]
  );
  const activeIdSet = useMemo(() => new Set(activePositions.map((p) => p.asset.id)), [activePositions]);

  // Build unified list: active positions (qty > 0) + planned target assets (qty === 0 configured in Smart Aporte)
  const smartPositions = useMemo(() => {
    const result: Array<ConsolidatedPosition & { isPlannedOnly: boolean }> = activePositions.map((p) => ({
      ...p,
      isPlannedOnly: false,
    }));

    for (const asset of assets) {
      if (activeIdSet.has(asset.id)) continue;
      const isConfigured =
        targets.micro[asset.id] !== undefined ||
        Boolean(targets.assetWallets[asset.id]) ||
        (targets.ceilingPrices[asset.id] !== undefined && targets.ceilingPrices[asset.id] > 0);
      if (!isConfigured) continue;

      const liveQuote = quotes[asset.ticker.toUpperCase()];
      const liveTesouro = tesouroTitles.find(
        (t) =>
          t.code.toUpperCase() === asset.ticker.toUpperCase() ||
          t.name.toLowerCase() === asset.name.toLowerCase()
      );
      const currentPriceOriginal =
        !asset.manualPriceOverride && liveTesouro?.unitPrice
          ? liveTesouro.unitPrice
          : !asset.manualPriceOverride && liveQuote?.price && liveQuote.price > 0
          ? liveQuote.price
          : asset.currentPrice || 0;

      const ceilingPrice = targets.ceilingPrices[asset.id] ?? asset.ceilingPrice;
      result.push({
        asset,
        quantity: 0,
        averagePrice: 0,
        totalCostOriginal: 0,
        totalCostBRL: 0,
        currentPriceOriginal,
        currentValueOriginal: 0,
        currentValueBRL: 0,
        previousCloseValueBRL: 0,
        dailyChangeBRL: 0,
        dailyChangePercent: 0,
        unrealizedPnlBRL: 0,
        unrealizedPnlPercent: 0,
        realizedPnlBRL: 0,
        dividendsReceivedBRL: 0,
        totalReturnBRL: 0,
        totalReturnPercent: 0,
        weightPercent: 0,
        brokerDistribution: {},
        ceilingPrice,
        belowCeiling:
          ceilingPrice && ceilingPrice > 0 && currentPriceOriginal > 0
            ? currentPriceOriginal <= ceilingPrice
            : undefined,
        isPlannedOnly: true,
      });
    }

    return result;
  }, [activePositions, activeIdSet, assets, targets, quotes, tesouroTitles]);

  const elderByTicker = useMemo(() => {
    const map = new Map<string, ElderRadarRow>();
    for (const row of elderRows) {
      map.set(normalizeTickerKey(row.ticker), row);
    }
    return map;
  }, [elderRows]);

  const fetchElderRadar = useCallback(async (forceRefresh = false): Promise<ElderRadarRow[]> => {
    setElderLoading(true);
    setElderError('');
    try {
      const url = forceRefresh ? '/api/elder/radar?refresh=true' : '/api/elder/radar';
      const resp = await fetch(url);
      const json: ElderRadarResponse = await resp.json();
      if (!resp.ok || !json.configured) {
        setElderConfigured(Boolean(json?.configured));
        if (json?.error) setElderError(json.error);
        return [];
      }
      setElderConfigured(true);
      setElderRows(json.rows || []);
      setElderUpdatedAt(json.metadata?.ultimaAtualizacao || '');
      return json.rows || [];
    } catch (err: any) {
      setElderError(err?.message || 'Erro ao consultar Radar Elder.');
      return [];
    } finally {
      setElderLoading(false);
    }
  }, []);

  // Load Radar Elder automatically on page mount (uses 15-min backend cache)
  useEffect(() => {
    fetchElderRadar(false);
  }, [fetchElderRadar]);

  // Matched Smart Aporte assets vs Radar Elder Value Zone ceiling
  const elderSyncPreviewRows = useMemo(() => {
    return smartPositions
      .map((pos) => {
        const elderRow = elderByTicker.get(normalizeTickerKey(pos.asset.ticker));
        if (!elderRow) return null;
        const resolved = resolveElderCeilingForAsset(pos.asset, elderRow, effectiveExchangeRate);
        const currentCeiling = targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice ?? 0;
        const hasValidNewCeiling = Boolean(resolved && resolved.ceiling > 0);
        const isDifferent = Boolean(
          hasValidNewCeiling && resolved && Math.abs(resolved.ceiling - currentCeiling) >= 0.01
        );
        return {
          asset: pos.asset,
          elderRow,
          resolved,
          currentCeiling,
          hasValidNewCeiling,
          isDifferent,
          isProibido: isElderTela1Proibido(elderRow),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        if (a.isDifferent !== b.isDifferent) return a.isDifferent ? -1 : 1;
        return a.asset.ticker.localeCompare(b.asset.ticker);
      });
  }, [smartPositions, elderByTicker, effectiveExchangeRate, targets.ceilingPrices]);

  // Auto-sync ceilings from Radar Elder when enabled
  useEffect(() => {
    if (!autoSyncElderCeilings || elderRows.length === 0 || smartPositions.length === 0) return;

    const toUpdate = elderSyncPreviewRows.filter((r) => r.hasValidNewCeiling && r.isDifferent && r.resolved);
    if (toUpdate.length === 0) return;

    const sig = toUpdate.map((r) => `${r.asset.id}:${r.resolved!.ceiling}`).join('|');
    if (lastAutoSyncSigRef.current === sig) return;
    lastAutoSyncSigRef.current = sig;

    const nextCeilings = { ...targets.ceilingPrices };
    for (const item of toUpdate) {
      nextCeilings[item.asset.id] = item.resolved!.ceiling;
    }

    updateSettings({
      targets: { ...targets, ceilingPrices: nextCeilings },
    }).then(() => {
      notify(
        `${toUpdate.length} preço(s) teto atualizado(s) automaticamente pela Zona de Valor do Radar Elder.`,
        'success'
      );
    });
  }, [autoSyncElderCeilings, elderRows.length, smartPositions.length, elderSyncPreviewRows, targets, updateSettings, notify]);

  const handleOpenElderSyncModal = async () => {
    const freshRows = await fetchElderRadar(true);
    const freshMap = new Map<string, ElderRadarRow>();
    for (const r of freshRows) {
      freshMap.set(normalizeTickerKey(r.ticker), r);
    }

    const initialSelection: Record<string, boolean> = {};
    for (const pos of smartPositions) {
      const row = freshMap.get(normalizeTickerKey(pos.asset.ticker));
      const resolved = resolveElderCeilingForAsset(pos.asset, row, effectiveExchangeRate);
      const currentCeiling = targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice ?? 0;
      if (resolved && resolved.ceiling > 0 && Math.abs(resolved.ceiling - currentCeiling) >= 0.01) {
        initialSelection[pos.asset.id] = true;
      }
    }
    setElderSyncSelectedIds(initialSelection);
    setElderSyncModalOpen(true);
  };

  const handleApplySelectedElderCeilings = async () => {
    const selectedRows = elderSyncPreviewRows.filter(
      (r) => elderSyncSelectedIds[r.asset.id] && r.hasValidNewCeiling && r.resolved
    );
    if (selectedRows.length === 0) {
      setElderSyncModalOpen(false);
      return;
    }
    setElderSyncApplying(true);
    try {
      const nextCeilings = { ...targets.ceilingPrices };
      for (const item of selectedRows) {
        nextCeilings[item.asset.id] = item.resolved!.ceiling;
      }
      await updateSettings({
        targets: { ...targets, ceilingPrices: nextCeilings },
      });
      notify(
        `${selectedRows.length} preço(s) teto atualizado(s) a partir da Zona de Valor do Radar Elder.`,
        'success'
      );
      setElderSyncModalOpen(false);
    } finally {
      setElderSyncApplying(false);
    }
  };

  // Export Consolidated Portfolio + Smart Aporte 3-Level Distribution to Google Sheets (2 dedicated tabs)
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportPreviewTab, setExportPreviewTab] = useState<'assets' | 'distribution'>('assets');
  const [exportingSheets, setExportingSheets] = useState(false);
  const [exportError, setExportError] = useState('');

  const mirrorPayload = useMemo(
    () =>
      buildSheetsMirrorPayload({
        assets,
        activePositions,
        brokers,
        summary,
        settings,
        quotes,
        tesouroTitles,
        fixedIncomeRates,
        effectiveExchangeRate,
      }),
    [
      assets,
      activePositions,
      brokers,
      summary,
      settings,
      quotes,
      tesouroTitles,
      fixedIncomeRates,
      effectiveExchangeRate,
    ]
  );

  const handleExportPortfolioToSheets = async () => {
    if (mirrorPayload.rows.length === 0) {
      notify('Nenhum ativo disponível para espelhar.', 'info');
      return;
    }
    setExportingSheets(true);
    setExportError('');
    try {
      const resp = await fetch('/api/elder/export-portfolio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetName: mirrorPayload.sheetName,
          distributionSheetName: mirrorPayload.distributionSheetName,
          exportedAt: new Date().toISOString(),
          summary: mirrorPayload.summary,
          rows: mirrorPayload.rows,
          distribution: mirrorPayload.distribution,
        }),
      });
      const json = await resp.json();
      if (!resp.ok || !json?.ok) {
        const msg = json?.error || 'Não foi possível espelhar no Google Sheets.';
        setExportError(msg);
        notify(msg, 'error');
        return;
      }
      markSheetsMirrorSignatureSynced(user?.uid, mirrorPayload.structuralSignature);
      notify(
        json.message ||
          `Espelho gravado (${json.rowsExported || mirrorPayload.rows.length} ativos em "${mirrorPayload.sheetName}" + "${mirrorPayload.distributionSheetName}")!`,
        'success'
      );
      setExportModalOpen(false);
    } catch (err: any) {
      const msg = err?.message || 'Erro de rede ao espelhar carteira para o Google Sheets.';
      setExportError(msg);
      notify(msg, 'error');
    } finally {
      setExportingSheets(false);
    }
  };

  // Assets in user's base (e.g. Watchlist / sold history) not yet in Smart Aporte
  const availableExistingAssets = useMemo(() => {
    const includedIds = new Set(smartPositions.map((p) => p.asset.id));
    return assets
      .filter((a) => !includedIds.has(a.id))
      .sort((a, b) => a.ticker.localeCompare(b.ticker));
  }, [assets, smartPositions]);

  // 3-Level Rebalancing Engine (Macro -> Meso -> Micro)
  const plan = useMemo(() => {
    const currentTotal = summary.totalNetWorthBRL;
    const futureTotal = currentTotal + Math.max(0, aporte);

    const macroRows = CATEGORIES.map((cat) => {
      const currentVal = summary.categoryTotals[cat] || 0;
      const currentPct = currentTotal > 0 ? (currentVal / currentTotal) * 100 : 0;
      const targetPct = Number(targets.macro[cat] || 0);
      return {
        category: cat,
        currentVal,
        currentPct,
        targetPct,
        gapPercent: currentPct - targetPct,
        isSuspended: suspendedCatSet.has(cat),
      };
    });

    const eligiblePositions = smartPositions.filter((pos) => {
      if (ignoredSet.has(pos.asset.id)) return false;
      if (suspendedCatSet.has(pos.asset.category)) return false;
      const wName = targets.assetWallets[pos.asset.id] || 'Geral';
      if (suspendedWalletSet.has(`${pos.asset.category}::${wName}`)) return false;
      return true;
    });

    // Group eligible assets by category and bucket (Meso wallet or 'Geral')
    const assetsByCat = new Map<string, typeof eligiblePositions>();
    for (const pos of eligiblePositions) {
      const arr = assetsByCat.get(pos.asset.category) || [];
      arr.push(pos);
      assetsByCat.set(pos.asset.category, arr);
    }

    const items = eligiblePositions.map((pos) => {
      const cat = pos.asset.category;
      const macroPct = Number(targets.macro[cat] || 0);
      const catPeers = assetsByCat.get(cat) || [];
      const walletName = targets.assetWallets[pos.asset.id] || 'Geral';

      // Normalize Meso weights across active buckets present in this category so total always equals macroPct
      const activeBuckets = Array.from(
        new Set(catPeers.map((p) => targets.assetWallets[p.asset.id] || 'Geral'))
      );
      const rawBucketWeight = (b: string) => {
        if (b !== 'Geral' && targets.meso[b] !== undefined && Number(targets.meso[b]) > 0) {
          return Number(targets.meso[b]);
        }
        return 100 / Math.max(1, activeBuckets.length);
      };
      const sumActiveBucketWeights = activeBuckets.reduce((s, b) => s + rawBucketWeight(b), 0);
      const normalizedWalletShare =
        sumActiveBucketWeights > 0 ? rawBucketWeight(walletName) / sumActiveBucketWeights : 1;

      const peersInSameBucket = catPeers.filter(
        (p) => (targets.assetWallets[p.asset.id] || 'Geral') === walletName
      );
      const sumMicroBucket = peersInSameBucket.reduce(
        (s, p) => s + Math.max(0, Number(targets.micro[p.asset.id] ?? 25)),
        0
      );
      const myMicro = Math.max(0, Number(targets.micro[pos.asset.id] ?? 25));
      const microWeight =
        sumMicroBucket > 0 ? myMicro / sumMicroBucket : 1 / Math.max(1, peersInSameBucket.length);

      const effectiveTargetPct = macroPct * normalizedWalletShare * microWeight;
      const targetValueBRL = futureTotal * (effectiveTargetPct / 100);
      const rawDeficitBRL = Math.max(0, targetValueBRL - pos.currentValueBRL);

      const ceiling = targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice;
      const isAboveCeiling = Boolean(
        ceiling && ceiling > 0 && pos.currentPriceOriginal > 0 && pos.currentPriceOriginal > ceiling
      );

      const elderRow = elderByTicker.get(normalizeTickerKey(pos.asset.ticker));
      const elderResolved = resolveElderCeilingForAsset(pos.asset, elderRow, effectiveExchangeRate);
      const isElderProibido = isElderTela1Proibido(elderRow);
      const isBlockedByElder = Boolean(blockElderProibido && isElderProibido);

      const eligibleForBuy = !(onlyBelowCeiling && isAboveCeiling) && !isBlockedByElder;

      return {
        pos,
        walletName,
        effectiveTargetPct,
        targetValueBRL,
        deficitBRL: eligibleForBuy ? rawDeficitBRL : 0,
        ceiling,
        isAboveCeiling,
        elderRow,
        elderResolved,
        isElderProibido,
        isBlockedByElder,
        eligibleForBuy,
      };
    });

    const totalDeficit = items.reduce((s, it) => s + it.deficitBRL, 0);

    const recommendations = items
      .map((it) => {
        const suggestedAmount =
          totalDeficit > 0 ? (it.deficitBRL / totalDeficit) * Math.max(0, aporte) : 0;
        const unitPriceBRL =
          it.pos.currentPriceOriginal * (it.pos.asset.currency === 'USD' ? effectiveExchangeRate : 1);
        const isFractional =
          it.pos.asset.category === 'Cripto' ||
          it.pos.asset.category === 'Renda Fixa' ||
          it.pos.asset.category === 'Reserva de Emergência';
        const suggestedShares =
          unitPriceBRL > 0
            ? isFractional
              ? Number((suggestedAmount / unitPriceBRL).toFixed(4))
              : Math.floor(suggestedAmount / unitPriceBRL)
            : 0;
        const estimatedSpendBRL = suggestedShares * unitPriceBRL;
        return {
          ...it,
          suggestedAmount,
          unitPriceBRL,
          suggestedShares,
          estimatedSpendBRL,
        };
      })
      .sort((a, b) => b.suggestedAmount - a.suggestedAmount);

    const effectivePctByAsset = new Map(recommendations.map((r) => [r.pos.asset.id, r.effectiveTargetPct]));
    const aboveCeilingCount = items.filter((it) => it.isAboveCeiling).length;
    const elderProibidoCount = items.filter((it) => it.isElderProibido).length;
    const elderBlockedCount = items.filter((it) => it.isBlockedByElder).length;

    return {
      macroRows,
      recommendations,
      aboveCeilingCount,
      elderProibidoCount,
      elderBlockedCount,
      effectivePctByAsset,
    };
  }, [
    smartPositions,
    summary,
    targets,
    aporte,
    onlyBelowCeiling,
    blockElderProibido,
    elderByTicker,
    ignoredSet,
    suspendedCatSet,
    suspendedWalletSet,
    effectiveExchangeRate,
  ]);

  useEffect(() => {
    const topRecs = plan.recommendations
      .filter((r) => r.suggestedAmount >= 20)
      .slice(0, 4)
      .map((r) => `${r.pos.asset.ticker}: R$ ${r.suggestedAmount.toFixed(0)}`)
      .join(', ');
    registerScreenContext({
      summary: `Smart Aporte de R$ ${aporte.toLocaleString('pt-BR')} (${onlyBelowCeiling ? 'apenas abaixo do teto' : 'todos elegíveis'}). Sugestões: ${topRecs || 'carteira equilibrada'}.`,
      data: {
        aporte,
        onlyBelowCeiling,
        aboveCeilingCount: plan.aboveCeilingCount,
        recommendations: plan.recommendations.slice(0, 6).map((r) => ({
          ticker: r.pos.asset.ticker,
          suggestedAmount: r.suggestedAmount,
          suggestedShares: r.suggestedShares,
          isPlannedOnly: r.pos.isPlannedOnly,
        })),
      },
    });
  }, [aporte, onlyBelowCeiling, plan, registerScreenContext]);

  const handleUpdateMacro = async (cat: string, val: number) => {
    await updateSettings({
      targets: { ...targets, macro: { ...targets.macro, [cat]: val } },
    });
  };

  const handleUpdateCeiling = async (assetId: string, val: number) => {
    const nextCeilings = { ...targets.ceilingPrices };
    if (val > 0) nextCeilings[assetId] = val;
    else delete nextCeilings[assetId];
    await updateSettings({
      targets: { ...targets, ceilingPrices: nextCeilings },
    });
  };

  const handleUpdateMicro = async (assetId: string, val: number) => {
    await updateSettings({
      targets: { ...targets, micro: { ...targets.micro, [assetId]: Math.max(0, val) } },
    });
  };

  const handleUpdateAssetWallet = async (assetId: string, wallet: string) => {
    const nextWallets = { ...targets.assetWallets };
    if (!wallet || wallet === 'Geral') delete nextWallets[assetId];
    else nextWallets[assetId] = wallet;
    await updateSettings({
      targets: { ...targets, assetWallets: nextWallets },
    });
  };

  const handleUpdateAssetCategory = async (asset: Asset, newCat: AssetCategory) => {
    if (asset.category === newCat) return;
    await upsertAsset({
      ...asset,
      category: newCat,
      isEmergencyReserve: newCat === 'Reserva de Emergência',
      sector: asset.sector === 'Outros' ? inferAssetSector(asset.ticker, newCat) : asset.sector,
    });
    const currentWallet = targets.assetWallets[asset.id];
    const validNewWallets = targets.wallets[newCat] || [];
    if (currentWallet && !validNewWallets.includes(currentWallet)) {
      const nextAssetWallets = { ...targets.assetWallets };
      delete nextAssetWallets[asset.id];
      await updateSettings({
        targets: { ...targets, assetWallets: nextAssetWallets },
      });
    }
    notify(`Classe de ${asset.ticker} alterada para ${newCat}.`, 'success');
  };

  const handleAddSubWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newWalletName.trim();
    if (!cleanName) return;
    const currentList = targets.wallets[walletCat] || [];
    if (currentList.includes(cleanName)) {
      notify(`A subcarteira "${cleanName}" já existe em ${walletCat}.`, 'info');
      return;
    }
    const pct = Math.max(1, Math.min(100, Number(newWalletPct) || 50));
    await updateSettings({
      targets: {
        ...targets,
        wallets: { ...targets.wallets, [walletCat]: [...currentList, cleanName] },
        meso: { ...targets.meso, [cleanName]: pct },
      },
    });
    setNewWalletName('');
    notify(`Subcarteira "${cleanName}" criada em ${walletCat} (${pct}%).`, 'success');
  };

  const handleUpdateMesoPct = async (walletName: string, pct: number) => {
    await updateSettings({
      targets: {
        ...targets,
        meso: { ...targets.meso, [walletName]: Math.max(0, Math.min(100, pct)) },
      },
    });
  };

  const handleRemoveSubWallet = async (cat: string, walletName: string) => {
    const nextCatWallets = (targets.wallets[cat] || []).filter((w) => w !== walletName);
    const nextMeso = { ...targets.meso };
    delete nextMeso[walletName];
    const nextAssetWallets = { ...targets.assetWallets };
    for (const [aid, w] of Object.entries(nextAssetWallets)) {
      if (w === walletName) delete nextAssetWallets[aid];
    }
    await updateSettings({
      targets: {
        ...targets,
        wallets: { ...targets.wallets, [cat]: nextCatWallets },
        meso: nextMeso,
        assetWallets: nextAssetWallets,
      },
    });
    notify(`Subcarteira "${walletName}" removida.`, 'info');
  };

  const handleAddAssetToSmartAporte = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTicker = newTicker.trim().toUpperCase().replace(/\.SA$/, '');
    if (!cleanTicker) return;

    setAddingAsset(true);
    try {
      let targetAsset: Asset | undefined = assets.find(
        (a) => a.ticker.toUpperCase() === cleanTicker
      );

      if (!targetAsset) {
        const inferred = inferCategoryFromTicker(cleanTicker);
        const finalCategory = newCategory || inferred.category;
        const finalCurrency: AssetCurrency =
          finalCategory === 'Exterior' || finalCategory === 'Cripto'
            ? inferred.currency === 'BRL' && B3_ETF_TICKERS.has(cleanTicker)
              ? 'BRL'
              : 'USD'
            : 'BRL';

        // Try fetching live quote right away so the new asset immediately has a real price
        let livePrice = 0;
        let liveName = cleanTicker;
        try {
          const resp = await fetch(`/api/quote/${encodeURIComponent(cleanTicker)}`);
          if (resp.ok) {
            const q = await resp.json();
            if (typeof q?.price === 'number' && q.price > 0) livePrice = q.price;
            if (q?.name) liveName = q.name;
          }
        } catch {
          // fallback to 0; refreshQuotes will still run
        }

        targetAsset = await upsertAsset({
          ticker: cleanTicker,
          name: liveName,
          type: finalCategory,
          category: finalCategory,
          sector: inferAssetSector(cleanTicker, finalCategory),
          isEmergencyReserve: finalCategory === 'Reserva de Emergência',
          currency: finalCurrency,
          currentPrice: livePrice,
          ...(Number(newCeiling) > 0 ? { ceilingPrice: Number(newCeiling) } : {}),
        });
      }

      const microVal = Math.max(1, Number(newMicro) || 25);
      const ceilingVal = Number(newCeiling) || 0;
      const nextMicro = { ...targets.micro, [targetAsset.id]: microVal };
      const nextAssetWallets = { ...targets.assetWallets };
      if (newWallet && newWallet !== 'Geral') {
        nextAssetWallets[targetAsset.id] = newWallet;
      }
      const nextCeilings = { ...targets.ceilingPrices };
      if (ceilingVal > 0) nextCeilings[targetAsset.id] = ceilingVal;
      const nextIgnored = (targets.ignoredAssets || []).filter((id) => id !== targetAsset!.id);

      await updateSettings({
        targets: {
          ...targets,
          micro: nextMicro,
          assetWallets: nextAssetWallets,
          ceilingPrices: nextCeilings,
          ignoredAssets: nextIgnored,
        },
      });

      refreshQuotes([targetAsset.ticker]);
      setNewTicker('');
      setNewCeiling('');
      notify(`${targetAsset.ticker} incluído no Smart Aporte (Peso Micro ${microVal}%).`, 'success');
    } finally {
      setAddingAsset(false);
    }
  };

  const handleQuickIncludeExisting = async (asset: Asset) => {
    const nextIgnored = (targets.ignoredAssets || []).filter((id) => id !== asset.id);
    await updateSettings({
      targets: {
        ...targets,
        micro: { ...targets.micro, [asset.id]: targets.micro[asset.id] ?? 25 },
        ignoredAssets: nextIgnored,
      },
    });
    refreshQuotes([asset.ticker]);
    notify(`${asset.ticker} adicionado ao plano Meso/Micro/Teto!`, 'success');
  };

  const handleRemovePlannedAsset = async (assetId: string, ticker: string) => {
    const nextMicro = { ...targets.micro };
    delete nextMicro[assetId];
    const nextWallets = { ...targets.assetWallets };
    delete nextWallets[assetId];
    const nextCeilings = { ...targets.ceilingPrices };
    delete nextCeilings[assetId];
    await updateSettings({
      targets: {
        ...targets,
        micro: nextMicro,
        assetWallets: nextWallets,
        ceilingPrices: nextCeilings,
      },
    });
    notify(`${ticker} removido do planejamento do Smart Aporte.`, 'info');
  };

  const toggleIgnored = async (assetId: string) => {
    const isCurrentlySuspended = ignoredSet.has(assetId);
    const next = isCurrentlySuspended
      ? (targets.ignoredAssets || []).filter((id) => id !== assetId)
      : [...(targets.ignoredAssets || []), assetId];
    await updateSettings({ targets: { ...targets, ignoredAssets: next } });
    const ticker = assets.find((a) => a.id === assetId)?.ticker || assetId;
    notify(
      isCurrentlySuspended
        ? `Aportes reativados para ${ticker}.`
        : `Aportes suspensos para ${ticker}.`,
      'info'
    );
  };

  const toggleSuspendCategory = async (cat: AssetCategory) => {
    const isCurrentlySuspended = suspendedCatSet.has(cat);
    const next = isCurrentlySuspended
      ? (targets.suspendedCategories || []).filter((c) => c !== cat)
      : [...(targets.suspendedCategories || []), cat];
    await updateSettings({ targets: { ...targets, suspendedCategories: next } });
    notify(
      isCurrentlySuspended
        ? `Aportes reativados na classe ${cat}.`
        : `Aportes suspensos em toda a classe ${cat}.`,
      'info'
    );
  };

  const toggleSuspendWallet = async (cat: AssetCategory, walletName: string) => {
    const key = `${cat}::${walletName}`;
    const isCurrentlySuspended = suspendedWalletSet.has(key);
    const next = isCurrentlySuspended
      ? (targets.suspendedWallets || []).filter((k) => k !== key)
      : [...(targets.suspendedWallets || []), key];
    await updateSettings({ targets: { ...targets, suspendedWallets: next } });
    notify(
      isCurrentlySuspended
        ? `Aportes reativados na subcarteira ${cat} › ${walletName}.`
        : `Aportes suspensos na subcarteira ${cat} › ${walletName}.`,
      'info'
    );
  };

  const runPreAporteAI = async () => {
    setAiLoading(true);
    try {
      const payload = {
        aporteAmount: aporte,
        onlyBelowCeiling,
        aboveCeilingCount: plan.aboveCeilingCount,
        macroGaps: plan.macroRows,
        recommendations: plan.recommendations
          .filter((r) => r.suggestedAmount > 10)
          .slice(0, 8)
          .map((r) => ({
            ticker: r.pos.asset.ticker,
            category: r.pos.asset.category,
            suggestedAmount: Number(r.suggestedAmount.toFixed(2)),
            suggestedShares: r.suggestedShares,
            isAboveCeiling: r.isAboveCeiling,
          })),
      };

      const [diagResp, insResp] = await Promise.all([
        fetch('/api/ai/portfolio-diagnostic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        fetch('/api/ai/smart-aporte-insight', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      ]);

      if (diagResp.ok) {
        const d = await diagResp.json();
        setAiDiagnostic(d.diagnostic || '');
      }
      if (insResp.ok) {
        const i = await insResp.json();
        setAiInsight(i.insight || '');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const totalMacroSum = CATEGORIES.reduce((s, c) => s + Number(targets.macro[c] || 0), 0);

  const distribute100 = (count: number): number[] => {
    if (count <= 0) return [];
    const base = Math.floor((10000 / count)) / 100;
    const arr = Array(count).fill(base);
    let remainderCents = Math.round((100 - base * count) * 100);
    for (let i = 0; i < count && remainderCents > 0; i++) {
      arr[i] = Number((arr[i] + 0.01).toFixed(2));
      remainderCents -= 1;
    }
    return arr;
  };

  const handleEqualizeMicroGroup = async (assetIds: string[], groupLabel: string) => {
    if (assetIds.length === 0) return;
    const shares = distribute100(assetIds.length);
    const nextMicro = { ...targets.micro };
    assetIds.forEach((id, idx) => {
      nextMicro[id] = shares[idx];
    });
    await updateSettings({ targets: { ...targets, micro: nextMicro } });
    notify(`Pesos Micro de "${groupLabel}" equalizados para somar 100%.`, 'success');
  };

  const handleEqualizeMesoCategory = async (cat: AssetCategory) => {
    const wallets = targets.wallets[cat] || [];
    if (wallets.length === 0) return;
    const shares = distribute100(wallets.length);
    const nextMeso = { ...targets.meso };
    wallets.forEach((w, idx) => {
      nextMeso[w] = shares[idx];
    });
    await updateSettings({ targets: { ...targets, meso: nextMeso } });
    notify(`Subcarteiras (Meso) de ${cat} equalizadas para somar 100%.`, 'success');
  };

  // Hierarchical grouping: Classe (Macro) -> Subcarteira (Meso) -> Ativos (Micro) + 100% sum validation
  const { groupedCategories, weightAlerts } = useMemo(() => {
    const alerts: Array<{
      level: 'Macro' | 'Meso' | 'Micro';
      label: string;
      sum: number;
      diff: number;
    }> = [];

    if (Math.abs(totalMacroSum - 100) >= 0.05) {
      alerts.push({
        level: 'Macro',
        label: 'Metas Macro (Classes de Ativo)',
        sum: Number(totalMacroSum.toFixed(2)),
        diff: Number((totalMacroSum - 100).toFixed(2)),
      });
    }

    const groups = CATEGORIES.map((cat) => {
      const catItems = smartPositions.filter((p) => p.asset.category === cat);
      const isCatSuspended = suspendedCatSet.has(cat);
      const configuredWallets = targets.wallets[cat] || [];
      const mesoSum =
        configuredWallets.length > 0
          ? Number(
              configuredWallets.reduce((s, w) => s + Math.max(0, Number(targets.meso[w] ?? 0)), 0).toFixed(2)
            )
          : 100;
      const mesoDiff = Number((mesoSum - 100).toFixed(2));
      const isMesoValid = configuredWallets.length === 0 || Math.abs(mesoDiff) < 0.05;

      if (!isCatSuspended && configuredWallets.length > 0 && !isMesoValid) {
        alerts.push({
          level: 'Meso',
          label: `${cat} (Subcarteiras Meso)`,
          sum: mesoSum,
          diff: mesoDiff,
        });
      }

      // Collect all sub-buckets actually used by assets in this category (configured wallets sorted first, then 'Geral')
      const usedWallets = new Set(catItems.map((p) => targets.assetWallets[p.asset.id] || 'Geral'));
      const orderedWalletNames = [
        ...configuredWallets.filter((w) => usedWallets.has(w)),
        ...Array.from(usedWallets)
          .filter((w) => w !== 'Geral' && !configuredWallets.includes(w))
          .sort((a, b) => a.localeCompare(b)),
        ...(usedWallets.has('Geral') ? ['Geral'] : []),
      ];

      const subGroups = orderedWalletNames.map((wName) => {
        const items = catItems
          .filter((p) => (targets.assetWallets[p.asset.id] || 'Geral') === wName)
          .sort((a, b) => a.asset.ticker.localeCompare(b.asset.ticker));
        const isWalletDirectlySuspended = suspendedWalletSet.has(`${cat}::${wName}`);
        const isSectionSuspended = isCatSuspended || isWalletDirectlySuspended;
        const activeItems = items.filter((p) => !ignoredSet.has(p.asset.id));
        const microSum = Number(
          items.reduce((s, p) => s + Math.max(0, Number(targets.micro[p.asset.id] ?? 25)), 0).toFixed(2)
        );
        const microDiff = Number((microSum - 100).toFixed(2));
        const isMicroValid = items.length === 0 || Math.abs(microDiff) < 0.05;
        const mesoTargetPct =
          wName !== 'Geral' && targets.meso[wName] !== undefined
            ? Number(targets.meso[wName])
            : configuredWallets.length === 0
            ? 100
            : undefined;

        if (!isSectionSuspended && activeItems.length > 0 && !isMicroValid) {
          alerts.push({
            level: 'Micro',
            label: `${cat} › ${wName}`,
            sum: microSum,
            diff: microDiff,
          });
        }

        return {
          walletName: wName,
          mesoTargetPct,
          items,
          allIds: items.map((p) => p.asset.id),
          activeIds: activeItems.map((p) => p.asset.id),
          microSum,
          microDiff,
          isMicroValid,
          isWalletDirectlySuspended,
          isSectionSuspended,
        };
      });

      return {
        category: cat,
        macroPct: Number(targets.macro[cat] || 0),
        configuredWallets,
        mesoSum,
        mesoDiff,
        isMesoValid,
        isCatSuspended,
        totalAssets: catItems.length,
        subGroups,
      };
    });

    return { groupedCategories: groups, weightAlerts: alerts };
  }, [smartPositions, targets, ignoredSet, suspendedCatSet, suspendedWalletSet, totalMacroSum]);

  const visibleGroupedCategories = useMemo(
    () =>
      groupedCategories.filter(
        (g) => g.totalAssets > 0 && (categoryFilter === 'Todas' || g.category === categoryFilter)
      ),
    [groupedCategories, categoryFilter]
  );

  const walletsForNewAssetCat = targets.wallets[newCategory] || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Smart Aporte — Rebalanceamento em 3 Níveis</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Reequilíbrio inteligente Macro (Classe) · Meso (Subcarteira) · Micro (Ativo) com disciplina de Preço Teto e parecer IA pré-aporte
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {[
            { id: 'plan', label: 'Plano de Aporte' },
            { id: 'macro', label: 'Metas Macro' },
            { id: 'meso-micro', label: `Meso, Micro & Teto (${smartPositions.length})`, alerts: weightAlerts.length },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setConfigTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                configTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
              {t.alerts ? (
                <span className="inline-flex items-center justify-center rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                  {t.alerts}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Contribution Controls */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Valor do Novo Aporte (BRL)
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="number"
                  step="100"
                  min="0"
                  value={aporte}
                  onChange={(e) => {
                    const val = Number(e.target.value) || 0;
                    setAporte(val);
                    updateSettings({ targets: { ...targets, defaultAporte: val } });
                  }}
                  className="w-44 rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                />
                <div className="flex gap-1">
                  {[1500, 3000, 5000, 10000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAporte(preset)}
                      className="rounded-md bg-slate-100 px-2 py-1 font-mono-num text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      R$ {(preset / 1000).toFixed(preset % 1000 === 0 ? 0 : 1)}k
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={onlyBelowCeiling}
                onChange={(e) => {
                  setOnlyBelowCeiling(e.target.checked);
                  updateSettings({ targets: { ...targets, onlyBelowCeiling: e.target.checked } });
                }}
                className="h-4 w-4 rounded border-slate-300 text-teal-600"
              />
              Apenas abaixo do Preço Teto
            </label>
          </div>

          <button
            type="button"
            onClick={runPreAporteAI}
            disabled={aiLoading}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-teal-300" />}
            Parecer de IA Pré-Aporte
          </button>
        </div>

        {/* Radar Elder Integration Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-800">
              <Activity className="h-3.5 w-3.5 text-teal-600" />
              Integração Radar Elder
            </span>
            {elderUpdatedAt && (
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono-num text-[10px] text-slate-600">
                Planilha: {elderUpdatedAt}
              </span>
            )}
            {elderSyncPreviewRows.length > 0 && (
              <span className="rounded bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                {elderSyncPreviewRows.length} ativo(s) vinculados
              </span>
            )}
            {plan.elderProibidoCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                <ShieldAlert className="h-3 w-3" />
                {plan.elderProibidoCount} em Tela 1 PROIBIDO
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                blockElderProibido
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
              title="Pula automaticamente ativos cuja Tela 1 (Mensal) no Radar Elder esteja em BAIXA (PROIBIDO COMPRAR)"
            >
              <input
                type="checkbox"
                checked={blockElderProibido}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setBlockElderProibido(checked);
                  updateSettings({ targets: { ...targets, blockElderProibido: checked } });
                  notify(
                    checked
                      ? 'Aportes em ativos com Tela 1 PROIBIDO (Elder) serão bloqueados automaticamente.'
                      : 'Bloqueio automático da Tela 1 PROIBIDO (Elder) desativado.',
                    'info'
                  );
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-red-600"
              />
              Bloquear Tela 1 PROIBIDO
            </label>

            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                autoSyncElderCeilings
                  ? 'border-teal-200 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
              title="Atualiza automaticamente os Preços Tetos pela Zona de Valor do Radar Elder ao abrir o Smart Aporte"
            >
              <input
                type="checkbox"
                checked={autoSyncElderCeilings}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setAutoSyncElderCeilings(checked);
                  if (!checked) lastAutoSyncSigRef.current = '';
                  updateSettings({ targets: { ...targets, autoSyncElderCeilings: checked } });
                  notify(
                    checked
                      ? 'Auto-sincronização dos tetos com a Zona de Valor Elder ativada.'
                      : 'Auto-sincronização dos tetos Elder desativada.',
                    'info'
                  );
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
              />
              Auto-sync Tetos Elder
            </label>

            <button
              type="button"
              onClick={handleOpenElderSyncModal}
              disabled={elderLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-60"
            >
              {elderLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Sincronizar Tetos (Elder)
              {elderSyncPreviewRows.filter((r) => r.isDifferent).length > 0 && (
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 font-mono-num text-[10px] font-bold">
                  {elderSyncPreviewRows.filter((r) => r.isDifferent).length}
                </span>
              )}
            </button>

            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                autoMirrorSheets
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
              title="Quando ligado, espelha automaticamente Carteira_InvestDash e Distribuicao_SmartAporte no Google Sheets ~15s após qualquer alteração em ativos, transações ou metas"
            >
              <input
                type="checkbox"
                checked={autoMirrorSheets}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setAutoMirrorSheets(checked);
                  updateSettings({ targets: { ...targets, autoMirrorSheets: checked } });
                  notify(
                    checked
                      ? 'Espelhamento automático no Google Sheets ativado (dispara 15s após alterações).'
                      : 'Espelhamento automático no Google Sheets desativado.',
                    'info'
                  );
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
              />
              Auto-espelhar Sheets
            </label>

            <button
              type="button"
              onClick={() => {
                setExportError('');
                setExportPreviewTab('assets');
                setExportModalOpen(true);
              }}
              disabled={mirrorPayload.rows.length === 0}
              title="Espelha todos os ativos (RV, Renda Fixa, Reserva, Qtd, Preço Médio) em Carteira_InvestDash e a distribuição 3 níveis em Distribuicao_SmartAporte"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs hover:border-teal-400 hover:bg-teal-50 hover:text-teal-900 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-600" />
              Espelhar no Sheets
            </button>
          </div>
        </div>
      </div>

      {/* Pre-Aporte AI Opinion */}
      {(aiDiagnostic || aiInsight) && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-5 space-y-3 animate-fade-in-up">
          {aiDiagnostic && (
            <div className="markdown-body text-xs">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiDiagnostic}</ReactMarkdown>
            </div>
          )}
          {aiInsight && (
            <div className="border-t border-teal-200/70 pt-3 markdown-body text-xs">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiInsight}</ReactMarkdown>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: Plan Recommendations */}
      {configTab === 'plan' && (
        <div className="space-y-5">
          {/* Macro Gap Overview */}
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {plan.macroRows.map((row) => (
              <div
                key={row.category}
                className={`rounded-xl border p-3.5 shadow-2xs transition-colors ${
                  row.isSuspended
                    ? 'border-amber-300 bg-amber-50/50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="truncate text-xs font-bold text-slate-800">{row.category}</div>
                  <button
                    type="button"
                    onClick={() => toggleSuspendCategory(row.category)}
                    title={
                      row.isSuspended
                        ? `Reativar aportes na classe ${row.category}`
                        : `Suspender aportes na classe ${row.category}`
                    }
                    className={`shrink-0 rounded p-0.5 transition-colors ${
                      row.isSuspended
                        ? 'text-emerald-600 hover:bg-emerald-100'
                        : 'text-slate-400 hover:bg-amber-50 hover:text-amber-700'
                    }`}
                  >
                    {row.isSuspended ? (
                      <PlayCircle className="h-3.5 w-3.5" />
                    ) : (
                      <PauseCircle className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between font-mono-num">
                  <span className="text-sm font-bold text-slate-900">{formatPercent(row.currentPct, 1)}</span>
                  <span className="text-[11px] text-slate-500">Meta {row.targetPct}%</span>
                </div>
                {row.isSuspended ? (
                  <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                    <PauseCircle className="h-2.5 w-2.5" /> Aporte Suspenso
                  </div>
                ) : (
                  <div
                    className={`mt-1 font-mono-num text-[11px] font-semibold ${
                      row.gapPercent < -1 ? 'text-teal-700' : row.gapPercent > 1 ? 'text-amber-700' : 'text-slate-500'
                    }`}
                  >
                    {row.gapPercent < 0 ? `Falta ${Math.abs(row.gapPercent).toFixed(1)} p.p.` : `+${row.gapPercent.toFixed(1)} p.p.`}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Actionable Order List */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Ordens Sugeridas de Compra</h2>
                <p className="text-xs text-slate-500">
                  Calculado proporcionalmente ao déficit de cada ativo (inclusive novos ativos planejados) frente à meta Macro × Meso × Micro
                  {plan.elderBlockedCount > 0 && (
                    <span className="ml-1.5 font-semibold text-red-700">
                      · {plan.elderBlockedCount} ativo(s) bloqueado(s) pela Tela 1 PROIBIDO (Elder)
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigTab('meso-micro')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
              >
                <Plus className="h-3.5 w-3.5" /> Incluir mais ativos / Ajustar metas
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ativo / Subcarteira</th>
                    <th className="px-3 py-3 text-right">Peso Atual → Meta</th>
                    <th className="px-3 py-3 text-right">Preço / Teto</th>
                    <th className="px-3 py-3 text-right">Aporte Sugerido</th>
                    <th className="px-3 py-3 text-right">Qtd. Comprar</th>
                    <th className="px-4 py-3 text-right">Suspender</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.recommendations.map((rec) => {
                    const tela1Badge = rec.elderRow ? getElderTela1BadgeStyle(rec.elderRow.statusTela1) : null;
                    const isZonaValor = isElderZonaDeValorAportar(rec.elderRow);
                    return (
                      <tr
                        key={rec.pos.asset.id}
                        className={
                          rec.isBlockedByElder
                            ? 'bg-red-50/40 text-slate-500'
                            : rec.suggestedAmount > 0
                            ? 'bg-white hover:bg-teal-50/30'
                            : 'bg-slate-50/50 text-slate-400'
                        }
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                              {rec.pos.asset.ticker}
                            </span>
                            <span className="font-semibold text-slate-800">{rec.pos.asset.category}</span>
                            <span className="text-[11px] text-slate-400">· {rec.walletName}</span>
                            {rec.pos.isPlannedOnly && (
                              <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                                Novo ativo
                              </span>
                            )}
                            {tela1Badge && (
                              <span
                                title={`Radar Elder — Tela 1: ${rec.elderRow?.statusTela1 || ''} | Veredito: ${rec.elderRow?.vereditoElder || ''}`}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${tela1Badge.className}`}
                              >
                                {tela1Badge.isProibido && <ShieldAlert className="h-2.5 w-2.5" />}
                                {tela1Badge.label}
                              </span>
                            )}
                            {isZonaValor && (
                              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                Zona de Valor
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num">
                          {formatPercent(rec.pos.weightPercent, 1)} →{' '}
                          <span className="font-semibold text-slate-900">{formatPercent(rec.effectiveTargetPct, 1)}</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num">
                          <div>
                            {rec.pos.currentPriceOriginal > 0
                              ? maskCurrency(rec.pos.currentPriceOriginal, rec.pos.asset.currency)
                              : 'Sem cotação'}
                          </div>
                          {rec.ceiling ? (
                            <div className={`inline-flex items-center gap-1 text-[10px] font-semibold ${rec.isAboveCeiling ? 'text-amber-700' : 'text-emerald-700'}`}>
                              {rec.isAboveCeiling ? <AlertCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                              Teto {maskCurrency(rec.ceiling, rec.pos.asset.currency)}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">Sem teto</div>
                          )}
                          {rec.elderRow?.zonaDeValor && (
                            <div
                              className="text-[10px] text-slate-400"
                              title={`Faixa Zona de Valor Elder (${rec.elderRow.moeda}): ${rec.elderRow.zonaDeValor}`}
                            >
                              Elder: {rec.elderRow.zonaDeValor}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num font-bold text-teal-700">
                          {rec.isBlockedByElder ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-0.5 font-sans text-[10px] font-bold text-red-800">
                              <ShieldAlert className="h-3 w-3" /> Bloqueado (Elder)
                            </span>
                          ) : rec.suggestedAmount > 1 ? (
                            maskCurrency(rec.suggestedAmount)
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-num font-bold text-slate-900">
                          {rec.isBlockedByElder ? '—' : rec.suggestedShares > 0 ? `${rec.suggestedShares} un.` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleIgnored(rec.pos.asset.id)}
                            title="Suspender aportes neste ativo"
                            className="rounded p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <PauseCircle className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {plan.recommendations.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                        Nenhum ativo elegível para aporte no momento. Verifique se há classes, subcarteiras ou ativos suspensos abaixo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Suspended Sections & Assets Chips */}
          {(suspendedCatSet.size > 0 || suspendedWalletSet.size > 0 || ignoredSet.size > 0) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <PauseCircle className="h-4 w-4 text-amber-600" />
                Aportes Suspensos (Seções e Ativos fora do cálculo de compra)
              </div>
              <div className="flex flex-wrap gap-2">
                {(targets.suspendedCategories || []).map((cat) => (
                  <button
                    key={`susp-cat-${cat}`}
                    type="button"
                    onClick={() => toggleSuspendCategory(cat as AssetCategory)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-950 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />
                    Reativar Classe: {cat}
                  </button>
                ))}
                {(targets.suspendedWallets || []).map((key) => {
                  const [cat, walletName] = key.split('::');
                  if (!cat || !walletName) return null;
                  return (
                    <button
                      key={`susp-wal-${key}`}
                      type="button"
                      onClick={() => toggleSuspendWallet(cat as AssetCategory, walletName)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-950 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />
                      Reativar Subcarteira: {cat} › {walletName}
                    </button>
                  );
                })}
                {smartPositions
                  .filter((p) => ignoredSet.has(p.asset.id))
                  .map((p) => (
                    <button
                      key={`susp-asset-${p.asset.id}`}
                      type="button"
                      onClick={() => toggleIgnored(p.asset.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
                    >
                      <PlayCircle className="h-3.5 w-3.5 text-emerald-600" />
                      Reativar Ativo: {p.asset.ticker}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Macro Targets */}
      {configTab === 'macro' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Sliders className="h-4 w-4 text-teal-600" /> Metas Macro por Classe de Ativo
            </h2>
            <span className={`font-mono-num text-xs font-bold ${totalMacroSum === 100 ? 'text-emerald-600' : 'text-amber-600'}`}>
              Soma atual: {totalMacroSum}% {totalMacroSum !== 100 && '(ajuste para 100%)'}
            </span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORIES.map((cat) => (
              <div key={cat} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex justify-between text-xs font-semibold text-slate-800">
                  <span>{cat}</span>
                  <span className="font-mono-num text-teal-700">{targets.macro[cat] || 0}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={targets.macro[cat] || 0}
                  onChange={(e) => handleUpdateMacro(cat, Number(e.target.value))}
                  className="mt-2.5 w-full accent-teal-600"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Meso, Micro & Ceiling Prices */}
      {configTab === 'meso-micro' && (
        <div className="space-y-5">
          {/* Global 100% Weight Sum Validation Alert Banner */}
          {weightAlerts.length > 0 ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 shadow-2xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="flex-1 space-y-1.5">
                  <div className="font-bold">
                    Atenção: {weightAlerts.length} grupo(s) com soma de pesos diferente de 100%
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {weightAlerts.map((al, idx) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono-num text-[11px] font-semibold ${
                          al.diff > 0
                            ? 'border border-red-200 bg-red-100 text-red-800'
                            : 'border border-amber-300 bg-white text-amber-900'
                        }`}
                      >
                        <span className="font-sans text-[10px] uppercase opacity-75">{al.level}</span>
                        <span>{al.label}:</span>
                        <span>{al.sum}%</span>
                        <span>
                          ({al.diff > 0 ? `excede ${al.diff}%` : `falta ${Math.abs(al.diff)}%`})
                        </span>
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-amber-800">
                    Ajuste os percentuais abaixo ou clique em <strong>Equalizar 100%</strong> no grupo desejado (enquanto não somar 100%, o plano normaliza os pesos proporcionalmente).
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Todas as somas de pesos (Macro, Meso e Micro) estão exatamente em 100%!
            </div>
          )}

          {/* Card 1: Incluir Novo Ativo no Smart Aporte */}
          <div className="rounded-xl border border-teal-200 bg-white p-5 shadow-2xs space-y-4">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Plus className="h-4 w-4 text-teal-600" /> Incluir Novo Ativo no Smart Aporte (Meso / Micro / Teto)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Adicione qualquer ativo que você deseja começar a comprar (mesmo com saldo 0 na carteira) para que o Smart Aporte sugira compras automaticamente.
              </p>
            </div>

            <form onSubmit={handleAddAssetToSmartAporte} className="grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-1">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Ticker *</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={newTicker}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setNewTicker(v);
                      if (v.trim().length >= 3) {
                        const existing = assets.find((a) => a.ticker.toUpperCase() === v.trim());
                        const inferred = existing ? existing.category : inferCategoryFromTicker(v).category;
                        setNewCategory(inferred);
                        setNewWallet('Geral');
                      }
                    }}
                    placeholder="Ex: BBAS3, BTC"
                    className="w-full rounded-lg border border-slate-300 py-2 pl-8 pr-2.5 font-mono-num text-xs font-bold uppercase focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Classe</label>
                <select
                  value={newCategory}
                  onChange={(e) => {
                    setNewCategory(e.target.value as AssetCategory);
                    setNewWallet('Geral');
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Subcarteira (Meso)</label>
                <select
                  value={newWallet}
                  onChange={(e) => setNewWallet(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium"
                >
                  <option value="Geral">Geral</option>
                  {walletsForNewAssetCat.map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Peso Micro (%)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newMicro}
                  onChange={(e) => setNewMicro(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-right font-mono-num text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Preço Teto (opcional)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={newCeiling}
                  onChange={(e) => setNewCeiling(e.target.value)}
                  placeholder="Opcional"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-right font-mono-num text-xs"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={addingAsset || !newTicker.trim()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                >
                  {addingAsset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Incluir Ativo
                </button>
              </div>
            </form>

            {/* Quick-include chips for existing Watchlist/Radar or zero-balance assets */}
            {availableExistingAssets.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <div className="text-[11px] font-semibold text-slate-500">
                  Ou inclua com 1 clique ativos já cadastrados no seu Radar / Histórico:
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {availableExistingAssets.slice(0, 18).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => handleQuickIncludeExisting(a)}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800"
                    >
                      <Plus className="h-3 w-3 text-teal-600" />
                      <span className="font-mono-num">{a.ticker}</span>
                      <span className="text-[10px] font-normal text-slate-400">({a.category})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Gerenciar Subcarteiras (Meso) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FolderPlus className="h-4 w-4 text-teal-600" /> Subcarteiras (Nível Meso)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Opcional: divida cada classe em estratégias (ex.: Ações → Dividendos 60% + Crescimento 40%; FIIs → Tijolo 55% + Papel 45%)
                </p>
              </div>
            </div>

            <form onSubmit={handleAddSubWallet} className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Classe</label>
                <select
                  value={walletCat}
                  onChange={(e) => setWalletCat(e.target.value as AssetCategory)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="min-w-44 flex-1">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Nome da Subcarteira</label>
                <input
                  type="text"
                  value={newWalletName}
                  onChange={(e) => setNewWalletName(e.target.value)}
                  placeholder="Ex: Dividendos, Tijolo, Blue Chips..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="w-24">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Meta Meso %</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newWalletPct}
                  onChange={(e) => setNewWalletPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono-num text-xs"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-3.5 w-3.5" /> Criar Subcarteira
              </button>
            </form>

            {/* List existing sub-wallets grouped by category with live 100% Meso validation */}
            {groupedCategories.some((g) => g.configuredWallets.length > 0) && (
              <div className="space-y-2.5 pt-1">
                {groupedCategories
                  .filter((g) => g.configuredWallets.length > 0)
                  .map((g) => (
                    <div
                      key={`meso-grp-${g.category}`}
                      className={`rounded-lg border p-3 ${
                        g.isMesoValid ? 'border-slate-200 bg-slate-50/70' : 'border-amber-300 bg-amber-50/50'
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-800">{g.category}</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-num text-[11px] font-semibold ${
                              g.isMesoValid
                                ? 'bg-emerald-100 text-emerald-800'
                                : g.mesoDiff > 0
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {g.isMesoValid ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" /> Soma Meso: 100%
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="h-3 w-3" /> Soma Meso: {g.mesoSum}% (
                                {g.mesoDiff > 0 ? `excede ${g.mesoDiff}%` : `falta ${Math.abs(g.mesoDiff)}%`})
                              </>
                            )}
                          </span>
                          {!g.isMesoValid && (
                            <button
                              type="button"
                              onClick={() => handleEqualizeMesoCategory(g.category)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-teal-500 hover:text-teal-700"
                            >
                              <Scale className="h-3 w-3" /> Equalizar 100%
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {g.configuredWallets.map((wName) => {
                          const isWalletSusp = suspendedWalletSet.has(`${g.category}::${wName}`) || g.isCatSuspended;
                          return (
                            <div
                              key={`${g.category}-${wName}`}
                              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                isWalletSusp
                                  ? 'border-amber-300 bg-amber-50/70'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              <span className="font-semibold text-slate-800">{wName}</span>
                              <input
                                key={`meso-${wName}-${targets.meso[wName] ?? 50}`}
                                type="number"
                                step="0.01"
                                min={0}
                                max={100}
                                defaultValue={targets.meso[wName] ?? 50}
                                onBlur={(e) => handleUpdateMesoPct(wName, Number(e.target.value) || 0)}
                                className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-right font-mono-num text-[11px]"
                              />
                              <span className="text-[10px] text-slate-500">%</span>
                              {!g.isCatSuspended && (
                                <button
                                  type="button"
                                  onClick={() => toggleSuspendWallet(g.category, wName)}
                                  title={
                                    suspendedWalletSet.has(`${g.category}::${wName}`)
                                      ? 'Reativar aportes nesta subcarteira'
                                      : 'Suspender aportes nesta subcarteira'
                                  }
                                  className={`rounded p-0.5 ${
                                    suspendedWalletSet.has(`${g.category}::${wName}`)
                                      ? 'text-emerald-600 hover:bg-emerald-50'
                                      : 'text-slate-400 hover:bg-amber-50 hover:text-amber-700'
                                  }`}
                                >
                                  {suspendedWalletSet.has(`${g.category}::${wName}`) ? (
                                    <PlayCircle className="h-3.5 w-3.5" />
                                  ) : (
                                    <PauseCircle className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveSubWallet(g.category, wName)}
                                title="Remover subcarteira"
                                className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Card 3: Pesos Micro e Preço Teto agrupados por Classe -> Subcarteira (Meso) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Ativos Agrupados por Classe &amp; Subcarteira (Meso / Micro / Teto)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Cada subcarteira exibe a soma automática dos pesos Micro e alerta caso fique acima ou abaixo de 100%
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                {['Todas', ...CATEGORIES].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-md px-2 py-1 transition ${
                      categoryFilter === cat ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {visibleGroupedCategories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                Nenhum ativo nesta classe. Use o formulário acima para incluir novos ativos no Smart Aporte.
              </div>
            ) : (
              <div className="space-y-5">
                {visibleGroupedCategories.map((catGroup) => (
                  <div
                    key={catGroup.category}
                    className={`overflow-hidden rounded-xl border bg-white ${
                      catGroup.isCatSuspended ? 'border-amber-300 ring-1 ring-amber-200/70' : 'border-slate-200'
                    }`}
                  >
                    {/* Category (Macro) Header */}
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-white ${
                        catGroup.isCatSuspended ? 'bg-slate-800' : 'bg-slate-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold tracking-wide">{catGroup.category}</span>
                        <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-teal-200">
                          Meta Macro: {catGroup.macroPct}%
                        </span>
                        <span className="text-[11px] text-slate-300">
                          · {catGroup.totalAssets} ativo(s)
                        </span>
                        {catGroup.isCatSuspended && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                            <PauseCircle className="h-3 w-3" /> Aporte Suspenso
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {catGroup.configuredWallets.length > 0 && !catGroup.isCatSuspended && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-num text-[10px] font-semibold ${
                              catGroup.isMesoValid
                                ? 'bg-emerald-500/20 text-emerald-200'
                                : 'bg-amber-400 text-slate-950'
                            }`}
                          >
                            {catGroup.isMesoValid ? (
                              <>Meso: 100% ✓</>
                            ) : (
                              <>
                                <AlertTriangle className="h-3 w-3" /> Meso: {catGroup.mesoSum}% (
                                {catGroup.mesoDiff > 0
                                  ? `+${catGroup.mesoDiff}%`
                                  : `falta ${Math.abs(catGroup.mesoDiff)}%`}
                                )
                              </>
                            )}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleSuspendCategory(catGroup.category)}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            catGroup.isCatSuspended
                              ? 'bg-emerald-500 text-white hover:bg-emerald-400'
                              : 'bg-white/10 text-slate-200 hover:bg-amber-400/20 hover:text-amber-200'
                          }`}
                        >
                          {catGroup.isCatSuspended ? (
                            <>
                              <PlayCircle className="h-3.5 w-3.5" /> Reativar Classe
                            </>
                          ) : (
                            <>
                              <PauseCircle className="h-3.5 w-3.5" /> Suspender Classe
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Sub-wallets (Meso) inside Category */}
                    <div className="divide-y divide-slate-200">
                      {catGroup.subGroups.map((sub) => (
                        <div key={`${catGroup.category}-${sub.walletName}`}>
                          {/* Sub-wallet Header with Automatic Micro Sum, Alert & Suspension Control */}
                          <div
                            className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs ${
                              sub.isSectionSuspended
                                ? 'bg-amber-50/70 text-amber-950'
                                : sub.isMicroValid
                                ? 'bg-slate-50 text-slate-800'
                                : sub.microDiff > 0
                                ? 'bg-red-50/80 text-red-950'
                                : 'bg-amber-50/80 text-amber-950'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold">Subcarteira: {sub.walletName}</span>
                              {sub.mesoTargetPct !== undefined && (
                                <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                                  Meso: {sub.mesoTargetPct}%
                                </span>
                              )}
                              <span className="text-[11px] text-slate-500">
                                ({sub.items.length} ativo{sub.items.length > 1 ? 's' : ''})
                              </span>
                              {sub.isSectionSuspended && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                                  <PauseCircle className="h-3 w-3" />
                                  {catGroup.isCatSuspended ? 'Classe Suspensa' : 'Aporte Suspenso'}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono-num text-[11px] font-bold ${
                                  sub.isSectionSuspended
                                    ? 'bg-slate-200/80 text-slate-600'
                                    : sub.isMicroValid
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : sub.microDiff > 0
                                    ? 'bg-red-100 text-red-800'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {sub.isMicroValid ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3" /> Soma Micro: {sub.microSum}%
                                  </>
                                ) : (
                                  <>
                                    <AlertTriangle className="h-3 w-3" /> Soma Micro: {sub.microSum}% (
                                    {sub.microDiff > 0
                                      ? `excede ${sub.microDiff}%`
                                      : `falta ${Math.abs(sub.microDiff)}%`}
                                    )
                                  </>
                                )}
                              </span>

                              {!sub.isMicroValid && sub.allIds.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleEqualizeMicroGroup(
                                      sub.allIds,
                                      `${catGroup.category} › ${sub.walletName}`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-teal-500 hover:text-teal-700"
                                >
                                  <Scale className="h-3 w-3" /> Equalizar 100%
                                </button>
                              )}

                              {!catGroup.isCatSuspended && (
                                <button
                                  type="button"
                                  onClick={() => toggleSuspendWallet(catGroup.category, sub.walletName)}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                                    sub.isWalletDirectlySuspended
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                      : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800'
                                  }`}
                                >
                                  {sub.isWalletDirectlySuspended ? (
                                    <>
                                      <PlayCircle className="h-3 w-3" /> Reativar Subcarteira
                                    </>
                                  ) : (
                                    <>
                                      <PauseCircle className="h-3 w-3" /> Suspender Subcarteira
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Assets Table for this (Category, Sub-wallet) */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs tabular-nums">
                              <thead className="border-y border-slate-100 bg-white text-[10px] uppercase text-slate-400">
                                <tr>
                                  <th className="px-3 py-2">Ativo</th>
                                  <th className="px-3 py-2">Classe</th>
                                  <th className="px-3 py-2">Subcarteira (Meso)</th>
                                  <th className="px-3 py-2 text-right">Peso Micro (%)</th>
                                  <th className="px-3 py-2 text-right">Meta Efetiva</th>
                                  <th className="px-3 py-2 text-right">Preço Atual</th>
                                  <th className="px-3 py-2 text-right">Preço Teto</th>
                                  <th className="px-3 py-2 text-right">Ações</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {sub.items.map((pos) => {
                                  const catWallets = targets.wallets[pos.asset.category] || [];
                                  const currentWallet = targets.assetWallets[pos.asset.id] || 'Geral';
                                  const isIgnored = ignoredSet.has(pos.asset.id);
                                  const isEffectivelySuspended = isIgnored || sub.isSectionSuspended;
                                  const effPct = plan.effectivePctByAsset.get(pos.asset.id) ?? 0;
                                  const elderRow = elderByTicker.get(normalizeTickerKey(pos.asset.ticker));
                                  const elderResolved = resolveElderCeilingForAsset(
                                    pos.asset,
                                    elderRow,
                                    effectiveExchangeRate
                                  );
                                  const tela1Badge = elderRow
                                    ? getElderTela1BadgeStyle(elderRow.statusTela1)
                                    : null;
                                  const currentCeilingVal =
                                    targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice ?? 0;
                                  const elderDiffers = Boolean(
                                    elderResolved &&
                                      elderResolved.ceiling > 0 &&
                                      Math.abs(elderResolved.ceiling - currentCeilingVal) >= 0.01
                                  );

                                  return (
                                    <tr
                                      key={pos.asset.id}
                                      className={
                                        isEffectivelySuspended
                                          ? 'bg-amber-50/35 opacity-70'
                                          : 'hover:bg-slate-50/60'
                                      }
                                    >
                                      <td className="px-3 py-2.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-mono-num font-bold text-slate-900">
                                            {pos.asset.ticker}
                                          </span>
                                          {pos.isPlannedOnly && (
                                            <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[9px] font-semibold text-teal-800">
                                              Novo (0 un.)
                                            </span>
                                          )}
                                          {isIgnored ? (
                                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                                              <PauseCircle className="h-2.5 w-2.5" /> Aporte Suspenso
                                            </span>
                                          ) : sub.isSectionSuspended ? (
                                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100/70 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800">
                                              Seção Suspensa
                                            </span>
                                          ) : null}
                                          {tela1Badge && (
                                            <span
                                              title={`Radar Elder — Tela 1: ${elderRow?.statusTela1 || ''} | Veredito: ${elderRow?.vereditoElder || ''}`}
                                              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${tela1Badge.className}`}
                                            >
                                              {tela1Badge.isProibido && <ShieldAlert className="h-2.5 w-2.5" />}
                                              {tela1Badge.label}
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2.5">
                                        <select
                                          value={pos.asset.category}
                                          onChange={(e) =>
                                            handleUpdateAssetCategory(pos.asset, e.target.value as AssetCategory)
                                          }
                                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
                                        >
                                          {CATEGORIES.map((c) => (
                                            <option key={c} value={c}>
                                              {c}
                                            </option>
                                          ))}
                                        </select>
                                      </td>
                                      <td className="px-3 py-2.5">
                                        <select
                                          value={currentWallet}
                                          onChange={(e) => handleUpdateAssetWallet(pos.asset.id, e.target.value)}
                                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                                        >
                                          <option value="Geral">Geral</option>
                                          {catWallets.map((w) => (
                                            <option key={w} value={w}>
                                              {w}
                                            </option>
                                          ))}
                                        </select>
                                      </td>
                                      <td className="px-3 py-2.5 text-right">
                                        <input
                                          key={`micro-${pos.asset.id}-${targets.micro[pos.asset.id] ?? 25}`}
                                          type="number"
                                          step="0.01"
                                          min={0}
                                          max={100}
                                          defaultValue={targets.micro[pos.asset.id] ?? 25}
                                          onBlur={(e) => handleUpdateMicro(pos.asset.id, Number(e.target.value) || 0)}
                                          className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-mono-num text-xs"
                                        />
                                      </td>
                                      <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-teal-700">
                                        {isEffectivelySuspended ? '—' : formatPercent(effPct, 1)}
                                      </td>
                                      <td className="px-3 py-2.5 text-right font-mono-num text-slate-600">
                                        {pos.currentPriceOriginal > 0
                                          ? maskCurrency(pos.currentPriceOriginal, pos.asset.currency)
                                          : '—'}
                                      </td>
                                      <td className="px-3 py-2.5 text-right">
                                        <div className="flex flex-col items-end gap-0.5">
                                          <input
                                            key={`ceil-${pos.asset.id}-${targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice ?? ''}`}
                                            type="number"
                                            step="0.01"
                                            defaultValue={targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice ?? ''}
                                            onBlur={(e) => {
                                              const raw = e.target.value.trim();
                                              handleUpdateCeiling(pos.asset.id, raw === '' ? 0 : Number(raw) || 0);
                                            }}
                                            placeholder="Opcional"
                                            className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono-num text-xs"
                                          />
                                          {elderResolved && (
                                            <div className="flex items-center gap-1 text-[10px]">
                                              <span
                                                className="text-slate-400"
                                                title={`Faixa Zona de Valor Elder (${elderRow?.moeda}): ${elderRow?.zonaDeValor}`}
                                              >
                                                Elder: {maskCurrency(elderResolved.ceiling, pos.asset.currency)}
                                              </span>
                                              {elderDiffers && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    handleUpdateCeiling(pos.asset.id, elderResolved.ceiling);
                                                    notify(
                                                      `Teto de ${pos.asset.ticker} atualizado para ${maskCurrency(elderResolved.ceiling, pos.asset.currency)} (Zona de Valor Elder).`,
                                                      'success'
                                                    );
                                                  }}
                                                  className="rounded bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-700 hover:bg-teal-100"
                                                  title="Aplicar teto da Zona de Valor Elder neste ativo"
                                                >
                                                  Aplicar
                                                </button>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2.5 text-right">
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => toggleIgnored(pos.asset.id)}
                                            title={
                                              isIgnored
                                                ? 'Reativar aportes neste ativo'
                                                : 'Suspender aportes neste ativo'
                                            }
                                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors ${
                                              isIgnored
                                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                                : 'border-slate-200 bg-white text-slate-600 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-800'
                                            }`}
                                          >
                                            {isIgnored ? (
                                              <>
                                                <PlayCircle className="h-3 w-3" /> Reativar
                                              </>
                                            ) : (
                                              <>
                                                <PauseCircle className="h-3 w-3" /> Suspender
                                              </>
                                            )}
                                          </button>
                                          {pos.isPlannedOnly && (
                                            <button
                                              type="button"
                                              onClick={() => handleRemovePlannedAsset(pos.asset.id, pos.asset.ticker)}
                                              title="Remover ativo planejado do Smart Aporte"
                                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Preview & Apply Elder Value Zone Ceilings */}
      {elderSyncModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !elderSyncApplying && setElderSyncModalOpen(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <Activity className="h-5 w-5 text-teal-600" />
                  Sincronizar Preços Tetos — Zona de Valor (Radar Elder)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Revise os tetos extraídos do limite superior da coluna <strong>Zona de Valor (Faixa)</strong> antes de aplicar no Smart Aporte.
                  {elderUpdatedAt && (
                    <span className="ml-1.5 font-mono-num text-slate-600">
                      (Planilha: {elderUpdatedAt})
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setElderSyncModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!elderConfigured || elderError ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Não foi possível carregar o Radar Elder
                  </div>
                  <p className="mt-1">{elderError || 'Verifique a configuração do Google Sheets no Render.'}</p>
                </div>
              ) : elderSyncPreviewRows.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                  Nenhum ativo do Smart Aporte foi encontrado na aba <strong>Radar_Elder</strong> da planilha.
                  Ativos que não estão na planilha (como Renda Fixa ou Tesouro Direto) permanecem intactos.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-slate-600">
                      <strong>{elderSyncPreviewRows.length}</strong> ativo(s) encontrado(s) no Radar Elder ·{' '}
                      <strong className="text-teal-700">
                        {elderSyncPreviewRows.filter((r) => r.isDifferent).length}
                      </strong>{' '}
                      com alteração de preço teto.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          for (const r of elderSyncPreviewRows) {
                            if (r.hasValidNewCeiling && r.isDifferent) next[r.asset.id] = true;
                          }
                          setElderSyncSelectedIds(next);
                        }}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Selecionar alterados
                      </button>
                      <button
                        type="button"
                        onClick={() => setElderSyncSelectedIds({})}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Limpar seleção
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                        <tr>
                          <th className="w-10 px-3 py-2.5 text-center">Aplicar</th>
                          <th className="px-3 py-2.5">Ativo</th>
                          <th className="px-3 py-2.5">Faixa Zona de Valor</th>
                          <th className="px-3 py-2.5 text-right">Teto Atual → Novo Teto</th>
                          <th className="px-3 py-2.5">Status Tela 1 (Mensal)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {elderSyncPreviewRows.map((row) => {
                          const badge = getElderTela1BadgeStyle(row.elderRow.statusTela1);
                          const checked = Boolean(elderSyncSelectedIds[row.asset.id]);
                          return (
                            <tr
                              key={row.asset.id}
                              className={
                                !row.hasValidNewCeiling
                                  ? 'bg-slate-50/70 text-slate-400'
                                  : checked
                                  ? 'bg-teal-50/35'
                                  : 'bg-white hover:bg-slate-50/60'
                              }
                            >
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  disabled={!row.hasValidNewCeiling}
                                  checked={checked}
                                  onChange={(e) =>
                                    setElderSyncSelectedIds((prev) => ({
                                      ...prev,
                                      [row.asset.id]: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-teal-600 disabled:opacity-40"
                                />
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono-num text-[11px] font-bold text-white">
                                    {row.asset.ticker}
                                  </span>
                                  <span className="text-[11px] text-slate-500">{row.asset.currency}</span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono-num text-slate-700">
                                {row.elderRow.zonaDeValor || '—'}
                                {row.resolved?.converted && (
                                  <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 font-sans text-[9px] font-semibold text-sky-800">
                                    Convertido {row.resolved.sourceCurrency}→{row.asset.currency}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono-num">
                                {row.hasValidNewCeiling && row.resolved ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <span className="text-slate-500">
                                      {row.currentCeiling > 0
                                        ? maskCurrency(row.currentCeiling, row.asset.currency)
                                        : 'Sem teto'}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-slate-400" />
                                    <span
                                      className={`font-bold ${
                                        row.isDifferent ? 'text-teal-700' : 'text-slate-500'
                                      }`}
                                    >
                                      {maskCurrency(row.resolved.ceiling, row.asset.currency)}
                                    </span>
                                    {!row.isDifferent && (
                                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[9px] text-slate-500">
                                        Igual
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="font-sans text-[11px] text-slate-400">
                                    Sem faixa numérica (mantido)
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                                >
                                  {badge.isProibido && <ShieldAlert className="h-3 w-3" />}
                                  {badge.label}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <div className="text-[11px] text-slate-500">
                Ativos fora da planilha (Renda Fixa, Tesouro, Reserva) nunca são alterados.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setElderSyncModalOpen(false)}
                  disabled={elderSyncApplying}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleApplySelectedElderCeilings}
                  disabled={
                    elderSyncApplying ||
                    elderSyncPreviewRows.filter((r) => elderSyncSelectedIds[r.asset.id] && r.hasValidNewCeiling)
                      .length === 0
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {elderSyncApplying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Aplicar{' '}
                  {
                    elderSyncPreviewRows.filter((r) => elderSyncSelectedIds[r.asset.id] && r.hasValidNewCeiling)
                      .length
                  }{' '}
                  Preço(s) Teto
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Mirror Portfolio + Smart Aporte Distribution to 2 Google Sheets Tabs */}
      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => !exportingSheets && setExportModalOpen(false)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <FileSpreadsheet className="h-5 w-5 text-teal-600" />
                  Espelhar Carteira &amp; Smart Aporte no Google Sheets
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Grava <strong className="font-mono-num text-slate-800">Carteira_InvestDash</strong> (todos os ativos, Qtd., Preço Médio e Renda Fixa) +{' '}
                  <strong className="font-mono-num text-slate-800">Distribuicao_SmartAporte</strong> (Macro, Meso, Corretoras e Indexadores), sincroniza automaticamente os ativos de Renda Variável em carteira na aba{' '}
                  <strong>Radar_Elder</strong> e adiciona novos ativos comprados na aba <strong>Config</strong> — preservando intactos os ativos que você não possui.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !exportingSheets && setExportModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-white px-6 py-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Total de Ativos</div>
                <div className="mt-0.5 font-mono-num text-sm font-bold text-slate-900">
                  {mirrorPayload.summary.totalAtivos}{' '}
                  <span className="font-sans text-[11px] font-normal text-slate-500">
                    ({mirrorPayload.summary.emCarteira} carteira · {mirrorPayload.summary.planejados} planej.)
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Patrimônio Total</div>
                <div className="mt-0.5 font-mono-num text-sm font-bold text-slate-900">
                  {maskCurrency(mirrorPayload.summary.totalPatrimonioBRL)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Soma Peso Ideal</div>
                <div className="mt-0.5 font-mono-num text-sm font-bold text-teal-700">
                  {formatPercent(mirrorPayload.summary.somaPesoIdealPct, 1)}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-emerald-700">Abas Espelho</div>
                <div className="mt-0.5 text-[11px] font-bold text-emerald-900">
                  2 abas (essência Elder intocada)
                </div>
              </div>
            </div>

            {/* Preview Tab Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-6 py-2.5">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setExportPreviewTab('assets')}
                  className={`rounded-md px-3 py-1 transition ${
                    exportPreviewTab === 'assets'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Aba 1: Carteira_InvestDash ({mirrorPayload.previewRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setExportPreviewTab('distribution')}
                  className={`rounded-md px-3 py-1 transition ${
                    exportPreviewTab === 'distribution'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Aba 2: Distribuicao_SmartAporte ({mirrorPayload.distribution.macro.length} classes ·{' '}
                  {mirrorPayload.distribution.meso.length} subcarteiras)
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                Pronto para leitura completa da IA (Gemini)
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {exportError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                    Erro no espelhamento
                  </div>
                  <p className="mt-1">{exportError}</p>
                </div>
              )}

              {exportPreviewTab === 'assets' ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Ativo</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Classe / Subcarteira</th>
                        <th className="px-3 py-2.5 text-right">Qtd.</th>
                        <th className="px-3 py-2.5 text-right">Preço Médio</th>
                        <th className="px-3 py-2.5 text-right">Valor Atual (R$)</th>
                        <th className="px-3 py-2.5 text-right">Peso Atual → Ideal</th>
                        <th className="px-3 py-2.5">Renda Fixa / Detalhe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {mirrorPayload.previewRows.map((row) => (
                        <tr key={row.assetId} className="bg-white hover:bg-slate-50/60">
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono-num text-[11px] font-bold text-white">
                                {row.ticker}
                              </span>
                              {row.aporteSuspenso === 'SIM' && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                                  Suspenso
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                row.status === 'Em Carteira'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-teal-50 text-teal-800 border border-teal-200'
                              }`}
                            >
                              {row.status === 'Em Carteira' ? 'Em Carteira' : 'Planejado'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            <span className="font-semibold">{row.classe}</span>
                            <span className="text-slate-400"> · {row.subcarteira}</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-slate-700">
                            {row.quantidade > 0 ? row.quantidade.toLocaleString('pt-BR') : '0'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num font-semibold text-slate-900">
                            {row.precoMedio > 0 ? maskCurrency(row.precoMedio, row.moeda) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num text-slate-700">
                            {row.valorAtualBRL > 0 ? maskCurrency(row.valorAtualBRL) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono-num">
                            <span className="text-slate-500">{formatPercent(row.pesoAtualPct, 1)}</span>
                            <span className="mx-1 text-slate-300">→</span>
                            <span className="font-bold text-teal-700">{formatPercent(row.pesoIdealPct, 1)}</span>
                          </td>
                          <td className="px-3 py-2 text-[11px] text-slate-500">
                            {row.indexadorTaxa ? (
                              <span>
                                <strong className="text-slate-700">{row.indexadorTaxa}</strong>
                                {row.vencimento ? ` · Venc. ${row.vencimento}` : ''}
                                {row.isentoIR === 'SIM' ? ' · Isento IR' : ''}
                              </span>
                            ) : (
                              <span>{row.corretoras !== '—' ? row.corretoras : '—'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Macro Table */}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] font-bold uppercase text-slate-700">
                      Bloco 1 — Distribuição Macro (Classes de Ativo)
                    </div>
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="border-b border-slate-100 bg-white text-[10px] uppercase text-slate-400">
                        <tr>
                          <th className="px-3 py-2">Classe</th>
                          <th className="px-3 py-2 text-right">Ativos</th>
                          <th className="px-3 py-2 text-right">Valor Atual (R$)</th>
                          <th className="px-3 py-2 text-right">Peso Atual</th>
                          <th className="px-3 py-2 text-right">Meta Macro</th>
                          <th className="px-3 py-2 text-right">Gap</th>
                          <th className="px-3 py-2 text-right">Falta / Sobra (R$)</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {mirrorPayload.distribution.macro.map((m) => (
                          <tr key={m.classe} className="bg-white">
                            <td className="px-3 py-2 font-semibold text-slate-800">{m.classe}</td>
                            <td className="px-3 py-2 text-right font-mono-num text-slate-600">{m.qtdAtivos}</td>
                            <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                              {maskCurrency(m.valorAtualBRL)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num text-slate-600">
                              {formatPercent(m.pesoAtualPct, 1)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num font-bold text-teal-700">
                              {formatPercent(m.metaMacroPct, 1)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num">
                              {m.gapPp > 0 ? `+${m.gapPp.toFixed(1)}` : m.gapPp.toFixed(1)} p.p.
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono-num font-semibold ${
                                m.faltaSobraBRL < 0 ? 'text-teal-700' : 'text-amber-700'
                              }`}
                            >
                              {m.faltaSobraBRL >= 0 ? '+' : ''}
                              {maskCurrency(m.faltaSobraBRL)}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  m.status === 'Suspensa'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {m.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Meso Table */}
                  {mirrorPayload.distribution.meso.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] font-bold uppercase text-slate-700">
                        Bloco 2 — Distribuição Meso (Subcarteiras)
                      </div>
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="border-b border-slate-100 bg-white text-[10px] uppercase text-slate-400">
                          <tr>
                            <th className="px-3 py-2">Classe › Subcarteira</th>
                            <th className="px-3 py-2 text-right">Ativos</th>
                            <th className="px-3 py-2 text-right">Valor Atual</th>
                            <th className="px-3 py-2 text-right">Meta Meso</th>
                            <th className="px-3 py-2 text-right">Global Atual → Meta</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {mirrorPayload.distribution.meso.map((w) => (
                            <tr key={`${w.classe}::${w.subcarteira}`} className="bg-white">
                              <td className="px-3 py-2 font-semibold text-slate-800">
                                {w.classe} <span className="text-slate-400">› {w.subcarteira}</span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num text-slate-600">{w.qtdAtivos}</td>
                              <td className="px-3 py-2 text-right font-mono-num text-slate-800">
                                {maskCurrency(w.valorAtualBRL)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num text-slate-600">
                                {formatPercent(w.metaMesoPct, 1)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono-num">
                                {formatPercent(w.pesoGlobalAtualPct, 1)} →{' '}
                                <span className="font-bold text-teal-700">{formatPercent(w.metaGlobalPct, 1)}</span>
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    w.status === 'Suspensa'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {w.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Brokers + Fixed Income by Indexer */}
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] font-bold uppercase text-slate-700">
                        Bloco 3A — Por Corretora ({mirrorPayload.distribution.brokers.length})
                      </div>
                      <div className="divide-y divide-slate-100 text-xs">
                        {mirrorPayload.distribution.brokers.map((b) => (
                          <div key={b.corretora} className="flex items-center justify-between px-3.5 py-2">
                            <span className="font-semibold text-slate-800">{b.corretora}</span>
                            <span className="font-mono-num text-slate-700">
                              {maskCurrency(b.valorAtualBRL)} ({formatPercent(b.pesoPct, 1)})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] font-bold uppercase text-slate-700">
                        Bloco 3B — Renda Fixa por Indexador ({mirrorPayload.distribution.fixedIncomeByIndexer.length})
                      </div>
                      <div className="divide-y divide-slate-100 text-xs">
                        {mirrorPayload.distribution.fixedIncomeByIndexer.length === 0 ? (
                          <div className="px-3.5 py-3 text-slate-400">Nenhum título de Renda Fixa ativo.</div>
                        ) : (
                          mirrorPayload.distribution.fixedIncomeByIndexer.map((rf) => (
                            <div key={rf.indexador} className="flex items-center justify-between px-3.5 py-2">
                              <span className="font-semibold text-slate-800">
                                {rf.indexador}{' '}
                                <span className="font-normal text-slate-400">({rf.qtdTitulos})</span>
                              </span>
                              <span className="font-mono-num text-slate-700">
                                {maskCurrency(rf.valorAtualBRL)} ({formatPercent(rf.pesoNaRendaFixaPct, 1)} RF)
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <div className="text-[11px] text-slate-500">
                27 colunas na Aba 1 (Qtd, Preço Médio, Lucro, Dividendos, Metas e Renda Fixa) + 4 blocos estruturados na Aba 2.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExportModalOpen(false)}
                  disabled={exportingSheets}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleExportPortfolioToSheets}
                  disabled={exportingSheets || mirrorPayload.rows.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-50"
                >
                  {exportingSheets ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Espelhando 2 abas no Google Sheets...
                    </>
                  ) : (
                    <>
                      <UploadCloud className="h-4 w-4" />
                      Espelhar {mirrorPayload.rows.length} Ativos + Distribuição
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
