import React, { useMemo } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Asset, AssetCategory, Transaction } from '../types';
import { formatDateBR, formatQuantity } from '../utils/formatters';
import { useUI } from '../contexts/UIContext';

export type ImportRowAction = 'import' | 'update_date' | 'skip';

export interface StagedImportRow {
  rowId: string;
  ticker: string;
  assetName: string;
  category: AssetCategory;
  assetAlreadyExists: boolean;
  existingAssetId?: string;
  newAssetPayload?: Asset;
  brokerName: string;
  type: 'buy' | 'sell';
  date: string;
  quantity: number;
  unitPrice: number;
  costs: number;
  currency: 'BRL' | 'USD';
  externalId?: string;
  duplicateStatus: 'new' | 'exact_duplicate' | 'date_mismatch_duplicate';
  matchedExistingTx?: Transaction;
  action: ImportRowAction;
}

export interface SpreadsheetImportMeta {
  fileName: string;
  skippedFutures: number;
  adjustedFutures: number;
  skippedNonTrades: number;
  skippedCancelled: number;
}

export function SpreadsheetImportPreviewModal({
  open,
  meta,
  rows,
  saving,
  onUpdateRow,
  onConfirm,
  onClose,
}: {
  open: boolean;
  meta: SpreadsheetImportMeta | null;
  rows: StagedImportRow[];
  saving: boolean;
  onUpdateRow: (rowId: string, patch: Partial<StagedImportRow>) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { maskCurrency } = useUI();

  const stats = useMemo(() => {
    const toImport = rows.filter((r) => r.action === 'import').length;
    const toUpdateDate = rows.filter((r) => r.action === 'update_date').length;
    const toSkip = rows.filter((r) => r.action === 'skip').length;
    const exactDuplicates = rows.filter((r) => r.duplicateStatus === 'exact_duplicate').length;
    const dateMismatches = rows.filter((r) => r.duplicateStatus === 'date_mismatch_duplicate').length;
    const reusedAssets = new Set(rows.filter((r) => r.assetAlreadyExists).map((r) => r.ticker)).size;
    const newAssets = new Set(
      rows.filter((r) => !r.assetAlreadyExists && r.action === 'import').map((r) => r.ticker)
    ).size;
    return {
      toImport,
      toUpdateDate,
      toSkip,
      exactDuplicates,
      dateMismatches,
      reusedAssets,
      newAssets,
    };
  }, [rows]);

  if (!open || !meta) return null;

  const totalActionable = stats.toImport + stats.toUpdateDate;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold sm:text-base">
                Prévia da Importação — Verificação de Datas e Duplicatas
              </h2>
              <p className="text-[11px] text-slate-300">{meta.fileName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" /> {stats.toImport} nova(s) para importar
          </span>
          {stats.dateMismatches > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2.5 py-1 font-bold text-teal-900">
              <RefreshCw className="h-3.5 w-3.5" /> {stats.toUpdateDate} data(s) para corrigir sem duplicar
            </span>
          )}
          {stats.exactDuplicates > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 font-bold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" /> {stats.exactDuplicates} duplicata(s) detectada(s) e bloqueada(s)
            </span>
          )}
          {stats.reusedAssets > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2.5 py-1 font-semibold text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-700" /> {stats.reusedAssets} ativo(s) já cadastrado(s) (sem duplicar)
            </span>
          )}
          {stats.newAssets > 0 && (
            <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
              +{stats.newAssets} ativo(s) novo(s)
            </span>
          )}
          {meta.skippedCancelled > 0 && (
            <span className="text-[11px] text-slate-500">
              · {meta.skippedCancelled} cancelada(s)/aberta(s) ignorada(s)
            </span>
          )}
          {meta.skippedNonTrades > 0 && (
            <span className="text-[11px] text-slate-500">
              · {meta.skippedNonTrades} provento(s) ignorado(s)
            </span>
          )}
          {meta.skippedFutures > 0 && (
            <span className="text-[11px] text-slate-500">
              · {meta.skippedFutures} futuro(s) WIN/WDO ignorado(s)
            </span>
          )}
        </div>

        {/* Rows Table */}
        <div className="flex-1 overflow-auto p-5">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Ação</th>
                  <th className="px-3 py-2.5">Data</th>
                  <th className="px-3 py-2.5">Ativo</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5 text-right">Qtd.</th>
                  <th className="px-3 py-2.5 text-right">Preço Unit.</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Diagnóstico de Duplicidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const total = r.quantity * r.unitPrice + (r.type === 'buy' ? r.costs : -r.costs);
                  const isSkipped = r.action === 'skip';
                  return (
                    <tr
                      key={r.rowId}
                      className={
                        isSkipped
                          ? 'bg-slate-50/70 opacity-65'
                          : r.action === 'update_date'
                          ? 'bg-teal-50/40'
                          : 'bg-white hover:bg-slate-50/60'
                      }
                    >
                      <td className="px-3 py-2.5">
                        <select
                          value={r.action}
                          onChange={(e) =>
                            onUpdateRow(r.rowId, { action: e.target.value as ImportRowAction })
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${
                            r.action === 'import'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : r.action === 'update_date'
                              ? 'border-teal-300 bg-teal-50 text-teal-800'
                              : 'border-slate-300 bg-white text-slate-500'
                          }`}
                        >
                          {r.duplicateStatus === 'date_mismatch_duplicate' && (
                            <option value="update_date">Corrigir data</option>
                          )}
                          <option value="import">
                            {r.duplicateStatus === 'new' ? 'Importar' : 'Importar mesmo assim'}
                          </option>
                          <option value="skip">Ignorar</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="date"
                          value={r.date}
                          onChange={(e) => onUpdateRow(r.rowId, { date: e.target.value })}
                          className="rounded border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-num font-bold text-slate-900">{r.ticker}</span>
                          {r.assetAlreadyExists ? (
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
                              Ativo já cadastrado
                            </span>
                          ) : (
                            <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-800">
                              Novo ativo · {r.category}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            r.type === 'buy'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {r.type === 'buy' ? 'Compra' : 'Venda'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {formatQuantity(r.quantity)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {maskCurrency(r.unitPrice, r.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                        {maskCurrency(total, r.currency)}
                      </td>
                      <td className="px-3 py-2.5">
                        {r.duplicateStatus === 'new' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Operação nova
                          </span>
                        )}
                        {r.duplicateStatus === 'exact_duplicate' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                            <AlertTriangle className="h-3 w-3" /> Duplicata exata (já cadastrada em{' '}
                            {formatDateBR(r.matchedExistingTx?.date || r.date)})
                          </span>
                        )}
                        {r.duplicateStatus === 'date_mismatch_duplicate' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-900">
                            <RefreshCw className="h-3 w-3" /> Já cadastrada em{' '}
                            {formatDateBR(r.matchedExistingTx?.date)} → corrigir para{' '}
                            {formatDateBR(r.date)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="text-[11px] text-slate-500">
            Ativos já existentes são reaproveitados automaticamente sem duplicar. Transações duplicadas ficam bloqueadas por padrão.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={saving || totalActionable === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {saving
                ? 'Aplicando...'
                : totalActionable === 0
                ? 'Nada novo para importar'
                : `Confirmar (${[
                    stats.toImport > 0 ? `${stats.toImport} importar` : '',
                    stats.toUpdateDate > 0 ? `${stats.toUpdateDate} corrigir data` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
