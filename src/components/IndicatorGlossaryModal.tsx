import React from 'react';
import { BookOpen, X } from 'lucide-react';
import { INDICATOR_DICTIONARY } from './IndicatorTooltip';

export function IndicatorGlossaryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Glossário de Indicadores Fundamentalistas</h2>
              <p className="text-xs text-slate-500">Fórmulas, interpretações e referências utilizadas no Screener</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-3 overflow-y-auto p-6 sm:grid-cols-2">
          {Object.entries(INDICATOR_DICTIONARY).map(([key, item]) => (
            <div key={key} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="text-sm font-semibold text-slate-900">{item.name}</div>
              <div className="mt-1 inline-block rounded bg-white px-2 py-0.5 font-mono-num text-[11px] font-medium text-teal-700 ring-1 ring-slate-200">
                {item.formula}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.summary}</p>
              <p className="mt-1.5 text-[11px] font-medium text-emerald-700">Referência: {item.benchmarkHint}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
