import { Dividend, DividendType } from '../types';
import { daysBetween } from './formatters';

export type DividendCandidate = Omit<Dividend, 'id'>;

function typesCompatible(a: DividendType, b: DividendType): boolean {
  if (a === b) return true;
  // Investidor10 often labels FII payouts as "Dividendos" while B3 labels them "Rendimento"
  const pair = new Set<DividendType>([a, b]);
  return pair.has('Dividendo') && pair.has('Rendimento');
}

function valuesMatch(a: number, b: number, checkJcpTax: boolean): boolean {
  const tol = Math.max(0.05, Math.max(a, b) * 0.035);
  if (Math.abs(a - b) <= tol) return true;
  if (checkJcpTax) {
    // Handle gross vs net (15% IRRF on JCP) reconciliation between market feeds and B3 net sheets
    if (Math.abs(a - b * 0.85) <= tol) return true;
    if (Math.abs(a * 0.85 - b) <= tol) return true;
  }
  return false;
}

function absDaysDiff(isoA: string, isoB: string): number {
  const a = new Date(isoA.slice(0, 10) + 'T00:00:00Z').getTime();
  const b = new Date(isoB.slice(0, 10) + 'T00:00:00Z').getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999999;
  return Math.abs(Math.round((a - b) / 86_400_000));
}

export function buildDividendEventKey(params: {
  asset_id: string;
  dataCom?: string;
  date: string;
  type: DividendType;
  perShare?: number;
  grossPerShare?: number;
}): string {
  const refDate = params.dataCom || params.date;
  const refRate = Number(params.grossPerShare ?? params.perShare ?? 0);
  return `${params.asset_id}|p:${params.date}|dc:${refDate}|${params.type}|ps:${refRate.toFixed(4)}`;
}

/**
 * Multi-layer duplicate matcher preventing duplicate dividends across:
 * - Repeated auto-captures (past & future)
 * - B3 Excel imports ("Proventos Recebidos" / "Movimentação")
 * - Manual entries
 * - Future dividends whose share quantity changed before Data Com
 * Preserves multi-installment dividends with the same Data Com & rate (e.g. Petrobras parcelamento)
 * as well as distinct tranches paid on the same date (e.g. Dividendo + JCP on the same day).
 */
export function findMatchingDividend(
  existingList: Dividend[],
  candidate: DividendCandidate,
  consumedIds?: Set<string>
): Dividend | null {
  const pool = existingList.filter((e) => e.asset_id === candidate.asset_id && !consumedIds?.has(e.id));
  if (pool.length === 0) return null;

  const isJcp = (a: DividendType, b: DividendType) => a === 'JCP' || b === 'JCP';

  // Layer 1: Exact canonical eventKey match (100% idempotent even when quantity/value changes before Data Com)
  if (candidate.eventKey) {
    const byKey = pool.find((e) => e.eventKey && e.eventKey === candidate.eventKey);
    if (byKey) return byKey;
  }

  // Layer 2: Same Data Com + same payment date (within ±3 days) + compatible type + matching perShare/value
  if (candidate.dataCom) {
    const byDataCom = pool.find((e) => {
      if (!e.dataCom || e.dataCom !== candidate.dataCom) return false;
      if (absDaysDiff(e.date, candidate.date) > 3) return false;
      if (!typesCompatible(e.type, candidate.type)) return false;
      if (e.perShare && candidate.perShare) {
        const psTol = Math.max(0.005, Math.max(e.perShare, candidate.perShare) * 0.05);
        if (Math.abs(e.perShare - candidate.perShare) <= psTol) return true;
      }
      return valuesMatch(e.value, candidate.value, isJcp(e.type, candidate.type));
    });
    if (byDataCom) return byDataCom;
  }

  // Layer 3: Same asset + payment date within ±3 days + compatible type + matching value (with 3.5%/R$0.05 or JCP 15% IR tolerance)
  const byPaymentDate = pool.find((e) => {
    if (absDaysDiff(e.date, candidate.date) > 3) return false;
    if (!typesCompatible(e.type, candidate.type)) return false;
    return valuesMatch(e.value, candidate.value, isJcp(e.type, candidate.type));
  });
  if (byPaymentDate) return byPaymentDate;

  // Layer 3b: Legacy Yahoo Ex-Date duplicate match (old auto-capture saved Ex-Date without dataCom)
  if (candidate.dataCom) {
    const legacyExDate = pool.find((e) => {
      if (e.dataCom || e.source === 'manual' || e.source === 'import') return false;
      if (absDaysDiff(e.date, candidate.dataCom!) > 4) return false;
      if (!typesCompatible(e.type, candidate.type)) return false;
      return valuesMatch(e.value, candidate.value, isJcp(e.type, candidate.type));
    });
    if (legacyExDate) return legacyExDate;
  }

  // Layer 4: Reconcile an official B3 import against an earlier auto-captured future stock dividend
  // whose payment date was anticipated (requires known dataCom <= paymentDate and non-FII type so monthly FIIs never collide)
  if (candidate.source === 'import' && candidate.type !== 'Rendimento') {
    const anticipated = pool.find((e) => {
      if (e.source !== 'auto' || !e.dataCom || e.type === 'Rendimento') return false;
      if (!typesCompatible(e.type, candidate.type)) return false;
      if (!valuesMatch(e.value, candidate.value, isJcp(e.type, candidate.type))) return false;
      if (e.date <= candidate.date) return false;
      if (daysBetween(candidate.date, e.date) > 45) return false;
      if (e.dataCom > candidate.date) return false;
      return true;
    });
    if (anticipated) return anticipated;
  }

  return null;
}

export interface ReconcileResult {
  toInsert: DividendCandidate[];
  toUpdate: Dividend[];
  skippedDuplicates: number;
  newFutureCount: number;
  newPastCount: number;
  updatedFutureCount: number;
}

/**
 * Reconciles auto-captured dividends (both past & future) against existing portfolio dividends.
 * - Never duplicates an existing dividend (manual, imported, or auto).
 * - Never overwrites manual or imported dividends.
 * - Updates existing future auto-captured dividends in place if projected value changed
 *   (e.g., user bought more shares before Data Com), and upgrades legacy Ex-Date rows to real Payment Date.
 */
export function reconcileAutoDividends(
  existing: Dividend[],
  candidates: DividendCandidate[],
  today: string
): ReconcileResult {
  const toInsert: DividendCandidate[] = [];
  const toUpdate: Dividend[] = [];
  let skippedDuplicates = 0;
  let newFutureCount = 0;
  let newPastCount = 0;
  let updatedFutureCount = 0;

  // Deduplicate candidates internally first by exact eventKey (or asset+date+type+value)
  const uniqueCandidates: DividendCandidate[] = [];
  const seenCandidateKeys = new Set<string>();
  for (const c of candidates) {
    const k = c.eventKey || `${c.asset_id}|${c.date}|${c.type}|${c.value.toFixed(2)}`;
    if (seenCandidateKeys.has(k)) continue;
    seenCandidateKeys.add(k);
    uniqueCandidates.push(c);
  }

  // Group candidates by asset_id + date to detect summed-tranche matches against B3 Excel imports
  const groupedByAssetDate = new Map<string, DividendCandidate[]>();
  for (const c of uniqueCandidates) {
    const k = `${c.asset_id}|${c.date}`;
    const arr = groupedByAssetDate.get(k) || [];
    arr.push(c);
    groupedByAssetDate.set(k, arr);
  }

  const coveredBySum = new Set<DividendCandidate>();
  for (const [, group] of groupedByAssetDate.entries()) {
    if (group.length < 2) continue;
    const assetId = group[0].asset_id;
    const payDate = group[0].date;
    const sumVal = group.reduce((s, item) => s + item.value, 0);
    const hasSummedExisting = existing.some(
      (e) =>
        e.asset_id === assetId &&
        absDaysDiff(e.date, payDate) <= 3 &&
        valuesMatch(e.value, sumVal, group.some((g) => g.type === 'JCP') || e.type === 'JCP')
    );
    if (hasSummedExisting) {
      for (const item of group) coveredBySum.add(item);
    }
  }

  const consumedExistingIds = new Set<string>();

  for (const cand of uniqueCandidates) {
    if (coveredBySum.has(cand)) {
      skippedDuplicates += 1;
      continue;
    }

    const match = findMatchingDividend(existing, cand, consumedExistingIds);
    if (match) {
      consumedExistingIds.add(match.id);

      const isLegacyExDateUpgrade =
        !match.dataCom &&
        Boolean(cand.dataCom) &&
        match.source !== 'manual' &&
        match.source !== 'import' &&
        absDaysDiff(match.date, cand.dataCom!) <= 4;

      // Allow in-place update for future auto dividends or legacy Ex-Date rows
      const isEditableFutureAuto = match.source === 'auto' && (match.date > today || cand.date > today);
      if (isEditableFutureAuto || isLegacyExDateUpgrade) {
        const changed =
          match.date !== cand.date ||
          Math.abs(match.value - cand.value) >= 0.01 ||
          (cand.dataCom && match.dataCom !== cand.dataCom) ||
          (cand.perShare && match.perShare !== cand.perShare) ||
          (cand.eventKey && match.eventKey !== cand.eventKey);
        if (changed) {
          toUpdate.push({
            ...match,
            date: cand.date,
            type: cand.type,
            value: cand.value,
            dataCom: cand.dataCom ?? match.dataCom,
            perShare: cand.perShare ?? match.perShare,
            eventKey: cand.eventKey ?? match.eventKey,
            source: 'auto',
          });
          updatedFutureCount += 1;
          continue;
        }
      }

      skippedDuplicates += 1;
      continue;
    }

    // Fresh non-duplicate dividend
    toInsert.push(cand);
    if (cand.date > today) newFutureCount += 1;
    else newPastCount += 1;
  }

  return {
    toInsert,
    toUpdate,
    skippedDuplicates,
    newFutureCount,
    newPastCount,
    updatedFutureCount,
  };
}

/**
 * Reconciles Excel/CSV imported dividends against existing dividends.
 * - If an imported row matches an existing 'auto' record, upgrades it in place with official B3 data (no duplicate).
 * - If it matches an existing 'import' or 'manual' record, skips it as duplicate.
 */
export function reconcileImportedDividends(
  existing: Dividend[],
  candidates: DividendCandidate[]
): { toInsert: DividendCandidate[]; toUpdate: Dividend[]; skippedDuplicates: number } {
  const toInsert: DividendCandidate[] = [];
  const toUpdate: Dividend[] = [];
  let skippedDuplicates = 0;

  const consumedExistingIds = new Set<string>();
  const workingPool: Dividend[] = [...existing];

  for (const cand of candidates) {
    const match = findMatchingDividend(workingPool, cand, consumedExistingIds);
    if (match) {
      consumedExistingIds.add(match.id);
      if (match.source === 'auto') {
        // Reconcile projected auto record with official B3 paid record in place
        toUpdate.push({
          ...match,
          date: cand.date,
          type: cand.type,
          value: cand.value,
          perShare: cand.perShare ?? match.perShare,
          source: 'import',
        });
      } else {
        skippedDuplicates += 1;
      }
      continue;
    }

    toInsert.push(cand);
    workingPool.push({ ...cand, id: `tmp_imp_${workingPool.length}` });
  }

  return { toInsert, toUpdate, skippedDuplicates };
}

/**
 * Detects duplicate dividend records already present in storage, including:
 * - Same asset + payment date (±3 days) + compatible type + matching value
 * - Legacy Yahoo Ex-Date rows (without dataCom) duplicating a real Payment Date row (with dataCom)
 * Returns the IDs of the redundant copies to delete while preserving the highest-quality record.
 */
export function findDuplicateDividendIds(dividends: Dividend[]): string[] {
  const score = (d: Dividend) => {
    let s = 0;
    if (d.source === 'import') s += 40;
    if (d.source === 'manual') s += 30;
    if (d.dataCom) s += 20;
    if (d.eventKey) s += 10;
    if (d.perShare) s += 5;
    return s;
  };

  // Sort best-quality records first so we keep them and mark weaker copies as redundant
  const sorted = dividends.slice().sort((a, b) => score(b) - score(a) || b.date.localeCompare(a.date));
  const kept: Dividend[] = [];
  const duplicateIds: string[] = [];

  for (const item of sorted) {
    const isJcp = (t1: DividendType, t2: DividendType) => t1 === 'JCP' || t2 === 'JCP';
    const dupOf = kept.find((k) => {
      if (k.asset_id !== item.asset_id) return false;
      if (!typesCompatible(k.type, item.type)) return false;
      if (!valuesMatch(k.value, item.value, isJcp(k.type, item.type))) return false;

      // Exact eventKey match
      if (k.eventKey && item.eventKey && k.eventKey === item.eventKey) return true;

      // Same payment date (±3 days)
      if (absDaysDiff(k.date, item.date) <= 3) return true;

      // Legacy Ex-Date copy (item has no dataCom and its date falls right on k.dataCom ±4 days)
      if (!item.dataCom && k.dataCom && absDaysDiff(item.date, k.dataCom) <= 4) return true;

      return false;
    });

    if (dupOf) {
      duplicateIds.push(item.id);
    } else {
      kept.push(item);
    }
  }

  return duplicateIds;
}
