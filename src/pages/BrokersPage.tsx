import React, { useState } from 'react';
import { Building2, Plus, Trash2, Edit2, Check, X } from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';

export function BrokersPage() {
  const { brokers, summary, upsertBroker, deleteBroker } = usePortfolio();
  const { maskCurrency, notify } = useUI();

  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await upsertBroker({ name: newName.trim() });
    setNewName('');
    notify('Corretora cadastrada com sucesso.', 'success');
  };

  const handleSaveEdit = async (id: string) => {
    if (!editingName.trim()) return;
    await upsertBroker({ id, name: editingName.trim() });
    setEditingId(null);
    notify('Nome da corretora atualizado.', 'success');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Corretoras & Instituições</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Gerencie suas instituições de custódia no Brasil, Exterior e Cripto
        </p>
      </div>

      <form onSubmit={handleAdd} className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Nome da nova corretora (ex: BTG Pactual, Interactive Brokers, Clear...)"
          className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3.5 py-2 text-xs focus:border-teal-600 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" /> Adicionar Corretora
        </button>
      </form>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {brokers.map((broker) => {
          const totalCustody = summary.brokerTotals[broker.id] || 0;
          const isEditing = editingId === broker.id;
          return (
            <div
              key={broker.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    <Building2 className="h-5 w-5" />
                  </div>
                  {isEditing ? (
                    <input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="w-full rounded-md border border-teal-400 px-2 py-1 text-xs font-semibold"
                      autoFocus
                    />
                  ) : (
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-slate-900">{broker.name}</h3>
                      <p className="text-[11px] text-slate-500">ID: {broker.id}</p>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {isEditing ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(broker.id)}
                        className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(broker.id);
                          setEditingName(broker.name);
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteBroker(broker.id);
                          notify('Corretora removida.', 'info');
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="text-[11px] text-slate-500">Patrimônio sob Custódia</div>
                <div className="mt-0.5 font-mono-num text-lg font-bold text-slate-900">
                  {maskCurrency(totalCustody)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
