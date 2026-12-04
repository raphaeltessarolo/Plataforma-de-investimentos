import React, { createContext, useCallback, useContext, useState } from 'react';
import { AppPageId, AssetCurrency } from '../types';
import { formatCurrency } from '../utils/formatters';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'info' | 'error';
}

interface UIContextValue {
  activePage: AppPageId;
  setActivePage: (page: AppPageId) => void;
  elderSelectedTicker: string;
  setElderSelectedTicker: (ticker: string) => void;
  openElderFundamentosForTicker: (ticker: string) => void;
  hideValues: boolean;
  toggleHideValues: () => void;
  maskCurrency: (value: number, currency?: AssetCurrency) => string;
  mobileSidebarOpen: boolean;
  setMobileSidebarOpen: (open: boolean) => void;
  toasts: ToastItem[];
  notify: (message: string, tone?: 'success' | 'info' | 'error') => void;
  syncPWAVersion: () => Promise<void>;
}

const UIContext = createContext<UIContextValue | null>(null);

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [activePage, setActivePage] = useState<AppPageId>('dashboard');
  const [elderSelectedTicker, setElderSelectedTicker] = useState<string>('');
  const [hideValues, setHideValues] = useState<boolean>(() => {
    try {
      return localStorage.getItem('investdash_hide_values') === '1';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const openElderFundamentosForTicker = useCallback((ticker: string) => {
    setElderSelectedTicker(ticker.trim().toUpperCase());
    setActivePage('elder-fundamentos');
    setMobileSidebarOpen(false);
  }, []);

  const toggleHideValues = useCallback(() => {
    setHideValues((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('investdash_hide_values', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const maskCurrency = useCallback(
    (value: number, currency: AssetCurrency = 'BRL') => formatCurrency(value, currency, hideValues),
    [hideValues]
  );

  const notify = useCallback((message: string, tone: 'success' | 'info' | 'error' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const syncPWAVersion = useCallback(async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update()));
      }
      notify('Cache limpo e versão PWA sincronizada!', 'success');
      setTimeout(() => window.location.reload(), 650);
    } catch {
      notify('Sincronização concluída.', 'info');
    }
  }, [notify]);

  return (
    <UIContext.Provider
      value={{
        activePage,
        setActivePage,
        elderSelectedTicker,
        setElderSelectedTicker,
        openElderFundamentosForTicker,
        hideValues,
        toggleHideValues,
        maskCurrency,
        mobileSidebarOpen,
        setMobileSidebarOpen,
        toasts,
        notify,
        syncPWAVersion,
      }}
    >
      {children}
    </UIContext.Provider>
  );
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside UIProvider');
  return ctx;
}
