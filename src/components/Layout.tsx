import React from 'react';
import {
  LayoutDashboard,
  BarChart3,
  Sparkles,
  PieChart,
  Briefcase,
  Building2,
  ArrowLeftRight,
  Coins,
  ShieldCheck,
  Target,
  Compass,
  FileSpreadsheet,
  Settings,
  Eye,
  EyeOff,
  RefreshCw,
  Menu,
  X,
  LogOut,
  DownloadCloud,
  CheckCircle2,
  AlertCircle,
  Info,
  Flame,
} from 'lucide-react';
import { AppPageId } from '../types';
import { useUI } from '../contexts/UIContext';
import { useQuotes } from '../contexts/QuotesContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useAuth } from '../contexts/AuthContext';
import { GlobalChatbotWidget } from './GlobalChatbotWidget';
import { FirebaseConnectModal } from './FirebaseConnectModal';

interface NavGroup {
  label: string;
  items: Array<{ id: AppPageId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Visão Geral & Estratégia',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'smart-aporte', label: 'Smart Aporte', icon: Target },
      { id: 'ai-advisor', label: 'Análise IA (Gemini)', icon: Sparkles },
    ],
  },
  {
    label: 'Análise Fundamentalista',
    items: [
      { id: 'screener', label: 'Comparativo & Screener', icon: BarChart3 },
      { id: 'fundamentals', label: 'Radar Graham & Bazin', icon: Compass },
      { id: 'sectors', label: 'Distribuição Setorial', icon: PieChart },
    ],
  },
  {
    label: 'Gestão da Carteira',
    items: [
      { id: 'watchlist', label: 'Meus Ativos & Radar', icon: Briefcase },
      { id: 'transactions', label: 'Transações', icon: ArrowLeftRight },
      { id: 'dividends', label: 'Dividendos', icon: Coins },
      { id: 'emergency', label: 'Reserva de Emergência', icon: ShieldCheck },
      { id: 'brokers', label: 'Corretoras', icon: Building2 },
    ],
  },
  {
    label: 'Fiscal & Sistema',
    items: [
      { id: 'irpf', label: 'Imposto de Renda', icon: FileSpreadsheet },
      { id: 'settings', label: 'Configurações', icon: Settings },
    ],
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    activePage,
    setActivePage,
    hideValues,
    toggleHideValues,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    toasts,
    syncPWAVersion,
    notify,
  } = useUI();
  const { status, loading: quotesLoading, lastUpdated, usdBrl, fixedIncomeRates, refreshQuotes } = useQuotes();
  const { assets, loading: portfolioLoading, syncStats, firestoreError, reloadPortfolio } = usePortfolio();
  const { user, logout, isFirebaseEnabled, firebaseConfig, setFirebaseModalOpen, signInWithGoogle } = useAuth();

  const handleRefreshQuotes = async () => {
    await refreshQuotes(
      assets.map((a) => a.ticker),
      true
    );
    notify('Cotações, câmbio e taxas BCB atualizados.', 'success');
  };

  const statusMeta = {
    live: { dot: 'bg-emerald-500', label: 'Ao vivo' },
    cached: { dot: 'bg-teal-500', label: 'Cache 10m' },
    syncing: { dot: 'bg-amber-500 animate-pulse', label: 'Sincronizando' },
    error: { dot: 'bg-red-500', label: 'Offline' },
  }[status];

  const SidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-200">
      {/* Brand */}
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 font-bold text-white shadow-sm">
            <BarChart3 className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">InvestDash</div>
            <div className="text-[11px] font-medium text-slate-400">Wealth & Research</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Fechar menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Live market mini-strip */}
      <div className="border-b border-slate-800 bg-slate-950/50 px-4 py-2.5 text-[11px]">
        <div className="flex items-center justify-between text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} />
            <span className="font-medium text-slate-300">{statusMeta.label}</span>
          </span>
          <span className="font-mono-num text-slate-300">USD R$ {usdBrl.toFixed(2)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400 font-mono-num">
          <span>CDI {fixedIncomeRates.cdi.toFixed(2)}%</span>
          <span>SELIC {fixedIncomeRates.selic.toFixed(2)}%</span>
          <span>IPCA {fixedIncomeRates.ipca.toFixed(2)}%</span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    id={`nav-${item.id}`}
                    type="button"
                    onClick={() => {
                      setActivePage(item.id);
                      setMobileSidebarOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-teal-600/20 text-teal-300'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-400' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Footer actions */}
      <div className="border-t border-slate-800 p-3 space-y-2">
        <button
          type="button"
          onClick={syncPWAVersion}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          <DownloadCloud className="h-3.5 w-3.5 text-teal-400" />
          Sincronizar Versão PWA
        </button>

        {user && (
          <div className="flex items-center justify-between rounded-lg bg-slate-800/50 px-2.5 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-white">{user.displayName}</div>
              <div className="truncate text-[10px] text-slate-400">
                {user.isDemo ? 'Modo Demonstração Local' : user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sair"
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-700 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative z-10 w-68 max-w-[82vw]">{SidebarContent}</div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden items-center gap-2 text-xs text-slate-500 sm:flex">
              <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} />
              <span>Cotações: {statusMeta.label}</span>
              {lastUpdated && (
                <span className="text-slate-400 font-mono-num">
                  · {new Date(lastUpdated).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="btn-refresh-quotes"
              type="button"
              onClick={handleRefreshQuotes}
              disabled={quotesLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-teal-600 ${quotesLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Atualizar Cotações</span>
            </button>

            <button
              id="btn-toggle-privacy"
              type="button"
              onClick={toggleHideValues}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                hideValues
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="Alternar modo privacidade"
            >
              {hideValues ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{hideValues ? 'Valores Ocultos' : 'Privacidade'}</span>
            </button>
          </div>
        </header>

        {/* Demo Mode / Firestore Diagnostic Banner */}
        {user?.isDemo && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950 sm:px-6">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <strong>Modo Demonstração (dados simulados):</strong>{' '}
                  {isFirebaseEnabled
                    ? 'Firebase configurado — entre com sua conta Google para carregar sua carteira real.'
                    : 'Conecte seu projeto Firebase (ou adicione as variáveis VITE_FIREBASE_* no Render) para puxar sua base real.'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isFirebaseEnabled ? (
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    className="rounded-md bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                  >
                    Entrar com Google
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setFirebaseModalOpen(true)}
                    className="rounded-md bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                  >
                    Conectar meu Firebase
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {firestoreError && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900 sm:px-6">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{firestoreError}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={reloadPortfolio}
                  className="rounded-md bg-red-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                >
                  Tentar novamente
                </button>
                <button
                  type="button"
                  onClick={() => setFirebaseModalOpen(true)}
                  className="rounded-md border border-red-300 bg-white px-3 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50"
                >
                  Revisar config Firebase
                </button>
              </div>
            </div>
          </div>
        )}

        {!user?.isDemo && !firestoreError && !portfolioLoading && syncStats.source === 'firestore' && syncStats.assets === 0 && syncStats.transactions === 0 && (
          <div className="border-b border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-950 sm:px-6">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Conectado ao Firebase ({user?.email})</strong>, mas nenhum ativo foi encontrado no banco{' '}
                <code>{firebaseConfig?.firestoreDatabaseId || '(default)'}</code>. Se sua carteira antiga estava em um banco Firestore nomeado do AI Studio (ex: <code>ai-studio-...</code>), informe o <strong>Firestore Database ID</strong>.
              </span>
              <button
                type="button"
                onClick={() => setFirebaseModalOpen(true)}
                className="rounded-md bg-teal-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
              >
                Informar Database ID
              </button>
            </div>
          </div>
        )}

        {/* Page body */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {/* Toast stack */}
      <div className="pointer-events-none fixed bottom-20 right-4 z-50 flex flex-col gap-2 sm:right-6">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg animate-fade-in-up ${
              t.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : t.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-slate-200 bg-white text-slate-800'
            }`}
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : t.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 text-red-600" />
            ) : (
              <Info className="h-4 w-4 text-teal-600" />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* NEW: Global Persistent Financial Chatbot Widget */}
      <GlobalChatbotWidget />
      <FirebaseConnectModal />
    </div>
  );
}
