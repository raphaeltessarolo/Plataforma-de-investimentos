import React, { useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import { Asset, AssetCategory, AssetCurrency, ConsolidatedPosition } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';
import { formatPercent } from '../utils/formatters';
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
  const {
    assets,
    activePositions,
    summary,
    settings,
    effectiveExchangeRate,
    upsertAsset,
    updateSettings,
  } = usePortfolio();
  const { quotes, tesouroTitles, refreshQuotes } = useQuotes();
  const { maskCurrency, notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const targets = settings.targets;
  const [aporte, setAporte] = useState<number>(targets.defaultAporte || 5000);
  const [onlyBelowCeiling, setOnlyBelowCeiling] = useState<boolean>(Boolean(targets.onlyBelowCeiling));
  const [configTab, setConfigTab] = useState<'plan' | 'macro' | 'meso-micro'>('plan');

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
      const eligibleForBuy = !(onlyBelowCeiling && isAboveCeiling);

      return {
        pos,
        walletName,
        effectiveTargetPct,
        targetValueBRL,
        deficitBRL: eligibleForBuy ? rawDeficitBRL : 0,
        ceiling,
        isAboveCeiling,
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

    return { macroRows, recommendations, aboveCeilingCount, effectivePctByAsset };
  }, [smartPositions, summary, targets, aporte, onlyBelowCeiling, ignoredSet, suspendedCatSet, suspendedWalletSet, effectiveExchangeRate]);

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
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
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
                  {plan.recommendations.map((rec) => (
                    <tr key={rec.pos.asset.id} className={rec.suggestedAmount > 0 ? 'bg-white hover:bg-teal-50/30' : 'bg-slate-50/50 text-slate-400'}>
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
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-bold text-teal-700">
                        {rec.suggestedAmount > 1 ? maskCurrency(rec.suggestedAmount) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-bold text-slate-900">
                        {rec.suggestedShares > 0 ? `${rec.suggestedShares} un.` : '—'}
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
                  ))}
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
    </div>
  );
}
