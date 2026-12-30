import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import {
  X,
  KeyRound,
  FileSpreadsheet,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Upload,
  Globe,
  Coins,
} from 'lucide-react';
import { Asset } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, formatQuantity, uid } from '../utils/formatters';
import { ParsedBinanceTrade, parseBinanceSpreadsheet } from '../utils/binanceImport';

interface BinanceSyncModalProps {
  open: boolean;
  onClose: () => void;
}

interface ApiBalance {
  coin: string;
  spotQty: number;
  earnQty: number;
  totalQty: number;
  priceUSD: number;
  valueUSD: number;
  valueBRL: number;
  isStablecoin: boolean;
}

export function BinanceSyncModal({ open, onClose }: BinanceSyncModalProps) {
  const {
    assets,
    brokers,
    transactions,
    upsertBroker,
    bulkUpsertAssets,
    bulkAddTransactions,
    updateSettings,
    effectiveExchangeRate,
  } = usePortfolio();
  const { quotes, refreshQuotes } = useQuotes();
  const { maskCurrency, notify } = useUI();

  const [tab, setTab] = useState<'api' | 'csv'>('api');
  const [serverStatus, setServerStatus] = useState<{ configuredViaEnv: boolean; renderRegion: string } | null>(null);

  // API form state (kept strictly in component memory — never saved to localStorage or Firestore)
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [includeStablecoins, setIncludeStablecoins] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);

  // Result / Preview state
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [previewBalances, setPreviewBalances] = useState<ApiBalance[]>([]);
  const [previewTrades, setPreviewTrades] = useState<ParsedBinanceTrade[]>([]);
  const [previewSource, setPreviewSource] = useState<'api' | 'csv' | null>(null);
  const [previewFormatLabel, setPreviewFormatLabel] = useState<string>('');
  const [syncUsdBrl, setSyncUsdBrl] = useState<number>(effectiveExchangeRate);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/binance/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setServerStatus(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  // Compute deduplication preview against existing portfolio transactions
  const dedupeStats = useMemo(() => {
    const existingExtIds = new Set(transactions.map((t) => t.externalId).filter(Boolean) as string[]);
    const existingByTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a.id]));
    const existingFps = new Map<string, number>();
    for (const t of transactions) {
      const fp = `${t.date}|${t.asset_id}|${t.type}|${Number(t.quantity).toFixed(6)}|${Number(t.price).toFixed(4)}`;
      existingFps.set(fp, (existingFps.get(fp) || 0) + 1);
    }

    const fresh: ParsedBinanceTrade[] = [];
    let duplicates = 0;

    for (const tr of previewTrades) {
      if (tr.externalId && existingExtIds.has(tr.externalId)) {
        duplicates += 1;
        continue;
      }
      const aid = existingByTicker.get(tr.coin.toUpperCase());
      if (aid) {
        const fp = `${tr.date}|${aid}|${tr.type}|${Number(tr.quantity).toFixed(6)}|${Number(tr.priceUSD).toFixed(4)}`;
        const count = existingFps.get(fp) || 0;
        if (count > 0) {
          existingFps.set(fp, count - 1);
          duplicates += 1;
          continue;
        }
      }
      fresh.push(tr);
    }

    return { fresh, duplicates };
  }, [previewTrades, transactions, assets]);

  if (!open) return null;

  const resetPreview = () => {
    setErrorCode(null);
    setErrorMsg(null);
    setWarnings([]);
    setPreviewBalances([]);
    setPreviewTrades([]);
    setPreviewSource(null);
    setPreviewFormatLabel('');
  };

  const handleApiFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    resetPreview();
    setSyncing(true);
    try {
      const resp = await fetch('/api/binance/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(apiSecret.trim() ? { apiSecret: apiSecret.trim() } : {}),
          includeStablecoins,
        }),
      });
      const json = await resp.json();
      if (!json.ok) {
        setErrorCode(json.errorCode || 'API_ERROR');
        setErrorMsg(json.error || 'Falha ao consultar API da Binance.');
        return;
      }

      setPreviewBalances(json.balances || []);
      setPreviewTrades(json.trades || []);
      setWarnings(json.warnings || []);
      setSyncUsdBrl(json.usdBrl || effectiveExchangeRate);
      setPreviewSource('api');
      setPreviewFormatLabel('API Oficial Binance (Spot + Earn + Convert + Pix)');
    } catch {
      setErrorCode('API_ERROR');
      setErrorMsg('Erro de rede ao conectar no servidor InvestDash.');
    } finally {
      setSyncing(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    resetPreview();
    setSyncing(true);

    const processRows = (rows: any[]) => {
      try {
        const res = parseBinanceSpreadsheet(rows, effectiveExchangeRate, {
          includeStablecoins,
          liveQuotes: quotes,
        });
        if (res.trades.length === 0) {
          setErrorCode('CSV_EMPTY');
          setErrorMsg(
            'Nenhuma operação válida encontrada. Exporte da Binance o "Histórico de Trades (Spot)", "Gerar todos os extratos", "Histórico Convert" ou "Histórico de Compra/Venda (Pix)".'
          );
          return;
        }
        const labelMap: Record<string, string> = {
          'spot-trades': 'Planilha Binance — Histórico de Trades Spot',
          'all-statements': 'Planilha Binance — Extrato Completo (All Statements)',
          convert: 'Planilha Binance — Histórico Convert',
          'fiat-orders': 'Planilha Binance — Compras/Vendas Pix/BRL',
        };
        setPreviewTrades(res.trades);
        setPreviewBalances([]);
        setPreviewSource('csv');
        setPreviewFormatLabel(labelMap[res.format] || 'Planilha Binance');
        setSyncUsdBrl(effectiveExchangeRate);
        if (res.filteredBridgeCount && res.filteredBridgeCount > 0) {
          setWarnings([
            `${res.filteredBridgeCount} compra(s) intermediária(s) de dólar/stablecoin convertida(s) em cripto foi(ram) filtrada(s) automaticamente para evitar duplicidade.`,
          ]);
        }
      } finally {
        setSyncing(false);
      }
    };

    if (file.name.toLowerCase().endsWith('.csv')) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (r) => processRows(r.data as any[]),
        error: () => {
          setSyncing(false);
          setErrorMsg('Erro ao ler arquivo CSV da Binance.');
        },
      });
    } else {
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf);
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        processRows(rows);
      } catch {
        setSyncing(false);
        setErrorMsg('Erro ao ler arquivo Excel da Binance.');
      }
    }
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (dedupeStats.fresh.length === 0) {
      notify('Todas as operações da Binance já estão importadas na sua carteira!', 'info');
      onClose();
      return;
    }

    setImporting(true);
    try {
      // 1. Resolve or auto-create "Binance" broker
      let binanceBroker = brokers.find((b) => b.name.toLowerCase().includes('binance'));
      if (!binanceBroker) {
        binanceBroker = await upsertBroker({ name: 'Binance' });
      }

      // 2. Resolve or create Crypto assets (all priced in USD so InvestDash converts automatically via live USDBRL)
      const byTicker = new Map(assets.map((a) => [a.ticker.toUpperCase(), a]));
      const balPriceMap = new Map(previewBalances.map((b) => [b.coin.toUpperCase(), b.priceUSD]));
      const newAssets: Asset[] = [];

      for (const tr of dedupeStats.fresh) {
        const ticker = tr.coin.toUpperCase();
        if (!byTicker.has(ticker)) {
          const livePrice = balPriceMap.get(ticker) || quotes[ticker]?.price || tr.priceUSD;
          const isStable = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'DAI', 'TUSD', 'USDE', 'RLUSD'].includes(ticker);
          const created: Asset = {
            id: uid('ast'),
            ticker,
            name: isStable ? `${ticker} (Stablecoin USD)` : `${ticker} (Cripto)`,
            type: isStable ? 'Stablecoin' : 'Criptomoeda',
            category: 'Cripto',
            sector: isStable ? 'Stablecoin / Caixa USD' : 'Criptoativos',
            isEmergencyReserve: false,
            currency: 'USD',
            currentPrice: livePrice,
          };
          byTicker.set(ticker, created);
          newAssets.push(created);
        }
      }

      if (newAssets.length > 0) {
        await bulkUpsertAssets(newAssets);
      }

      // 3. Persist deduplicated transactions in batch
      const txPayload = dedupeStats.fresh.map((tr) => ({
        asset_id: byTicker.get(tr.coin.toUpperCase())!.id,
        broker_id: binanceBroker!.id,
        type: tr.type,
        date: tr.date,
        quantity: tr.quantity,
        price: tr.priceUSD,
        costs: tr.costsUSD,
        externalId: tr.externalId,
      }));

      await bulkAddTransactions(txPayload);
      await updateSettings({ lastTransactionsImport: new Date().toISOString() });

      // Refresh live Binance public USD quotes immediately
      const syncedCoins = Array.from(new Set(dedupeStats.fresh.map((t) => t.coin.toUpperCase())));
      refreshQuotes(syncedCoins);

      notify(
        `Binance sincronizada: ${txPayload.length} operação(ões) importada(s)${
          dedupeStats.duplicates > 0 ? ` · ${dedupeStats.duplicates} duplicada(s) evitada(s)` : ''
        }.`,
        'success'
      );
      onClose();
    } catch {
      notify('Erro ao salvar operações da Binance no banco de dados.', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400 text-slate-950">
              <Coins className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold">Integração Binance (Cripto)</h2>
              <p className="text-[11px] text-slate-300">
                Sincronização automática via API Somente Leitura ou importação de planilha CSV/Excel oficial
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab('api');
              resetPreview();
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
              tab === 'api' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 text-amber-600" />
            API Automática (Chave Read-Only)
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('csv');
              resetPreview();
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
              tab === 'csv' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-teal-600" />
            Planilha Binance (CSV / Excel)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Option toggle */}
          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={includeStablecoins}
              onChange={(e) => setIncludeStablecoins(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-teal-600"
            />
            <span>
              Incluir stablecoins em dólar (<span className="font-mono-num">USDT, USDC, FDUSD</span>) que ainda possuem saldo em caixa
              <span className="block text-[11px] text-slate-500">
                Compras de dólar convertidas em BTC/cripto são filtradas automaticamente para não contar como 2 compras.
              </span>
            </span>
          </label>

          {tab === 'api' ? (
            <form onSubmit={handleApiFetch} className="space-y-3.5">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <div>
                  <div className="font-semibold">Segurança: use apenas chave Somente Leitura (Enable Reading)</div>
                  <p className="mt-0.5 text-[11px] text-emerald-800">
                    Na Binance, acesse <strong>Perfil → Gerenciamento de API → Criar API</strong> e marque{' '}
                    <strong>somente "Habilitar Leitura"</strong>. Suas chaves nunca são gravadas no banco de dados nem no navegador.
                  </p>
                </div>
              </div>

              {serverStatus?.configuredViaEnv && (
                <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
                  <CheckCircle2 className="h-4 w-4 text-teal-600" />
                  <span>
                    Chaves <code className="font-mono-num font-semibold">BINANCE_API_KEY</code> configuradas no servidor Render! Você pode sincronizar diretamente sem digitá-las abaixo.
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    API Key {serverStatus?.configuredViaEnv ? '(opcional — já configurada no Render)' : '*'}
                  </label>
                  <input
                    type="text"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    required={!serverStatus?.configuredViaEnv}
                    placeholder="Cole sua API Key da Binance"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Secret Key {serverStatus?.configuredViaEnv ? '(opcional — já configurada no Render)' : '*'}
                  </label>
                  <input
                    type="password"
                    value={apiSecret}
                    onChange={(e) => setApiSecret(e.target.value)}
                    required={!serverStatus?.configuredViaEnv}
                    placeholder="Cole sua Secret Key (não é salva)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={syncing}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
              >
                {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4 text-amber-300" />}
                {syncing ? 'Consultando saldos Spot/Earn e histórico na Binance...' : 'Buscar Ativos e Operações na Binance'}
              </button>
            </form>
          ) : (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                <div className="font-bold text-slate-900">Como exportar na Binance (funciona em qualquer região):</div>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[11px]">
                  <li>
                    <strong>Histórico de Trades Spot:</strong> Ordens → Ordem Spot → Histórico de Trades → <em>Exportar</em> (.csv / .xlsx).
                  </li>
                  <li>
                    <strong>Extrato Completo (All Statements):</strong> Carteira → Histórico de Transações → <em>Gerar todos os extratos</em>.
                  </li>
                  <li>
                    <strong>Também suportado:</strong> Histórico <em>Binance Convert</em> e <em>Compras/Vendas via Pix (BRL)</em>.
                  </li>
                </ol>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-7 text-center transition hover:border-teal-500 hover:bg-teal-50/30">
                {syncing ? (
                  <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
                ) : (
                  <Upload className="h-6 w-6 text-teal-600" />
                )}
                <div className="text-xs font-semibold text-slate-800">
                  {syncing ? 'Analisando planilha da Binance...' : 'Clique para selecionar o arquivo CSV ou Excel da Binance'}
                </div>
                <div className="text-[11px] text-slate-500">Suporta .csv, .xlsx e .xls · Conversão automática BRL/USDT → USD</div>
                <input type="file" accept=".csv,.xlsx,.xls" onChange={handleCsvUpload} className="hidden" />
              </label>
            </div>
          )}

          {/* Error Display (with special friendly guidance for HTTP 451 US geo-block) */}
          {errorMsg && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                {errorCode === 'GEO_RESTRICTED_451' ? (
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                )}
                <div className="space-y-2">
                  <div className="font-bold">
                    {errorCode === 'GEO_RESTRICTED_451'
                      ? 'Servidor no Render em região bloqueada pela Binance (EUA / HTTP 451)'
                      : 'Não foi possível completar a leitura'}
                  </div>
                  <p className="text-[11px] leading-relaxed">{errorMsg}</p>
                  {errorCode === 'GEO_RESTRICTED_451' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTab('csv');
                          resetPreview();
                        }}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700"
                      >
                        Usar Planilha Binance agora
                      </button>
                      <span className="text-[10px] text-amber-800">
                        Ou no Render, crie um novo Web Service com região <strong>Frankfurt (EU Central)</strong> (já ajustado no <code>render.yaml</code>).
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Security Warnings */}
          {warnings.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-3 text-[11px] text-red-900">
              {warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Preview Results */}
          {previewSource && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900">{previewFormatLabel}</div>
                  <div className="text-[11px] text-slate-500">
                    {dedupeStats.fresh.length} operação(ões) nova(s) pronta(s) para importar
                    {dedupeStats.duplicates > 0 ? ` · ${dedupeStats.duplicates} já existente(s) ignorada(s)` : ''}
                  </div>
                </div>
                {previewBalances.length > 0 && (
                  <div className="rounded-lg bg-white px-3 py-1.5 text-right shadow-2xs">
                    <div className="text-[10px] text-slate-500">Patrimônio Binance ({previewBalances.length} moedas)</div>
                    <div className="font-mono-num text-xs font-bold text-teal-700">
                      {maskCurrency(previewBalances.reduce((s, b) => s + b.valueBRL, 0))}
                    </div>
                  </div>
                )}
              </div>

              {/* Balances preview (API mode) */}
              {previewBalances.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px] tabular-nums">
                    <thead className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-1.5">Moeda</th>
                        <th className="px-2 py-1.5 text-right">Spot + Earn</th>
                        <th className="px-2 py-1.5 text-right">Cotação (US$)</th>
                        <th className="px-3 py-1.5 text-right">Valor (R$)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewBalances.map((b) => (
                        <tr key={b.coin}>
                          <td className="px-3 py-1.5 font-mono-num font-bold text-slate-900">
                            {b.coin}
                            {b.earnQty > 0 && (
                              <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold text-amber-800">
                                Earn
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono-num text-slate-700">{formatQuantity(b.totalQty)}</td>
                          <td className="px-2 py-1.5 text-right font-mono-num text-slate-600">
                            US$ {b.priceUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono-num font-semibold text-emerald-700">
                            {maskCurrency(b.valueBRL)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Trades preview */}
              {dedupeStats.fresh.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px] tabular-nums">
                    <thead className="border-b border-slate-100 bg-slate-50 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-1.5">Data</th>
                        <th className="px-2 py-1.5">Ativo</th>
                        <th className="px-2 py-1.5">Tipo</th>
                        <th className="px-2 py-1.5">Origem</th>
                        <th className="px-2 py-1.5 text-right">Qtd</th>
                        <th className="px-3 py-1.5 text-right">Preço (US$)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dedupeStats.fresh.slice(0, 60).map((t) => (
                        <tr key={t.externalId}>
                          <td className="px-3 py-1.5 font-mono-num text-slate-600">{formatDateBR(t.date)}</td>
                          <td className="px-2 py-1.5 font-mono-num font-bold text-slate-900">{t.coin}</td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                t.type === 'buy' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                              }`}
                            >
                              {t.type === 'buy' ? 'Compra' : 'Venda'}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-[10px] text-slate-500">{t.sourceLabel}</td>
                          <td className="px-2 py-1.5 text-right font-mono-num text-slate-700">{formatQuantity(t.quantity)}</td>
                          <td className="px-3 py-1.5 text-right font-mono-num text-slate-700">
                            US$ {t.priceUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {dedupeStats.fresh.length > 60 && (
                    <div className="border-t border-slate-100 px-3 py-1.5 text-center text-[10px] text-slate-500">
                      Exibindo 60 de {dedupeStats.fresh.length} operações (todas serão importadas · câmbio ref. R$ {syncUsdBrl.toFixed(2)})
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {importing
                  ? 'Salvando ativos e transações...'
                  : dedupeStats.fresh.length > 0
                  ? `Confirmar e Importar ${dedupeStats.fresh.length} Operação(ões) da Binance`
                  : 'Tudo já sincronizado (Fechar)'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
