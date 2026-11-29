'use client';

import React, { useEffect, useMemo, useState } from 'react';

const DEFAULT_CATEGORIES = [
  { name: 'Housing', pct: 25 },
  { name: 'Food', pct: 15 },
  { name: 'Transport', pct: 10 },
  { name: 'Shopping', pct: 15 },
  { name: 'Entertainment', pct: 15 },
  { name: 'Savings', pct: 20 },
];

interface ExpenseRow {
  expense_id: number;
  category_name: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  description: string;
}

export default function AnalyzerPage() {
  const [user, setUser] = useState<{ full_name: string; currency_code: string } | null>(null);
  const [budgetName, setBudgetName] = useState('November 2026 Household Budget');
  const [status, setStatus] = useState<'active' | 'draft' | 'closed'>('active');
  const [periodStart, setPeriodStart] = useState('2026-11-01');
  const [periodEnd, setPeriodEnd] = useState('2026-11-30');

  const [incomeType, setIncomeType] = useState<'salary' | 'freelance' | 'rental' | 'other'>('salary');
  const [sourceName, setSourceName] = useState('Delta Pharma Co.');
  const [incomeAmount, setIncomeAmount] = useState<number>(18000);
  const [frequency, setFrequency] = useState<'monthly' | 'weekly' | 'one-time'>('monthly');
  const [incomeStart, setIncomeStart] = useState('2024-03-01');
  const [incomeEnd, setIncomeEnd] = useState('');

  const [plan, setPlan] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    DEFAULT_CATEGORIES.forEach((c) => {
      initial[c.name] = Math.round((18000 * c.pct) / 100);
    });
    return initial;
  });

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expCategory, setExpCategory] = useState('Food');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState('2026-11-11');
  const [expMethod, setExpMethod] = useState('cash');
  const [expDesc, setExpDesc] = useState('');

  const [budgetMsg, setBudgetMsg] = useState('');
  const [expenseMsg, setExpenseMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const currency = user?.currency_code ?? 'EGP';
  const fmt = (n: number) => `${Math.round(n).toLocaleString('en-US')} ${currency}`;

  // Load authenticated user, latest budget, latest income, and expenses on mount
  useEffect(() => {
    async function loadAnalyzerData() {
      try {
        const [meRes, budgetsRes, incomesRes, expensesRes] = await Promise.all([
          fetch('/api/auth/me', { credentials: 'include' }),
          fetch('/api/budgets', { credentials: 'include' }),
          fetch('/api/incomes', { credentials: 'include' }),
          fetch('/api/expenses', { credentials: 'include' }),
        ]);

        if (meRes.ok) {
          const meData = await meRes.json();
          setUser(meData.user);
        }

        if (budgetsRes.ok) {
          const { budgets } = await budgetsRes.json();
          if (budgets?.length > 0) {
            const latest = budgets[0];
            setBudgetName(latest.name);
            setStatus(latest.status);
            setPeriodStart(latest.period_start.slice(0, 10));
            setPeriodEnd(latest.period_end.slice(0, 10));
            const loadedPlan: Record<string, number> = { ...plan };
            for (const item of latest.items) {
              loadedPlan[item.category_name] = Number(item.planned_amount);
            }
            setPlan(loadedPlan);
          }
        }

        if (incomesRes.ok) {
          const { incomes } = await incomesRes.json();
          if (incomes?.length > 0) {
            const latestInc = incomes[0];
            setIncomeType(latestInc.income_type);
            setSourceName(latestInc.source_name);
            setIncomeAmount(Number(latestInc.amount));
            setFrequency(latestInc.frequency);
            setIncomeStart(latestInc.start_date.slice(0, 10));
            setIncomeEnd(latestInc.end_date ? latestInc.end_date.slice(0, 10) : '');
          }
        }

        if (expensesRes.ok) {
          const { expenses: rows } = await expensesRes.json();
          setExpenses(rows ?? []);
        }
      } catch (err) {
        console.error('Failed to load analyzer data:', err);
      }
    }
    loadAnalyzerData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetTo503020() {
    const next: Record<string, number> = {};
    DEFAULT_CATEGORIES.forEach((c) => {
      next[c.name] = Math.round((incomeAmount * c.pct) / 100);
    });
    setPlan(next);
  }

  // Save both /api/incomes and /api/budgets
  async function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault();
    setBudgetMsg('');
    setErrorMsg('');

    try {
      const [incRes, budRes] = await Promise.all([
        fetch('/api/incomes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            income_type: incomeType,
            source_name: sourceName,
            amount: Number(incomeAmount),
            frequency,
            start_date: incomeStart,
            end_date: incomeEnd || null,
          }),
        }),
        fetch('/api/budgets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            name: budgetName,
            status,
            period_start: periodStart,
            period_end: periodEnd,
            items: DEFAULT_CATEGORIES.map((c) => ({
              category_name: c.name,
              planned_amount: Number(plan[c.name] ?? 0),
            })),
          }),
        }),
      ]);

      const budJson = await budRes.json();
      const incJson = await incRes.json();

      if (!incRes.ok) {
        setErrorMsg(incJson.error || 'Failed to save income.');
        return;
      }
      if (!budRes.ok) {
        setErrorMsg(budJson.error || 'Failed to save budget.');
        return;
      }

      setBudgetMsg('Budget and income saved to database.');
    } catch {
      setErrorMsg('Network error while saving budget.');
    }
  }

  // Log an expense via POST /api/expenses
  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    setExpenseMsg('');
    setErrorMsg('');

    const amt = Number(expAmount);
    if (!amt || amt <= 0) {
      setErrorMsg('Please enter an expense amount greater than 0.');
      return;
    }

    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          category_name: expCategory,
          amount: amt,
          expense_date: expDate,
          payment_method: expMethod,
          description: expDesc || '(no description)',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to add expense.');
        return;
      }

      setExpenses((prev) => [data.expense, ...prev]);
      setExpAmount('');
      setExpDesc('');
      setExpenseMsg('Expense saved. Dashboard updated.');
    } catch {
      setErrorMsg('Network error while logging expense.');
    }
  }

  const summary = useMemo(() => {
    let totalBudgeted = 0;
    let totalSpent = 0;

    const rows = DEFAULT_CATEGORIES.map((c) => {
      const budgeted = Number(plan[c.name] ?? 0);
      const spent = expenses
        .filter((x) => x.category_name === c.name)
        .reduce((sum, x) => sum + Number(x.amount), 0);
      totalBudgeted += budgeted;
      totalSpent += spent;
      const pct = budgeted > 0 ? Math.min(100, (spent / budgeted) * 100) : spent > 0 ? 100 : 0;
      return {
        category: c.name,
        budgeted,
        spent,
        remaining: budgeted - spent,
        over: spent > budgeted,
        pct,
      };
    });

    return { totalBudgeted, totalSpent, remaining: totalBudgeted - totalSpent, rows };
  }, [plan, expenses]);

  return (
    <main style={{ maxWidth: 980, margin: 'auto', padding: 16 }}>
      <h1>Budget Analyzer</h1>
      <p>
        Welcome back, {user?.full_name ?? 'Member'} · Currency: {currency}
      </p>

      {errorMsg && (
        <div style={{ color: '#c0392b', background: '#fdecea', padding: 10, borderRadius: 8, marginBottom: 12 }}>
          {errorMsg}
        </div>
      )}

      {/* 1. Build Budget & Income */}
      <form onSubmit={handleSaveBudget}>
        <h2>1 · Build your budget</h2>
        <input value={budgetName} onChange={(e) => setBudgetName(e.target.value)} placeholder="Budget name" />
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="active">active</option>
          <option value="draft">draft</option>
          <option value="closed">closed</option>
        </select>
        <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />

        <h3>Income</h3>
        <select value={incomeType} onChange={(e) => setIncomeType(e.target.value as any)}>
          <option value="salary">salary</option>
          <option value="freelance">freelance</option>
          <option value="rental">rental</option>
          <option value="other">other</option>
        </select>
        <input value={sourceName} onChange={(e) => setSourceName(e.target.value)} placeholder="Source name" />
        <input type="number" min="0" value={incomeAmount} onChange={(e) => setIncomeAmount(Number(e.target.value))} />
        <select value={frequency} onChange={(e) => setFrequency(e.target.value as any)}>
          <option value="monthly">monthly</option>
          <option value="weekly">weekly</option>
          <option value="one-time">one-time</option>
        </select>
        <input type="date" value={incomeStart} onChange={(e) => setIncomeStart(e.target.value)} />
        <input type="date" value={incomeEnd} onChange={(e) => setIncomeEnd(e.target.value)} />

        <h3>Categories</h3>
        {DEFAULT_CATEGORIES.map((c) => (
          <div key={c.name}>
            <label>
              {c.name} ({c.pct}%)
            </label>
            <input
              type="number"
              min="0"
              value={plan[c.name] ?? 0}
              onChange={(e) => setPlan({ ...plan, [c.name]: Number(e.target.value) || 0 })}
            />
          </div>
        ))}

        <button type="submit">Save budget</button>
        <button type="button" onClick={resetTo503020}>
          Reset to 50/30/20
        </button>
        {budgetMsg && <p>{budgetMsg}</p>}
      </form>

      {/* 2. Log Expense */}
      <form onSubmit={handleAddExpense} style={{ marginTop: 24 }}>
        <h2>2 · Log an expense</h2>
        <select value={expCategory} onChange={(e) => setExpCategory(e.target.value)}>
          {DEFAULT_CATEGORIES.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          type="number"
          min="0"
          step="0.01"
          placeholder="Amount"
          value={expAmount}
          onChange={(e) => setExpAmount(e.target.value)}
        />
        <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
        <select value={expMethod} onChange={(e) => setExpMethod(e.target.value)}>
          <option value="cash">cash</option>
          <option value="debit card">debit card</option>
          <option value="credit card">credit card</option>
          <option value="Fawry">Fawry</option>
          <option value="InstaPay">InstaPay</option>
        </select>
        <input
          placeholder="Description"
          value={expDesc}
          onChange={(e) => setExpDesc(e.target.value)}
        />
        <button type="submit">Add expense</button>
        {expenseMsg && <p>{expenseMsg}</p>}
      </form>

      {/* 3. Budget vs Actual */}
      <section style={{ marginTop: 24 }}>
        <h2>3 · Budget vs. actual</h2>
        <p>
          Budgeted: <strong>{fmt(summary.totalBudgeted)}</strong> | Spent:{' '}
          <strong>{fmt(summary.totalSpent)}</strong> | Remaining:{' '}
          <strong>{fmt(summary.remaining)}</strong>
        </p>
        <table>
          <thead>
            <tr>
              <th>Category</th>
              <th>Budgeted</th>
              <th>Spent</th>
              <th>Remaining</th>
              <th>Progress</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((r) => (
              <tr key={r.category} style={{ color: r.over ? '#c0392b' : 'inherit' }}>
                <td>{r.category}</td>
                <td>{fmt(r.budgeted)}</td>
                <td>{fmt(r.spent)}</td>
                <td>{fmt(r.remaining)}</td>
                <td>{Math.round(r.pct)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 4. Recent Expenses */}
      <section style={{ marginTop: 24 }}>
        <h2>Recent expenses</h2>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Description</th>
              <th>Method</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((x) => (
              <tr key={x.expense_id}>
                <td>{String(x.expense_date).slice(0, 10)}</td>
                <td>{x.category_name}</td>
                <td>{x.description}</td>
                <td>{x.payment_method}</td>
                <td>{fmt(x.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
