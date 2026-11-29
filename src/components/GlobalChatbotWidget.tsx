import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  MessageSquareText,
  X,
  Send,
  Sparkles,
  History,
  Plus,
  Trash2,
  Save,
  Eraser,
  Loader2,
  CheckCircle2,
  Wrench,
  Compass,
} from 'lucide-react';
import { useChatbot } from '../contexts/ChatbotContext';

export function GlobalChatbotWidget() {
  const {
    isOpen,
    setIsOpen,
    toggleOpen,
    sessions,
    activeSession,
    activeSessionId,
    streaming,
    screenContext,
    contextualSuggestions,
    sendMessage,
    createNewSession,
    selectSession,
    deleteSession,
    clearCurrentSession,
    saveCurrentSession,
  } = useChatbot();

  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, activeSession?.messages.length, activeSession?.messages[activeSession.messages.length - 1]?.content]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || streaming) return;
    const prompt = input;
    setInput('');
    await sendMessage(prompt);
  };

  return (
    <>
      {/* Discreet Floating Trigger Button */}
      {!isOpen && (
        <button
          id="btn-open-global-chatbot"
          type="button"
          onClick={toggleOpen}
          className="fixed bottom-5 right-5 z-40 flex items-center gap-2.5 rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xl ring-1 ring-slate-700/60 transition hover:bg-teal-700 hover:shadow-2xl active:scale-95"
          title="Abrir Copiloto Financeiro Global"
        >
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          <MessageSquareText className="h-4.5 w-4.5 text-teal-300" />
          <span className="hidden sm:inline">Copiloto IA</span>
        </button>
      )}

      {/* Persistent Slide-Over Drawer (stays alive without leaving current screen) */}
      {isOpen && (
        <aside
          id="global-chatbot-drawer"
          aria-label="Chatbot Financeiro Global"
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col border-l border-slate-200 bg-white shadow-2xl animate-slide-in-right"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3.5 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-sm font-semibold">Copiloto Financeiro Global</h2>
                  <span className="rounded bg-teal-500/20 px-1.5 py-0.5 text-[10px] font-medium text-teal-300">
                    SSE · Tools
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-400">
                  <Compass className="h-3 w-3 shrink-0 text-teal-400" />
                  <span className="truncate">
                    Contexto: {screenContext.pageTitle}
                    {screenContext.data?.selectedCompanyTicker
                      ? ` · ${String(screenContext.data.selectedCompanyTicker)}`
                      : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                title="Histórico de conversas"
                className={`rounded-md p-1.5 transition ${
                  showHistory ? 'bg-slate-700 text-teal-300' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <History className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={saveCurrentSession}
                title="Salvar conversa no Firestore"
                className="rounded-md p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                <Save className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={clearCurrentSession}
                title="Limpar conversa atual"
                className="rounded-md p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                <Eraser className="h-4 w-4" />
              </button>
              <button
                id="btn-close-global-chatbot"
                type="button"
                onClick={() => setIsOpen(false)}
                title="Fechar painel"
                className="rounded-md p-1.5 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Session History Bar (collapsible) */}
          {showHistory && (
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Sessões salvas ({sessions.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    createNewSession();
                    setShowHistory(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-700"
                >
                  <Plus className="h-3 w-3" /> Nova conversa
                </button>
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs ${
                      s.id === activeSessionId
                        ? 'bg-teal-50 font-medium text-teal-900 ring-1 ring-teal-200'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        selectSession(s.id);
                        setShowHistory(false);
                      }}
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      {s.title} ({s.messages.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSession(s.id)}
                      className="ml-2 text-slate-400 hover:text-red-600"
                      title="Excluir sessão"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Screen Context Strip */}
          {screenContext.summary && (
            <div className="border-b border-teal-100 bg-teal-50/70 px-4 py-2 text-[11px] text-teal-900">
              <span className="font-semibold">Tela ativa:</span> {screenContext.summary}
            </div>
          )}

          {/* Messages List */}
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {(!activeSession || activeSession.messages.length === 0) && (
              <div className="space-y-4 py-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-sm font-semibold text-slate-900">
                    Assistente conectado à sua carteira e à tela atual
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Faça perguntas em linguagem natural. Posso consultar cotações ao vivo, comparar
                    demonstrativos no Screener, auditar preços teto e simular seu Smart Aporte em tempo real.
                  </p>
                </div>

                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Sugestões para {screenContext.pageTitle}
                  </div>
                  <div className="flex flex-col gap-2">
                    {contextualSuggestions.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/50 hover:text-teal-900"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeSession?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-3.5 py-2.5 text-xs leading-relaxed text-white shadow-xs">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full space-y-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50/80 px-3.5 py-3 shadow-2xs">
                    {/* Tool Calling Execution Badges */}
                    {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 border-b border-slate-200/80 pb-2">
                        {msg.toolsUsed.map((tool, i) => (
                          <span
                            key={`${tool.name}-${i}`}
                            className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-medium text-teal-800"
                          >
                            {tool.status === 'running' ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin text-teal-600" />
                            ) : (
                              <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" />
                            )}
                            <Wrench className="h-2.5 w-2.5 text-slate-400" />
                            {tool.label}
                          </span>
                        ))}
                      </div>
                    )}

                    {msg.content ? (
                      <div className="markdown-body overflow-x-auto">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
                        Analisando contexto e executando ferramentas...
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick contextual pills when conversation already started */}
          {activeSession && activeSession.messages.length > 0 && !streaming && (
            <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-slate-50/70 px-4 py-2">
              {contextualSuggestions.slice(0, 2).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => sendMessage(s)}
                  className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-teal-300 hover:text-teal-800"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {/* Input Composer */}
          <form onSubmit={handleSubmit} className="border-t border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2">
              <input
                id="global-chatbot-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Pergunte sobre sua carteira, ações, aporte..."
                disabled={streaming}
                className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              <button
                id="global-chatbot-send"
                type="submit"
                disabled={streaming || !input.trim()}
                className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
                aria-label="Enviar mensagem"
              >
                {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          </form>
        </aside>
      )}
    </>
  );
}
