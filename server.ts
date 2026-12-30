import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchAutoDividends,
  fetchBatchQuotes,
  fetchBCBFixedIncomeRates,
  fetchFundamentalsForTicker,
  fetchHistoricalQuotes,
  fetchSingleQuote,
  fetchTesouroDiretoTitles,
  searchMarketTickers,
} from './server/marketService.js';
import { getBinanceServerStatus, syncBinanceAccount } from './server/binanceService.js';
import {
  fetchPluggyInvestmentsPreview,
  fetchPluggyInvestmentTransactions,
  getPluggyServerStatus,
} from './server/pluggyService.js';
import {
  exportPortfolioToElderSheet,
  getElderFundamentosData,
  getElderRadarData,
  getElderScriptStatus,
  triggerElderAppsScript,
} from './server/elderSheetsService.js';
import {
  getLiveCompanyBundle,
  publishStatement,
  queryLiveScreener,
} from './server/statementsService.js';
import {
  extractStatementFromPdfText,
  extractTradesFromMedia,
  runAdvisorChat,
  runAssetAnalysis,
  runPortfolioAudit,
  runPortfolioDiagnostic,
  runScreenerAnalysis,
  runSmartAporteInsight,
  runStatementAnalysis,
  streamGlobalChatbot,
} from './server/aiService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function readRuntimeFirebaseConfig() {
  // 1. Check optional firebase-applet-config.json in repo root
  let fileCfg: Record<string, string> = {};
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch {
    // ignore invalid json
  }

  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = process.env[k]?.trim();
      if (v) return v;
    }
    return '';
  };

  const apiKey = pick('VITE_FIREBASE_API_KEY', 'FIREBASE_API_KEY') || fileCfg.apiKey || '';
  const authDomain = pick('VITE_FIREBASE_AUTH_DOMAIN', 'FIREBASE_AUTH_DOMAIN') || fileCfg.authDomain || '';
  const projectId = pick('VITE_FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT_ID') || fileCfg.projectId || '';
  const storageBucket = pick('VITE_FIREBASE_STORAGE_BUCKET', 'FIREBASE_STORAGE_BUCKET') || fileCfg.storageBucket || '';
  const messagingSenderId =
    pick('VITE_FIREBASE_MESSAGING_SENDER_ID', 'FIREBASE_MESSAGING_SENDER_ID') || fileCfg.messagingSenderId || '';
  const appId = pick('VITE_FIREBASE_APP_ID', 'FIREBASE_APP_ID') || fileCfg.appId || '';
  const firestoreDatabaseId =
    pick('VITE_FIREBASE_DATABASE_ID', 'FIREBASE_DATABASE_ID', 'FIRESTORE_DATABASE_ID') ||
    fileCfg.firestoreDatabaseId ||
    '';

  const configured = Boolean(apiKey && projectId && authDomain);
  return {
    configured,
    config: configured
      ? {
          apiKey,
          authDomain,
          projectId,
          storageBucket,
          messagingSenderId,
          appId,
          ...(firestoreDatabaseId ? { firestoreDatabaseId } : {}),
        }
      : null,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // =========================================================================
  // 1. Health, Runtime Config & Mercado / Renda Fixa
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    const fb = readRuntimeFirebaseConfig();
    res.json({
      status: 'ok',
      service: 'InvestDash API',
      version: '2.0.0',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      aiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      firebaseConfigured: fb.configured,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/firebase', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(readRuntimeFirebaseConfig());
  });

  app.get('/api/search', async (req, res) => {
    try {
      const q = String(req.query.q || '');
      const results = await searchMarketTickers(q);
      res.json({ results });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao buscar ativos' });
    }
  });

  app.get('/api/quote/:ticker', async (req, res) => {
    try {
      const quote = await fetchSingleQuote(req.params.ticker);
      res.json(quote);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao obter cotação' });
    }
  });

  const handleBatchQuotes = async (req: express.Request, res: express.Response) => {
    try {
      const raw = req.method === 'POST' ? req.body?.tickers : req.query.tickers;
      const tickers = Array.isArray(raw)
        ? raw.map(String)
        : String(raw || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      const force = Boolean(req.method === 'POST' ? req.body?.force : req.query.force === 'true');
      const data = await fetchBatchQuotes(tickers, force);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao obter cotações em lote' });
    }
  };
  app.get('/api/quotes', handleBatchQuotes);
  app.post('/api/quotes', handleBatchQuotes);

  const handleHistoricalQuotes = async (req: express.Request, res: express.Response) => {
    try {
      const raw = req.method === 'POST' ? req.body?.tickers : req.query.tickers;
      const rangeMonths = Number(req.method === 'POST' ? req.body?.rangeMonths : req.query.rangeMonths) || 12;
      const tickers = Array.isArray(raw)
        ? raw.map(String)
        : String(raw || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      const history = await fetchHistoricalQuotes(tickers, rangeMonths);
      res.json({ history });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao obter histórico de cotações' });
    }
  };
  app.get('/api/historical-quotes', handleHistoricalQuotes);
  app.post('/api/historical-quotes', handleHistoricalQuotes);

  app.get('/api/fundamentals/:ticker', async (req, res) => {
    try {
      const ticker = req.params.ticker;
      let statementLtm: any = undefined;
      try {
        const liveBundle = await getLiveCompanyBundle(ticker);
        statementLtm = liveBundle?.ltm;
      } catch {
        // ignore
      }
      const data = await fetchFundamentalsForTicker(ticker, statementLtm);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao buscar fundamentos' });
    }
  });

  app.get('/api/tesouro-direto/titulos', async (req, res) => {
    try {
      const force = req.query.force === 'true';
      const titulos = await fetchTesouroDiretoTitles(force);
      res.json({ titulos, updatedAt: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao buscar Tesouro Direto' });
    }
  });

  app.get('/api/fixed-income/rates', async (_req, res) => {
    try {
      const rates = await fetchBCBFixedIncomeRates();
      res.json(rates);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao buscar taxas BCB' });
    }
  });

  app.post('/api/auto-dividends', async (req, res) => {
    try {
      const positions = Array.isArray(req.body?.positions) ? req.body.positions : [];
      const dividends = await fetchAutoDividends(positions);
      res.json({ dividends });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao capturar proventos automáticos' });
    }
  });

  app.get('/api/binance/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(getBinanceServerStatus());
  });

  app.post('/api/binance/sync', async (req, res) => {
    try {
      const result = await syncBinanceAccount({
        apiKey: typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined,
        apiSecret: typeof req.body?.apiSecret === 'string' ? req.body.apiSecret : undefined,
        includeStablecoins: req.body?.includeStablecoins !== false,
        includeDust: Boolean(req.body?.includeDust),
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ ok: false, errorCode: 'API_ERROR', error: err?.message || 'Erro ao sincronizar Binance' });
    }
  });

  app.get('/api/pluggy/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(getPluggyServerStatus());
  });

  app.post('/api/pluggy/preview', async (req, res) => {
    try {
      const extraItems = Array.isArray(req.body?.extraItems)
        ? req.body.extraItems
            .filter((i: any) => i && typeof i.itemId === 'string' && i.itemId.trim())
            .map((i: any) => ({
              itemId: String(i.itemId).trim(),
              ...(typeof i.label === 'string' && i.label.trim() ? { label: i.label.trim() } : {}),
            }))
        : [];
      const result = await fetchPluggyInvestmentsPreview(extraItems);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        fetchedAt: new Date().toISOString(),
        items: [],
        investments: [],
        warnings: [],
        error: err?.message || 'Erro ao consultar investimentos no Pluggy',
      });
    }
  });

  app.post('/api/pluggy/transactions', async (req, res) => {
    try {
      const targets = Array.isArray(req.body?.targets)
        ? req.body.targets
            .filter((t: any) => t && typeof t.id === 'string' && t.id.trim())
            .map((t: any) => ({
              id: String(t.id).trim(),
              ticker: String(t.ticker || '').trim(),
              name: String(t.name || '').trim(),
              institutionName: String(t.institutionName || 'Pluggy').trim(),
              isFixedUnitPosition: Boolean(t.isFixedUnitPosition),
              unitPrice: Number(t.unitPrice || 0) || 0,
            }))
        : [];
      const dateFrom = typeof req.body?.dateFrom === 'string' ? req.body.dateFrom.trim() : undefined;
      const dateTo = typeof req.body?.dateTo === 'string' ? req.body.dateTo.trim() : undefined;

      const result = await fetchPluggyInvestmentTransactions({ targets, dateFrom, dateTo });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        fetchedAt: new Date().toISOString(),
        dateFrom: '',
        dateTo: '',
        transactions: [],
        perInvestmentCounts: {},
        skippedNonTradeCount: 0,
        warnings: [],
        error: err?.message || 'Erro ao consultar transações de investimentos no Pluggy',
      });
    }
  });

  // =========================================================================
  // 1b. Google Sheets Integration — Radar Elder (Triple Screen & Fundamentos)
  // =========================================================================
  app.get('/api/elder/radar', async (req, res) => {
    try {
      const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
      const data = await getElderRadarData(refresh);
      res.setHeader('Cache-Control', 'no-cache');
      res.json(data);
    } catch (err: any) {
      res.status(502).json({
        configured: Boolean(process.env.GOOGLE_SHEETS_ID),
        source: 'unconfigured',
        cached: false,
        fetchedAt: new Date().toISOString(),
        metadata: { ultimaAtualizacao: '', selicMeta: null, selicMetaRaw: '' },
        rows: [],
        error: err?.message || 'Erro ao carregar aba Radar_Elder da planilha Google Sheets.',
      });
    }
  });

  app.get('/api/elder/fundamentos', async (req, res) => {
    try {
      const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
      const data = await getElderFundamentosData(refresh);
      res.setHeader('Cache-Control', 'no-cache');
      res.json(data);
    } catch (err: any) {
      res.status(502).json({
        configured: Boolean(process.env.GOOGLE_SHEETS_ID),
        source: 'unconfigured',
        cached: false,
        fetchedAt: new Date().toISOString(),
        rows: [],
        error: err?.message || 'Erro ao carregar aba Fundamentos_3Anos da planilha Google Sheets.',
      });
    }
  });

  app.get('/api/elder/script-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getElderScriptStatus());
  });

  app.post('/api/elder/run-script', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const status = triggerElderAppsScript();
    if (!status.configured) {
      return res.status(400).json(status);
    }
    return res.status(202).json(status);
  });

  app.post('/api/elder/export-portfolio', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const result = await exportPortfolioToElderSheet({
        sheetName: typeof req.body?.sheetName === 'string' ? req.body.sheetName : 'Carteira_InvestDash',
        distributionSheetName:
          typeof req.body?.distributionSheetName === 'string'
            ? req.body.distributionSheetName
            : 'Distribuicao_SmartAporte',
        exportedAt: typeof req.body?.exportedAt === 'string' ? req.body.exportedAt : new Date().toISOString(),
        summary: req.body?.summary || {
          totalPatrimonioBRL: 0,
          usdBrl: 0,
          totalAtivos: 0,
          emCarteira: 0,
          planejados: 0,
          somaPesoIdealPct: 0,
        },
        rows: Array.isArray(req.body?.rows) ? req.body.rows : [],
        distribution: req.body?.distribution || undefined,
      });
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        sheetName: 'Carteira_InvestDash',
        distributionSheetName: 'Distribuicao_SmartAporte',
        rowsExported: 0,
        exportedAt: new Date().toISOString(),
        error: err?.message || 'Erro ao espelhar carteira para o Google Sheets.',
      });
    }
  });

  // =========================================================================
  // 2. Demonstrativos & Screener (Dados Reais B3 · Fundamentus Ao Vivo)
  // =========================================================================
  app.get('/api/statements/screener', async (req, res) => {
    try {
      const numOrUndef = (v: any) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
      const assetType = req.query.assetType === 'fiis' ? 'fiis' : 'stocks';
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const data = await queryLiveScreener({
        assetType,
        forceRefresh,
        sector: req.query.sector ? String(req.query.sector) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
        minRoe: numOrUndef(req.query.minRoe),
        minRoic: numOrUndef(req.query.minRoic),
        maxDebtEbitda: numOrUndef(req.query.maxDebtEbitda),
        minLiquidity: numOrUndef(req.query.minLiquidity),
        minNetMargin: numOrUndef(req.query.minNetMargin),
        maxPvp: numOrUndef(req.query.maxPvp),
        minDy: numOrUndef(req.query.minDy),
      });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao consultar screener' });
    }
  });

  app.get('/api/statements/company/:ticker', async (req, res) => {
    try {
      const bundle = await getLiveCompanyBundle(req.params.ticker);
      if (!bundle) {
        res.status(404).json({
          error: `Ativo "${req.params.ticker.toUpperCase()}" não encontrado na base real da B3/Fundamentus.`,
        });
        return;
      }
      res.json(bundle);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao carregar demonstrativos da empresa' });
    }
  });

  app.post('/api/statements/upload-pdf', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      let textContent = String(req.body?.textContent || '');
      const fileName = file?.originalname || String(req.body?.fileName || 'release.pdf');

      if (file?.buffer && !textContent) {
        try {
          // Dynamically import pdf-parse to avoid initialization side effects
          const pdfMod: any = await import('pdf-parse/lib/pdf-parse.js');
          const parser = pdfMod.default || pdfMod;
          const parsed = await parser(file.buffer);
          textContent = parsed?.text || '';
        } catch {
          textContent = file.buffer.toString('utf8').replace(/[^\x20-\x7E\n]/g, ' ').slice(0, 15000);
        }
      }

      const result = await extractStatementFromPdfText(textContent, fileName);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao extrair demonstrativo do PDF' });
    }
  });

  app.post('/api/statements/publish', (req, res) => {
    try {
      const published = publishStatement(req.body);
      res.json(published);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao publicar demonstrativo' });
    }
  });

  // =========================================================================
  // 3. Inteligência Artificial (Gemini Server-Side Exclusivo)
  // =========================================================================
  app.post('/api/ai/portfolio-audit', async (req, res) => {
    try {
      const result = await runPortfolioAudit(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro na auditoria de IA' });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    try {
      const result = await runAdvisorChat(req.body?.messages || [], req.body?.portfolioContext || {});
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no chat consultor' });
    }
  });

  app.post('/api/ai/asset-analysis', async (req, res) => {
    try {
      const { ticker, fundamentals } = req.body || {};
      let bundle: any;
      try {
        if (ticker) bundle = await getLiveCompanyBundle(ticker);
      } catch {
        // ignore
      }
      const result = await runAssetAnalysis(ticker || 'ATIVO', fundamentals || {}, bundle);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro na análise de ativo' });
    }
  });

  app.post('/api/ai/smart-aporte-insight', async (req, res) => {
    try {
      const result = await runSmartAporteInsight(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no parecer de Smart Aporte' });
    }
  });

  app.post('/api/ai/portfolio-diagnostic', async (req, res) => {
    try {
      const result = await runPortfolioDiagnostic(req.body);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no diagnóstico de carteira' });
    }
  });

  app.post('/api/ai/screener-analysis', async (req, res) => {
    try {
      const { companies = [], filters = {}, sectorBenchmark } = req.body || {};
      const result = await runScreenerAnalysis(companies, filters, sectorBenchmark);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro na análise do Screener' });
    }
  });

  app.post('/api/ai/statement-analysis', async (req, res) => {
    try {
      const ticker = req.body?.ticker;
      const bundle = req.body?.bundle || (ticker ? await getLiveCompanyBundle(ticker) : null);
      if (!bundle) {
        res.status(400).json({ error: 'Ticker ou bundle de demonstrativos obrigatório' });
        return;
      }
      const result = await runStatementAnalysis(bundle);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro na análise de demonstrativos' });
    }
  });

  // Multimodal Trade Extraction from Screenshots / Brokerage Notes (Images & PDF)
  app.post('/api/ai/extract-trades-from-media', upload.array('files', 10), async (req, res) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Envie ao menos uma imagem (print) ou PDF de nota de negociação.' });
        return;
      }

      let knownAssets: Array<{ ticker: string; name?: string; category?: string }> = [];
      if (req.body?.knownAssets) {
        try {
          const parsed = JSON.parse(String(req.body.knownAssets));
          if (Array.isArray(parsed)) knownAssets = parsed;
        } catch {
          // ignore malformed knownAssets hint
        }
      }

      const result = await extractTradesFromMedia(
        files.map((f) => ({
          originalname: f.originalname,
          mimetype: f.mimetype,
          buffer: f.buffer,
        })),
        knownAssets
      );
      res.json(result);
    } catch (err: any) {
      const msg = err?.message || 'Erro ao extrair negociações das imagens';
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  // NEW: Global Financial Chatbot with SSE Streaming & Function Calling
  app.post('/api/ai/global-chat/stream', async (req, res) => {
    try {
      await streamGlobalChatbot(res, {
        messages: req.body?.messages || [],
        screenContext: req.body?.screenContext || {},
        portfolioContext: req.body?.portfolioContext || {},
      });
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || 'Erro no streaming do chatbot global' });
      } else {
        res.end();
      }
    }
  });

  // =========================================================================
  // 4. PWA no-cache headers + Vite Middleware (dev) / Static Dist (prod)
  // =========================================================================
  app.use((req, res, next) => {
    if (req.path === '/sw.js' || req.path === '/' || req.path.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    next();
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '1d', setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    }}));
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[InvestDash] Server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
    // Delay background warm-up so Render healthcheck (/api/health) passes immediately on cold start
    setTimeout(() => {
      fetchBCBFixedIncomeRates().catch((e) => console.warn('[Warmup BCB]', e?.message || e));
      fetchTesouroDiretoTitles().catch((e) => console.warn('[Warmup Tesouro]', e?.message || e));
    }, 8_000);
  });

  // Render.com official recommendation to prevent intermittent 502 Bad Gateway on Node.js
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
}

process.on('unhandledRejection', (reason) => {
  console.error('[InvestDash] Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[InvestDash] Uncaught Exception:', err);
});

startServer().catch((err) => {
  console.error('[InvestDash] Fatal startup error:', err);
  process.exit(1);
});
