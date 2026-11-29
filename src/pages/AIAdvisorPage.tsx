import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Sparkles,
  ShieldCheck,
  MessageSquare,
  Search,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Send,
  ArrowRight,
} from 'lucide-react';
import { PortfolioAuditResult } from '../types';
import { usePortfolio } from '../contexts/PortfolioContext';

const SUGGESTED_PROMPTS = [
  'Como está a diversificação da minha carteira entre Brasil e Exterior?',
  'Quais são os maiores riscos de concentração setorial hoje?',
  'Sugira uma estratégia para aumentar minha renda passiva em dividendos.',
  'Minha reserva de emergência é suficiente para o perfil da carteira?',
];

export function AIAdvisorPage() {
  const { buildAIPortfolioPayload } = usePortfolio();
  const [subTab, setSubTab] = useState<'audit' | 'chat' | 'asset'>('audit');

  // Audit state
  const [auditLoading, setAuditLoading] = useState(false);
  const [audit, setAudit] = useState<PortfolioAuditResult | null>(null);

  // Consultant Chat state
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Individual Asset Analysis state
  const [assetTicker, setAssetTicker] = useState('WEGE3');
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetAnalysis, setAssetAnalysis] = useState<string>('');

  const runAudit = async () => {
    setAuditLoading(true);
    try {
      const resp = await fetch('/api/ai/portfolio-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAIPortfolioPayload()),
      });
      if (resp.ok) {
        setAudit(await resp.json());
      }
    } finally {
      setAuditLoading(false);
    }
  };

  const sendChat = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || chatLoading) return;
    const nextMsgs = [...chatMessages, { role: 'user' as const, content: clean }];
    setChatMessages(nextMsgs);
    setChatInput('');
    setChatLoading(true);
    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMsgs,
          portfolioContext: buildAIPortfolioPayload(),
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        setChatMessages((prev) => [...prev, { role: 'assistant', content: json.reply }]);
      }
    } finally {
      setChatLoading(false);
    }
  };

  const runAssetCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = assetTicker.trim().toUpperCase();
    if (!clean) return;
    setAssetLoading(true);
    setAssetAnalysis('');
    try {
      const fResp = await fetch(`/api/fundamentals/${encodeURIComponent(clean)}`);
      const fundamentals = fResp.ok ? await fResp.json() : { ticker: clean };
      const aResp = await fetch('/api/ai/asset-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker: clean, fundamentals }),
      });
      if (aResp.ok) {
        const json = await aResp.json();
        setAssetAnalysis(json.analysis || '');
      }
    } finally {
      setAssetLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Análise IA (Gemini)</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Inteligência financeira server-side com Gemini para auditoria de carteira, consultoria e tese fundamentalista
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
        {[
          { id: 'audit', label: 'Auditoria da Carteira', icon: ShieldCheck },
          { id: 'chat', label: 'Chat Consultor', icon: MessageSquare },
          { id: 'asset', label: 'Análise Fundamentalista de Ativo', icon: Search },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                subTab === t.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Portfolio Audit */}
      {subTab === 'audit' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Score de Saúde & Diagnóstico Executivo</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Avalia diversificação, gestão de risco, geração de renda e alinhamento às metas em tempo real
              </p>
            </div>
            <button
              type="button"
              onClick={runAudit}
              disabled={auditLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {auditLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {audit ? 'Atualizar Auditoria' : 'Executar Auditoria Completa'}
            </button>
          </div>

          {audit && (
            <div className="space-y-5 animate-fade-in-up">
              <div className="grid gap-4 lg:grid-cols-5">
                <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-900 p-6 text-white">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Score de Saúde
                  </div>
                  <div className="mt-2 font-mono-num text-5xl font-bold text-teal-400">{audit.healthScore}</div>
                  <div className="mt-1 text-xs text-slate-400">de 100 pontos</div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-4">
                  {[
                    { label: 'Diversificação', val: audit.subscores.diversification },
                    { label: 'Gestão de Risco', val: audit.subscores.risk },
                    { label: 'Geração de Renda', val: audit.subscores.income },
                    { label: 'Alinhamento', val: audit.subscores.alignment },
                  ].map((s) => (
                    <div key={s.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                      <div className="text-xs font-medium text-slate-500">{s.label}</div>
                      <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900">{s.val}</div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-teal-600" style={{ width: `${Math.min(100, s.val)}%` }} />
                      </div>
                    </div>
                  ))}
                  <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-700 sm:col-span-4">
                    {audit.summary}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Forças da Carteira
                  </h3>
                  <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs text-emerald-950/85">
                    {audit.strengths.map((st, idx) => <li key={idx}>{st}</li>)}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-5">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-amber-900">
                    <AlertTriangle className="h-4 w-4 text-amber-600" /> Pontos de Atenção & Riscos
                  </h3>
                  <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs text-amber-950/85">
                    {audit.risks.map((rk, idx) => <li key={idx}>{rk}</li>)}
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
                <h3 className="text-sm font-bold text-slate-900">Plano de Ação Priorizado</h3>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  {audit.actionPlan.map((step, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          step.priority === 'alta'
                            ? 'bg-red-100 text-red-700'
                            : step.priority === 'media'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-teal-100 text-teal-800'
                        }`}
                      >
                        Prioridade {step.priority}
                      </span>
                      <div className="mt-2 text-xs font-bold text-slate-900">{step.title}</div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{step.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Consultant Chat */}
      {subTab === 'chat' && (
        <div className="flex h-[620px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {chatMessages.length === 0 && (
              <div className="space-y-4 py-6">
                <div className="text-center">
                  <div className="text-sm font-bold text-slate-900">Chat Consultor com Contexto da Carteira</div>
                  <p className="mt-1 text-xs text-slate-500">Selecione um prompt sugerido ou faça sua pergunta</p>
                </div>
                <div className="mx-auto grid max-w-2xl gap-2 sm:grid-cols-2">
                  {SUGGESTED_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => sendChat(p)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/50"
                    >
                      <span>{p}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chatMessages.map((m, idx) => (
              <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs ${
                    m.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  {m.role === 'assistant' ? (
                    <div className="markdown-body">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                    </div>
                  ) : (
                    m.content
                  )}
                </div>
              </div>
            ))}
            {chatLoading && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-teal-600" /> Elaborando parecer consultivo...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendChat(chatInput);
            }}
            className="flex gap-2 border-t border-slate-200 p-3"
          >
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Pergunte sobre sua carteira, alocação, dividendos ou risco..."
              className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-xs focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={chatLoading || !chatInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> Enviar
            </button>
          </form>
        </div>
      )}

      {/* Tab 3: Individual Asset Fundamentalist Analysis */}
      {subTab === 'asset' && (
        <div className="space-y-4">
          <form
            onSubmit={runAssetCheck}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs font-semibold text-slate-700">Ticker para Análise Fundamentalista</label>
              <input
                value={assetTicker}
                onChange={(e) => setAssetTicker(e.target.value.toUpperCase())}
                placeholder="Ex: WEGE3, ITUB4, EGIE3, BBAS3..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold uppercase"
              />
            </div>
            <button
              type="submit"
              disabled={assetLoading}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {assetLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-teal-300" />}
              Gerar Parecer do Ativo
            </button>
          </form>

          {assetAnalysis && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs markdown-body animate-fade-in-up">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{assetAnalysis}</ReactMarkdown>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
