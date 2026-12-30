import {
  Asset,
  AssetCategory,
  Broker,
  ConsolidatedPosition,
  FixedIncomeRates,
  QuoteData,
  TesouroTitle,
  UserSettings,
} from '../types';
import { PortfolioSummaryMetrics } from './performanceUtils';

export const MIRROR_CATEGORIES: AssetCategory[] = [
  'Ações',
  'FIIs',
  'Exterior',
  'Renda Fixa',
  'Reserva de Emergência',
  'Cripto',
];

export interface SheetsMirrorAssetRow {
  assetId: string;
  ticker: string;
  nome: string;
  status: 'Em Carteira' | 'Planejado (Smart Aporte)';
  classe: AssetCategory;
  subcarteira: string;
  corretoras: string;
  moeda: 'BRL' | 'USD';
  quantidade: number;
  precoMedio: number;
  precoAtual: number;
  precoTeto: number | null;
  valorInvestidoBRL: number;
  valorAtualBRL: number;
  lucroPrejuizoBRL: number;
  rentabilidadePct: number;
  dividendosRecebidosBRL: number;
  pesoMicroPct: number;
  pesoAtualPct: number;
  pesoIdealPct: number;
  gapPp: number;
  aporteSuspenso: 'SIM' | 'NÃO';
  // Bloco detalhado de Renda Fixa / Tesouro / Reserva (vazio/null para RV)
  indexadorTaxa: string;
  vencimento: string;
  emissor: string;
  isentoIR: string;
  valorBrutoBRL: number | null;
  irEstimadoBRL: number | null;
}

export interface SheetsMirrorMacroRow {
  classe: AssetCategory;
  qtdAtivos: number;
  valorAtualBRL: number;
  pesoAtualPct: number;
  metaMacroPct: number;
  gapPp: number;
  faltaSobraBRL: number;
  status: 'Ativa' | 'Suspensa';
}

export interface SheetsMirrorMesoRow {
  classe: AssetCategory;
  subcarteira: string;
  qtdAtivos: number;
  valorAtualBRL: number;
  pesoNaClassePct: number;
  metaMesoPct: number;
  pesoGlobalAtualPct: number;
  metaGlobalPct: number;
  gapPp: number;
  status: 'Ativa' | 'Suspensa';
}

export interface SheetsMirrorBrokerRow {
  corretora: string;
  valorAtualBRL: number;
  pesoPct: number;
}

export interface SheetsMirrorFixedIncomeIndexRow {
  indexador: string;
  qtdTitulos: number;
  valorAtualBRL: number;
  pesoNaRendaFixaPct: number;
  pesoNoPatrimonioPct: number;
}

export interface SheetsMirrorPayload {
  sheetName: string;
  distributionSheetName: string;
  exportedAt: string;
  summary: {
    totalPatrimonioBRL: number;
    totalInvestidoBRL: number;
    lucroTotalBRL: number;
    rentabilidadeGlobalPct: number;
    totalDividendosBRL: number;
    usdBrl: number;
    cdi: number;
    selic: number;
    ipca: number;
    totalAtivos: number;
    emCarteira: number;
    planejados: number;
    somaPesoIdealPct: number;
  };
  rows: Array<Omit<SheetsMirrorAssetRow, 'assetId'>>;
  previewRows: SheetsMirrorAssetRow[];
  distribution: {
    macro: SheetsMirrorMacroRow[];
    meso: SheetsMirrorMesoRow[];
    brokers: SheetsMirrorBrokerRow[];
    fixedIncomeByIndexer: SheetsMirrorFixedIncomeIndexRow[];
  };
  structuralSignature: string;
}

function formatIndexerTaxa(asset: Asset): string {
  const isRF = asset.category === 'Renda Fixa' || asset.category === 'Reserva de Emergência';
  if (!isRF && !asset.indexer) return '';

  const idx = (asset.indexer || '').toUpperCase();
  const rate = asset.indexerRate;
  const upperTicker = asset.ticker.toUpperCase();

  if (idx === 'CDI') {
    return rate ? `${rate}% CDI` : 'CDI';
  }
  if (idx === 'IPCA') {
    return rate ? `IPCA + ${rate.toFixed(2).replace('.', ',')}%` : 'IPCA+';
  }
  if (idx === 'PRE') {
    return rate ? `${rate.toFixed(2).replace('.', ',')}% a.a. (PRÉ)` : 'Prefixado';
  }
  if (idx === 'SELIC') {
    return rate && rate !== 100 ? `SELIC + ${rate.toFixed(2).replace('.', ',')}%` : 'SELIC';
  }
  if (upperTicker.includes('SELIC')) return 'SELIC';
  if (upperTicker.includes('IPCA') || upperTicker.includes('RENDA') || upperTicker.includes('EDUCA')) return 'IPCA+';
  if (upperTicker.includes('PRE')) return 'Prefixado';
  return isRF ? 'Renda Fixa' : '';
}

function resolveIndexerGroup(asset: Asset): string {
  const idx = (asset.indexer || '').toUpperCase();
  if (idx === 'CDI' || idx === 'IPCA' || idx === 'PRE' || idx === 'SELIC') {
    return idx === 'IPCA' ? 'IPCA+' : idx === 'PRE' ? 'PRÉ' : idx;
  }
  const t = `${asset.ticker} ${asset.name} ${asset.tesouroTitle || ''}`.toUpperCase();
  if (t.includes('SELIC')) return 'SELIC';
  if (t.includes('IPCA') || t.includes('RENDA+') || t.includes('EDUCA+')) return 'IPCA+';
  if (t.includes('CDI') || t.includes('CDB') || t.includes('LCI') || t.includes('LCA')) return 'CDI';
  if (t.includes('PRE') || t.includes('PREFIX')) return 'PRÉ';
  return 'Outros RF';
}

export function buildSheetsMirrorPayload(params: {
  assets: Asset[];
  activePositions: ConsolidatedPosition[];
  brokers: Broker[];
  summary: PortfolioSummaryMetrics;
  settings: UserSettings;
  quotes: Record<string, QuoteData>;
  tesouroTitles: TesouroTitle[];
  fixedIncomeRates: FixedIncomeRates;
  effectiveExchangeRate: number;
}): SheetsMirrorPayload {
  const {
    assets,
    activePositions,
    brokers,
    summary,
    settings,
    quotes,
    tesouroTitles,
    fixedIncomeRates,
    effectiveExchangeRate,
  } = params;

  const targets = settings.targets;
  const ignoredSet = new Set(targets.ignoredAssets || []);
  const suspendedCatSet = new Set(targets.suspendedCategories || []);
  const suspendedWalletSet = new Set(targets.suspendedWallets || []);
  const activeIdSet = new Set(activePositions.map((p) => p.asset.id));
  const brokerNameMap = new Map(brokers.map((b) => [b.id, b.name]));

  // Unified list: ALL active positions (quantity > 0, including all Fixed Income & Reserve) + planned Smart Aporte assets (quantity === 0)
  const unified: Array<ConsolidatedPosition & { isPlannedOnly: boolean }> = activePositions.map((p) => ({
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
    unified.push({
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
      isPlannedOnly: true,
    });
  }

  // Group all unified positions by category for structural 3-level Macro -> Meso -> Micro calculation
  const byCat = new Map<AssetCategory, typeof unified>();
  for (const pos of unified) {
    const arr = byCat.get(pos.asset.category) || [];
    arr.push(pos);
    byCat.set(pos.asset.category, arr);
  }

  const catOrder = new Map(MIRROR_CATEGORIES.map((c, idx) => [c, idx]));
  const totalNetWorth = summary.totalNetWorthBRL || 0;

  // Build Asset Rows (Tab 1: Carteira_InvestDash)
  const previewRows: SheetsMirrorAssetRow[] = unified
    .map((pos) => {
      const cat = pos.asset.category;
      const macroPct = Number(targets.macro[cat] || 0);
      const catPeers = byCat.get(cat) || [];
      const walletName = targets.assetWallets[pos.asset.id] || 'Geral';

      const allBuckets = Array.from(
        new Set(catPeers.map((p) => targets.assetWallets[p.asset.id] || 'Geral'))
      );
      const rawBucketWeight = (b: string) => {
        if (b !== 'Geral' && targets.meso[b] !== undefined && Number(targets.meso[b]) > 0) {
          return Number(targets.meso[b]);
        }
        return 100 / Math.max(1, allBuckets.length);
      };
      const sumBucketWeights = allBuckets.reduce((s, b) => s + rawBucketWeight(b), 0);
      const normalizedWalletShare =
        sumBucketWeights > 0 ? rawBucketWeight(walletName) / sumBucketWeights : 1;

      const peersInBucket = catPeers.filter(
        (p) => (targets.assetWallets[p.asset.id] || 'Geral') === walletName
      );
      const sumMicroBucket = peersInBucket.reduce(
        (s, p) => s + Math.max(0, Number(targets.micro[p.asset.id] ?? 25)),
        0
      );
      const myMicro = Math.max(0, Number(targets.micro[pos.asset.id] ?? 25));
      const microWeight =
        sumMicroBucket > 0 ? myMicro / sumMicroBucket : 1 / Math.max(1, peersInBucket.length);

      const pesoIdealPct = Number((macroPct * normalizedWalletShare * microWeight).toFixed(2));
      const pesoAtualPct = Number((pos.weightPercent || 0).toFixed(2));
      const gapPp = Number((pesoAtualPct - pesoIdealPct).toFixed(2));
      const ceilingVal = targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice;
      const isSuspended =
        ignoredSet.has(pos.asset.id) ||
        suspendedCatSet.has(cat) ||
        suspendedWalletSet.has(`${cat}::${walletName}`);

      const brokerLabels = Object.entries(pos.brokerDistribution || {})
        .filter(([, q]) => q > 0)
        .map(([bid]) => brokerNameMap.get(bid) || bid)
        .filter(Boolean);
      const corretoras =
        brokerLabels.length > 0
          ? Array.from(new Set(brokerLabels)).join(', ')
          : pos.asset.institution || '—';

      const isRF = cat === 'Renda Fixa' || cat === 'Reserva de Emergência';

      return {
        assetId: pos.asset.id,
        ticker: pos.asset.ticker,
        nome: pos.asset.name || pos.asset.ticker,
        status: pos.isPlannedOnly
          ? ('Planejado (Smart Aporte)' as const)
          : ('Em Carteira' as const),
        classe: cat,
        subcarteira: walletName,
        corretoras,
        moeda: pos.asset.currency,
        quantidade: Number(
          (pos.quantity || 0).toFixed(cat === 'Cripto' ? 6 : isRF ? 4 : 4)
        ),
        precoMedio: Number((pos.averagePrice || 0).toFixed(2)),
        precoAtual: Number((pos.currentPriceOriginal || 0).toFixed(2)),
        precoTeto: ceilingVal && ceilingVal > 0 ? Number(ceilingVal.toFixed(2)) : null,
        valorInvestidoBRL: Number((pos.totalCostBRL || 0).toFixed(2)),
        valorAtualBRL: Number((pos.currentValueBRL || 0).toFixed(2)),
        lucroPrejuizoBRL: Number((pos.unrealizedPnlBRL || 0).toFixed(2)),
        rentabilidadePct: Number((pos.unrealizedPnlPercent || 0).toFixed(2)),
        dividendosRecebidosBRL: Number((pos.dividendsReceivedBRL || 0).toFixed(2)),
        pesoMicroPct: Number((microWeight * 100).toFixed(2)),
        pesoAtualPct,
        pesoIdealPct,
        gapPp,
        aporteSuspenso: isSuspended ? ('SIM' as const) : ('NÃO' as const),
        indexadorTaxa: formatIndexerTaxa(pos.asset),
        vencimento: isRF ? pos.asset.maturityDate || '' : '',
        emissor: isRF ? pos.asset.institution || '' : '',
        isentoIR: isRF ? (pos.asset.taxExempt ? 'SIM' : 'NÃO') : '',
        valorBrutoBRL:
          isRF && pos.fixedIncomeGrossBRL !== undefined
            ? Number(pos.fixedIncomeGrossBRL.toFixed(2))
            : null,
        irEstimadoBRL:
          isRF && pos.fixedIncomeTaxBRL !== undefined
            ? Number(pos.fixedIncomeTaxBRL.toFixed(2))
            : null,
      };
    })
    .sort((a, b) => {
      const ca = catOrder.get(a.classe) ?? 99;
      const cb = catOrder.get(b.classe) ?? 99;
      if (ca !== cb) return ca - cb;
      if (a.subcarteira !== b.subcarteira) return a.subcarteira.localeCompare(b.subcarteira);
      return b.pesoIdealPct - a.pesoIdealPct || a.ticker.localeCompare(b.ticker);
    });

  // Build Tab 2: Distribuicao_SmartAporte
  // Block 1: Macro (6 classes)
  const macro: SheetsMirrorMacroRow[] = MIRROR_CATEGORIES.map((cat) => {
    const catRows = previewRows.filter((r) => r.classe === cat);
    const valorAtualBRL = Number((summary.categoryTotals[cat] || 0).toFixed(2));
    const pesoAtualPct = totalNetWorth > 0 ? Number(((valorAtualBRL / totalNetWorth) * 100).toFixed(2)) : 0;
    const metaMacroPct = Number((targets.macro[cat] || 0).toFixed(2));
    const gapPp = Number((pesoAtualPct - metaMacroPct).toFixed(2));
    const targetValBRL = totalNetWorth * (metaMacroPct / 100);
    // Negative means missing money to reach target; positive means excess above target
    const faltaSobraBRL = Number((valorAtualBRL - targetValBRL).toFixed(2));
    return {
      classe: cat,
      qtdAtivos: catRows.length,
      valorAtualBRL,
      pesoAtualPct,
      metaMacroPct,
      gapPp,
      faltaSobraBRL,
      status: suspendedCatSet.has(cat) ? 'Suspensa' : 'Ativa',
    };
  });

  // Block 2: Meso (Subcarteiras inside each class)
  const meso: SheetsMirrorMesoRow[] = [];
  for (const cat of MIRROR_CATEGORIES) {
    const catRows = previewRows.filter((r) => r.classe === cat);
    if (catRows.length === 0) continue;

    const catTotalBRL = catRows.reduce((s, r) => s + r.valorAtualBRL, 0);
    const macroPct = Number(targets.macro[cat] || 0);
    const configuredWallets = targets.wallets[cat] || [];
    const usedWallets = Array.from(new Set(catRows.map((r) => r.subcarteira)));
    const orderedWallets = [
      ...configuredWallets.filter((w) => usedWallets.includes(w)),
      ...usedWallets.filter((w) => w !== 'Geral' && !configuredWallets.includes(w)).sort(),
      ...(usedWallets.includes('Geral') ? ['Geral'] : []),
    ];

    const rawBucketWeight = (b: string) => {
      if (b !== 'Geral' && targets.meso[b] !== undefined && Number(targets.meso[b]) > 0) {
        return Number(targets.meso[b]);
      }
      return 100 / Math.max(1, orderedWallets.length);
    };
    const sumWeights = orderedWallets.reduce((s, b) => s + rawBucketWeight(b), 0);

    for (const wName of orderedWallets) {
      const wRows = catRows.filter((r) => r.subcarteira === wName);
      const valorAtualBRL = Number(wRows.reduce((s, r) => s + r.valorAtualBRL, 0).toFixed(2));
      const pesoNaClassePct = catTotalBRL > 0 ? Number(((valorAtualBRL / catTotalBRL) * 100).toFixed(2)) : 0;
      const normalizedShare = sumWeights > 0 ? rawBucketWeight(wName) / sumWeights : 1;
      const metaMesoPct = Number((normalizedShare * 100).toFixed(2));
      const pesoGlobalAtualPct = totalNetWorth > 0 ? Number(((valorAtualBRL / totalNetWorth) * 100).toFixed(2)) : 0;
      const metaGlobalPct = Number((macroPct * normalizedShare).toFixed(2));
      const gapPp = Number((pesoGlobalAtualPct - metaGlobalPct).toFixed(2));
      const isSusp = suspendedCatSet.has(cat) || suspendedWalletSet.has(`${cat}::${wName}`);

      meso.push({
        classe: cat,
        subcarteira: wName,
        qtdAtivos: wRows.length,
        valorAtualBRL,
        pesoNaClassePct,
        metaMesoPct,
        pesoGlobalAtualPct,
        metaGlobalPct,
        gapPp,
        status: isSusp ? 'Suspensa' : 'Ativa',
      });
    }
  }

  // Block 3a: Allocation by Broker
  const brokersDist: SheetsMirrorBrokerRow[] = Object.entries(summary.brokerTotals || {})
    .filter(([, val]) => val > 0.01)
    .map(([bid, val]) => ({
      corretora: brokerNameMap.get(bid) || (bid === 'sem-corretora' ? 'Sem corretora' : bid),
      valorAtualBRL: Number(val.toFixed(2)),
      pesoPct: totalNetWorth > 0 ? Number(((val / totalNetWorth) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.valorAtualBRL - a.valorAtualBRL);

  // Block 3b: Fixed Income + Reserve breakdown by Indexer
  const rfMap = new Map<string, { qtd: number; val: number }>();
  let totalRfBRL = 0;
  for (const pos of activePositions) {
    if (pos.asset.category !== 'Renda Fixa' && pos.asset.category !== 'Reserva de Emergência') continue;
    const grp = resolveIndexerGroup(pos.asset);
    const cur = rfMap.get(grp) || { qtd: 0, val: 0 };
    cur.qtd += 1;
    cur.val += pos.currentValueBRL || 0;
    rfMap.set(grp, cur);
    totalRfBRL += pos.currentValueBRL || 0;
  }

  const fixedIncomeByIndexer: SheetsMirrorFixedIncomeIndexRow[] = Array.from(rfMap.entries())
    .map(([indexador, info]) => ({
      indexador,
      qtdTitulos: info.qtd,
      valorAtualBRL: Number(info.val.toFixed(2)),
      pesoNaRendaFixaPct: totalRfBRL > 0 ? Number(((info.val / totalRfBRL) * 100).toFixed(2)) : 0,
      pesoNoPatrimonioPct: totalNetWorth > 0 ? Number(((info.val / totalNetWorth) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.valorAtualBRL - a.valorAtualBRL);

  const emCarteira = previewRows.filter((r) => r.status === 'Em Carteira').length;
  const planejados = previewRows.length - emCarteira;
  const somaPesoIdealPct = Number(previewRows.reduce((s, r) => s + r.pesoIdealPct, 0).toFixed(2));

  // Structural signature ignores live quote ticks so auto-mirror only fires when holdings, avg price, fixed-income metadata, or Smart Aporte targets actually change
  const structuralSignature = JSON.stringify({
    rows: previewRows.map((r) => [
      r.ticker,
      r.status,
      r.classe,
      r.subcarteira,
      r.corretoras,
      r.quantidade,
      r.precoMedio,
      r.precoTeto,
      r.pesoMicroPct,
      r.pesoIdealPct,
      r.aporteSuspenso,
      r.indexadorTaxa,
      r.vencimento,
      r.emissor,
      r.isentoIR,
    ]),
    macro: macro.map((m) => [m.classe, m.metaMacroPct, m.status]),
    meso: meso.map((m) => [m.classe, m.subcarteira, m.metaMesoPct, m.status]),
  });

  return {
    sheetName: 'Carteira_InvestDash',
    distributionSheetName: 'Distribuicao_SmartAporte',
    exportedAt: new Date().toISOString(),
    summary: {
      totalPatrimonioBRL: Number(totalNetWorth.toFixed(2)),
      totalInvestidoBRL: Number((summary.totalInvestedBRL || 0).toFixed(2)),
      lucroTotalBRL: Number((summary.totalReturnBRL || 0).toFixed(2)),
      rentabilidadeGlobalPct: Number((summary.totalReturnPercent || 0).toFixed(2)),
      totalDividendosBRL: Number((summary.totalDividendsBRL || 0).toFixed(2)),
      usdBrl: Number((effectiveExchangeRate || 5.75).toFixed(4)),
      cdi: Number((fixedIncomeRates?.cdi || 0).toFixed(2)),
      selic: Number((fixedIncomeRates?.selic || 0).toFixed(2)),
      ipca: Number((fixedIncomeRates?.ipca || 0).toFixed(2)),
      totalAtivos: previewRows.length,
      emCarteira,
      planejados,
      somaPesoIdealPct,
    },
    rows: previewRows.map(({ assetId: _id, ...rest }) => rest),
    previewRows,
    distribution: {
      macro,
      meso,
      brokers: brokersDist,
      fixedIncomeByIndexer,
    },
    structuralSignature,
  };
}
