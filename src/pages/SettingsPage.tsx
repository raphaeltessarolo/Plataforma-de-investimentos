import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Upload, RefreshCw, Database, DollarSign, RotateCcw, Flame, LogIn } from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useQuotes } from '../contexts/QuotesContext';
import { useUI } from '../contexts/UIContext';
import { useAuth } from '../contexts/AuthContext';

export function SettingsPage() {
  const {
    assets,
    transactions,
    brokers,
    dividends,
    emergencyExpenses,
    plannedIncomes,
    fundamentalsWatchlist,
    settings,
    effectiveExchangeRate,
    syncStats,
    firestoreError,
    reloadPortfolio,
    updateSettings,
    restoreBackup,
    resetDemoData,
  } = usePortfolio();
  const { usdBrl } = useQuotes();
  const { syncPWAVersion, notify } = useUI();
  const {
    user,
    isFirebaseEnabled,
    firebaseConfig,
    firebaseSource,
    signInWithGoogle,
    setFirebaseModalOpen,
    disconnectCustomFirebase,
  } = useAuth();

  const [manualFx, setManualFx] = useState(String(settings.exchangeRate || 5.75));

  const handleExportJSON = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: '2.0.0',
      assets,
      transactions,
      brokers,
      dividends,
      emergencyExpenses,
      plannedIncomes,
      fundamentalsWatchlist,
      settings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `investdash-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Backup JSON exportado com sucesso.', 'success');
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(assets), 'Ativos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(transactions), 'Transacoes');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dividends), 'Dividendos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(brokers), 'Corretoras');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(emergencyExpenses), 'Despesas');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(plannedIncomes), 'Receitas');
    XLSX.writeFile(wb, `investdash-carteira-${new Date().toISOString().slice(0, 10)}.xlsx`);
    notify('Planilha Excel (.xlsx) exportada com sucesso.', 'success');
  };

  const handleImportJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await restoreBackup(parsed);
      notify('Backup JSON restaurado com sucesso!', 'success');
    } catch {
      notify('Arquivo JSON inválido.', 'error');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Configurações & Backup</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Conexão Firebase / Google, taxa de câmbio USD/BRL, exportação completa em Excel (.xlsx) e JSON e gerenciamento PWA
        </p>
      </div>

      {/* Firebase Connection & Firestore Diagnostics */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Flame className="h-4 w-4 text-amber-600" />
            Conexão Firebase & Cloud Firestore
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              syncStats.source === 'firestore'
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
            }`}
          >
            {syncStats.source === 'firestore' ? 'Sincronizado com Cloud Firestore' : 'Modo Demonstração Local'}
          </span>
        </div>

        <div className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-500">Projeto Firebase</div>
            <div className="mt-0.5 font-mono-num font-bold text-slate-900">
              {firebaseConfig?.projectId || 'Não configurado'}
            </div>
            <div className="text-[10px] text-slate-500">Origem: {firebaseSource}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-500">Database ID</div>
            <div className="mt-0.5 font-mono-num font-bold text-slate-900">
              {firebaseConfig?.firestoreDatabaseId || '(default)'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-500">Usuário / UID</div>
            <div className="mt-0.5 truncate font-mono-num font-semibold text-slate-900">{user?.email || '—'}</div>
            <div className="truncate font-mono-num text-[10px] text-slate-500">{user?.uid || '—'}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-500">Documentos Carregados</div>
            <div className="mt-0.5 font-mono-num text-[11px] font-semibold text-slate-800">
              {syncStats.assets} ativos · {syncStats.transactions} tx · {syncStats.dividends} div · {syncStats.brokers} corr.
            </div>
            {Boolean(syncStats.synthesizedAssets) && (
              <div className="text-[10px] text-teal-700">
                +{syncStats.synthesizedAssets} recuperado(s) via transações
              </div>
            )}
          </div>
        </div>

        {(syncStats.sampleAssetKeys?.length || syncStats.sampleTxKeys?.length) ? (
          <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 font-mono-num text-[10px] text-slate-500">
            {syncStats.sampleAssetKeys?.length ? <div>Campos assets: {syncStats.sampleAssetKeys.join(', ')}</div> : null}
            {syncStats.sampleTxKeys?.length ? <div>Campos transactions: {syncStats.sampleTxKeys.join(', ')}</div> : null}
          </div>
        ) : null}

        {firestoreError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {firestoreError}
          </div>
        )}

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setFirebaseModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Flame className="h-3.5 w-3.5 text-amber-400" />
            {isFirebaseEnabled ? 'Editar / Trocar Config Firebase' : 'Conectar meu Firebase'}
          </button>

          {isFirebaseEnabled && user?.isDemo && (
            <button
              type="button"
              onClick={signInWithGoogle}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <LogIn className="h-3.5 w-3.5" /> Entrar com Google
            </button>
          )}

          {syncStats.source === 'firestore' && (
            <button
              type="button"
              onClick={() => {
                reloadPortfolio();
                notify('Recarregando coleções do Cloud Firestore...', 'info');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-teal-600" /> Recarregar do Firestore
            </button>
          )}

          {firebaseSource === 'local' && (
            <button
              type="button"
              onClick={disconnectCustomFirebase}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              Desconectar Config Local
            </button>
          )}
        </div>
      </div>

      {/* Exchange Rate */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <DollarSign className="h-4 w-4 text-teal-600" />
          Taxa de Câmbio USD / BRL
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={settings.autoExchangeRate !== false}
            onChange={(e) => updateSettings({ autoExchangeRate: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-teal-600"
          />
          Usar cotação automática ao vivo (USDBRL=X: R$ {usdBrl.toFixed(2)})
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="text-[11px] font-semibold text-slate-600">Taxa Manual (BRL por 1 USD)</label>
            <input
              type="number"
              step="0.01"
              value={manualFx}
              onChange={(e) => setManualFx(e.target.value)}
              disabled={settings.autoExchangeRate !== false}
              className="mt-1 block w-40 rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs disabled:bg-slate-100"
            />
          </div>
          <button
            type="button"
            disabled={settings.autoExchangeRate !== false}
            onClick={() => {
              const v = Number(manualFx);
              if (v > 0) {
                updateSettings({ exchangeRate: v });
                notify(`Taxa manual salva em R$ ${v.toFixed(2)}.`, 'success');
              }
            }}
            className="mt-5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
          >
            Salvar Câmbio Manual
          </button>
          <div className="mt-5 text-xs text-slate-500">
            Taxa ativa nos cálculos: <span className="font-mono-num font-bold text-slate-900">R$ {effectiveExchangeRate.toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Backup & Restore */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Database className="h-4 w-4 text-teal-600" />
          Backup & Restauração Completa
        </div>
        <p className="text-xs text-slate-500">
          Exporte toda a sua carteira (ativos, transações, dividendos, corretoras, reserva e metas) em Excel ou JSON para segurança ou migração.
        </p>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Download className="h-4 w-4" /> Exportar Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={handleExportJSON}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Download className="h-4 w-4" /> Exportar Backup (.json)
          </button>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-4 w-4 text-teal-600" /> Restaurar Backup (.json)
            <input type="file" accept=".json,application/json" onChange={handleImportJSON} className="hidden" />
          </label>
        </div>
      </div>

      {/* PWA & Cache Management */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <RefreshCw className="h-4 w-4 text-teal-600" />
          PWA, Cache & Dados de Demonstração
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={syncPWAVersion}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-teal-600" /> Limpar Cache & Atualizar Service Worker
          </button>

          <button
            type="button"
            onClick={() => {
              resetDemoData();
              notify('Dados de demonstração restaurados ao estado inicial.', 'info');
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Restaurar Portfólio Demo Inicial
          </button>
        </div>
      </div>
    </div>
  );
}
