import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Sparkles,
  Loader2,
  EyeOff,
  Eye,
  CheckCircle2,
  AlertCircle,
  Sliders,
} from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { useChatbot } from '../contexts/ChatbotContext';
import { formatPercent } from '../utils/formatters';

const CATEGORIES = ['Ações', 'FIIs', 'Exterior', 'Renda Fixa', 'Reserva de Emergência', 'Cripto'];

export function SmartAportePage() {
  const { activePositions, summary, settings, effectiveExchangeRate, updateSettings } = usePortfolio();
  const { maskCurrency, notify } = useUI();
  const { registerScreenContext } = useChatbot();

  const targets = settings.targets;
  const [aporte, setAporte] = useState<number>(targets.defaultAporte || 5000);
  const [onlyBelowCeiling, setOnlyBelowCeiling] = useState<boolean>(Boolean(targets.onlyBelowCeiling));
  const [configTab, setConfigTab] = useState<'plan' | 'macro' | 'meso-micro'>('plan');

  const [aiLoading, setAiLoading] = useState(false);
  const [aiDiagnostic, setAiDiagnostic] = useState('');
  const [aiInsight, setAiInsight] = useState('');

  const ignoredSet = useMemo(() => new Set(targets.ignoredAssets || []), [targets.ignoredAssets]);

  // 3-Level Rebalancing Engine (Macro -> Meso -> Micro)
  const plan = useMemo(() => {
    const currentTotal = summary.totalNetWorthBRL;
    const futureTotal = currentTotal + Math.max(0, aporte);

    const macroRows = CATEGORIES.map((cat) => {
      const currentVal = summary.categoryTotals[cat] || 0;
      const currentPct = currentTotal > 0 ? (currentVal / currentTotal) * 100 : 0;
      const targetPct = Number(targets.macro[cat] || 0);
      return {
        category: cat,
        currentVal,
        currentPct,
        targetPct,
        gapPercent: currentPct - targetPct,
      };
    });

    // Compute per-asset effective target % = Macro(cat) * Meso(wallet) * Micro(asset)
    const eligiblePositions = activePositions.filter((pos) => !ignoredSet.has(pos.asset.id));

    // Group assets by category & wallet
    const assetsByCat = new Map<string, typeof eligiblePositions>();
    for (const pos of eligiblePositions) {
      const arr = assetsByCat.get(pos.asset.category) || [];
      arr.push(pos);
      assetsByCat.set(pos.asset.category, arr);
    }

    const items = eligiblePositions.map((pos) => {
      const cat = pos.asset.category;
      const macroPct = Number(targets.macro[cat] || 0);
      const walletName = targets.assetWallets[pos.asset.id];
      const catWallets = targets.wallets[cat] || [];
      const walletPct = walletName && targets.meso[walletName] !== undefined
        ? Number(targets.meso[walletName])
        : catWallets.length > 0
        ? 100 / catWallets.length
        : 100;

      const peersInSameBucket = (assetsByCat.get(cat) || []).filter((p) =>
        walletName ? targets.assetWallets[p.asset.id] === walletName : true
      );
      const sumMicroBucket = peersInSameBucket.reduce(
        (s, p) => s + Number(targets.micro[p.asset.id] || 0),
        0
      );
      const microWeight =
        sumMicroBucket > 0
          ? Number(targets.micro[pos.asset.id] || 0) / sumMicroBucket
          : 1 / Math.max(1, peersInSameBucket.length);

      const effectiveTargetPct = macroPct * (walletPct / 100) * microWeight;
      const targetValueBRL = futureTotal * (effectiveTargetPct / 100);
      const rawDeficitBRL = Math.max(0, targetValueBRL - pos.currentValueBRL);

      const ceiling = targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice;
      const isAboveCeiling = Boolean(ceiling && ceiling > 0 && pos.currentPriceOriginal > ceiling);
      const eligibleForBuy = !(onlyBelowCeiling && isAboveCeiling);

      return {
        pos,
        walletName: walletName || 'Geral',
        effectiveTargetPct,
        targetValueBRL,
        deficitBRL: eligibleForBuy ? rawDeficitBRL : 0,
        ceiling,
        isAboveCeiling,
        eligibleForBuy,
      };
    });

    const totalDeficit = items.reduce((s, it) => s + it.deficitBRL, 0);

    const recommendations = items
      .map((it) => {
        const suggestedAmount = totalDeficit > 0 ? (it.deficitBRL / totalDeficit) * Math.max(0, aporte) : 0;
        const unitPriceBRL =
          it.pos.currentPriceOriginal * (it.pos.asset.currency === 'USD' ? effectiveExchangeRate : 1);
        const isFractional = it.pos.asset.category === 'Cripto' || it.pos.asset.category === 'Renda Fixa' || it.pos.asset.category === 'Reserva de Emergência';
        const suggestedShares =
          unitPriceBRL > 0
            ? isFractional
              ? Number((suggestedAmount / unitPriceBRL).toFixed(4))
              : Math.floor(suggestedAmount / unitPriceBRL)
            : 0;
        const estimatedSpendBRL = suggestedShares * unitPriceBRL;
        return {
          ...it,
          suggestedAmount,
          unitPriceBRL,
          suggestedShares,
          estimatedSpendBRL,
        };
      })
      .sort((a, b) => b.suggestedAmount - a.suggestedAmount);

    const aboveCeilingCount = items.filter((it) => it.isAboveCeiling).length;

    return { macroRows, recommendations, aboveCeilingCount };
  }, [activePositions, summary, targets, aporte, onlyBelowCeiling, ignoredSet, effectiveExchangeRate]);

  useEffect(() => {
    const topRecs = plan.recommendations
      .filter((r) => r.suggestedAmount >= 20)
      .slice(0, 4)
      .map((r) => `${r.pos.asset.ticker}: R$ ${r.suggestedAmount.toFixed(0)}`)
      .join(', ');
    registerScreenContext({
      summary: `Smart Aporte de R$ ${aporte.toLocaleString('pt-BR')} (${onlyBelowCeiling ? 'apenas abaixo do teto' : 'todos elegíveis'}). Sugestões: ${topRecs || 'carteira equilibrada'}.`,
      data: {
        aporte,
        onlyBelowCeiling,
        aboveCeilingCount: plan.aboveCeilingCount,
        recommendations: plan.recommendations.slice(0, 6).map((r) => ({
          ticker: r.pos.asset.ticker,
          suggestedAmount: r.suggestedAmount,
          suggestedShares: r.suggestedShares,
        })),
      },
    });
  }, [aporte, onlyBelowCeiling, plan, registerScreenContext]);

  const handleUpdateMacro = async (cat: string, val: number) => {
    await updateSettings({
      targets: { ...targets, macro: { ...targets.macro, [cat]: val } },
    });
  };

  const handleUpdateCeiling = async (assetId: string, val: number) => {
    await updateSettings({
      targets: { ...targets, ceilingPrices: { ...targets.ceilingPrices, [assetId]: val } },
    });
  };

  const handleUpdateMicro = async (assetId: string, val: number) => {
    await updateSettings({
      targets: { ...targets, micro: { ...targets.micro, [assetId]: val } },
    });
  };

  const toggleIgnored = async (assetId: string) => {
    const next = ignoredSet.has(assetId)
      ? (targets.ignoredAssets || []).filter((id) => id !== assetId)
      : [...(targets.ignoredAssets || []), assetId];
    await updateSettings({ targets: { ...targets, ignoredAssets: next } });
    notify('Lista de ativos ignorados atualizada.', 'info');
  };

  const runPreAporteAI = async () => {
    setAiLoading(true);
    try {
      const payload = {
        aporteAmount: aporte,
        onlyBelowCeiling,
        aboveCeilingCount: plan.aboveCeilingCount,
        macroGaps: plan.macroRows,
        recommendations: plan.recommendations
          .filter((r) => r.suggestedAmount > 10)
          .slice(0, 8)
          .map((r) => ({
            ticker: r.pos.asset.ticker,
            category: r.pos.asset.category,
            suggestedAmount: Number(r.suggestedAmount.toFixed(2)),
            suggestedShares: r.suggestedShares,
            isAboveCeiling: r.isAboveCeiling,
          })),
      };

      const [diagResp, insResp] = await Promise.all([
        fetch('/api/ai/portfolio-diagnostic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        fetch('/api/ai/smart-aporte-insight', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      ]);

      if (diagResp.ok) {
        const d = await diagResp.json();
        setAiDiagnostic(d.diagnostic || '');
      }
      if (insResp.ok) {
        const i = await insResp.json();
        setAiInsight(i.insight || '');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const totalMacroSum = CATEGORIES.reduce((s, c) => s + Number(targets.macro[c] || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Smart Aporte — Rebalanceamento em 3 Níveis</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Reequilíbrio inteligente Macro (Classe) · Meso (Subcarteira) · Micro (Ativo) com disciplina de Preço Teto e parecer IA pré-aporte
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {[
            { id: 'plan', label: 'Plano de Aporte' },
            { id: 'macro', label: 'Metas Macro' },
            { id: 'meso-micro', label: 'Meso, Micro & Teto' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setConfigTab(t.id as any)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                configTab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Contribution Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Valor do Novo Aporte (BRL)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="number"
                step="100"
                min="0"
                value={aporte}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  setAporte(val);
                  updateSettings({ targets: { ...targets, defaultAporte: val } });
                }}
                className="w-44 rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
              <div className="flex gap-1">
                {[1500, 3000, 5000, 10000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAporte(preset)}
                    className="rounded-md bg-slate-100 px-2 py-1 font-mono-num text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    R$ {(preset / 1000).toFixed(preset % 1000 === 0 ? 0 : 1)}k
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={onlyBelowCeiling}
              onChange={(e) => {
                setOnlyBelowCeiling(e.target.checked);
                updateSettings({ targets: { ...targets, onlyBelowCeiling: e.target.checked } });
              }}
              className="h-4 w-4 rounded border-slate-300 text-teal-600"
            />
            Apenas abaixo do Preço Teto
          </label>
        </div>

        <button
          type="button"
          onClick={runPreAporteAI}
          disabled={aiLoading}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
        >
          {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-teal-300" />}
          Parecer de IA Pré-Aporte
        </button>
      </div>

      {/* Pre-Aporte AI Opinion */}
      {(aiDiagnostic || aiInsight) && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-5 space-y-3 animate-fade-in-up">
          {aiDiagnostic && (
            <div className="markdown-body text-xs">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiDiagnostic}</ReactMarkdown>
            </div>
          )}
          {aiInsight && (
            <div className="border-t border-teal-200/70 pt-3 markdown-body text-xs">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiInsight}</ReactMarkdown>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: Plan Recommendations */}
      {configTab === 'plan' && (
        <div className="space-y-5">
          {/* Macro Gap Overview */}
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {plan.macroRows.map((row) => (
              <div key={row.category} className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
                <div className="truncate text-xs font-bold text-slate-800">{row.category}</div>
                <div className="mt-1.5 flex items-baseline justify-between font-mono-num">
                  <span className="text-sm font-bold text-slate-900">{formatPercent(row.currentPct, 1)}</span>
                  <span className="text-[11px] text-slate-500">Meta {row.targetPct}%</span>
                </div>
                <div
                  className={`mt-1 font-mono-num text-[11px] font-semibold ${
                    row.gapPercent < -1 ? 'text-teal-700' : row.gapPercent > 1 ? 'text-amber-700' : 'text-slate-500'
                  }`}
                >
                  {row.gapPercent < 0 ? `Falta ${Math.abs(row.gapPercent).toFixed(1)} p.p.` : `+${row.gapPercent.toFixed(1)} p.p.`}
                </div>
              </div>
            ))}
          </div>

          {/* Actionable Order List */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">Ordens Sugeridas de Compra</h2>
              <p className="text-xs text-slate-500">
                Calculado proporcionalmente ao déficit de cada ativo frente à meta Macro × Meso × Micro
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Ativo / Subcarteira</th>
                    <th className="px-3 py-3 text-right">Peso Atual → Meta</th>
                    <th className="px-3 py-3 text-right">Preço / Teto</th>
                    <th className="px-3 py-3 text-right">Aporte Sugerido</th>
                    <th className="px-3 py-3 text-right">Qtd. Comprar</th>
                    <th className="px-4 py-3 text-right">Ignorar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.recommendations.map((rec) => (
                    <tr key={rec.pos.asset.id} className={rec.suggestedAmount > 0 ? 'bg-white hover:bg-teal-50/30' : 'bg-slate-50/50 text-slate-400'}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] font-bold text-white">
                            {rec.pos.asset.ticker}
                          </span>
                          <span className="font-semibold text-slate-800">{rec.pos.asset.category}</span>
                          <span className="text-[11px] text-slate-400">· {rec.walletName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num">
                        {formatPercent(rec.pos.weightPercent, 1)} →{' '}
                        <span className="font-semibold text-slate-900">{formatPercent(rec.effectiveTargetPct, 1)}</span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num">
                        <div>{maskCurrency(rec.pos.currentPriceOriginal, rec.pos.asset.currency)}</div>
                        {rec.ceiling ? (
                          <div className={`inline-flex items-center gap-1 text-[10px] font-semibold ${rec.isAboveCeiling ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {rec.isAboveCeiling ? <AlertCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                            Teto {maskCurrency(rec.ceiling, rec.pos.asset.currency)}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400">Sem teto</div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-bold text-teal-700">
                        {rec.suggestedAmount > 1 ? maskCurrency(rec.suggestedAmount) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-num font-bold text-slate-900">
                        {rec.suggestedShares > 0 ? `${rec.suggestedShares} un.` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleIgnored(rec.pos.asset.id)}
                          title="Ignorar ativo nos aportes"
                          className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ignored Assets Chips */}
          {ignoredSet.size > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-700">Ativos Ignorados no Smart Aporte</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {activePositions
                  .filter((p) => ignoredSet.has(p.asset.id))
                  .map((p) => (
                    <button
                      key={p.asset.id}
                      type="button"
                      onClick={() => toggleIgnored(p.asset.id)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-teal-50"
                    >
                      <Eye className="h-3 w-3 text-teal-600" />
                      Reativar {p.asset.ticker}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Macro Targets */}
      {configTab === 'macro' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Sliders className="h-4 w-4 text-teal-600" /> Metas Macro por Classe de Ativo
            </h2>
            <span className={`font-mono-num text-xs font-bold ${totalMacroSum === 100 ? 'text-emerald-600' : 'text-amber-600'}`}>
              Soma atual: {totalMacroSum}% {totalMacroSum !== 100 && '(ajuste para 100%)'}
            </span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CATEGORIES.map((cat) => (
              <div key={cat} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex justify-between text-xs font-semibold text-slate-800">
                  <span>{cat}</span>
                  <span className="font-mono-num text-teal-700">{targets.macro[cat] || 0}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={1}
                  value={targets.macro[cat] || 0}
                  onChange={(e) => handleUpdateMacro(cat, Number(e.target.value))}
                  className="mt-2.5 w-full accent-teal-600"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Meso, Micro & Ceiling Prices */}
      {configTab === 'meso-micro' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs overflow-x-auto">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Pesos Micro e Preço Teto por Ativo</h2>
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Ativo</th>
                <th className="px-3 py-2.5">Classe</th>
                <th className="px-3 py-2.5">Subcarteira (Meso)</th>
                <th className="px-3 py-2.5 text-right">Peso Micro (%)</th>
                <th className="px-3 py-2.5 text-right">Preço Teto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activePositions.map((pos) => (
                <tr key={pos.asset.id}>
                  <td className="px-3 py-2.5 font-mono-num font-bold text-slate-900">{pos.asset.ticker}</td>
                  <td className="px-3 py-2.5 text-slate-600">{pos.asset.category}</td>
                  <td className="px-3 py-2.5 text-slate-600">{targets.assetWallets[pos.asset.id] || 'Geral'}</td>
                  <td className="px-3 py-2.5 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      defaultValue={targets.micro[pos.asset.id] ?? 25}
                      onBlur={(e) => handleUpdateMicro(pos.asset.id, Number(e.target.value) || 0)}
                      className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-mono-num text-xs"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <input
                      type="number"
                      step="0.01"
                      defaultValue={targets.ceilingPrices[pos.asset.id] ?? pos.asset.ceilingPrice ?? ''}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (v >= 0) handleUpdateCeiling(pos.asset.id, v);
                      }}
                      placeholder="Opcional"
                      className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono-num text-xs"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
