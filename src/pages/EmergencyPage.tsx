import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ShieldCheck, Plus, Trash2, CheckCircle2, Circle } from 'lucide-react';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useUI } from '../contexts/UIContext';
import { formatDateBR, todayISO } from '../utils/formatters';

function addMonthsISO(isoDate: string, monthsToAdd: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m - 1) + monthsToAdd, Math.min(d || 1, 28)));
  return dt.toISOString().slice(0, 10);
}

export function EmergencyPage() {
  const {
    activePositions,
    summary,
    emergencyExpenses,
    plannedIncomes,
    upsertEmergencyExpense,
    bulkAddEmergencyExpenses,
    deleteEmergencyExpense,
    upsertPlannedIncome,
    bulkAddPlannedIncomes,
    deletePlannedIncome,
  } = usePortfolio();
  const { maskCurrency, hideValues, notify } = useUI();

  const [horizon, setHorizon] = useState<'3' | '6' | '12' | 'all'>('6');

  // New Expense Form (with smart recurring duplication)
  const [expDesc, setExpDesc] = useState('');
  const [expVal, setExpVal] = useState('');
  const [expDate, setExpDate] = useState(todayISO());
  const [expRepeat, setExpRepeat] = useState(1);

  // New Planned Income Form
  const [incDesc, setIncDesc] = useState('');
  const [incVal, setIncVal] = useState('');
  const [incDate, setIncDate] = useState(todayISO());
  const [incRepeat, setIncRepeat] = useState(1);

  const reservePositions = useMemo(
    () => activePositions.filter((p) => p.asset.isEmergencyReserve || p.asset.category === 'Reserva de Emergência'),
    [activePositions]
  );

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDesc.trim() || !expVal) return;
    const count = Math.max(1, Math.min(24, Number(expRepeat) || 1));
    if (count === 1) {
      await upsertEmergencyExpense({ description: expDesc.trim(), value: Number(expVal), date: expDate, paid: false });
    } else {
      const batch = Array.from({ length: count }, (_, i) => ({
        description: `${expDesc.trim()} (${i + 1}/${count})`,
        value: Number(expVal),
        date: addMonthsISO(expDate, i),
        paid: false,
      }));
      await bulkAddEmergencyExpenses(batch);
    }
    setExpDesc('');
    setExpVal('');
    setExpRepeat(1);
    notify(count > 1 ? `${count} despesas recorrentes criadas.` : 'Despesa adicionada.', 'success');
  };

  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incDesc.trim() || !incVal) return;
    const count = Math.max(1, Math.min(24, Number(incRepeat) || 1));
    if (count === 1) {
      await upsertPlannedIncome({ description: incDesc.trim(), value: Number(incVal), date: incDate, received: false });
    } else {
      const batch = Array.from({ length: count }, (_, i) => ({
        description: `${incDesc.trim()} (${i + 1}/${count})`,
        value: Number(incVal),
        date: addMonthsISO(incDate, i),
        received: false,
      }));
      await bulkAddPlannedIncomes(batch);
    }
    setIncDesc('');
    setIncVal('');
    setIncRepeat(1);
    notify(count > 1 ? `${count} receitas planejadas criadas.` : 'Receita adicionada.', 'success');
  };

  // Month-by-month cash flow projection
  const forecast = useMemo(() => {
    const now = new Date();
    const monthCount = horizon === '3' ? 3 : horizon === '6' ? 6 : horizon === '12' ? 12 : 12;
    const months: string[] = [];

    if (horizon === 'all') {
      const allYM = new Set<string>();
      for (const e of emergencyExpenses) allYM.add(e.date.slice(0, 7));
      for (const i of plannedIncomes) allYM.add(i.date.slice(0, 7));
      if (allYM.size === 0) allYM.add(now.toISOString().slice(0, 7));
      months.push(...Array.from(allYM).sort());
    } else {
      for (let i = 0; i < monthCount; i++) {
        const dt = new Date(now.getFullYear(), now.getMonth() + i, 1);
        months.push(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
      }
    }

    let runningBalance = summary.emergencyReserveBRL;
    return months.map((ym) => {
      const incomes = plannedIncomes
        .filter((i) => !i.received && i.date.slice(0, 7) === ym)
        .reduce((s, i) => s + i.value, 0);
      const expenses = emergencyExpenses
        .filter((e) => !e.paid && e.date.slice(0, 7) === ym)
        .reduce((s, e) => s + e.value, 0);
      const net = incomes - expenses;
      runningBalance += net;
      return {
        month: ym.slice(5, 7) + '/' + ym.slice(2, 4),
        receitas: Number(incomes.toFixed(2)),
        despesas: Number(expenses.toFixed(2)),
        saldoProjetado: Number(runningBalance.toFixed(2)),
      };
    });
  }, [horizon, summary.emergencyReserveBRL, plannedIncomes, emergencyExpenses]);

  const avgMonthlyExpense = useMemo(() => {
    const byMonth = new Map<string, number>();
    for (const e of emergencyExpenses) {
      const ym = e.date.slice(0, 7);
      byMonth.set(ym, (byMonth.get(ym) || 0) + e.value);
    }
    const vals = Array.from(byMonth.values());
    return vals.length > 0 ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
  }, [emergencyExpenses]);

  const coverageMonths = avgMonthlyExpense > 0 ? summary.emergencyReserveBRL / avgMonthlyExpense : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Reserva de Emergência & Fluxo de Caixa</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Ativos de liquidez imediata, receitas planejadas, despesas recorrentes e previsão mensal de caixa
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {[
            { id: '3', label: '3 Meses' },
            { id: '6', label: '6 Meses' },
            { id: '12', label: '12 Meses' },
            { id: 'all', label: 'Total' },
          ].map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => setHorizon(h.id as any)}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${
                horizon === h.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {h.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Reserva Disponível</span>
            <ShieldCheck className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
            {maskCurrency(summary.emergencyReserveBRL)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">{reservePositions.length} ativo(s) marcados como reserva</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Custo Médio Mensal Planejado</div>
          <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
            {maskCurrency(avgMonthlyExpense)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Baseado nos lançamentos cadastrados</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Cobertura da Reserva</div>
          <div className={`mt-2 font-mono-num text-2xl font-bold ${coverageMonths >= 6 ? 'text-emerald-600' : 'text-amber-600'}`}>
            {coverageMonths > 0 ? `${coverageMonths.toFixed(1)} meses` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Meta recomendada: 6 a 12 meses de despesas</div>
        </div>
      </div>

      {/* Cash Flow Projection Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <h2 className="mb-3 text-sm font-bold text-slate-900">Previsão de Fluxo de Caixa Mês a Mês</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={forecast}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => (hideValues ? '••' : `R$${(v / 1000).toFixed(0)}k`)} />
              <Tooltip formatter={(val: any) => maskCurrency(Number(val))} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="receitas" name="Receitas Planejadas" fill="#059669" radius={[4, 4, 0, 0]} />
              <Bar dataKey="despesas" name="Despesas Previstas" fill="#dc2626" radius={[4, 4, 0, 0]} />
              <Line type="monotone" dataKey="saldoProjetado" name="Saldo Projetado" stroke="#0f172a" strokeWidth={2.5} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Dual Management Panels: Planned Incomes & Recurring Expenses */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Planned Incomes */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Receitas Planejadas</h3>
          <form onSubmit={handleAddIncome} className="grid gap-2 sm:grid-cols-4">
            <input
              required
              value={incDesc}
              onChange={(e) => setIncDesc(e.target.value)}
              placeholder="Descrição"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
            />
            <input
              required
              type="number"
              step="0.01"
              value={incVal}
              onChange={(e) => setIncVal(e.target.value)}
              placeholder="Valor R$"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num"
            />
            <input
              type="date"
              value={incDate}
              onChange={(e) => setIncDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <div className="flex items-center gap-2 sm:col-span-2">
              <span className="text-[11px] text-slate-500">Repetir (meses):</span>
              <input
                type="number"
                min={1}
                max={24}
                value={incRepeat}
                onChange={(e) => setIncRepeat(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-xs font-mono-num"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar Receita
            </button>
          </form>

          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {plannedIncomes
              .slice()
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((inc) => (
                <div key={inc.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => upsertPlannedIncome({ ...inc, received: !inc.received })}
                      className="text-emerald-600"
                    >
                      {inc.received ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4 text-slate-300" />}
                    </button>
                    <div className={inc.received ? 'line-through text-slate-400' : 'text-slate-800'}>
                      <div className="font-semibold">{inc.description}</div>
                      <div className="text-[11px] text-slate-500">{formatDateBR(inc.date)}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-bold text-emerald-700">{maskCurrency(inc.value)}</span>
                    <button
                      type="button"
                      onClick={() => deletePlannedIncome(inc.id)}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>

        {/* Recurring Expenses */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Despesas Planejadas & Recorrentes</h3>
          <form onSubmit={handleAddExpense} className="grid gap-2 sm:grid-cols-4">
            <input
              required
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="Descrição"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
            />
            <input
              required
              type="number"
              step="0.01"
              value={expVal}
              onChange={(e) => setExpVal(e.target.value)}
              placeholder="Valor R$"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num"
            />
            <input
              type="date"
              value={expDate}
              onChange={(e) => setExpDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <div className="flex items-center gap-2 sm:col-span-2">
              <span className="text-[11px] text-slate-500">Duplicar (meses):</span>
              <input
                type="number"
                min={1}
                max={24}
                value={expRepeat}
                onChange={(e) => setExpRepeat(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-xs font-mono-num"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar Despesa
            </button>
          </form>

          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {emergencyExpenses
              .slice()
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((exp) => (
                <div key={exp.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => upsertEmergencyExpense({ ...exp, paid: !exp.paid })}
                      className="text-teal-600"
                    >
                      {exp.paid ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4 text-slate-300" />}
                    </button>
                    <div className={exp.paid ? 'line-through text-slate-400' : 'text-slate-800'}>
                      <div className="font-semibold">{exp.description}</div>
                      <div className="text-[11px] text-slate-500">{formatDateBR(exp.date)}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-bold text-red-600">-{maskCurrency(exp.value)}</span>
                    <button
                      type="button"
                      onClick={() => deleteEmergencyExpense(exp.id)}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
