import type { AssetCategory, FixedIncomeIndexer, PluggyInvestmentGroup } from '../src/types/index.js';

const PLUGGY_API_BASE = 'https://api.pluggy.ai';
const API_KEY_TTL_MS = 105 * 60 * 1000; // Pluggy API key expires after 120 min; refresh at 105 min

let cachedApiKey: { key: string; expiresAt: number } | null = null;

export interface PluggyConfiguredItem {
  itemId: string;
  label?: string;
  source: 'env' | 'app';
}

export interface PluggyItemSummary {
  itemId: string;
  label?: string;
  source: 'env' | 'app';
  institutionName: string;
  connectorImageUrl?: string;
  status: string;
  lastUpdatedAt?: string;
  investmentCount: number;
  error?: string;
}

export interface PluggyNormalizedInvestment {
  id: string;
  itemId: string;
  institutionName: string;
  status: string; // ACTIVE | PENDING | TOTAL_WITHDRAWAL
  pluggyType: string;
  pluggySubtype: string;
  group: PluggyInvestmentGroup;
  ticker: string;
  name: string;
  currency: 'BRL' | 'USD';
  quantity: number;
  unitPrice: number;
  balance: number;
  amountOriginal: number;
  amountGross: number;
  taxes: number;
  issueDate?: string; // YYYY-MM-DD (acquisition date for FIXED_INCOME/COE)
  dueDate?: string; // YYYY-MM-DD
  issuer?: string;
  indexer?: FixedIncomeIndexer;
  indexerRate?: number;
  rateLabel?: string;
  taxExempt?: boolean;
  isFixedUnitPosition: boolean; // true for CDB/LCI/LCA/Fundos without share units
  suggestedCategory: AssetCategory;
  suggestedType: string;
  likelyEmergencyReserve: boolean;
  code?: string;
  isin?: string;
}

export interface PluggyServerStatus {
  configuredViaEnv: boolean;
  envItems: PluggyConfiguredItem[];
}

export interface PluggyPreviewResponse {
  ok: boolean;
  fetchedAt: string;
  items: PluggyItemSummary[];
  investments: PluggyNormalizedInvestment[];
  warnings: string[];
  error?: string;
}

function parseItemIdEntries(raw: string | undefined, source: 'env' | 'app'): PluggyConfiguredItem[] {
  if (!raw) return [];
  const parts = raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: PluggyConfiguredItem[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    let label: string | undefined;
    let itemId = part;

    // Support optional "Apelido:uuid" syntax
    const colonIdx = part.indexOf(':');
    if (colonIdx > 0) {
      const maybeLabel = part.slice(0, colonIdx).trim();
      const maybeId = part.slice(colonIdx + 1).trim();
      if (/^[0-9a-f-]{20,}$/i.test(maybeId)) {
        label = maybeLabel;
        itemId = maybeId;
      }
    }

    const cleanId = itemId.trim();
    if (!cleanId || seen.has(cleanId)) continue;
    seen.add(cleanId);
    out.push({ itemId: cleanId, ...(label ? { label } : {}), source });
  }
  return out;
}

export function getPluggyServerStatus(): PluggyServerStatus {
  const clientId = process.env.PLUGGY_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET?.trim() || '';
  const envItems = parseItemIdEntries(process.env.PLUGGY_ITEM_IDS, 'env');
  return {
    configuredViaEnv: Boolean(clientId && clientSecret),
    envItems,
  };
}

async function getPluggyApiKey(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedApiKey && Date.now() < cachedApiKey.expiresAt) {
    return cachedApiKey.key;
  }

  const clientId = process.env.PLUGGY_CLIENT_ID?.trim();
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    throw new Error(
      'Credenciais do Pluggy não configuradas no Render. Cadastre PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET nas variáveis de ambiente.'
    );
  }

  const resp = await fetch(`${PLUGGY_API_BASE}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    if (resp.status === 401 || resp.status === 403) {
      throw new Error('Falha na autenticação Pluggy (Client ID ou Client Secret inválidos).');
    }
    throw new Error(`Erro ao autenticar na API do Pluggy (HTTP ${resp.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await resp.json()) as { apiKey?: string };
  if (!data?.apiKey) {
    throw new Error('A API do Pluggy não retornou uma apiKey válida.');
  }

  cachedApiKey = {
    key: data.apiKey,
    expiresAt: Date.now() + API_KEY_TTL_MS,
  };
  return data.apiKey;
}

async function pluggyGet<T = any>(pathWithQuery: string, retryOn401 = true): Promise<T> {
  const apiKey = await getPluggyApiKey(false);
  const url = pathWithQuery.startsWith('http') ? pathWithQuery : `${PLUGGY_API_BASE}${pathWithQuery}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-API-KEY': apiKey,
    },
    signal: AbortSignal.timeout(25_000),
  });

  if (resp.status === 401 && retryOn401) {
    await getPluggyApiKey(true);
    return pluggyGet<T>(pathWithQuery, false);
  }

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`Pluggy HTTP ${resp.status}: ${errText.slice(0, 220)}`) as Error & { status?: number };
    err.status = resp.status;
    throw err;
  }

  return (await resp.json()) as T;
}

async function fetchItemInvestmentsRaw(itemId: string): Promise<any[]> {
  const all: any[] = [];
  try {
    // Primary: Pluggy v2 cursor-paginated endpoint
    let path = `/v2/investments?itemId=${encodeURIComponent(itemId)}`;
    for (let pageGuard = 0; pageGuard < 20; pageGuard++) {
      const data = await pluggyGet<{ results?: any[]; next?: string | null }>(path);
      if (Array.isArray(data?.results)) {
        all.push(...data.results);
      }
      if (!data?.next) break;
      path = data.next.startsWith('/')
        ? data.next
        : data.next.startsWith('?')
        ? `/v2/investments${data.next}`
        : `/v2/investments?${data.next}`;
    }
    return all;
  } catch (err: any) {
    // Graceful fallback to v1 page endpoint only if v2 returns 404/405
    if (err?.status !== 404 && err?.status !== 405) throw err;
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= 20) {
      const data = await pluggyGet<{ results?: any[]; totalPages?: number }>(
        `/investments?itemId=${encodeURIComponent(itemId)}&page=${page}&pageSize=500`
      );
      if (Array.isArray(data?.results)) all.push(...data.results);
      totalPages = Number(data?.totalPages || 1);
      page += 1;
    }
    return all;
  }
}

function toIsoDate(raw: unknown): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}

function toFiniteNum(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function cleanB3Ticker(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/\.SA$/, '')
    .replace(/[^A-Z0-9.-]/g, '');
  if (/^[A-Z]{4}\d{1,2}F$/.test(cleaned)) {
    return cleaned.slice(0, -1);
  }
  return cleaned;
}

function slugToken(str: string, maxLen = 8): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, maxLen);
}

function buildTesouroTickerFromName(name: string, dueDate?: string): string {
  const upper = name.toUpperCase();
  const year = dueDate?.slice(0, 4) || (upper.match(/\b(20\d{2})\b/)?.[1] ?? '');
  const hasJuros = upper.includes('JUROS');
  const short = upper.includes('SELIC')
    ? 'SELIC'
    : upper.includes('RENDA')
    ? 'RENDA'
    : upper.includes('EDUCA')
    ? 'EDUCA'
    : upper.includes('IPCA')
    ? 'IPCA'
    : upper.includes('IGPM')
    ? 'IGPM'
    : 'PRE';
  return `TESOURO-${short}${hasJuros ? '-JS' : ''}${year ? `-${year}` : ''}`;
}

function detectPluggyGroup(rawType: string, rawSubtype: string, name: string, code: string): PluggyInvestmentGroup {
  const type = rawType.toUpperCase();
  const subtype = rawSubtype.toUpperCase();
  const upperName = name.toUpperCase();
  const upperCode = code.toUpperCase();

  if (type === 'FIXED_INCOME') {
    if (subtype === 'TREASURY' || upperName.includes('TESOURO')) return 'tesouro';
    return 'renda_fixa';
  }
  if (type === 'ETF' || subtype === 'ETF') return 'etfs_bdrs';
  if (type === 'EQUITY') {
    if (subtype === 'REAL_ESTATE_FUND' || upperName.includes('FII ') || upperName.includes('FUNDO IMOBILI')) {
      return 'fiis';
    }
    if (subtype === 'BDR' || /^[A-Z]{4}3[2345]$/.test(upperCode)) {
      return 'etfs_bdrs';
    }
    if (subtype === 'STOCK' || /^[A-Z]{4}\d{1,2}$/.test(upperCode)) {
      return 'acoes';
    }
    return 'acoes';
  }
  if (type === 'MUTUAL_FUND') {
    if (subtype === 'FI_INFRA' || subtype === 'FI_AGRO' || subtype === 'REAL_ESTATE_FUND') {
      return 'fiis';
    }
    return 'fundos';
  }
  if (type === 'SECURITY' || subtype === 'RETIREMENT' || subtype === 'PGBL' || subtype === 'VGBL') {
    return 'previdencia';
  }
  return 'outros';
}

function parseIndexerAndRate(raw: any): {
  indexer?: FixedIncomeIndexer;
  indexerRate?: number;
  rateLabel?: string;
} {
  const rt = String(raw?.rateType || '').toUpperCase();
  const rate = raw?.rate !== null && raw?.rate !== undefined ? Number(raw.rate) : null;
  const fixedAnnualRate =
    raw?.fixedAnnualRate !== null && raw?.fixedAnnualRate !== undefined ? Number(raw.fixedAnnualRate) : null;
  const upperName = String(raw?.name || '').toUpperCase();

  if (rt === 'CDI' || upperName.includes('CDI')) {
    const pct = rate !== null && Number.isFinite(rate) && rate > 0 ? rate : 100;
    const spread = fixedAnnualRate && Number.isFinite(fixedAnnualRate) && fixedAnnualRate > 0 ? fixedAnnualRate : 0;
    const label = spread > 0 ? `${pct}% CDI + ${spread.toFixed(2).replace('.', ',')}%` : `${pct}% CDI`;
    return { indexer: 'CDI', indexerRate: pct, rateLabel: label };
  }
  if (rt === 'IPCA' || upperName.includes('IPCA')) {
    const spread =
      fixedAnnualRate !== null && Number.isFinite(fixedAnnualRate) && fixedAnnualRate > 0
        ? fixedAnnualRate
        : rate !== null && Number.isFinite(rate) && rate > 0 && rate < 40
        ? rate
        : 6;
    return { indexer: 'IPCA', indexerRate: spread, rateLabel: `IPCA + ${spread.toFixed(2).replace('.', ',')}%` };
  }
  if (rt === 'SELIC' || upperName.includes('SELIC')) {
    const spread =
      fixedAnnualRate !== null && Number.isFinite(fixedAnnualRate) && fixedAnnualRate > 0 ? fixedAnnualRate : 0;
    return {
      indexer: 'SELIC',
      indexerRate: spread,
      rateLabel: spread > 0 ? `SELIC + ${spread.toFixed(2).replace('.', ',')}%` : '100% SELIC',
    };
  }
  if (fixedAnnualRate !== null && Number.isFinite(fixedAnnualRate) && fixedAnnualRate > 0) {
    return {
      indexer: 'PRE',
      indexerRate: fixedAnnualRate,
      rateLabel: `${fixedAnnualRate.toFixed(2).replace('.', ',')}% a.a.`,
    };
  }
  if (rate !== null && Number.isFinite(rate) && rate > 0) {
    return {
      indexer: rate > 30 ? 'CDI' : 'PRE',
      indexerRate: rate,
      rateLabel: rate > 30 ? `${rate}% CDI` : `${rate.toFixed(2).replace('.', ',')}% a.a.`,
    };
  }
  return {};
}

function normalizeInvestment(raw: any, itemId: string, institutionName: string): PluggyNormalizedInvestment {
  const id = String(raw?.id || `${itemId}_${Math.random().toString(36).slice(2, 8)}`);
  const pluggyType = String(raw?.type || 'OTHER').toUpperCase();
  const pluggySubtype = String(raw?.subtype || 'OTHER').toUpperCase();
  const name = String(raw?.name || raw?.code || 'Investimento Pluggy').trim();
  const rawCode = raw?.code ? String(raw.code).trim() : '';
  const dueDate = toIsoDate(raw?.dueDate);
  const purchaseDate = toIsoDate(raw?.purchaseDate);
  const issueDate = toIsoDate(raw?.issueDate);
  const issuer = raw?.issuer ? String(raw.issuer).trim() : undefined;
  const currency: 'BRL' | 'USD' = String(raw?.currencyCode || 'BRL').toUpperCase() === 'USD' ? 'USD' : 'BRL';
  const status = String(raw?.status || 'ACTIVE').toUpperCase();

  const group = detectPluggyGroup(pluggyType, pluggySubtype, name, rawCode);

  const balance = toFiniteNum(raw?.balance, 0);
  const amountGross = toFiniteNum(raw?.amount, balance);
  const amountOriginal = toFiniteNum(raw?.amountOriginal, amountGross > 0 ? amountGross : balance);
  const taxes = toFiniteNum(raw?.taxes, 0) + toFiniteNum(raw?.taxes2, 0);
  const rawQty = raw?.quantity !== null && raw?.quantity !== undefined ? toFiniteNum(raw.quantity, 0) : 0;
  const rawVal = raw?.value !== null && raw?.value !== undefined ? toFiniteNum(raw.value, 0) : 0;

  // Determine clean ticker
  let ticker = '';
  if (group === 'acoes' || group === 'fiis' || group === 'etfs_bdrs') {
    if (rawCode) {
      ticker = cleanB3Ticker(rawCode);
    } else {
      const m = name.toUpperCase().match(/\b([A-Z]{4}\d{1,2})\b/);
      ticker = m ? m[1] : slugToken(name, 10) || id.slice(0, 8).toUpperCase();
    }
  } else if (group === 'tesouro') {
    ticker = buildTesouroTickerFromName(name, dueDate);
  } else {
    const shortId = id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
    const prefix =
      group === 'renda_fixa'
        ? slugToken(pluggySubtype !== 'OTHER' ? pluggySubtype : 'RF', 6) || 'RF'
        : group === 'fundos'
        ? 'FDO'
        : group === 'previdencia'
        ? 'PREV'
        : 'INV';
    const issuerSlug = slugToken(issuer || name, 7);
    const yearSlug = dueDate ? dueDate.slice(0, 4) : '';
    ticker = [prefix, issuerSlug, yearSlug || shortId].filter(Boolean).join('-');
  }

  // Quantity & Unit Price logic
  const isEquityLike = group === 'acoes' || group === 'fiis' || group === 'etfs_bdrs';
  const hasRealUnits = rawQty > 0 && (isEquityLike || group === 'tesouro' || (rawVal > 0 && Math.abs(rawQty * rawVal - (amountGross || balance)) <= Math.max(5, balance * 0.15)));
  const isFixedUnitPosition = !hasRealUnits;

  const quantity = hasRealUnits ? rawQty : balance > 0 || amountOriginal > 0 ? 1 : 0;
  const unitPrice = hasRealUnits
    ? rawVal > 0
      ? rawVal
      : quantity > 0
      ? (balance > 0 ? balance : amountGross) / quantity
      : 0
    : balance > 0
    ? balance
    : amountOriginal;

  // Indexer & Tax Exempt for fixed income
  const { indexer, indexerRate, rateLabel } =
    group === 'renda_fixa' || group === 'tesouro' ? parseIndexerAndRate(raw) : {};
  const upperName = name.toUpperCase();
  const taxExempt =
    raw?.taxExempt === true ||
    ['LCI', 'LCA', 'CRI', 'CRA'].includes(pluggySubtype) ||
    upperName.includes('LCI') ||
    upperName.includes('LCA') ||
    upperName.includes('CRI ') ||
    upperName.includes('CRA ') ||
    (pluggySubtype === 'DEBENTURES' && upperName.includes('INCENTIV'));

  const likelyEmergencyReserve =
    (group === 'renda_fixa' || group === 'tesouro') &&
    (upperName.includes('CAIXINHA') ||
      upperName.includes('COFRINHO') ||
      upperName.includes('LIQUIDEZ DI') ||
      upperName.includes('LIQ DI') ||
      upperName.includes('RESERVA') ||
      (group === 'tesouro' && upperName.includes('SELIC')));

  let suggestedCategory: AssetCategory = 'Renda Fixa';
  let suggestedType = 'Renda Fixa';

  if (group === 'acoes') {
    suggestedCategory = currency === 'USD' ? 'Exterior' : 'Ações';
    suggestedType = currency === 'USD' ? 'Stock' : 'Ação';
  } else if (group === 'fiis') {
    suggestedCategory = 'FIIs';
    suggestedType = 'FII';
  } else if (group === 'etfs_bdrs') {
    suggestedCategory = currency === 'USD' || pluggySubtype === 'BDR' ? 'Exterior' : 'Ações';
    suggestedType = pluggySubtype === 'BDR' ? 'BDR' : 'ETF';
  } else if (group === 'tesouro') {
    suggestedCategory = 'Renda Fixa';
    suggestedType = 'Tesouro Direto';
  } else if (group === 'renda_fixa') {
    suggestedCategory = 'Renda Fixa';
    suggestedType =
      pluggySubtype && pluggySubtype !== 'OTHER' ? pluggySubtype : 'CDB';
  } else if (group === 'fundos') {
    suggestedCategory = pluggySubtype === 'STOCK_FUND' ? 'Ações' : 'Renda Fixa';
    suggestedType = 'Fundo';
  } else if (group === 'previdencia') {
    suggestedCategory = 'Renda Fixa';
    suggestedType = 'Previdência';
  } else {
    suggestedCategory = 'Renda Fixa';
    suggestedType = pluggySubtype !== 'OTHER' ? pluggySubtype : 'Outros';
  }

  // Only FIXED_INCOME / COE use issueDate as true position open date per Pluggy docs
  const effectiveOpenDate =
    purchaseDate ||
    (pluggyType === 'FIXED_INCOME' || pluggyType === 'COE' ? issueDate : undefined);

  return {
    id,
    itemId,
    institutionName,
    status,
    pluggyType,
    pluggySubtype,
    group,
    ticker,
    name,
    currency,
    quantity,
    unitPrice,
    balance,
    amountOriginal,
    amountGross,
    taxes,
    ...(effectiveOpenDate ? { issueDate: effectiveOpenDate } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(issuer ? { issuer } : {}),
    ...(indexer ? { indexer } : {}),
    ...(indexerRate !== undefined ? { indexerRate } : {}),
    ...(rateLabel ? { rateLabel } : {}),
    ...(group === 'renda_fixa' || group === 'tesouro' ? { taxExempt } : {}),
    isFixedUnitPosition,
    suggestedCategory,
    suggestedType,
    likelyEmergencyReserve,
    ...(rawCode ? { code: rawCode } : {}),
    ...(raw?.isin ? { isin: String(raw.isin) } : {}),
  };
}

export async function fetchPluggyInvestmentsPreview(extraItemsInput?: Array<{ itemId: string; label?: string }>): Promise<PluggyPreviewResponse> {
  const fetchedAt = new Date().toISOString();
  const status = getPluggyServerStatus();

  if (!status.configuredViaEnv) {
    return {
      ok: false,
      fetchedAt,
      items: [],
      investments: [],
      warnings: [],
      error:
        'Integração Pluggy ainda não configurada no Render. Cadastre PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS nas variáveis de ambiente.',
    };
  }

  // Merge env items + app extra items (deduplicated by itemId)
  const mergedItems: PluggyConfiguredItem[] = [...status.envItems];
  const seenIds = new Set(mergedItems.map((i) => i.itemId));
  for (const extra of extraItemsInput || []) {
    const cleanId = String(extra?.itemId || '').trim();
    if (!cleanId || seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    mergedItems.push({
      itemId: cleanId,
      ...(extra.label?.trim() ? { label: extra.label.trim() } : {}),
      source: 'app',
    });
  }

  if (mergedItems.length === 0) {
    return {
      ok: false,
      fetchedAt,
      items: [],
      investments: [],
      warnings: [],
      error:
        'Nenhum Item ID do Pluggy informado. Cadastre PLUGGY_ITEM_IDS no Render ou adicione um Item ID manualmente abaixo.',
    };
  }

  const itemSummaries: PluggyItemSummary[] = [];
  const allInvestments: PluggyNormalizedInvestment[] = [];
  const warnings: string[] = [];

  // Ensure auth succeeds first so we fail fast with a clear error message if credentials are invalid
  try {
    await getPluggyApiKey(false);
  } catch (err: any) {
    return {
      ok: false,
      fetchedAt,
      items: [],
      investments: [],
      warnings: [],
      error: err?.message || 'Erro ao autenticar na API do Pluggy.',
    };
  }

  for (const cfg of mergedItems) {
    let institutionName = cfg.label || 'Pluggy';
    let connectorImageUrl: string | undefined;
    let itemStatus = 'UNKNOWN';
    let lastUpdatedAt: string | undefined;

    try {
      const itemData = await pluggyGet<any>(`/items/${encodeURIComponent(cfg.itemId)}`);
      const connName = itemData?.connector?.name ? String(itemData.connector.name).trim() : '';
      institutionName = cfg.label || connName || 'Pluggy';
      connectorImageUrl = itemData?.connector?.imageUrl || undefined;
      itemStatus = String(itemData?.status || 'UPDATED');
      lastUpdatedAt = itemData?.lastUpdatedAt || itemData?.updatedAt || undefined;

      if (itemStatus === 'LOGIN_ERROR' || itemStatus === 'OUTDATED') {
        warnings.push(
          `Conexão "${institutionName}" está com status ${itemStatus} no Pluggy. Atualize a autorização no Pluggy Passport para dados mais recentes.`
        );
      }

      const rawInvestments = await fetchItemInvestmentsRaw(cfg.itemId);
      const normalized = rawInvestments.map((inv) => normalizeInvestment(inv, cfg.itemId, institutionName));

      allInvestments.push(...normalized);
      itemSummaries.push({
        itemId: cfg.itemId,
        ...(cfg.label ? { label: cfg.label } : {}),
        source: cfg.source,
        institutionName,
        ...(connectorImageUrl ? { connectorImageUrl } : {}),
        status: itemStatus,
        ...(lastUpdatedAt ? { lastUpdatedAt } : {}),
        investmentCount: normalized.length,
      });
    } catch (err: any) {
      const msg = err?.message || 'Falha ao consultar item no Pluggy.';
      warnings.push(`Item ${cfg.label || cfg.itemId.slice(0, 8)}...: ${msg}`);
      itemSummaries.push({
        itemId: cfg.itemId,
        ...(cfg.label ? { label: cfg.label } : {}),
        source: cfg.source,
        institutionName,
        status: 'ERROR',
        investmentCount: 0,
        error: msg,
      });
    }
  }

  return {
    ok: true,
    fetchedAt,
    items: itemSummaries,
    investments: allInvestments,
    warnings,
  };
}

export interface PluggyTransactionTarget {
  id: string;
  ticker: string;
  name: string;
  institutionName: string;
  isFixedUnitPosition: boolean;
  unitPrice: number;
}

export interface PluggyNormalizedTransaction {
  id: string;
  investmentId: string;
  ticker: string;
  assetName: string;
  institutionName: string;
  date: string; // YYYY-MM-DD (operation date)
  tradeDate?: string; // YYYY-MM-DD (settlement date)
  type: 'buy' | 'sell';
  rawType: string;
  movementType: string;
  quantity: number;
  price: number;
  amount: number;
  costs: number;
  description?: string;
  brokerageNumber?: string;
}

export interface PluggyTransactionsResponse {
  ok: boolean;
  fetchedAt: string;
  dateFrom: string;
  dateTo: string;
  transactions: PluggyNormalizedTransaction[];
  perInvestmentCounts: Record<string, number>;
  skippedNonTradeCount: number;
  warnings: string[];
  error?: string;
}

function getTodayIsoUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftMonthsIsoUTC(isoDate: string, monthsDelta: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + monthsDelta, d));
  return dt.toISOString().slice(0, 10);
}

function clampServerDateRange12m(rawFrom?: string, rawTo?: string): { dateFrom: string; dateTo: string } {
  const today = getTodayIsoUTC();
  const minAllowed = shiftMonthsIsoUTC(today, -12);

  const validIso = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  let dateTo = validIso(rawTo) || today;
  if (dateTo > today) dateTo = today;
  if (dateTo < minAllowed) dateTo = minAllowed;

  let dateFrom = validIso(rawFrom) || shiftMonthsIsoUTC(today, -3);
  if (dateFrom < minAllowed) dateFrom = minAllowed;
  if (dateFrom > dateTo) dateFrom = dateTo;

  return { dateFrom, dateTo };
}

function sumPluggyExpenses(expenses: any): number {
  if (!expenses || typeof expenses !== 'object') return 0;
  const fields = [
    'brokerageFee',
    'settlementFee',
    'stockExchangeFee',
    'clearingFee',
    'custodyFee',
    'tradingAssetsNoticeFee',
    'serviceTax',
    'operatingFee',
    'other',
  ];
  let total = 0;
  for (const f of fields) {
    const v = Number(expenses[f]);
    if (Number.isFinite(v) && v > 0) total += v;
  }
  return Number(total.toFixed(2));
}

async function fetchSingleInvestmentTransactionsRaw(
  investmentId: string,
  dateFrom: string,
  dateTo: string
): Promise<any[]> {
  const all: any[] = [];
  const encId = encodeURIComponent(investmentId);

  try {
    let path = `/v2/investments/${encId}/transactions?dateFrom=${encodeURIComponent(dateFrom)}&dateTo=${encodeURIComponent(dateTo)}`;
    for (let pageGuard = 0; pageGuard < 15; pageGuard++) {
      const data = await pluggyGet<{ results?: any[]; next?: string | null }>(path);
      if (Array.isArray(data?.results)) {
        all.push(...data.results);
      }
      if (!data?.next) break;
      path = data.next.startsWith('/')
        ? data.next
        : data.next.startsWith('?')
        ? `/v2/investments/${encId}/transactions${data.next}`
        : `/v2/investments/${encId}/transactions?${data.next}`;
    }
    return all;
  } catch (err: any) {
    if (err?.status !== 404 && err?.status !== 405) throw err;
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= 15) {
      const data = await pluggyGet<{ results?: any[]; totalPages?: number }>(
        `/investments/${encId}/transactions?from=${encodeURIComponent(dateFrom)}&to=${encodeURIComponent(dateTo)}&page=${page}&pageSize=500`
      );
      if (Array.isArray(data?.results)) all.push(...data.results);
      totalPages = Number(data?.totalPages || 1);
      page += 1;
    }
    return all;
  }
}

function normalizePluggyTransaction(
  raw: any,
  target: PluggyTransactionTarget
): PluggyNormalizedTransaction | null {
  const rawType = String(raw?.type || '').toUpperCase();
  const movementType = String(raw?.movementType || '').toUpperCase();

  // Only keep real buy/application and sell/redemption operations (skip TAX, INCOME/dividend, etc.)
  let side: 'buy' | 'sell' | null = null;
  if (rawType === 'BUY') {
    side = 'buy';
  } else if (rawType === 'SELL') {
    side = 'sell';
  } else if (rawType === 'TRANSFER' || rawType === '') {
    if (movementType === 'CREDIT') side = 'buy';
    else if (movementType === 'DEBIT') side = 'sell';
  }
  if (!side) return null;

  const date = toIsoDate(raw?.date) || toIsoDate(raw?.tradeDate);
  if (!date) return null;
  const tradeDate = toIsoDate(raw?.tradeDate);

  const rawQty = Math.abs(toFiniteNum(raw?.quantity, 0));
  const rawVal = Math.abs(toFiniteNum(raw?.value, 0));
  const rawAmount = Math.abs(toFiniteNum(raw?.amount, 0));
  const rawNet = Math.abs(toFiniteNum(raw?.netAmount, 0));
  const totalVal = rawAmount > 0 ? rawAmount : rawNet > 0 ? rawNet : rawQty * rawVal;

  let quantity = 0;
  let price = 0;

  if (!target.isFixedUnitPosition && rawQty > 0) {
    quantity = rawQty;
    price = rawVal > 0 ? rawVal : totalVal > 0 ? totalVal / rawQty : target.unitPrice;
  } else if (rawQty > 0 && rawVal > 0 && Math.abs(rawQty * rawVal - totalVal) <= Math.max(2, totalVal * 0.1)) {
    quantity = rawQty;
    price = rawVal;
  } else if (totalVal > 0) {
    // Fixed income / fund application or redemption reported by monetary amount
    quantity = 1;
    price = totalVal;
  } else if (rawQty > 0 && target.unitPrice > 0) {
    quantity = rawQty;
    price = target.unitPrice;
  }

  if (quantity <= 0 || price <= 0) return null;

  const costs = sumPluggyExpenses(raw?.expenses);
  const txId = String(raw?.id || `${target.id}_${date}_${side}_${quantity}_${price}`);

  return {
    id: txId,
    investmentId: target.id,
    ticker: target.ticker,
    assetName: target.name,
    institutionName: target.institutionName,
    date,
    ...(tradeDate ? { tradeDate } : {}),
    type: side,
    rawType: rawType || (side === 'buy' ? 'BUY' : 'SELL'),
    movementType: movementType || (side === 'buy' ? 'CREDIT' : 'DEBIT'),
    quantity: Number(quantity.toFixed(6)),
    price: Number(price.toFixed(6)),
    amount: Number((totalVal > 0 ? totalVal : quantity * price).toFixed(2)),
    costs,
    ...(raw?.description ? { description: String(raw.description).trim() } : {}),
    ...(raw?.brokerageNumber ? { brokerageNumber: String(raw.brokerageNumber).trim() } : {}),
  };
}

export async function fetchPluggyInvestmentTransactions(params: {
  targets: PluggyTransactionTarget[];
  dateFrom?: string;
  dateTo?: string;
}): Promise<PluggyTransactionsResponse> {
  const fetchedAt = new Date().toISOString();
  const { dateFrom, dateTo } = clampServerDateRange12m(params.dateFrom, params.dateTo);
  const status = getPluggyServerStatus();

  if (!status.configuredViaEnv) {
    return {
      ok: false,
      fetchedAt,
      dateFrom,
      dateTo,
      transactions: [],
      perInvestmentCounts: {},
      skippedNonTradeCount: 0,
      warnings: [],
      error: 'Credenciais do Pluggy não configuradas no Render.',
    };
  }

  const targets = Array.isArray(params.targets) ? params.targets.slice(0, 60) : [];
  if (targets.length === 0) {
    return {
      ok: true,
      fetchedAt,
      dateFrom,
      dateTo,
      transactions: [],
      perInvestmentCounts: {},
      skippedNonTradeCount: 0,
      warnings: [],
    };
  }

  try {
    await getPluggyApiKey(false);
  } catch (err: any) {
    return {
      ok: false,
      fetchedAt,
      dateFrom,
      dateTo,
      transactions: [],
      perInvestmentCounts: {},
      skippedNonTradeCount: 0,
      warnings: [],
      error: err?.message || 'Erro ao autenticar na API do Pluggy.',
    };
  }

  const allTransactions: PluggyNormalizedTransaction[] = [];
  const perInvestmentCounts: Record<string, number> = {};
  const warnings: string[] = [];
  let skippedNonTradeCount = 0;

  // Fetch with concurrency = 4 to keep it fast and gentle on rate limits
  const concurrency = 4;
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      const idx = cursor++;
      const target = targets[idx];
      try {
        const rawList = await fetchSingleInvestmentTransactionsRaw(target.id, dateFrom, dateTo);
        let kept = 0;
        for (const rawTx of rawList) {
          const norm = normalizePluggyTransaction(rawTx, target);
          if (norm) {
            if (norm.date >= dateFrom && norm.date <= dateTo) {
              allTransactions.push(norm);
              kept += 1;
            }
          } else {
            skippedNonTradeCount += 1;
          }
        }
        perInvestmentCounts[target.id] = kept;
      } catch (err: any) {
        perInvestmentCounts[target.id] = 0;
        warnings.push(`${target.ticker}: ${err?.message || 'erro ao ler transações'}`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));

  allTransactions.sort((a, b) => b.date.localeCompare(a.date) || a.ticker.localeCompare(b.ticker));

  return {
    ok: true,
    fetchedAt,
    dateFrom,
    dateTo,
    transactions: allTransactions,
    perInvestmentCounts,
    skippedNonTradeCount,
    warnings,
  };
}

