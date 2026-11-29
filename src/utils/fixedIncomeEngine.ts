import { Asset, FixedIncomeRates } from '../types';
import { daysBetween, todayISO } from './formatters';

export interface FixedIncomeValuation {
  investedValue: number;
  grossValue: number;
  grossProfit: number;
  taxRate: number; // 0 if taxExempt else regressive 22.5% -> 15%
  taxAmount: number;
  netValue: number;
  netProfit: number;
  netReturnPercent: number;
  effectiveAnnualRate: number; // % a.a.
  daysElapsed: number;
  businessDaysElapsed: number;
}

export function getRegressiveIRRate(daysElapsed: number, taxExempt = false): number {
  if (taxExempt) return 0;
  if (daysElapsed <= 180) return 0.225;
  if (daysElapsed <= 360) return 0.2;
  if (daysElapsed <= 720) return 0.175;
  return 0.15;
}

export function calculateEffectiveAnnualRate(
  asset: Pick<Asset, 'indexer' | 'indexerRate'>,
  rates: FixedIncomeRates
): number {
  const indexer = asset.indexer || 'CDI';
  const rate = asset.indexerRate ?? 100;

  switch (indexer) {
    case 'CDI':
      return rates.cdi * (rate / 100);
    case 'SELIC':
      // Ex: Selic + 0.10% (when rate < 20) or % of Selic (when rate >= 20)
      if (rate >= 20) return rates.selic * (rate / 100);
      return ((1 + rates.selic / 100) * (1 + rate / 100) - 1) * 100;
    case 'IPCA':
      return ((1 + rates.ipca / 100) * (1 + rate / 100) - 1) * 100;
    case 'PRE':
      return rate;
    default:
      return rates.cdi;
  }
}

/**
 * Calcula valorização teórica diária de um título de Renda Fixa / Tesouro / Reserva
 * usando capitalização em dias úteis (252 DU/ano) e tabela regressiva de IR.
 */
export function calculateFixedIncomeValuation(
  asset: Asset,
  investedValue: number,
  rates: FixedIncomeRates,
  startDate?: string,
  asOfDate?: string
): FixedIncomeValuation {
  const refEnd = asOfDate || todayISO();
  const refStart = startDate || asset.issueDate || refEnd;
  const effectiveEnd =
    asset.maturityDate && asset.maturityDate < refEnd ? asset.maturityDate : refEnd;

  const daysElapsed = daysBetween(refStart, effectiveEnd);
  const businessDaysElapsed = Math.max(0, Math.round(daysElapsed * (252 / 365)));
  const effectiveAnnualRate = calculateEffectiveAnnualRate(asset, rates);

  const factor = Math.pow(1 + effectiveAnnualRate / 100, businessDaysElapsed / 252);
  const grossValue = investedValue * factor;
  const grossProfit = Math.max(0, grossValue - investedValue);
  const taxRate = getRegressiveIRRate(daysElapsed, Boolean(asset.taxExempt));
  const taxAmount = grossProfit * taxRate;
  const netValue = grossValue - taxAmount;
  const netProfit = netValue - investedValue;
  const netReturnPercent = investedValue > 0 ? (netProfit / investedValue) * 100 : 0;

  return {
    investedValue,
    grossValue,
    grossProfit,
    taxRate,
    taxAmount,
    netValue,
    netProfit,
    netReturnPercent,
    effectiveAnnualRate,
    daysElapsed,
    businessDaysElapsed,
  };
}
