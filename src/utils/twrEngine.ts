import { PerformancePeriod } from '../types';

export interface TWRDataPoint {
  date: string;
  label: string;
  portfolioValue: number;
  investedCapital: number;
  netCashFlow: number;
  dividendsFlow: number;
  twrIndex: number; // starts at 100
  twrPercent: number;
  twrWithoutDividendsPercent: number;
}

/**
 * Calcula série de Retorno Ponderado pelo Tempo (Time-Weighted Return — TWR)
 * eliminando distorções de aportes e resgates ao encadear subperíodos.
 */
export function computeTWRSeries(
  snapshots: Array<{
    date: string;
    label: string;
    portfolioValue: number;
    investedCapital: number;
    netCashFlow: number;
    dividendsFlow: number;
  }>
): TWRDataPoint[] {
  if (snapshots.length === 0) return [];

  let cumulativeFactorWithDiv = 1;
  let cumulativeFactorNoDiv = 1;
  const result: TWRDataPoint[] = [];

  for (let i = 0; i < snapshots.length; i++) {
    const cur = snapshots[i];
    if (i === 0) {
      result.push({
        ...cur,
        twrIndex: 100,
        twrPercent: 0,
        twrWithoutDividendsPercent: 0,
      });
      continue;
    }

    const prev = snapshots[i - 1];
    const startBase = prev.portfolioValue + Math.max(0, cur.netCashFlow);
    if (startBase > 1) {
      const endWithDiv = cur.portfolioValue + cur.dividendsFlow - Math.min(0, cur.netCashFlow);
      const endNoDiv = cur.portfolioValue - Math.min(0, cur.netCashFlow);

      const periodRetWithDiv = (endWithDiv - startBase) / startBase;
      const periodRetNoDiv = (endNoDiv - startBase) / startBase;

      cumulativeFactorWithDiv *= 1 + Math.max(-0.5, Math.min(0.8, periodRetWithDiv));
      cumulativeFactorNoDiv *= 1 + Math.max(-0.5, Math.min(0.8, periodRetNoDiv));
    }

    result.push({
      ...cur,
      twrIndex: Number((cumulativeFactorWithDiv * 100).toFixed(2)),
      twrPercent: Number(((cumulativeFactorWithDiv - 1) * 100).toFixed(2)),
      twrWithoutDividendsPercent: Number(((cumulativeFactorNoDiv - 1) * 100).toFixed(2)),
    });
  }

  return result;
}

export function getPeriodStartDate(period: PerformancePeriod, now = new Date()): Date {
  const d = new Date(now);
  switch (period) {
    case '30d':
      d.setDate(d.getDate() - 30);
      return d;
    case 'mes':
      return new Date(d.getFullYear(), d.getMonth(), 1);
    case '1ano':
      return new Date(d.getFullYear(), 0, 1);
    case '12m':
      d.setFullYear(d.getFullYear() - 1);
      return d;
    case 'global':
    default:
      return new Date(2015, 0, 1);
  }
}

export function getPeriodLabel(period: PerformancePeriod): string {
  switch (period) {
    case '30d':
      return 'Últimos 30 dias';
    case 'mes':
      return 'Mês Atual';
    case '1ano':
      return 'No Ano (YTD)';
    case '12m':
      return 'Últimos 12 meses';
    case 'global':
      return 'Desde o Início';
  }
}
