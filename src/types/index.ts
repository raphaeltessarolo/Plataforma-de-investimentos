export type AssetCategory =
  | 'Ações'
  | 'FIIs'
  | 'Renda Fixa'
  | 'Cripto'
  | 'Reserva de Emergência'
  | 'Exterior';

export type AssetCurrency = 'BRL' | 'USD';

export type FixedIncomeIndexer = 'CDI' | 'IPCA' | 'PRE' | 'SELIC';

export interface Asset {
  id: string;
  ticker: string;
  name: string;
  type: string;
  category: AssetCategory;
  sector: string;
  isEmergencyReserve: boolean;
  currency: AssetCurrency;
  currentPrice: number;
  ceilingPrice?: number;
  // Renda Fixa / Tesouro Direto
  indexer?: FixedIncomeIndexer;
  indexerRate?: number; // ex: 110 (% CDI), 6.5 (IPCA + 6.5%), 12.8 (% a.a. PRE)
  issueDate?: string; // YYYY-MM-DD
  maturityDate?: string; // YYYY-MM-DD
  taxExempt?: boolean; // LCI/LCA/CRI/CRA/Debênture Incentivada
  institution?: string;
  tesouroTitle?: string;
  manualPriceOverride?: boolean; // Quando true, usa currentPrice manual em vez de Tesouro/BCB automático
  externalId?: string; // ID externo opcional (ex: pluggy:<investmentId>) para conciliação sem duplicação
  createdAt?: string;
}

export interface Transaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  asset_id: string;
  broker_id: string;
  type: 'buy' | 'sell';
  quantity: number;
  price: number;
  costs: number;
  externalId?: string; // ID externo opcional (ex: Binance orderId/tradeId ou Pluggy) para anti-duplicação
}

export interface Broker {
  id: string;
  name: string;
}

export type DividendType = 'Dividendo' | 'JCP' | 'Rendimento';

export interface Dividend {
  id: string;
  asset_id: string;
  date: string; // Data de Pagamento (YYYY-MM-DD)
  type: DividendType;
  value: number; // Valor líquido total (R$)
  dataCom?: string; // Data Com / Data limite de posse (YYYY-MM-DD)
  perShare?: number; // Valor líquido unitário por ação/cota
  source?: 'manual' | 'import' | 'auto';
  eventKey?: string; // Chave canônica para anti-duplicação entre análises
}

export interface EmergencyExpense {
  id: string;
  description: string;
  value: number;
  date: string; // YYYY-MM-DD
  paid: boolean;
}

export interface PlannedIncome {
  id: string;
  description: string;
  value: number;
  date: string; // YYYY-MM-DD
  received: boolean;
}

export interface FundamentalWatchItem {
  id: string;
  ticker: string;
  createdAt: string;
}

export interface RebalanceTargets {
  macro: Record<string, number>; // category -> %
  wallets: Record<string, string[]>; // category -> sub-wallet names
  meso: Record<string, number>; // sub-wallet name -> % within category
  assetWallets: Record<string, string>; // asset_id -> sub-wallet name
  micro: Record<string, number>; // asset_id -> % target within sub-wallet or category
  ceilingPrices: Record<string, number>; // asset_id -> ceiling price
  ignoredAssets: string[]; // asset_id[] (ativos com aporte suspenso)
  suspendedCategories?: string[]; // AssetCategory[] (classes inteiras com aporte suspenso)
  suspendedWallets?: string[]; // "Category::WalletName"[] (subcarteiras com aporte suspenso)
  defaultAporte: number;
  onlyBelowCeiling: boolean;
  autoSyncElderCeilings?: boolean;
  blockElderProibido?: boolean;
  autoMirrorSheets?: boolean;
}

export type PluggyInvestmentGroup =
  | 'acoes'
  | 'fiis'
  | 'etfs_bdrs'
  | 'tesouro'
  | 'renda_fixa'
  | 'fundos'
  | 'previdencia'
  | 'outros';

export type PluggySyncMode = 'positions' | 'transactions';

export type PluggyTxPeriodPreset = '30d' | '3m' | '6m' | '12m' | 'custom';

export interface PluggyExtraItem {
  itemId: string;
  label?: string;
}

export interface PluggyPreferences {
  enabledGroups: PluggyInvestmentGroup[];
  excludedInvestmentIds: string[];
  includedInvestmentIds: string[];
  emergencyReserveIds: string[];
  ignoreZeroBalance: boolean;
  includeDifferences: boolean;
  extraItems: PluggyExtraItem[];
  syncMode?: PluggySyncMode;
  txPeriodPreset?: PluggyTxPeriodPreset;
  txCustomFrom?: string;
  txCustomTo?: string;
  lastSyncedAt?: string;
}

export interface UserSettings {
  exchangeRate: number;
  autoExchangeRate?: boolean;
  targets: RebalanceTargets;
  lastTransactionsImport?: string;
  lastDividendsImport?: string;
  pluggyPreferences?: PluggyPreferences;
}

// Market Quotes & Fixed Income Rates
export interface QuoteData {
  ticker: string;
  symbol: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  currency: string;
  name?: string;
  marketCap?: number;
  dividendYield?: number;
  trailingPE?: number;
  priceToBook?: number;
  updatedAt: string;
  source?: string;
}

export interface FixedIncomeRates {
  cdi: number; // % a.a.
  selic: number; // % a.a.
  ipca: number; // % 12m
  updatedAt: string;
  source?: string;
}

export interface TesouroTitle {
  code: string;
  name: string;
  indexer: FixedIncomeIndexer;
  rateLabel: string;
  annualRate: number;
  unitPrice: number; // PU Venda (Resgate — marcação a mercado real)
  buyPrice?: number; // PU Compra
  minInvestment: number;
  maturityDate: string;
  baseDate?: string; // YYYY-MM-DD (Data Base Tesouro Nacional)
  source?: string;
}

export interface FundamentalsData {
  ticker: string;
  name: string;
  sector: string;
  price: number;
  currency: string;
  lpa: number;
  vpa: number;
  lpa5yAvg: number;
  vpa5yAvg: number;
  dividendPerShare12m: number;
  dividendPerShare5yAvg: number;
  dividendYield: number;
  pe: number;
  pvp: number;
  roe: number;
  roic: number;
  netMargin: number;
  netDebtEbitda: number;
  evEbitda: number;
  marketCap: number;
  grahamPrice: number;
  grahamPrice5y: number;
  bazinPrice: number;
  bazinPrice5y: number;
  history: Array<{
    year: string;
    lpa: number;
    vpa: number;
    dpa: number;
    roe: number;
  }>;
  source?: string;
}

// Market Statements & Screener
export type StatementPeriodType = 'ITR' | 'DFP' | 'LTM';

export interface RawDRE {
  receitaLiquida: number;
  custoBensServicos: number;
  lucroBruto: number;
  despesasOperacionais: number;
  ebit: number;
  ebitda: number;
  resultadoFinanceiro: number;
  impostoRenda: number;
  lucroLiquido: number;
}

export interface RawBalanceSheet {
  ativoTotal: number;
  ativoCirculante: number;
  caixaEquivalentes: number;
  passivoCirculante: number;
  dividaBruta: number;
  dividaLiquida: number;
  patrimonioLiquido: number;
}

export interface StatementMultiples {
  roe: number; // %
  roic: number; // %
  margemBruta: number; // %
  margemEbitda: number; // %
  margemLiquida: number; // %
  dividaLiquidaEbitda: number; // x
  liquidezCorrente: number; // x
  pl: number; // x
  pvp: number; // x
  evEbitda: number; // x
  dy: number; // %
  cagrReceita5a?: number; // %
  cagrLucro5a?: number; // %
}

export interface DiagnosticBadge {
  id: string;
  label: string;
  tone: 'positive' | 'warning' | 'danger' | 'neutral';
  description: string;
}

export interface MarketStatement {
  id: string;
  ticker: string;
  companyName: string;
  sector: string;
  periodType: StatementPeriodType;
  periodLabel: string; // e.g., "3T2026", "2025", "LTM"
  fiscalYear: number;
  quarter?: number;
  priceAtPeriod: number;
  marketCap: number; // in R$ millions
  dre: RawDRE;
  balanceSheet: RawBalanceSheet;
  multiples: StatementMultiples;
  badges: DiagnosticBadge[];
  updatedAt: string;
  source?: string;
}

export interface SectorBenchmark {
  sector: string;
  companyCount: number;
  roe: number;
  roic: number;
  margemLiquida: number;
  margemEbitda: number;
  dividaLiquidaEbitda: number;
  liquidezCorrente: number;
  pvp?: number;
  updatedAt: string;
}

export interface CompanyStatementsBundle {
  ticker: string;
  companyName: string;
  sector: string;
  ltm: MarketStatement;
  quarterly: MarketStatement[]; // 12 quarters ITR
  annual: MarketStatement[]; // 5 years DFP
  benchmark: SectorBenchmark;
  peers: MarketStatement[];
}

// Computed Consolidated Position
export interface ConsolidatedPosition {
  asset: Asset;
  quantity: number;
  averagePrice: number; // in asset currency
  totalCostOriginal: number;
  totalCostBRL: number;
  currentPriceOriginal: number;
  currentValueOriginal: number;
  currentValueBRL: number;
  previousCloseValueBRL: number;
  dailyChangeBRL: number;
  dailyChangePercent: number;
  unrealizedPnlBRL: number;
  unrealizedPnlPercent: number;
  realizedPnlBRL: number;
  dividendsReceivedBRL: number;
  totalReturnBRL: number;
  totalReturnPercent: number;
  weightPercent: number;
  brokerDistribution: Record<string, number>; // broker_id -> qty
  fixedIncomeGrossBRL?: number;
  fixedIncomeNetBRL?: number;
  fixedIncomeTaxBRL?: number;
  fixedIncomeTaxRate?: number;
  pricingSource?: 'live-quote' | 'tesouro-oficial' | 'cdb-bcb-auto' | 'manual';
  tesouroBaseDate?: string;
  ceilingPrice?: number;
  belowCeiling?: boolean;
}

export type PerformancePeriod = '30d' | 'mes' | '1ano' | '12m' | 'global';

// AI Structured Responses
export interface PortfolioAuditResult {
  healthScore: number;
  summary: string;
  subscores: {
    diversification: number;
    risk: number;
    income: number;
    alignment: number;
  };
  strengths: string[];
  risks: string[];
  actionPlan: Array<{
    priority: 'alta' | 'media' | 'baixa';
    title: string;
    detail: string;
  }>;
  modelUsed?: string;
}

export interface ScreenerAIResult {
  executiveSummary: string;
  highlights: {
    quality: { ticker: string; rationale: string };
    solidity: { ticker: string; rationale: string };
    valuation: { ticker: string; rationale: string };
  };
  peerComparison: string;
  riskAlerts: string[];
  modelUsed?: string;
}

export interface CompanyStatementAIResult {
  headline: string;
  pillars: {
    qualityAndProfitability: string;
    financialHealthAndRisks: string;
    valuationAndGrowth: string;
    sectorPositioning: string;
  };
  strengths: string[];
  risks: string[];
  watchpoints: string[];
  modelUsed?: string;
}

// Google Sheets Integration: Radar Elder (Triple Screen + Fundamentos 3 Anos)
export interface ElderRadarRow {
  ticker: string;
  classe: string;
  precoAtual: number | null;
  precoAtualRaw: string;
  moeda: 'BRL' | 'USD';
  dataRef: string;
  mme26M: number | null;
  mme26MRaw: string;
  inclMme26M: string;
  macdHistM: number | null;
  macdHistMRaw: string;
  inclMacdM: string;
  statusTela1: string;
  mme26S: number | null;
  mme26SRaw: string;
  distMme26S: number | null;
  distMme26SRaw: string;
  canalSupS: number | null;
  canalSupSRaw: string;
  canalInfS: number | null;
  canalInfSRaw: string;
  coefCanal: number | null;
  coefCanalRaw: string;
  indiceForca2S: number | null;
  indiceForca2SRaw: string;
  poderUrsos13S: number | null;
  poderUrsos13SRaw: string;
  estocLento: number | null;
  estocLentoRaw: string;
  vereditoElder: string;
  zonaDeValor: string;
  zonaDeValorMin: number | null;
  zonaDeValorMax: number | null;
  pl: number | null;
  plRaw: string;
  lpa: number | null;
  lpaRaw: string;
  roe: number | null;
  roeRaw: string;
  margemLiquida: number | null;
  margemLiquidaRaw: string;
  pvp: number | null;
  pvpRaw: string;
  marketCap: number | null;
  marketCapRaw: string;
  fonteFundamentos: string;
}

export interface ElderRadarResponse {
  configured: boolean;
  source: 'sheets-api-v4' | 'public-csv' | 'unconfigured';
  cached: boolean;
  fetchedAt: string;
  metadata: {
    ultimaAtualizacao: string;
    selicMeta: number | null;
    selicMetaRaw: string;
  };
  rows: ElderRadarRow[];
  error?: string;
}

export interface ElderFundamentoRow {
  ticker: string;
  anoRef: string;
  anoSortKey: number;
  moeda: 'BRL' | 'USD';
  receitaLiquida: number | null;
  receitaLiquidaRaw: string;
  ebitdaEbit: number | null;
  ebitdaEbitRaw: string;
  lucroLiquido: number | null;
  lucroLiquidoRaw: string;
  margemLiquida: number | null;
  margemLiquidaRaw: string;
  roe: number | null;
  roeRaw: string;
  divLiqEbitda: number | null;
  divLiqEbitdaRaw: string;
  dy: number | null;
  dyRaw: string;
  observacaoOrigem: string;
}

export interface ElderFundamentosResponse {
  configured: boolean;
  source: 'sheets-api-v4' | 'public-csv' | 'unconfigured';
  cached: boolean;
  fetchedAt: string;
  rows: ElderFundamentoRow[];
  error?: string;
}

// Global Chatbot Types
export type AppPageId =
  | 'dashboard'
  | 'elder-triple-screen'
  | 'elder-fundamentos'
  | 'screener'
  | 'ai-advisor'
  | 'sectors'
  | 'watchlist'
  | 'brokers'
  | 'transactions'
  | 'dividends'
  | 'emergency'
  | 'smart-aporte'
  | 'fundamentals'
  | 'irpf'
  | 'settings';

export interface ActiveScreenContext {
  page: AppPageId;
  pageTitle: string;
  summary?: string;
  data?: Record<string, unknown>;
}

export interface ChatToolEvent {
  name: string;
  label: string;
  args?: Record<string, unknown>;
  status: 'running' | 'done';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  pageContext?: string;
  toolsUsed?: ChatToolEvent[];
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}
