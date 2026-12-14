import React from 'react';
import { BarChart3, LogIn, Sparkles } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { UIProvider, useUI } from './contexts/UIContext';
import { QuotesProvider } from './contexts/QuotesContext';
import { PortfolioProvider } from './contexts/PortfolioContext';
import { ChatbotProvider } from './contexts/ChatbotContext';
import { Layout } from './components/Layout';
import { FirebaseConnectModal } from './components/FirebaseConnectModal';
import { SheetsMirrorSyncer } from './components/SheetsMirrorSyncer';
import { DashboardPage } from './pages/DashboardPage';
import { SectorComparisonPage } from './pages/SectorComparisonPage';
import { AIAdvisorPage } from './pages/AIAdvisorPage';
import { SectorsPage } from './pages/SectorsPage';
import { WatchlistPage } from './pages/WatchlistPage';
import { BrokersPage } from './pages/BrokersPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { DividendsPage } from './pages/DividendsPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { SmartAportePage } from './pages/SmartAportePage';
import { FundamentalsPage } from './pages/FundamentalsPage';
import { IRPFPage } from './pages/IRPFPage';
import { SettingsPage } from './pages/SettingsPage';
import { ElderTripleScreenPage } from './pages/ElderTripleScreenPage';
import { ElderFundamentosPage } from './pages/ElderFundamentosPage';

function ActivePageRouter() {
  const { activePage } = useUI();

  switch (activePage) {
    case 'dashboard':
      return <DashboardPage />;
    case 'screener':
      return <SectorComparisonPage />;
    case 'ai-advisor':
      return <AIAdvisorPage />;
    case 'sectors':
      return <SectorsPage />;
    case 'watchlist':
      return <WatchlistPage />;
    case 'brokers':
      return <BrokersPage />;
    case 'transactions':
      return <TransactionsPage />;
    case 'dividends':
      return <DividendsPage />;
    case 'emergency':
      return <EmergencyPage />;
    case 'smart-aporte':
      return <SmartAportePage />;
    case 'fundamentals':
      return <FundamentalsPage />;
    case 'elder-triple-screen':
      return <ElderTripleScreenPage />;
    case 'elder-fundamentos':
      return <ElderFundamentosPage />;
    case 'irpf':
      return <IRPFPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
}

function AuthenticatedShell() {
  const {
    user,
    loading,
    signInWithGoogle,
    enterDemoMode,
    firebaseConfig,
    setFirebaseModalOpen,
    error,
  } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-teal-400">
            <BarChart3 className="h-6 w-6 animate-pulse" />
          </div>
          <p className="mt-3 text-sm font-medium text-slate-600">Conectando ao InvestDash...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-teal-400">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">InvestDash</h1>
              <p className="text-xs text-slate-500">Consolidação Multi-Ativos, Fundamentalista & IA</p>
            </div>
          </div>

          {firebaseConfig && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
              Firebase conectado ao projeto <strong className="font-mono-num">{firebaseConfig.projectId}</strong>
              {firebaseConfig.firestoreDatabaseId ? ` (DB: ${firebaseConfig.firestoreDatabaseId})` : ''}.
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed text-slate-600">
            Entre com sua conta Google para carregar sua base real do Cloud Firestore ou explore no Modo Demonstração Local.
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={signInWithGoogle}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-700"
            >
              <LogIn className="h-4 w-4" /> Entrar com Google
            </button>
            <button
              type="button"
              onClick={enterDemoMode}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Sparkles className="h-4 w-4 text-teal-600" /> Entrar no Modo Demonstração
            </button>
            <button
              type="button"
              onClick={() => setFirebaseModalOpen(true)}
              className="w-full pt-1 text-center text-xs font-medium text-teal-700 hover:underline"
            >
              Configurar / trocar projeto Firebase
            </button>
          </div>
        </div>
        <FirebaseConnectModal />
      </div>
    );
  }

  return (
    <PortfolioProvider>
      <SheetsMirrorSyncer />
      <ChatbotProvider>
        <Layout>
          <ActivePageRouter />
        </Layout>
      </ChatbotProvider>
    </PortfolioProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <UIProvider>
        <QuotesProvider>
          <AuthenticatedShell />
        </QuotesProvider>
      </UIProvider>
    </AuthProvider>
  );
}
