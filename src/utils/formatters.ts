import { AssetCurrency } from '../types';

export function formatCurrency(
  value: number,
  currency: AssetCurrency = 'BRL',
  hideValues = false
): string {
  if (hideValues) return currency === 'USD' ? 'US$ •••••' : 'R$ •••••';
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatCompactCurrency(
  value: number,
  currency: AssetCurrency = 'BRL',
  hideValues = false
): string {
  if (hideValues) return currency === 'USD' ? 'US$ •••' : 'R$ •••';
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = currency === 'USD' ? 'US$ ' : 'R$ ';
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${prefix}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${prefix}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${prefix}${(abs / 1_000).toFixed(1)}k`;
  return formatCurrency(safe, currency, false);
}

export function formatMillions(valueInMillions: number, hideValues = false): string {
  if (hideValues) return 'R$ •••';
  const safe = Number.isFinite(valueInMillions) ? valueInMillions : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1000) return `${sign}R$ ${(abs / 1000).toFixed(2)} bi`;
  return `${sign}R$ ${abs.toFixed(1)} mi`;
}

export function formatPercent(value: number, decimals = 2, showSign = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = showSign && safe > 0 ? '+' : '';
  return `${sign}${safe.toFixed(decimals).replace('.', ',')}%`;
}

export function formatNumber(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatQuantity(qty: number): string {
  const safe = Number.isFinite(qty) ? qty : 0;
  if (Math.abs(safe - Math.round(safe)) < 1e-6) {
    return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(safe);
  }
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(safe);
}

export function formatDateBR(isoDate?: string): string {
  if (!isoDate) return '—';
  const clean = isoDate.slice(0, 10);
  const [y, m, d] = clean.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function daysBetween(startISO: string, endISO: string): number {
  const s = new Date(startISO.slice(0, 10) + 'T00:00:00Z').getTime();
  const e = new Date(endISO.slice(0, 10) + 'T00:00:00Z').getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
  return Math.max(0, Math.round((e - s) / 86_400_000));
}
