import crypto from 'crypto';
import type {
  ElderFundamentoRow,
  ElderFundamentosResponse,
  ElderRadarResponse,
  ElderRadarRow,
} from '../src/types/index.js';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const TOKEN_TTL_MARGIN_MS = 5 * 60 * 1000;
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';

let cachedAccessToken: { token: string; expiresAt: number } | null = null;
let cachedRadar: { data: ElderRadarResponse; ts: number } | null = null;
let cachedFundamentos: { data: ElderFundamentosResponse; ts: number } | null = null;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function normalizePrivateKey(raw?: string): string {
  if (!raw) return '';
  let key = raw.trim();
  // Remove accidental surrounding quotes from env copy-paste
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();
}

function getSheetsEnvConfig() {
  const spreadsheetId = (process.env.GOOGLE_SHEETS_ID || '').trim();
  const serviceAccountEmail = (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  const hasServiceAccount = Boolean(serviceAccountEmail && privateKey);
  return { spreadsheetId, serviceAccountEmail, privateKey, hasServiceAccount };
}

async function getServiceAccountAccessToken(email: string, privateKey: string): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAt - TOKEN_TTL_MARGIN_MS) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: email,
      scope: SHEETS_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  let signature: string;
  try {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedJwt);
    signer.end();
    signature = base64UrlEncode(signer.sign(privateKey));
  } catch (err: any) {
    throw new Error(
      `Chave privada GOOGLE_PRIVATE_KEY inválida. Verifique se a chave completa (incluindo -----BEGIN PRIVATE KEY-----) foi colada corretamente no Render. (${err?.message || 'erro RSA'})`
    );
  }

  const assertion = `${unsignedJwt}.${signature}`;
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(12_000),
  });

  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok || !json?.access_token) {
    throw new Error(
      `Falha na autenticação Google Service Account: ${json?.error_description || json?.error || `HTTP ${resp.status}`}`
    );
  }

  const expiresInMs = (Number(json.expires_in) || 3600) * 1000;
  cachedAccessToken = {
    token: String(json.access_token),
    expiresAt: Date.now() + expiresInMs,
  };
  return cachedAccessToken.token;
}

// RFC-4180 compliant CSV parser for the public gviz fallback
export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (csvText[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

async function fetchSheetValues(
  sheetName: string,
  rangeSuffix: string
): Promise<{ values: string[][]; source: 'sheets-api-v4' | 'public-csv' }> {
  const { spreadsheetId, serviceAccountEmail, privateKey, hasServiceAccount } = getSheetsEnvConfig();
  if (!spreadsheetId) {
    throw new Error(
      'Variável de ambiente GOOGLE_SHEETS_ID não configurada no servidor. Cadastre GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.'
    );
  }

  // Primary path: Official Google Sheets API v4 with Service Account (private sheet shared as Viewer)
  if (hasServiceAccount) {
    const token = await getServiceAccountAccessToken(serviceAccountEmail, privateKey);
    const fullRange = `'${sheetName}'!${rangeSuffix}`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(fullRange)}?valueRenderOption=FORMATTED_VALUE`;

    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });

    if (!resp.ok) {
      const errBody: any = await resp.json().catch(() => ({}));
      const apiMsg = errBody?.error?.message || `HTTP ${resp.status}`;
      if (resp.status === 403) {
        throw new Error(
          `Permissão negada na planilha Google Sheets. Compartilhe a planilha como "Leitor" com o e-mail ${serviceAccountEmail}. (${apiMsg})`
        );
      }
      if (resp.status === 404) {
        throw new Error(
          `Planilha ou aba "${sheetName}" não encontrada. Verifique GOOGLE_SHEETS_ID e o nome exato da aba. (${apiMsg})`
        );
      }
      throw new Error(`Erro na Google Sheets API v4 (${sheetName}): ${apiMsg}`);
    }

    const json: any = await resp.json();
    const values: string[][] = Array.isArray(json?.values)
      ? json.values.map((r: any[]) => r.map((cell) => String(cell ?? '')))
      : [];
    return { values, source: 'sheets-api-v4' };
  }

  // Optional dev/public fallback: gviz CSV export when Service Account env vars are not set
  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
  const resp = await fetch(csvUrl, {
    headers: { 'User-Agent': 'InvestDash/2.0' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(
      `Falha ao ler aba "${sheetName}" via CSV público (HTTP ${resp.status}). Para planilhas privadas, configure GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.`
    );
  }
  const csvText = await resp.text();
  if (/<!DOCTYPE html|<html/i.test(csvText.slice(0, 300))) {
    throw new Error(
      `A planilha parece ser privada e as credenciais de Service Account não estão configuradas. Cadastre GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.`
    );
  }
  return { values: parseCsvMatrix(csvText), source: 'public-csv' };
}

/**
 * Robust Brazilian pt-BR numeric parser for Google Sheets cells.
 * Handles: "1.234,56", "20,8%", "89.572.920.445", "-11.744.125", "R$ 42,42", "US$ 135,50", "0,54x",
 * and safely returns null for "", "-", "N/A", "N/A (Banco)", "#N/A", "#DIV/0!", etc.
 */
export function parsePtBrNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw ?? '')
    .trim()
    .replace(/\u2212/g, '-'); // Normalize Unicode minus sign
  if (!s) return null;
  if (/^(-|--|—|–)$/.test(s)) return null;
  if (/^(n\/a|na|nd|n\/d|#n\/a|#div\/0!|#value!|#ref!|#name\?|erro)\b/i.test(s)) return null;
  if (/n\/a/i.test(s)) return null;

  // Strip currency prefixes (even after a leading sign like "-R$ 100,00"), spaces, trailing % / x / % a.a.
  const cleaned = s
    .replace(/^([+-]?)\s*(R\$|US\$|\$|BRL|USD)\s*/i, '$1')
    .replace(/\s*a\.a\.?$/i, '')
    .replace(/\s*(%|x)$/i, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned || cleaned === '-' || cleaned === '+' || !/\d/.test(cleaned)) return null;
  // Must contain only sign, digits, dots, commas
  if (!/^[+-]?[\d.,]+$/.test(cleaned)) return null;

  let normalized: string;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Determine which separator appears last (pt-BR: 1.234,56 vs en-US: 1,234.56)
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    // e.g. "20,8", "-3,45", "1,234,567"
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (commaCount > 1) {
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(',', '.');
    }
  } else if (cleaned.includes('.')) {
    // Multi-dot pt-BR integer ("89.572.920.445", "-11.744.125") or single thousand-dot ("1.250")
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1 || /^[+-]?\d{1,3}\.\d{3}$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned;
    }
  } else {
    normalized = cleaned;
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses Elder Value Zone range strings such as:
 * "17.55 a 20.05", "37.11 a 39.56", "R$ 24,50 – R$ 26,80", "US$ 120.50 - 135.80", "65.000,00 até 72.000,00".
 * Returns { min, max } where max is the ceiling price of the Value Zone.
 */
export function parseZonaDeValorRange(raw: unknown): { min: number | null; max: number | null } {
  const s = String(raw ?? '')
    .trim()
    .replace(/\u2212/g, '-');
  if (!s || /n\/a/i.test(s) || /^(-|--|—|–)$/.test(s)) {
    return { min: null, max: null };
  }

  // Primary split by common Portuguese/English range separators ("a", "até", "to", "–", "—", " - ")
  const parts = s.split(/\s+(?:a|at[eé]|to)\s+|\s*[–—]\s*|\s+-\s+/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const parsed = parts
      .map((p) => parsePtBrNumber(p))
      .filter((n): n is number => n !== null && n > 0);
    if (parsed.length >= 2) {
      return {
        min: Math.min(...parsed),
        max: Math.max(...parsed),
      };
    }
  }

  // Fallback: extract numeric tokens directly (handles formats like "17.55-20.05" without spaces)
  const matches = s.match(/\d[\d.,]*/g) || [];
  const nums = matches
    .map((m) => parsePtBrNumber(m))
    .filter((n): n is number => n !== null && n > 0);

  if (nums.length >= 2) {
    return {
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }
  if (nums.length === 1) {
    return { min: nums[0], max: nums[0] };
  }
  return { min: null, max: null };
}

function cell(row: string[], idx: number): string {
  return String(row[idx] ?? '').trim();
}

function parseAnoSortKey(anoRef: string): number {
  const m = anoRef.match(/(20\d{2})/);
  if (!m) return 0;
  const year = Number(m[1]);
  // Give slight boost to LTM / 12M / FY labels of same year so most recent sorts first
  const bonus = /(12M|LTM|TTM)/i.test(anoRef) ? 0.5 : 0;
  return year + bonus;
}

function detectFundamentoCurrency(
  ticker: string,
  observacaoOrigem: string,
  radarCurrencyMap: Map<string, 'BRL' | 'USD'>
): 'BRL' | 'USD' {
  const obs = observacaoOrigem.toUpperCase();
  if (/\bUSD\b|US\$|D[ÓO]LAR|NASDAQ|NYSE|\bSEC\b|\bEUA\b|\bUS\s+STOCK/i.test(obs)) {
    return 'USD';
  }
  if (/\bBRL\b|R\$|\bB3\b|\bCVM\b|BRAPI|FUNDAMENTUS/i.test(obs)) {
    return 'BRL';
  }
  const fromRadar = radarCurrencyMap.get(ticker.toUpperCase());
  if (fromRadar) return fromRadar;
  // Standard B3 tickers end in digits (ITUB4, HGLG11, WEGE3); pure 1-5 letter tickers like NVDA/AAPL/MSFT are USD
  if (/^[A-Z]{1,5}$/.test(ticker.toUpperCase())) return 'USD';
  return 'BRL';
}

export async function getElderRadarData(forceRefresh = false): Promise<ElderRadarResponse> {
  const { spreadsheetId } = getSheetsEnvConfig();
  if (!spreadsheetId) {
    return {
      configured: false,
      source: 'unconfigured',
      cached: false,
      fetchedAt: new Date().toISOString(),
      metadata: { ultimaAtualizacao: '', selicMeta: null, selicMetaRaw: '' },
      rows: [],
      error:
        'Integração Google Sheets ainda não configurada. Cadastre GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.',
    };
  }

  if (!forceRefresh && cachedRadar && Date.now() - cachedRadar.ts < CACHE_TTL_MS) {
    return { ...cachedRadar.data, cached: true };
  }

  const { values, source } = await fetchSheetValues('Radar_Elder', 'A1:AA');

  // Row 2 (index 1): B2 = ultimaAtualizacao, D2 = selicMeta
  const metaRow = values[1] || [];
  const ultimaAtualizacao = cell(metaRow, 1);
  const selicMetaRaw = cell(metaRow, 3);
  const selicMeta = parsePtBrNumber(selicMetaRaw);

  // Locate header row (normally Row 4 = index 3, with "Ticker" in col A)
  let dataStartIndex = 4;
  for (let i = 0; i < Math.min(values.length, 8); i++) {
    const first = cell(values[i] || [], 0).toLowerCase();
    if (first === 'ticker') {
      dataStartIndex = i + 1;
      break;
    }
  }

  const rows: ElderRadarRow[] = [];
  for (let i = dataStartIndex; i < values.length; i++) {
    const r = values[i] || [];
    const ticker = cell(r, 0).toUpperCase();
    if (!ticker || ticker === 'TICKER') continue;

    const classe = cell(r, 1).toUpperCase();
    const precoAtualRaw = cell(r, 2);
    const moedaRaw = cell(r, 3).toUpperCase();
    const moeda: 'BRL' | 'USD' = moedaRaw === 'USD' || classe === 'STOCK_EUA' ? 'USD' : 'BRL';

    const mme26MRaw = cell(r, 5);
    const macdHistMRaw = cell(r, 7);
    const mme26SRaw = cell(r, 10);
    const distMme26SRaw = cell(r, 11);
    const canalSupSRaw = cell(r, 12);
    const canalInfSRaw = cell(r, 13);
    const coefCanalRaw = cell(r, 14);
    const indiceForca2SRaw = cell(r, 15);
    const poderUrsos13SRaw = cell(r, 16);
    const estocLentoRaw = cell(r, 17);
    const plRaw = cell(r, 20);
    const lpaRaw = cell(r, 21);
    const roeRaw = cell(r, 22);
    const margemLiquidaRaw = cell(r, 23);
    const pvpRaw = cell(r, 24);
    const marketCapRaw = cell(r, 25);

    const zonaDeValorRaw = cell(r, 19);
    const zonaRange = parseZonaDeValorRange(zonaDeValorRaw);

    rows.push({
      ticker,
      classe,
      precoAtual: parsePtBrNumber(precoAtualRaw),
      precoAtualRaw,
      moeda,
      dataRef: cell(r, 4),
      mme26M: parsePtBrNumber(mme26MRaw),
      mme26MRaw,
      inclMme26M: cell(r, 6).toUpperCase(),
      macdHistM: parsePtBrNumber(macdHistMRaw),
      macdHistMRaw,
      inclMacdM: cell(r, 8).toUpperCase(),
      statusTela1: cell(r, 9),
      mme26S: parsePtBrNumber(mme26SRaw),
      mme26SRaw,
      distMme26S: parsePtBrNumber(distMme26SRaw),
      distMme26SRaw,
      canalSupS: parsePtBrNumber(canalSupSRaw),
      canalSupSRaw,
      canalInfS: parsePtBrNumber(canalInfSRaw),
      canalInfSRaw,
      coefCanal: parsePtBrNumber(coefCanalRaw),
      coefCanalRaw,
      indiceForca2S: parsePtBrNumber(indiceForca2SRaw),
      indiceForca2SRaw,
      poderUrsos13S: parsePtBrNumber(poderUrsos13SRaw),
      poderUrsos13SRaw,
      estocLento: parsePtBrNumber(estocLentoRaw),
      estocLentoRaw,
      vereditoElder: cell(r, 18),
      zonaDeValor: zonaDeValorRaw,
      zonaDeValorMin: zonaRange.min,
      zonaDeValorMax: zonaRange.max,
      pl: parsePtBrNumber(plRaw),
      plRaw,
      lpa: parsePtBrNumber(lpaRaw),
      lpaRaw,
      roe: parsePtBrNumber(roeRaw),
      roeRaw,
      margemLiquida: parsePtBrNumber(margemLiquidaRaw),
      margemLiquidaRaw,
      pvp: parsePtBrNumber(pvpRaw),
      pvpRaw,
      marketCap: parsePtBrNumber(marketCapRaw),
      marketCapRaw,
      fonteFundamentos: cell(r, 26),
    });
  }

  const response: ElderRadarResponse = {
    configured: true,
    source,
    cached: false,
    fetchedAt: new Date().toISOString(),
    metadata: {
      ultimaAtualizacao,
      selicMeta,
      selicMetaRaw,
    },
    rows,
  };

  cachedRadar = { data: response, ts: Date.now() };
  return response;
}

export async function getElderFundamentosData(forceRefresh = false): Promise<ElderFundamentosResponse> {
  const { spreadsheetId } = getSheetsEnvConfig();
  if (!spreadsheetId) {
    return {
      configured: false,
      source: 'unconfigured',
      cached: false,
      fetchedAt: new Date().toISOString(),
      rows: [],
      error:
        'Integração Google Sheets ainda não configurada. Cadastre GOOGLE_SHEETS_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL e GOOGLE_PRIVATE_KEY no Render.',
    };
  }

  if (!forceRefresh && cachedFundamentos && Date.now() - cachedFundamentos.ts < CACHE_TTL_MS) {
    return { ...cachedFundamentos.data, cached: true };
  }

  const { values, source } = await fetchSheetValues('Fundamentos_3Anos', 'A1:J');

  // Build currency hint map from cached Radar_Elder if available
  const radarCurrencyMap = new Map<string, 'BRL' | 'USD'>();
  if (cachedRadar?.data?.rows) {
    for (const r of cachedRadar.data.rows) {
      radarCurrencyMap.set(r.ticker.toUpperCase(), r.moeda);
    }
  }

  // Headers on Row 1 (index 0), data from Row 2 (index 1)
  let dataStartIndex = 1;
  for (let i = 0; i < Math.min(values.length, 4); i++) {
    if (cell(values[i] || [], 0).toLowerCase() === 'ticker') {
      dataStartIndex = i + 1;
      break;
    }
  }

  const rows: ElderFundamentoRow[] = [];
  for (let i = dataStartIndex; i < values.length; i++) {
    const r = values[i] || [];
    const ticker = cell(r, 0).toUpperCase();
    if (!ticker || ticker === 'TICKER') continue;

    const anoRef = cell(r, 1);
    const receitaLiquidaRaw = cell(r, 2);
    const ebitdaEbitRaw = cell(r, 3);
    const lucroLiquidoRaw = cell(r, 4);
    const margemLiquidaRaw = cell(r, 5);
    const roeRaw = cell(r, 6);
    const divLiqEbitdaRaw = cell(r, 7);
    const dyRaw = cell(r, 8);
    const observacaoOrigem = cell(r, 9);

    rows.push({
      ticker,
      anoRef,
      anoSortKey: parseAnoSortKey(anoRef),
      moeda: detectFundamentoCurrency(ticker, observacaoOrigem, radarCurrencyMap),
      receitaLiquida: parsePtBrNumber(receitaLiquidaRaw),
      receitaLiquidaRaw,
      ebitdaEbit: parsePtBrNumber(ebitdaEbitRaw),
      ebitdaEbitRaw,
      lucroLiquido: parsePtBrNumber(lucroLiquidoRaw),
      lucroLiquidoRaw,
      margemLiquida: parsePtBrNumber(margemLiquidaRaw),
      margemLiquidaRaw,
      roe: parsePtBrNumber(roeRaw),
      roeRaw,
      divLiqEbitda: parsePtBrNumber(divLiqEbitdaRaw),
      divLiqEbitdaRaw,
      dy: parsePtBrNumber(dyRaw),
      dyRaw,
      observacaoOrigem,
    });
  }

  const response: ElderFundamentosResponse = {
    configured: true,
    source,
    cached: false,
    fetchedAt: new Date().toISOString(),
    rows,
  };

  cachedFundamentos = { data: response, ts: Date.now() };
  return response;
}

// =========================================================================
// Google Apps Script Web App Remote Trigger (Recalcular Planilha + Reimportar)
// =========================================================================
export interface ElderScriptStatus {
  configured: boolean;
  status: 'idle' | 'running' | 'completed' | 'error';
  jobId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  elapsedSec: number;
  durationSec: number | null;
  message: string | null;
  error: string | null;
}

const SCRIPT_TIMEOUT_MS = 240_000; // 4 minutes (script typically takes ~60s)
const STALE_RUNNING_MS = 300_000; // 5 minutes safety guard

let scriptJob: {
  status: 'idle' | 'running' | 'completed' | 'error';
  jobId: string | null;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  message: string | null;
  error: string | null;
} = {
  status: 'idle',
  jobId: null,
  startedAtMs: null,
  finishedAtMs: null,
  message: null,
  error: null,
};

function getAppsScriptConfig() {
  const url = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  const secret = (process.env.GOOGLE_APPS_SCRIPT_SECRET || '').trim();
  return { url, secret, configured: Boolean(url) };
}

export function getElderScriptStatus(): ElderScriptStatus {
  const { configured } = getAppsScriptConfig();
  const now = Date.now();

  // Safety guard: reset if a running job somehow hung beyond STALE_RUNNING_MS
  if (scriptJob.status === 'running' && scriptJob.startedAtMs && now - scriptJob.startedAtMs > STALE_RUNNING_MS) {
    scriptJob = {
      ...scriptJob,
      status: 'error',
      finishedAtMs: now,
      error: 'Tempo limite excedido ao aguardar o Google Apps Script. Tente novamente.',
    };
  }

  const elapsedSec =
    scriptJob.status === 'running' && scriptJob.startedAtMs
      ? Math.max(0, Math.round((now - scriptJob.startedAtMs) / 1000))
      : scriptJob.startedAtMs && scriptJob.finishedAtMs
      ? Math.max(0, Math.round((scriptJob.finishedAtMs - scriptJob.startedAtMs) / 1000))
      : 0;

  const durationSec =
    scriptJob.startedAtMs && scriptJob.finishedAtMs
      ? Math.max(1, Math.round((scriptJob.finishedAtMs - scriptJob.startedAtMs) / 1000))
      : null;

  return {
    configured,
    status: scriptJob.status,
    jobId: scriptJob.jobId,
    startedAt: scriptJob.startedAtMs ? new Date(scriptJob.startedAtMs).toISOString() : null,
    finishedAt: scriptJob.finishedAtMs ? new Date(scriptJob.finishedAtMs).toISOString() : null,
    elapsedSec,
    durationSec,
    message: scriptJob.message,
    error: scriptJob.error,
  };
}

export function triggerElderAppsScript(): ElderScriptStatus {
  const { url, secret, configured } = getAppsScriptConfig();
  if (!configured) {
    return {
      configured: false,
      status: 'error',
      jobId: null,
      startedAt: null,
      finishedAt: null,
      elapsedSec: 0,
      durationSec: null,
      message: null,
      error:
        'Variável GOOGLE_APPS_SCRIPT_URL não configurada no Render. Publique o Apps Script da planilha como App da Web e cadastre GOOGLE_APPS_SCRIPT_URL (e GOOGLE_APPS_SCRIPT_SECRET) no Render.',
    };
  }

  const current = getElderScriptStatus();
  if (current.status === 'running') {
    return current;
  }

  const jobId = `elder_script_${Date.now()}`;
  const startedAtMs = Date.now();
  scriptJob = {
    status: 'running',
    jobId,
    startedAtMs,
    finishedAtMs: null,
    message: 'Executando script de atualização na planilha Google Sheets...',
    error: null,
  };

  // Run asynchronously in the Node process so Render/browser HTTP proxy never times out
  (async () => {
    try {
      const targetUrl = new URL(url);
      if (secret && !targetUrl.searchParams.has('secret')) {
        targetUrl.searchParams.set('secret', secret);
      }

      const resp = await fetch(targetUrl.toString(), {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
          'User-Agent': 'InvestDash/2.0',
        },
        body: JSON.stringify({
          secret,
          source: 'investdash',
          triggeredAt: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(SCRIPT_TIMEOUT_MS),
      });

      const rawText = await resp.text();

      if (/<!DOCTYPE html|<html/i.test(rawText.slice(0, 400))) {
        const isAuthWall = /accounts\.google\.com|Sign in|Fazer login/i.test(rawText);
        throw new Error(
          isAuthWall
            ? 'O Apps Script exigiu login Google. Em Implantar → Gerenciar implantações, defina "Quem pode acessar" como "Qualquer pessoa" (a proteção é feita pelo token GOOGLE_APPS_SCRIPT_SECRET).'
            : `O Google Apps Script retornou HTML inesperado (HTTP ${resp.status}). Verifique se a URL é a de App da Web terminando em /exec e se a função doPost(e) está implantada.`
        );
      }

      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }

      if (!resp.ok || parsed?.ok === false || parsed?.error) {
        throw new Error(
          parsed?.error || parsed?.message || `Falha ao executar Google Apps Script (HTTP ${resp.status}).`
        );
      }

      // Invalidate both 15-min caches and pre-warm with freshly computed sheet data
      cachedRadar = null;
      cachedFundamentos = null;
      await Promise.allSettled([getElderRadarData(true), getElderFundamentosData(true)]);

      scriptJob = {
        ...scriptJob,
        status: 'completed',
        finishedAtMs: Date.now(),
        message: parsed?.message || 'Planilha recalculada com sucesso e dados importados!',
        error: null,
      };
    } catch (err: any) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      scriptJob = {
        ...scriptJob,
        status: 'error',
        finishedAtMs: Date.now(),
        message: null,
        error: isTimeout
          ? 'O script da planilha demorou mais de 4 minutos para responder. Verifique os registros de execução no Google Apps Script.'
          : err?.message || 'Erro ao acionar o script da planilha.',
      };
    }
  })();

  return getElderScriptStatus();
}
