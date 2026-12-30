import {
  Asset,
  ConsolidatedPosition,
  Dividend,
  FixedIncomeRates,
  PerformancePeriod,
  QuoteData,
  TesouroTitle,
  Transaction,
} from '../types';
import { calculateFixedIncomeValuation, getRegressiveIRRate } from './fixedIncomeEngine';
import { daysBetween, todayISO } from './formatters';
import { computeTWRSeries, getPeriodStartDate, TWRDataPoint } from './twrEngine';

function normText(s?: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function matchLiveTesouroTitle(asset: Asset, tesouroTitles: TesouroTitle[]): TesouroTitle | undefined {
  if (!tesouroTitles || tesouroTitles.length === 0) return undefined;
  const upperTicker = asset.ticker.trim().toUpperCase();
  const isTesouro =
    upperTicker.startsWith('TESOURO') ||
    Boolean(asset.tesouroTitle) ||
    normText(asset.name).startsWith('tesouro');
  if (!isTesouro) return undefined;

  const byCode = tesouroTitles.find((t) => t.code.toUpperCase() === upperTicker);
  if (byCode) return byCode;

  const targetName = normText(asset.tesouroTitle || asset.name);
  const byExactName = tesouroTitles.find((t) => normText(t.name) === targetName);
  if (byExactName) return byExactName;

  // Match by bond family + maturity year (e.g. "Tesouro Selic 2031" or "Tesouro IPCA+ 2050")
  const yearMatch = (asset.tesouroTitle || asset.name || upperTicker).match(/(20\d{2})/);
  const year = yearMatch ? yearMatch[1] : asset.maturityDate?.slice(0, 4) || '';
  if (!year) return undefined;

  const hasJuros = targetName.includes('juros') || upperTicker.includes('-JS-');
  const family = targetName.includes('selic') || upperTicker.includes('SELIC')
    ? 'selic'
    : targetName.includes('renda') || upperTicker.includes('RENDA')
    ? 'renda'
    : targetName.includes('educa') || upperTicker.includes('EDUCA')
    ? 'educa'
    : targetName.includes('ipca') || upperTicker.includes('IPCA')
    ? 'ipca'
    : targetName.includes('pre') || upperTicker.includes('PRE')
    ? 'prefixado'
    : '';
  if (!family) return undefined;

  return tesouroTitles.find((t) => {
    const tn = normText(t.name);
    const tHasJuros = tn.includes('juros');
    return tn.includes(family) && t.name.includes(year) && tHasJuros === hasJuros;
  });
}

export interface PortfolioSummaryMetrics {
  totalNetWorthBRL: number;
  totalInvestedBRL: number;
  totalUnrealizedPnlBRL: number;
  totalRealizedPnlBRL: number;
  totalDividendsBRL: number;
  totalReturnBRL: number;
  totalReturnPercent: number;
  totalReturnWithoutDividendsBRL: number;
  totalReturnWithoutDividendsPercent: number;
  totalPreviousCloseValueBRL: number;
  totalDailyChangeBRL: number;
  totalDailyChangePercent: number;
  dailyTrackedAssetsCount: number;
  totalBRLAssetsValue: number;
  totalUSDAssetsValueUSD: number;
  totalUSDAssetsValueBRL: number;
  emergencyReserveBRL: number;
  categoryTotals: Record<string, number>;
  brokerTotals: Record<string, number>;
}

export function computeConsolidatedPositions(params: {
  assets: Asset[];
  transactions: Transaction[];
  dividends: Dividend[];
  quotes: Record<string, QuoteData>;
  tesouroTitles?: TesouroTitle[];
  exchangeRate: number;
  fixedIncomeRates: FixedIncomeRates;
  ceilingPrices?: Record<string, number>;
}): { positions: ConsolidatedPosition[]; summary: PortfolioSummaryMetrics } {
  const {
    assets,
    transactions,
    dividends,
    quotes,
    tesouroTitles = [],
    exchangeRate,
    fixedIncomeRates,
    ceilingPrices = {},
  } = params;

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const txByAsset = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const arr = txByAsset.get(tx.asset_id) || [];
    arr.push(tx);
    txByAsset.set(tx.asset_id, arr);
  }

  const today = todayISO();
  const divByAsset = new Map<string, number>();
  for (const d of dividends) {
    if (d.date <= today) {
      divByAsset.set(d.asset_id, (divByAsset.get(d.asset_id) || 0) + (Number(d.value) || 0));
    }
  }

  const positions: ConsolidatedPosition[] = [];

  for (const asset of assets) {
    const assetTxs = (txByAsset.get(asset.id) || []).slice().sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      if (a.type === b.type) return 0;
      return a.type === 'buy' ? -1 : 1;
    });
    let qty = 0;
    let totalCost = 0;
    let realizedPnlOriginal = 0;
    let firstBuyDate: string | undefined;
    const brokerDistribution: Record<string, number> = {};
    // Track FIFO lots for accurate CDB/Tesouro daily accrual & IR brackets
    const fifoLots: Array<{ date: string; qty: number; unitCost: number }> = [];

    for (const tx of assetTxs) {
      const q = Number(tx.quantity) || 0;
      const p = Number(tx.price) || 0;
      const c = Number(tx.costs) || 0;

      if (tx.type === 'buy') {
        if (!firstBuyDate) firstBuyDate = tx.date;
        const lotCost = q * p + c;
        totalCost += lotCost;
        qty += q;
        if (q > 0) fifoLots.push({ date: tx.date, qty: q, unitCost: lotCost / q });
        brokerDistribution[tx.broker_id] = (brokerDistribution[tx.broker_id] || 0) + q;
      } else if (tx.type === 'sell') {
        const avgBefore = qty > 0 ? totalCost / qty : 0;
        const sellQty = Math.min(q, qty);
        if (sellQty > 0) {
          const matchedProceeds = sellQty * p - (q > 0 ? c * (sellQty / q) : 0);
          realizedPnlOriginal += matchedProceeds - avgBefore * sellQty;
          totalCost = Math.max(0, totalCost - avgBefore * sellQty);
        }
        // Consume FIFO lots
        let remainingSell = q;
        while (remainingSell > 1e-9 && fifoLots.length > 0) {
          if (fifoLots[0].qty <= remainingSell + 1e-9) {
            remainingSell -= fifoLots[0].qty;
            fifoLots.shift();
          } else {
            fifoLots[0].qty -= remainingSell;
            remainingSell = 0;
          }
        }
        qty = Math.max(0, qty - q);
        brokerDistribution[tx.broker_id] = Math.max(0, (brokerDistribution[tx.broker_id] || 0) - q);
      }
    }

    const avgPrice = qty > 0 ? totalCost / qty : 0;
    const fx = asset.currency === 'USD' ? exchangeRate : 1;

    // Determine live or theoretical current price
    const quote = quotes[asset.ticker.toUpperCase()];
    const liveTesouro = !asset.manualPriceOverride ? matchLiveTesouroTitle(asset, tesouroTitles) : undefined;
    const isFixedIncome =
      asset.category === 'Renda Fixa' ||
      (asset.category === 'Reserva de Emergência' && (Boolean(asset.indexer) || Boolean(liveTesouro)));

    let currentPriceOriginal =
      !asset.manualPriceOverride && quote?.price && quote.price > 0
        ? quote.price
        : asset.currentPrice && asset.currentPrice > 0
        ? asset.currentPrice
        : avgPrice;
    let currentValueOriginal = qty * currentPriceOriginal;
    let fixedIncomeGrossBRL: number | undefined;
    let fixedIncomeNetBRL: number | undefined;
    let fixedIncomeTaxBRL: number | undefined;
    let fixedIncomeTaxRate: number | undefined;
    let pricingSource: ConsolidatedPosition['pricingSource'] =
      !asset.manualPriceOverride && quote?.price && quote.price > 0 ? 'live-quote' : 'manual';
    let tesouroBaseDate: string | undefined;

    if (!asset.manualPriceOverride && liveTesouro && liveTesouro.unitPrice > 0 && qty > 0) {
      // Tier 1: Official daily Tesouro Transparente mark-to-market PU Venda (Resgate)
      const grossBRL = qty * liveTesouro.unitPrice;
      let totalTaxBRL = 0;
      if (fifoLots.length > 0) {
        for (const lot of fifoLots) {
          const lotGross = lot.qty * liveTesouro.unitPrice;
          const lotCost = lot.qty * lot.unitCost;
          const lotProfit = Math.max(0, lotGross - lotCost);
          const irRate = getRegressiveIRRate(daysBetween(lot.date, today), Boolean(asset.taxExempt));
          totalTaxBRL += lotProfit * irRate;
        }
      } else {
        const profit = Math.max(0, grossBRL - totalCost * fx);
        const irRate = getRegressiveIRRate(daysBetween(firstBuyDate || asset.issueDate || today, today), Boolean(asset.taxExempt));
        totalTaxBRL = profit * irRate;
      }

      const netBRL = grossBRL - totalTaxBRL;
      const totalProfit = Math.max(0, grossBRL - totalCost * fx);
      fixedIncomeGrossBRL = grossBRL;
      fixedIncomeNetBRL = netBRL;
      fixedIncomeTaxBRL = totalTaxBRL;
      fixedIncomeTaxRate = totalProfit > 0 ? totalTaxBRL / totalProfit : 0.15;
      currentPriceOriginal = liveTesouro.unitPrice;
      currentValueOriginal = netBRL / fx;
      pricingSource = 'tesouro-oficial';
      tesouroBaseDate = liveTesouro.baseDate;
    } else if (!asset.manualPriceOverride && isFixedIncome && asset.indexer && qty > 0 && totalCost > 0) {
      // Tier 2: CDB / LCI / LCA / CRI / CRA / Renda Fixa automatic daily BCB accrual (FIFO lot-by-lot)
      let grossBRL = 0;
      let netBRL = 0;
      let taxBRL = 0;
      if (fifoLots.length > 0) {
        for (const lot of fifoLots) {
          const lotInvestedBRL = lot.qty * lot.unitCost * fx;
          const val = calculateFixedIncomeValuation(asset, lotInvestedBRL, fixedIncomeRates, lot.date, today);
          grossBRL += val.grossValue;
          netBRL += val.netValue;
          taxBRL += val.taxAmount;
        }
      } else {
        const val = calculateFixedIncomeValuation(
          asset,
          totalCost * fx,
          fixedIncomeRates,
          firstBuyDate || asset.issueDate,
          today
        );
        grossBRL = val.grossValue;
        netBRL = val.netValue;
        taxBRL = val.taxAmount;
      }

      const totalProfit = Math.max(0, grossBRL - totalCost * fx);
      fixedIncomeGrossBRL = grossBRL;
      fixedIncomeNetBRL = netBRL;
      fixedIncomeTaxBRL = taxBRL;
      fixedIncomeTaxRate = totalProfit > 0 ? taxBRL / totalProfit : asset.taxExempt ? 0 : 0.15;
      currentValueOriginal = netBRL / fx;
      currentPriceOriginal = qty > 0 ? currentValueOriginal / qty : currentPriceOriginal;
      pricingSource = 'cdb-bcb-auto';
    } else if (isFixedIncome && qty > 0) {
      pricingSource = 'manual';
    }

    const totalCostBRL = totalCost * fx;
    const currentValueBRL = currentValueOriginal * fx;
    const realizedPnlBRL = realizedPnlOriginal * fx;
    const dividendsReceivedBRL = (divByAsset.get(asset.id) || 0) * (asset.currency === 'USD' ? 1 : 1);
    const unrealizedPnlBRL = currentValueBRL - totalCostBRL;
    const unrealizedPnlPercent = totalCostBRL > 0 ? (unrealizedPnlBRL / totalCostBRL) * 100 : 0;
    const totalReturnBRL = unrealizedPnlBRL + realizedPnlBRL + dividendsReceivedBRL;
    const baseCapital = totalCostBRL > 0 ? totalCostBRL : Math.max(1, currentValueBRL);
    const totalReturnPercent = totalCostBRL > 0 ? (totalReturnBRL / baseCapital) * 100 : 0;

    // Daily variation (today vs previous close)
    let previousCloseValueBRL = currentValueBRL;
    let dailyChangeBRL = 0;
    let dailyChangePercent = 0;
    let hasLiveDailyMove = false;

    if (qty > 0.000001) {
      if (pricingSource === 'live-quote' && quote && quote.price > 0) {
        let prevPriceOriginal = currentPriceOriginal;
        if (quote.previousClose && quote.previousClose > 0) {
          prevPriceOriginal = quote.previousClose;
        } else if (Number.isFinite(quote.changePercent) && quote.changePercent > -99 && quote.changePercent !== 0) {
          prevPriceOriginal = quote.price / (1 + quote.changePercent / 100);
        }

        let prevFx = fx;
        if (asset.currency === 'USD') {
          const usdQuote = quotes['USDBRL=X'];
          if (
            usdQuote?.previousClose &&
            usdQuote.previousClose > 0 &&
            Math.abs(usdQuote.previousClose - fx) / Math.max(0.01, fx) < 0.15
          ) {
            prevFx = usdQuote.previousClose;
          }
        }

        previousCloseValueBRL = qty * prevPriceOriginal * prevFx;
        dailyChangeBRL = currentValueBRL - previousCloseValueBRL;
        dailyChangePercent =
          prevPriceOriginal > 0
            ? ((currentPriceOriginal - prevPriceOriginal) / prevPriceOriginal) * 100
            : Number.isFinite(quote.changePercent)
            ? quote.changePercent
            : 0;
        hasLiveDailyMove = true;
      } else if (pricingSource === 'cdb-bcb-auto' && fixedIncomeNetBRL !== undefined) {
        // 1-day accrual on automatic CDI/Selic/IPCA fixed income
        const yDate = new Date(today + 'T12:00:00Z');
        yDate.setUTCDate(yDate.getUTCDate() - 1);
        const yesterday = yDate.toISOString().slice(0, 10);

        let yNetBRL = 0;
        if (fifoLots.length > 0) {
          for (const lot of fifoLots) {
            const lotInvestedBRL = lot.qty * lot.unitCost * fx;
            if (lot.date >= today) {
              yNetBRL += lotInvestedBRL;
            } else {
              const yVal = calculateFixedIncomeValuation(asset, lotInvestedBRL, fixedIncomeRates, lot.date, yesterday);
              yNetBRL += yVal.netValue;
            }
          }
        } else {
          const startDt = firstBuyDate || asset.issueDate || today;
          if (startDt >= today) {
            yNetBRL = totalCost * fx;
          } else {
            const yVal = calculateFixedIncomeValuation(asset, totalCost * fx, fixedIncomeRates, startDt, yesterday);
            yNetBRL = yVal.netValue;
          }
        }

        if (yNetBRL > 0 && fixedIncomeNetBRL >= yNetBRL) {
          previousCloseValueBRL = yNetBRL;
          dailyChangeBRL = fixedIncomeNetBRL - yNetBRL;
          dailyChangePercent = (dailyChangeBRL / yNetBRL) * 100;
          hasLiveDailyMove = true;
        }
      }
    }

    const ceilingPrice = ceilingPrices[asset.id] ?? asset.ceilingPrice;
    const belowCeiling =
      ceilingPrice && ceilingPrice > 0 ? currentPriceOriginal <= ceilingPrice : undefined;

    positions.push({
      asset,
      quantity: qty,
      averagePrice: avgPrice,
      totalCostOriginal: totalCost,
      totalCostBRL,
      currentPriceOriginal,
      currentValueOriginal,
      currentValueBRL,
      previousCloseValueBRL,
      dailyChangeBRL,
      dailyChangePercent,
      unrealizedPnlBRL,
      unrealizedPnlPercent,
      realizedPnlBRL,
      dividendsReceivedBRL,
      totalReturnBRL,
      totalReturnPercent,
      weightPercent: 0,
      brokerDistribution,
      fixedIncomeGrossBRL,
      fixedIncomeNetBRL,
      fixedIncomeTaxBRL,
      fixedIncomeTaxRate,
      pricingSource,
      tesouroBaseDate,
      ceilingPrice,
      belowCeiling,
    });

    if (hasLiveDailyMove) {
      // counted below via dailyTrackedAssetsCount
    }
  }

  // Compute summary totals
  let totalNetWorthBRL = 0;
  let totalInvestedBRL = 0;
  let totalUnrealizedPnlBRL = 0;
  let totalRealizedPnlBRL = 0;
  let totalDividendsBRL = 0;
  let totalPreviousCloseValueBRL = 0;
  let totalDailyChangeBRL = 0;
  let dailyTrackedAssetsCount = 0;
  let totalBRLAssetsValue = 0;
  let totalUSDAssetsValueUSD = 0;
  let totalUSDAssetsValueBRL = 0;
  let emergencyReserveBRL = 0;
  const categoryTotals: Record<string, number> = {};
  const brokerTotals: Record<string, number> = {};

  for (const pos of positions) {
    totalNetWorthBRL += pos.currentValueBRL;
    totalInvestedBRL += pos.totalCostBRL;
    totalUnrealizedPnlBRL += pos.unrealizedPnlBRL;
    totalRealizedPnlBRL += pos.realizedPnlBRL;
    totalDividendsBRL += pos.dividendsReceivedBRL;
    totalPreviousCloseValueBRL += pos.previousCloseValueBRL;
    totalDailyChangeBRL += pos.dailyChangeBRL;
    if (
      pos.quantity > 0.000001 &&
      (pos.pricingSource === 'live-quote' || pos.pricingSource === 'cdb-bcb-auto')
    ) {
      dailyTrackedAssetsCount += 1;
    }

    if (pos.asset.currency === 'USD') {
      totalUSDAssetsValueUSD += pos.currentValueOriginal;
      totalUSDAssetsValueBRL += pos.currentValueBRL;
    } else {
      totalBRLAssetsValue += pos.currentValueBRL;
    }

    if (pos.asset.isEmergencyReserve || pos.asset.category === 'Reserva de Emergência') {
      emergencyReserveBRL += pos.currentValueBRL;
    }

    const cat = pos.asset.category;
    categoryTotals[cat] = (categoryTotals[cat] || 0) + pos.currentValueBRL;

    // Distribute current value across brokers proportional to qty
    if (pos.quantity > 0) {
      for (const [bId, bQty] of Object.entries(pos.brokerDistribution)) {
        if (bQty > 0) {
          const share = bQty / pos.quantity;
          brokerTotals[bId] = (brokerTotals[bId] || 0) + pos.currentValueBRL * share;
        }
      }
    }
  }

  for (const pos of positions) {
    pos.weightPercent = totalNetWorthBRL > 0 ? (pos.currentValueBRL / totalNetWorthBRL) * 100 : 0;
  }

  // Keep only assets with active positions OR realized P&L/dividends for metrics
  void assetMap;
  const totalReturnBRL = totalUnrealizedPnlBRL + totalRealizedPnlBRL + totalDividendsBRL;
  const totalReturnWithoutDividendsBRL = totalUnrealizedPnlBRL + totalRealizedPnlBRL;
  const totalReturnPercent = totalInvestedBRL > 0 ? (totalReturnBRL / totalInvestedBRL) * 100 : 0;
  const totalReturnWithoutDividendsPercent =
    totalInvestedBRL > 0 ? (totalReturnWithoutDividendsBRL / totalInvestedBRL) * 100 : 0;
  const totalDailyChangePercent =
    totalPreviousCloseValueBRL > 0 ? (totalDailyChangeBRL / totalPreviousCloseValueBRL) * 100 : 0;

  return {
    positions: positions.sort((a, b) => b.currentValueBRL - a.currentValueBRL),
    summary: {
      totalNetWorthBRL,
      totalInvestedBRL,
      totalUnrealizedPnlBRL,
      totalRealizedPnlBRL,
      totalDividendsBRL,
      totalReturnBRL,
      totalReturnPercent,
      totalReturnWithoutDividendsBRL,
      totalReturnWithoutDividendsPercent,
      totalPreviousCloseValueBRL,
      totalDailyChangeBRL,
      totalDailyChangePercent,
      dailyTrackedAssetsCount,
      totalBRLAssetsValue,
      totalUSDAssetsValueUSD,
      totalUSDAssetsValueBRL,
      emergencyReserveBRL,
      categoryTotals,
      brokerTotals,
    },
  };
}

/**
 * Constrói a curva histórica mensal de evolução patrimonial + TWR para o Dashboard.
 * Usa rastreamento de custo por ativo (evitando distorções por vendas sem compra prévia ou ativos removidos)
 * e alinha o retorno do período ao retorno real consolidado quando toda a carteira está contida na janela.
 */
export function buildWealthEvolutionSeries(params: {
  assets: Asset[];
  transactions: Transaction[];
  dividends: Dividend[];
  currentTotalValueBRL: number;
  totalInvestedBRL?: number;
  totalReturnBRL?: number;
  totalReturnWithoutDividendsBRL?: number;
  totalReturnPercent?: number;
  totalReturnWithoutDividendsPercent?: number;
  exchangeRate: number;
  period: PerformancePeriod;
}): {
  series: TWRDataPoint[];
  periodReturnWithDiv: number;
  periodReturnNoDiv: number;
  periodReturnBRLWithDiv: number;
  periodReturnBRLNoDiv: number;
  isFullHistoryPeriod: boolean;
} {
  const {
    assets,
    transactions,
    dividends,
    currentTotalValueBRL,
    exchangeRate,
    period,
  } = params;
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const now = new Date();
  const todayStr = todayISO();
  const periodStart = getPeriodStartDate(period, now);
  const periodStartISO = `${periodStart.getFullYear()}-${String(periodStart.getMonth() + 1).padStart(2, '0')}-${String(
    periodStart.getDate()
  ).padStart(2, '0')}`;

  // Only consider transactions belonging to existing assets, sorted identically to computeConsolidatedPositions
  const sortedTxs = transactions
    .filter((tx) => assetMap.has(tx.asset_id) && Boolean(tx.date))
    .slice()
    .sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      if (cmp !== 0) return cmp;
      if (a.type === b.type) return 0;
      return a.type === 'buy' ? -1 : 1;
    });

  if (sortedTxs.length === 0) {
    return {
      series: [],
      periodReturnWithDiv: params.totalReturnPercent ?? 0,
      periodReturnNoDiv: params.totalReturnWithoutDividendsPercent ?? 0,
      periodReturnBRLWithDiv: params.totalReturnBRL ?? 0,
      periodReturnBRLNoDiv: params.totalReturnWithoutDividendsBRL ?? 0,
      isFullHistoryPeriod: true,
    };
  }

  const firstTxISO = sortedTxs[0].date.slice(0, 10);
  const firstTxDate = new Date(firstTxISO + 'T00:00:00');
  const isFullHistoryPeriod = period === 'global' || firstTxISO >= periodStartISO;
  const chartStart = firstTxDate.getTime() > periodStart.getTime() ? firstTxDate : periodStart;

  const toLocalISO = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // Build timeline points from chartStart up to today (clamped <= now)
  const points: Date[] = [];
  if (period === '30d' || period === 'mes') {
    const diffDays = Math.max(2, Math.round((now.getTime() - chartStart.getTime()) / 86_400_000));
    const step = Math.max(1, Math.floor(diffDays / 9));
    for (let d = new Date(chartStart); d <= now; d.setDate(d.getDate() + step)) {
      points.push(new Date(d));
    }
    if (points.length === 0 || toLocalISO(points[points.length - 1]) !== todayStr) {
      points.push(new Date(now));
    }
  } else {
    const cursor = new Date(chartStart.getFullYear(), chartStart.getMonth(), 1);
    while (cursor <= now) {
      const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
      points.push(monthEnd > now ? new Date(now) : monthEnd);
      cursor.setMonth(cursor.getMonth() + 1);
    }
    if (points.length === 0) {
      points.push(new Date(now));
    } else if (toLocalISO(points[points.length - 1]) !== todayStr) {
      points.push(new Date(now));
    }
  }

  // Ensure at least 2 points for a readable chart when all activity is within the current month
  if (points.length === 1) {
    const startPt = new Date(chartStart);
    if (toLocalISO(startPt) === todayStr) {
      startPt.setDate(startPt.getDate() - 1);
    }
    points.unshift(startPt);
  }

  // Compute exact final invested capital & realized P&L per-asset (matches computeConsolidatedPositions)
  const fullState = new Map<string, { qty: number; costBRL: number; realizedBRL: number }>();
  let investedAtPeriodStart = 0;
  let realizedBeforeStart = 0;
  let capturedPeriodStart = false;
  const windowSpanMs = Math.max(86_400_000, now.getTime() - periodStart.getTime());
  let weightedPeriodFlowsBRL = 0;

  for (const tx of sortedTxs) {
    const txISO = tx.date.slice(0, 10);
    if (!capturedPeriodStart && txISO > periodStartISO) {
      for (const s of fullState.values()) {
        investedAtPeriodStart += s.costBRL;
        realizedBeforeStart += s.realizedBRL;
      }
      capturedPeriodStart = true;
    }

    const a = assetMap.get(tx.asset_id)!;
    const fx = a.currency === 'USD' ? exchangeRate : 1;
    const state = fullState.get(tx.asset_id) || { qty: 0, costBRL: 0, realizedBRL: 0 };
    const q = Number(tx.quantity) || 0;
    const p = Number(tx.price) || 0;
    const c = Number(tx.costs) || 0;

    if (tx.type === 'buy') {
      const buyCostBRL = (q * p + c) * fx;
      state.qty += q;
      state.costBRL += buyCostBRL;
      if (txISO > periodStartISO) {
        const txTime = new Date(txISO + 'T00:00:00').getTime();
        const w = Math.max(0, Math.min(1, (now.getTime() - txTime) / windowSpanMs));
        weightedPeriodFlowsBRL += buyCostBRL * w;
      }
    } else if (tx.type === 'sell') {
      const avgBefore = state.qty > 0 ? state.costBRL / state.qty : 0;
      const sellQty = Math.min(q, state.qty);
      if (sellQty > 0) {
        const removedCostBRL = avgBefore * sellQty;
        const matchedProceedsBRL = (sellQty * p - (q > 0 ? c * (sellQty / q) : 0)) * fx;
        state.realizedBRL += matchedProceedsBRL - removedCostBRL;
        state.costBRL = Math.max(0, state.costBRL - removedCostBRL);
        if (txISO > periodStartISO) {
          const txTime = new Date(txISO + 'T00:00:00').getTime();
          const w = Math.max(0, Math.min(1, (now.getTime() - txTime) / windowSpanMs));
          weightedPeriodFlowsBRL -= removedCostBRL * w;
        }
      }
      state.qty = Math.max(0, state.qty - q);
    }
    fullState.set(tx.asset_id, state);
  }

  let computedFinalInvestedBRL = 0;
  let totalRealizedEndBRL = 0;
  for (const s of fullState.values()) {
    computedFinalInvestedBRL += s.costBRL;
    totalRealizedEndBRL += s.realizedBRL;
  }
  if (!capturedPeriodStart) {
    investedAtPeriodStart = computedFinalInvestedBRL;
    realizedBeforeStart = totalRealizedEndBRL;
  }

  const finalInvestedBRL = params.totalInvestedBRL ?? computedFinalInvestedBRL;
  const endMultiplier = finalInvestedBRL > 0 ? currentTotalValueBRL / finalInvestedBRL : 1;
  const totalSpanMs = Math.max(86_400_000, now.getTime() - firstTxDate.getTime());

  // Advance per-asset holdings monotonically across timeline points for the AreaChart
  const stateByAsset = new Map<string, { qty: number; costBRL: number }>();
  let txCursor = 0;

  const rawSnapshots = points.map((dt, idx) => {
    const iso = toLocalISO(dt);
    const prevIso = idx > 0 ? toLocalISO(points[idx - 1]) : '1900-01-01';
    const isLast = idx === points.length - 1;

    let netCostFlow = 0;
    while (txCursor < sortedTxs.length && (isLast || sortedTxs[txCursor].date.slice(0, 10) <= iso)) {
      const tx = sortedTxs[txCursor++];
      const a = assetMap.get(tx.asset_id)!;
      const fx = a.currency === 'USD' ? exchangeRate : 1;
      const state = stateByAsset.get(tx.asset_id) || { qty: 0, costBRL: 0 };
      const q = Number(tx.quantity) || 0;
      const p = Number(tx.price) || 0;
      const c = Number(tx.costs) || 0;

      if (tx.type === 'buy') {
        const buyCostBRL = (q * p + c) * fx;
        state.qty += q;
        state.costBRL += buyCostBRL;
        if (idx > 0 && tx.date.slice(0, 10) > prevIso) {
          netCostFlow += buyCostBRL;
        }
      } else if (tx.type === 'sell') {
        const avgBefore = state.qty > 0 ? state.costBRL / state.qty : 0;
        const sellQty = Math.min(q, state.qty);
        if (sellQty > 0) {
          const removedCostBRL = avgBefore * sellQty;
          state.costBRL = Math.max(0, state.costBRL - removedCostBRL);
          if (idx > 0 && tx.date.slice(0, 10) > prevIso) {
            netCostFlow -= removedCostBRL;
          }
        }
        state.qty = Math.max(0, state.qty - q);
      }
      stateByAsset.set(tx.asset_id, state);
    }

    let invested = 0;
    for (const s of stateByAsset.values()) invested += s.costBRL;

    const dividendsFlow =
      idx === 0
        ? 0
        : dividends
            .filter((d) => d.date > prevIso && d.date <= iso && d.date <= todayStr)
            .reduce((acc, d) => acc + (Number(d.value) || 0), 0);

    const globalProgress = Math.max(0, Math.min(1, (dt.getTime() - firstTxDate.getTime()) / totalSpanMs));
    const interpolatedMult = 1 + (endMultiplier - 1) * globalProgress;
    const portfolioValue = isLast ? currentTotalValueBRL : Math.max(0, invested * interpolatedMult);

    const label =
      period === '30d' || period === 'mes'
        ? dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
        : dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });

    return {
      date: iso,
      label,
      portfolioValue: Number(portfolioValue.toFixed(2)),
      investedCapital: Number(Math.max(0, invested).toFixed(2)),
      netCashFlow: Number(netCostFlow.toFixed(2)),
      dividendsFlow: Number(dividendsFlow.toFixed(2)),
    };
  });

  const series = computeTWRSeries(rawSnapshots);

  const fallbackGlobalNoDivBRL = currentTotalValueBRL - finalInvestedBRL + totalRealizedEndBRL;
  const fallbackGlobalDivs = dividends
    .filter((d) => d.date <= todayStr)
    .reduce((acc, d) => acc + (Number(d.value) || 0), 0);
  const fallbackGlobalWithDivBRL = fallbackGlobalNoDivBRL + fallbackGlobalDivs;

  const globalRetBRLWithDiv = params.totalReturnBRL ?? fallbackGlobalWithDivBRL;
  const globalRetBRLNoDiv = params.totalReturnWithoutDividendsBRL ?? fallbackGlobalNoDivBRL;
  const globalRetPctWithDiv =
    params.totalReturnPercent ?? (finalInvestedBRL > 0 ? (globalRetBRLWithDiv / finalInvestedBRL) * 100 : 0);
  const globalRetPctNoDiv =
    params.totalReturnWithoutDividendsPercent ??
    (finalInvestedBRL > 0 ? (globalRetBRLNoDiv / finalInvestedBRL) * 100 : 0);

  if (isFullHistoryPeriod) {
    return {
      series,
      periodReturnWithDiv: globalRetPctWithDiv,
      periodReturnNoDiv: globalRetPctNoDiv,
      periodReturnBRLWithDiv: globalRetBRLWithDiv,
      periodReturnBRLNoDiv: globalRetBRLNoDiv,
      isFullHistoryPeriod: true,
    };
  }

  // Exact Modified Dietz period return (guarantees % and R$ ALWAYS match in sign & magnitude across 30D, Mês, Ano, 12M)
  const startProgress = Math.max(0, Math.min(1, (periodStart.getTime() - firstTxDate.getTime()) / totalSpanMs));
  const startMult = 1 + (endMultiplier - 1) * startProgress;
  const startValueBRL = Math.max(0, investedAtPeriodStart * startMult);

  const unrealizedAtStartBRL = startValueBRL - investedAtPeriodStart;
  const unrealizedAtEndBRL = currentTotalValueBRL - finalInvestedBRL;
  const periodUnrealizedChangeBRL = unrealizedAtEndBRL - unrealizedAtStartBRL;
  const periodRealizedPnlBRL = totalRealizedEndBRL - realizedBeforeStart;
  const periodDividendsBRL = dividends
    .filter((d) => d.date > periodStartISO && d.date <= todayStr)
    .reduce((acc, d) => acc + (Number(d.value) || 0), 0);

  const periodGainNoDivBRL = periodUnrealizedChangeBRL + periodRealizedPnlBRL;
  const periodGainWithDivBRL = periodGainNoDivBRL + periodDividendsBRL;

  const rawDietzBase = startValueBRL + weightedPeriodFlowsBRL;
  const avgEndPoints = (startValueBRL + currentTotalValueBRL) / 2;
  const effectiveBaseBRL = Math.max(rawDietzBase, avgEndPoints, finalInvestedBRL, 1);

  const periodReturnWithDiv = Number(((periodGainWithDivBRL / effectiveBaseBRL) * 100).toFixed(2));
  const periodReturnNoDiv = Number(((periodGainNoDivBRL / effectiveBaseBRL) * 100).toFixed(2));

  return {
    series,
    periodReturnWithDiv,
    periodReturnNoDiv,
    periodReturnBRLWithDiv: Number(periodGainWithDivBRL.toFixed(2)),
    periodReturnBRLNoDiv: Number(periodGainNoDivBRL.toFixed(2)),
    isFullHistoryPeriod: false,
  };
}
