import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { usePortfolio } from './PortfolioContext';
import { useUI } from './UIContext';
import { ActiveScreenContext, AppPageId, ChatMessage, ChatSession, ChatToolEvent } from '../types';
import { uid } from '../utils/formatters';

const SESSIONS_STORAGE_PREFIX = 'investdash_chat_sessions_v2_';

const PAGE_TITLES: Record<AppPageId, string> = {
  dashboard: 'Dashboard Patrimonial',
  screener: 'Comparativo & Screener',
  'ai-advisor': 'Análise IA (Gemini)',
  sectors: 'Distribuição Setorial',
  watchlist: 'Meus Ativos & Radar',
  brokers: 'Corretoras',
  transactions: 'Transações',
  dividends: 'Dividendos & Proventos',
  emergency: 'Reserva de Emergência',
  'smart-aporte': 'Smart Aporte',
  fundamentals: 'Radar Graham & Bazin',
  'elder-triple-screen': 'Triple Screen (Radar Elder)',
  'elder-fundamentos': 'Fundamentos 3 Anos (Radar Elder)',
  irpf: 'Imposto de Renda (IRPF)',
  settings: 'Configurações',
};

interface ChatbotContextValue {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  toggleOpen: () => void;
  sessions: ChatSession[];
  activeSessionId: string;
  activeSession: ChatSession | null;
  streaming: boolean;
  screenContext: ActiveScreenContext;
  registerScreenContext: (ctx: Partial<ActiveScreenContext>) => void;
  contextualSuggestions: string[];
  sendMessage: (text: string) => Promise<void>;
  createNewSession: () => void;
  selectSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => Promise<void>;
  clearCurrentSession: () => void;
  saveCurrentSession: () => Promise<void>;
}

const ChatbotContext = createContext<ChatbotContextValue | null>(null);

function createEmptySession(): ChatSession {
  const now = new Date().toISOString();
  return {
    id: uid('chat'),
    title: 'Nova conversa',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function ChatbotProvider({ children }: { children: React.ReactNode }) {
  const { user, isFirebaseEnabled } = useAuth();
  const { activePage, notify } = useUI();
  const { buildAIPortfolioPayload } = usePortfolio();

  const [isOpen, setIsOpen] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([createEmptySession()]);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => sessions[0].id);
  const [streaming, setStreaming] = useState(false);
  const [extraScreenData, setExtraScreenData] = useState<{ summary?: string; data?: Record<string, unknown> }>({});
  const abortRef = useRef<AbortController | null>(null);

  const useFirestore = Boolean(isFirebaseEnabled && db && user && !user.isDemo);
  const storageKey = `${SESSIONS_STORAGE_PREFIX}${user?.uid || 'anon'}`;

  // Reset screen-specific detail when navigating between pages
  useEffect(() => {
    setExtraScreenData({});
  }, [activePage]);

  const screenContext: ActiveScreenContext = useMemo(
    () => ({
      page: activePage,
      pageTitle: PAGE_TITLES[activePage] || 'InvestDash',
      summary: extraScreenData.summary,
      data: extraScreenData.data,
    }),
    [activePage, extraScreenData]
  );

  const registerScreenContext = useCallback((ctx: Partial<ActiveScreenContext>) => {
    setExtraScreenData((prev) => {
      const nextSummary = ctx.summary ?? prev.summary;
      const nextData = ctx.data ?? prev.data;
      if (JSON.stringify(prev.data) === JSON.stringify(nextData) && prev.summary === nextSummary) {
        return prev;
      }
      return { summary: nextSummary, data: nextData };
    });
  }, []);

  // Load persisted chat sessions from Firestore or localStorage
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const loadSessions = async () => {
      try {
        if (useFirestore && db) {
          const snap = await getDocs(collection(db, 'users', user.uid, 'chat_sessions'));
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) }) as ChatSession)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          if (!cancelled && list.length > 0) {
            setSessions(list);
            setActiveSessionId(list[0].id);
          }
        } else {
          const raw = localStorage.getItem(storageKey);
          if (raw) {
            const parsed = JSON.parse(raw) as ChatSession[];
            if (!cancelled && Array.isArray(parsed) && parsed.length > 0) {
              setSessions(parsed);
              setActiveSessionId(parsed[0].id);
            }
          }
        }
      } catch {
        // ignore
      }
    };
    loadSessions();
    return () => {
      cancelled = true;
    };
  }, [user, useFirestore, storageKey]);

  // Persist sessions locally automatically
  useEffect(() => {
    if (!user || useFirestore) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(sessions.slice(0, 20)));
    } catch {
      // ignore
    }
  }, [sessions, user, useFirestore, storageKey]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0] || null,
    [sessions, activeSessionId]
  );

  const persistSessionToFirestore = useCallback(
    async (session: ChatSession) => {
      if (useFirestore && db && user) {
        await setDoc(doc(db, 'users', user.uid, 'chat_sessions', session.id), session, { merge: true });
      }
    },
    [useFirestore, user]
  );

  const contextualSuggestions = useMemo(() => {
    const selectedTicker = screenContext.data?.selectedCompanyTicker as string | undefined;
    if (selectedTicker) {
      return [
        `Explique o ROIC da empresa ${selectedTicker} que estou vendo`,
        `Compare ${selectedTicker} e EGIE3 da minha base`,
        `Qual o preço teto e os riscos de ${selectedTicker}?`,
      ];
    }

    switch (activePage) {
      case 'screener':
        return [
          'Compare WEGE3 e EGIE3 da minha base',
          'Quais empresas do Screener têm ROE > 20% e baixa dívida?',
          'Explique o ROIC da empresa que estou vendo',
        ];
      case 'smart-aporte':
        return [
          'Quanto devo aportar este mês se eu tiver R$ 3.000?',
          'Quais ativos da minha carteira estão acima do preço teto?',
          'Como equilibrar minha exposição em Exterior e Ações?',
        ];
      case 'fundamentals':
        return [
          'Quais ativos da minha carteira estão acima do preço teto?',
          'Compare WEGE3 e BBAS3 em valuation e dividendos',
          'Quais papéis têm maior margem de segurança por Graham?',
        ];
      case 'elder-triple-screen':
        return [
          'Quais ativos estão em ZONA DE VALOR (APORTAR) no Triple Screen?',
          'Explique como combinar Tela 1 (Mensal) e Tela 2 (Semanal) do Alexander Elder',
          'Quais papéis da planilha têm tendência de alta forte sem estarem esticados?',
        ];
      case 'elder-fundamentos':
        return [
          'Analise a evolução de Receita e Lucro dos últimos 3 anos do ativo selecionado',
          'Quais empresas apresentam ROE consistente e Dív. Líq./EBITDA controlada?',
          'Como interpretar o DY em empresas de crescimento vs pagadoras de dividendos?',
        ];
      case 'emergency':
        return [
          'Minha reserva de emergência está adequada ao fluxo de caixa?',
          'Quanto devo aportar este mês se eu tiver R$ 3.000?',
          'Qual a rentabilidade líquida da minha Renda Fixa?',
        ];
      default:
        return [
          'Quanto devo aportar este mês se eu tiver R$ 3.000?',
          'Quais ativos da minha carteira estão acima do preço teto?',
          'Compare WEGE3 e EGIE3 da minha base',
          'Faça um resumo dos riscos da minha carteira atual',
        ];
    }
  }, [activePage, screenContext.data]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming || !activeSession) return;

      const userMsg: ChatMessage = {
        id: uid('msg'),
        role: 'user',
        content: text,
        timestamp: new Date().toISOString(),
        pageContext: screenContext.pageTitle,
      };

      const assistantMsgId = uid('msg');
      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        pageContext: screenContext.pageTitle,
        toolsUsed: [],
      };

      const isFirstMessage = activeSession.messages.length === 0;
      const newTitle = isFirstMessage ? text.slice(0, 44) + (text.length > 44 ? '…' : '') : activeSession.title;

      const updatedHistory = [...activeSession.messages, userMsg];

      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                title: newTitle,
                updatedAt: new Date().toISOString(),
                messages: [...s.messages, userMsg, assistantPlaceholder],
              }
            : s
        )
      );

      setStreaming(true);
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      let accContent = '';
      let accTools: ChatToolEvent[] = [];

      try {
        const resp = await fetch('/api/ai/global-chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            messages: updatedHistory.map((m) => ({ role: m.role, content: m.content })),
            screenContext,
            portfolioContext: buildAIPortfolioPayload(),
          }),
        });

        if (!resp.ok || !resp.body) {
          throw new Error('Falha ao conectar ao assistente global.');
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const updateAssistant = () => {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSession.id
                ? {
                    ...s,
                    updatedAt: new Date().toISOString(),
                    messages: s.messages.map((m) =>
                      m.id === assistantMsgId
                        ? { ...m, content: accContent, toolsUsed: [...accTools] }
                        : m
                    ),
                  }
                : s
            )
          );
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            const lines = block.split('\n');
            let eventName = 'message';
            let dataStr = '';
            for (const line of lines) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (!dataStr) continue;
            try {
              const payload = JSON.parse(dataStr);
              if (eventName === 'tool_call') {
                accTools = [...accTools, { name: payload.name, label: payload.label, args: payload.args, status: 'running' }];
                updateAssistant();
              } else if (eventName === 'tool_result') {
                accTools = accTools.map((t) =>
                  t.name === payload.name && t.label === payload.label ? { ...t, status: 'done' } : t
                );
                updateAssistant();
              } else if (eventName === 'chunk') {
                accContent += payload.text || '';
                updateAssistant();
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        // Persist updated session to Firestore if logged in
        const finalSession: ChatSession = {
          ...activeSession,
          title: newTitle,
          updatedAt: new Date().toISOString(),
          messages: [
            ...updatedHistory,
            { ...assistantPlaceholder, content: accContent, toolsUsed: accTools },
          ],
        };
        await persistSessionToFirestore(finalSession);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          const fallbackMsg = 'Desculpe, ocorreu uma instabilidade ao consultar o assistente. Tente novamente.';
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSession.id
                ? {
                    ...s,
                    messages: s.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, content: accContent || fallbackMsg } : m
                    ),
                  }
                : s
            )
          );
        }
      } finally {
        setStreaming(false);
      }
    },
    [streaming, activeSession, screenContext, buildAIPortfolioPayload, persistSessionToFirestore]
  );

  const createNewSession = useCallback(() => {
    const s = createEmptySession();
    setSessions((prev) => [s, ...prev]);
    setActiveSessionId(s.id);
  }, []);

  const selectSession = useCallback((id: string) => {
    setActiveSessionId(id);
  }, []);

  const deleteSession = useCallback(
    async (id: string) => {
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        if (remaining.length === 0) {
          const fresh = createEmptySession();
          setActiveSessionId(fresh.id);
          return [fresh];
        }
        if (activeSessionId === id) {
          setActiveSessionId(remaining[0].id);
        }
        return remaining;
      });
      if (useFirestore && db && user) {
        await deleteDoc(doc(db, 'users', user.uid, 'chat_sessions', id)).catch(() => {});
      }
    },
    [activeSessionId, useFirestore, user]
  );

  const clearCurrentSession = useCallback(() => {
    if (!activeSession) return;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id ? { ...s, title: 'Nova conversa', messages: [], updatedAt: new Date().toISOString() } : s
      )
    );
  }, [activeSession]);

  const saveCurrentSession = useCallback(async () => {
    if (!activeSession) return;
    await persistSessionToFirestore(activeSession);
    notify('Sessão de chat salva no histórico!', 'success');
  }, [activeSession, persistSessionToFirestore, notify]);

  return (
    <ChatbotContext.Provider
      value={{
        isOpen,
        setIsOpen,
        toggleOpen: () => setIsOpen((v) => !v),
        sessions,
        activeSessionId,
        activeSession,
        streaming,
        screenContext,
        registerScreenContext,
        contextualSuggestions,
        sendMessage,
        createNewSession,
        selectSession,
        deleteSession,
        clearCurrentSession,
        saveCurrentSession,
      }}
    >
      {children}
    </ChatbotContext.Provider>
  );
}

export function useChatbot() {
  const ctx = useContext(ChatbotContext);
  if (!ctx) throw new Error('useChatbot must be used inside ChatbotProvider');
  return ctx;
}
