/* ============================================
   NEXORA - DASHBOARD PAGE
   Every figure here comes from the API (useDashboardData).
   ============================================ */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  TrendingUp, CreditCard, PiggyBank, AlertTriangle,
  ArrowUpRight, ArrowDownRight, ArrowRight,
  Sparkles, ChevronRight, RefreshCw,
  Receipt, Wallet, Clock, Shield, Info, X, LineChart, Database,
} from 'lucide-react';
import {
  AreaChart, Area, PieChart as RechartsPie, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { useAuthStore } from '../store/auth';
import { cn, formatCurrency } from '../lib/utils';
import { AlertCard } from '../components/ui/Card';
import Button from '../components/ui/Button';
import {
  useDashboardData, type DashboardData, type Forecast, type MonthRow, type Overview, type RecentTxn,
} from '../hooks/useDashboardData';

// ============================================
// HELPERS
// ============================================

const monthLabel = (ym: string, withYear = false) =>
  new Date(`${ym}-15T00:00:00`).toLocaleString('en-US', withYear ? { month: 'short', year: 'numeric' } : { month: 'short' });

/** Forecasts are not precise to the cent. */
const whole = (v: number) => formatCurrency(v, { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const pctChange = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : 0);

/** Estimated-tax quarter a due date belongs to (Jan 15 pays Q4 of the prior year). */
const quarterForDue = (iso: string) => {
  const m = new Date(`${iso}T00:00:00`).getMonth() + 1;
  return m <= 1 ? 'Q4' : m <= 4 ? 'Q1' : m <= 6 ? 'Q2' : 'Q3';
};

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

// ============================================
// ANIMATIONS
// ============================================

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.07 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: 'easeOut' as const } },
};

const card = 'relative overflow-hidden rounded-2xl border border-dark-800 bg-dark-900/70 backdrop-blur-xl p-6';

// ============================================
// MINI SPARKLINE
// ============================================

function MiniSparkline({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return <div className="h-6" />;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const w = 72; const h = 24;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * (h - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const last = data[data.length - 1];
  const dotY = h - ((last - min) / range) * (h - 4) - 2;
  return (
    <svg width={w} height={h} className="overflow-visible opacity-75">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={w} cy={dotY} r="2.5" fill={color} />
    </svg>
  );
}

// ============================================
// SUMMARY MODAL (computed from the same data, no LLM)
// ============================================

function SummaryModal({ isOpen, onClose, data }: { isOpen: boolean; onClose: () => void; data: DashboardData }) {
  const navigate = useNavigate();
  const { overview: o, forecast } = data;
  const p = o.period_summary;
  const next = forecast?.realistic.forecasts[0];
  const points = [
    { icon: TrendingUp, bg: 'bg-emerald-500/15', color: 'text-emerald-400',
      text: `${formatCurrency(p.income)} earned and ${formatCurrency(p.expenses)} spent in the last 30 days` },
    { icon: PiggyBank, bg: 'bg-primary-500/15', color: 'text-primary-400',
      text: `${p.savings_rate.toFixed(0)}% of income kept; about ${o.cash_flow.runway_months.toFixed(1)} months of runway at the current burn` },
    ...(o.tax.next_deadline ? [{ icon: AlertTriangle, bg: 'bg-amber-500/15', color: 'text-amber-400',
      text: `${quarterForDue(o.tax.next_deadline)} estimated tax of ${formatCurrency(o.tax.quarterly_due)} due ${fmtDate(o.tax.next_deadline)}` }] : []),
    ...(next ? [{ icon: LineChart, bg: 'bg-blue-500/15', color: 'text-blue-400',
      text: `Next month: income ${whole(next.income_range[0])}–${whole(next.income_range[1])} (80% band from backtest errors)` }] : []),
  ];
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ duration: 0.22 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-dark-800 border border-dark-700 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-dark-700/80">
              <div>
                <h3 className="font-semibold text-white text-sm">Financial summary</h3>
                <p className="text-xs text-dark-400">{fmtDate(p.start)} – {fmtDate(p.end)}</p>
              </div>
              <button onClick={onClose} className="p-1.5 rounded-lg text-dark-400 hover:text-white hover:bg-white/10 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-5 space-y-2">
              {points.map((pt, i) => (
                <div key={i} className="flex items-start gap-3 p-3 bg-dark-700/40 rounded-xl border border-dark-700/60">
                  <div className={cn('p-1.5 rounded-lg flex-shrink-0', pt.bg)}>
                    <pt.icon className={cn('w-4 h-4', pt.color)} />
                  </div>
                  <span className="text-sm text-dark-200 leading-snug">{pt.text}</span>
                </div>
              ))}
            </div>
            <div className="px-6 py-4 border-t border-dark-700/80 flex items-center justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
              <Button variant="primary" size="sm" leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                onClick={() => { onClose(); navigate('/advisor'); }}>Ask the advisor</Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ============================================
// STATS CARDS
// ============================================

function StatsCards({ overview, months }: { overview: Overview; months: MonthRow[] }) {
  const navigate = useNavigate();
  const recent = months.slice(-7);
  const [prev, last] = [months[months.length - 2], months[months.length - 1]];
  const p = overview.period_summary;
  let running = 0;
  const cumulative = recent.map((m) => (running += m.net));

  const stats = [
    {
      label: 'Total Balance', value: formatCurrency(overview.balances.total),
      badge: `${overview.cash_flow.runway_months.toFixed(1)} mo runway`, trend: null,
      icon: Wallet, gradient: 'from-indigo-500 to-violet-600', badgeCls: 'text-indigo-300 bg-indigo-500/10',
      sparkColor: '#818cf8', sparkData: cumulative, navigateTo: '/accounts',
    },
    {
      label: 'Income · 30 days', value: formatCurrency(p.income),
      change: last && prev ? pctChange(last.income, prev.income) : 0, goodWhenUp: true,
      icon: TrendingUp, gradient: 'from-emerald-500 to-teal-500', badgeCls: 'text-emerald-300 bg-emerald-500/10',
      sparkColor: '#10b981', sparkData: recent.map((m) => m.income), navigateTo: '/transactions',
    },
    {
      label: 'Spending · 30 days', value: formatCurrency(p.expenses),
      change: last && prev ? pctChange(last.expenses, prev.expenses) : 0, goodWhenUp: false,
      icon: CreditCard, gradient: 'from-rose-500 to-pink-500', badgeCls: 'text-rose-300 bg-rose-500/10',
      sparkColor: '#f43f5e', sparkData: recent.map((m) => m.expenses), navigateTo: '/transactions',
    },
    {
      label: 'Net · 30 days', value: formatCurrency(p.net),
      badge: `${p.savings_rate.toFixed(0)}% kept`, trend: null,
      icon: PiggyBank, gradient: 'from-amber-500 to-orange-500', badgeCls: 'text-amber-300 bg-amber-500/10',
      sparkColor: '#f59e0b', sparkData: recent.map((m) => m.net), navigateTo: '/transactions',
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {stats.map((s) => (
        <motion.div key={s.label} variants={itemVariants} whileHover={{ y: -2 }}>
          <div
            onClick={() => navigate(s.navigateTo)}
            className="group relative overflow-hidden rounded-2xl border border-dark-800 bg-dark-900/70 backdrop-blur-xl p-5 cursor-pointer select-none transition-all duration-200 hover:border-dark-700 hover:shadow-xl"
          >
            <div className={cn('absolute inset-x-0 top-0 h-px bg-gradient-to-r', s.gradient)} />
            <div className="flex items-center justify-between mb-5">
              <div className={cn('w-10 h-10 rounded-xl bg-gradient-to-br flex items-center justify-center shadow-md', s.gradient)}>
                <s.icon className="w-5 h-5 text-white" />
              </div>
              <div className={cn('flex items-center gap-0.5 text-[11px] font-semibold px-2 py-1 rounded-full', s.badgeCls)}
                title={'change' in s ? 'Last complete month vs the month before' : undefined}>
                {'change' in s && s.change !== undefined ? (
                  <>
                    {s.change >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                    {Math.abs(s.change).toFixed(1)}% m/m
                  </>
                ) : s.badge}
              </div>
            </div>
            <div className="mb-4">
              <p className="text-[10px] text-dark-500 font-semibold uppercase tracking-widest mb-1.5">{s.label}</p>
              <p className="text-[26px] font-bold text-white leading-none tracking-tight">{s.value}</p>
            </div>
            <div className="flex items-end justify-between">
              <MiniSparkline data={s.sparkData} color={s.sparkColor} />
              <ArrowRight className="w-3.5 h-3.5 text-dark-700 group-hover:text-dark-500 group-hover:translate-x-0.5 transition-all duration-150" />
            </div>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

// ============================================
// FINANCIAL HEALTH CARD
// ============================================

// Maximum points per factor, as scored by the API (they sum to 100).
const HEALTH_FACTORS = [
  { key: 'runway', name: 'Runway', max: 25, icon: Wallet, desc: 'Months of spending covered by cash on hand.' },
  { key: 'savings', name: 'Savings rate', max: 25, icon: PiggyBank, desc: 'Share of income kept over the period.' },
  { key: 'tax_prep', name: 'Tax reserve', max: 25, icon: Shield, desc: 'Money set aside against the estimated tax target.' },
  { key: 'stability', name: 'Income stability', max: 15, icon: TrendingUp, desc: 'Month-to-month variability of income.' },
  { key: 'data_quality', name: 'Categorized', max: 10, icon: Database, desc: 'Share of transactions with a category.' },
];

function HealthScoreCard({ health }: { health: Overview['financial_health'] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const score = health.score;
  const size = 140; const c = size / 2; const r = 56;
  const circ = 2 * Math.PI * r;
  const color = (v: number) => (v >= 80 ? '#10b981' : v >= 60 ? '#f59e0b' : '#ef4444');
  const textColor = (v: number) => (v >= 80 ? 'text-emerald-400' : v >= 60 ? 'text-amber-400' : 'text-red-400');

  return (
    <div className={cn(card, 'h-full')}>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-sm font-semibold text-white">Financial Health</h3>
          <p className="text-xs text-dark-500 mt-0.5">Five rules, scored by the API</p>
        </div>
        <span className={cn('px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize bg-white/5', textColor(score))}>
          {health.status}
        </span>
      </div>
      <div className="flex items-center gap-7">
        <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
          <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
            <circle cx={c} cy={c} r={r} fill="none" stroke="#1a2535" strokeWidth="11" />
            <motion.circle
              cx={c} cy={c} r={r} fill="none" stroke={color(score)} strokeWidth="11" strokeLinecap="round"
              initial={{ strokeDashoffset: circ }} animate={{ strokeDashoffset: circ - (score / 100) * circ }}
              transition={{ duration: 1.4, ease: 'easeOut' as const }} style={{ strokeDasharray: circ }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[40px] font-bold leading-none tracking-tight text-white">{score}</span>
            <span className="text-[11px] text-dark-500 mt-1">/ 100</span>
          </div>
        </div>
        <div className="flex-1 space-y-3.5">
          {HEALTH_FACTORS.map((f, i) => {
            const pts = health.factors[f.key] ?? 0;
            const pct = (pts / f.max) * 100;
            return (
              <div key={f.key} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <f.icon className={cn('w-3.5 h-3.5', hovered === i ? textColor(pct) : 'text-dark-600')} />
                    <span className={cn('text-xs font-medium', hovered === i ? 'text-white' : 'text-dark-400')}>{f.name}</span>
                  </div>
                  <span className={cn('text-xs font-bold tabular-nums', textColor(pct))}>{pts}/{f.max}</span>
                </div>
                <div className="h-1.5 bg-dark-800 rounded-full overflow-hidden">
                  <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }}
                    transition={{ delay: 0.3 + i * 0.08, duration: 0.6 }}
                    className="h-full rounded-full" style={{ backgroundColor: color(pct) }} />
                </div>
                {hovered === i && <p className="text-[10px] text-dark-500 mt-1">{f.desc}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================
// INCOME VS EXPENSES (actuals + forecast)
// ============================================

interface ChartRow {
  month: string; income?: number; expenses?: number; incomeFc?: number; expensesFc?: number; forecast?: boolean;
}

function IncomeExpensesChart({ months, forecast }: { months: MonthRow[]; forecast: Forecast | null }) {
  const [period, setPeriod] = useState<6 | 12>(12);
  const actual = months.slice(-period);
  const rows: ChartRow[] = actual.map((m) => ({ month: monthLabel(m.month), income: m.income, expenses: m.expenses }));
  if (forecast && rows.length) {
    const last = rows[rows.length - 1];
    last.incomeFc = last.income; // join the dashed line to the last actual month
    last.expensesFc = last.expenses;
    forecast.realistic.forecasts.forEach((f) => rows.push({
      month: monthLabel(f.period), incomeFc: f.projected_income, expensesFc: f.projected_expenses, forecast: true,
    }));
  }

  const Tip = ({ active, payload, label }: { active?: boolean; payload?: { payload: ChartRow }[]; label?: string }) => {
    if (!active || !payload?.length) return null;
    const r = payload[0].payload;
    const inc = r.forecast ? r.incomeFc : r.income;
    const exp = r.forecast ? r.expensesFc : r.expenses;
    return (
      <div className="bg-dark-900 border border-dark-700 rounded-xl p-3.5 shadow-2xl min-w-[160px] text-xs">
        <p className="text-white font-semibold text-sm mb-2">{label}{r.forecast && <span className="text-dark-500 font-normal"> · forecast</span>}</p>
        <div className="flex justify-between gap-6"><span className="text-dark-400">Income</span><span className="text-emerald-400 font-semibold">{formatCurrency(inc ?? 0)}</span></div>
        <div className="flex justify-between gap-6"><span className="text-dark-400">Spending</span><span className="text-rose-400 font-semibold">{formatCurrency(exp ?? 0)}</span></div>
      </div>
    );
  };

  return (
    <div className={cn(card, 'h-full')}>
      <div className="flex items-center justify-between mb-5">
        <div>
          <h3 className="text-sm font-semibold text-white">Income vs Spending</h3>
          <p className="text-xs text-dark-500 mt-0.5">Complete months; dashed = forecast · tax payments excluded</p>
        </div>
        <div className="flex bg-dark-800 border border-dark-700/60 rounded-lg p-0.5">
          {([6, 12] as const).map((p) => (
            <button key={p} onClick={() => setPeriod(p)}
              className={cn('px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all',
                period === p ? 'bg-dark-700 text-white' : 'text-dark-500 hover:text-dark-300')}>
              {p}M
            </button>
          ))}
        </div>
      </div>
      <div className="h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="ig" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.18} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="eg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.14} />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e2d3d" vertical={false} />
            <XAxis dataKey="month" stroke="#334155" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#475569' }} dy={8} />
            <YAxis stroke="#334155" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#475569' }}
              tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
            <Tooltip content={<Tip />} cursor={{ stroke: '#334155', strokeDasharray: '3 3' }} />
            <Area type="monotone" dataKey="income" stroke="#10b981" strokeWidth={2} fill="url(#ig)" dot={false} connectNulls={false} />
            <Area type="monotone" dataKey="expenses" stroke="#f43f5e" strokeWidth={2} fill="url(#eg)" dot={false} connectNulls={false} />
            <Area type="monotone" dataKey="incomeFc" stroke="#10b981" strokeWidth={2} strokeDasharray="5 4" fill="none" dot={false} />
            <Area type="monotone" dataKey="expensesFc" stroke="#f43f5e" strokeWidth={2} strokeDasharray="5 4" fill="none" dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ============================================
// CASH-FLOW FORECAST
// ============================================

function ForecastPanel({ forecast, error }: { forecast: Forecast | null; error: string | null }) {
  const navigate = useNavigate();
  return (
    <div className={cn(card, 'h-full flex flex-col')}>
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-primary-500/70 via-violet-500/50 to-transparent" />
      <div className="flex items-center gap-3 mb-5">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary-500 to-violet-600 flex items-center justify-center flex-shrink-0">
          <LineChart className="w-4 h-4 text-white" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Cash-flow forecast</h3>
          <p className="text-[11px] text-dark-500">Next 3 months · 80% bands from backtest errors</p>
        </div>
      </div>

      {!forecast ? (
        <p className="text-xs text-dark-400 leading-relaxed flex-1">{error ?? 'No forecast available.'}</p>
      ) : (
        <div className="flex-1 flex flex-col">
          <div className="space-y-2">
            {forecast.realistic.forecasts.map((f) => (
              <div key={f.period} className="p-3 rounded-xl border border-dark-700/60 bg-dark-800/40">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-white">{monthLabel(f.period, true)}</span>
                  <span className={cn('text-xs font-semibold tabular-nums', f.ending_balance >= forecast.starting_balance ? 'text-emerald-400' : 'text-amber-400')}>
                    {whole(f.ending_balance)}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-dark-400">
                  <span>In {whole(f.income_range[0])}–{whole(f.income_range[1])}</span>
                  <span>Out {whole(f.projected_expenses)}</span>
                </div>
              </div>
            ))}
          </div>
          <ul className="mt-4 space-y-1.5 text-[11px] text-dark-500 leading-snug">
            {forecast.realistic.assumptions.map((a) => <li key={a}>· {a}</li>)}
            <li>· Quarterly estimated tax is included in the months it is due.</li>
          </ul>
          {forecast.cash_crunch_risk && (
            <p className="mt-3 text-[11px] text-amber-400">Balance drops below zero in the realistic scenario.</p>
          )}
        </div>
      )}

      <button onClick={() => navigate('/advisor')}
        className="mt-4 w-full py-2.5 rounded-xl border border-primary-500/25 text-primary-400 text-xs font-semibold hover:bg-primary-500/10 transition-all flex items-center justify-center gap-2">
        <Sparkles className="w-3.5 h-3.5" />
        Ask the advisor
      </button>
    </div>
  );
}

// ============================================
// SPENDING BREAKDOWN
// ============================================

const PALETTE = ['#6366f1', '#f43f5e', '#8b5cf6', '#10b981', '#f59e0b', '#64748b'];

function ExpenseBreakdownChart({ categories, start, end }: { categories: { name: string; value: number }[]; start: string; end: string }) {
  const navigate = useNavigate();
  const [hovered, setHovered] = useState<number | null>(null);
  const top = categories.slice(0, 5);
  const rest = categories.slice(5).reduce((s, c) => s + c.value, 0);
  const data = (rest > 0 ? [...top, { name: 'Other', value: rest }] : top).map((d, i) => ({ ...d, color: PALETTE[i] }));
  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className={cn(card, 'h-full')}>
      <div className="flex items-center justify-between mb-5">
        <div>
          <h3 className="text-sm font-semibold text-white">Spending by category</h3>
          <p className="text-xs text-dark-500 mt-0.5">
            {new Date(`${start}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – {new Date(`${end}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </p>
        </div>
        <button onClick={() => navigate('/transactions')} className="flex items-center gap-1 text-xs text-primary-400 hover:text-primary-300 font-medium">
          View All <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
      {data.length === 0 ? <p className="text-xs text-dark-500">No spending in this period.</p> : (
        <div className="flex gap-5">
          <div className="relative w-[112px] h-[112px] flex-shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <RechartsPie>
                <Pie data={data} cx="50%" cy="50%" innerRadius={32} outerRadius={52} paddingAngle={2} dataKey="value"
                  onMouseEnter={(_, i) => setHovered(i)} onMouseLeave={() => setHovered(null)}>
                  {data.map((e, i) => (
                    <Cell key={e.name} fill={e.color} opacity={hovered === null || hovered === i ? 1 : 0.25} style={{ outline: 'none' }} />
                  ))}
                </Pie>
              </RechartsPie>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[11px] font-bold text-white">{formatCurrency(total)}</span>
              <span className="text-[9px] text-dark-600 mt-0.5">total</span>
            </div>
          </div>
          <div className="flex-1 space-y-0.5 min-w-0">
            {data.map((item, i) => (
              <div key={item.name}
                className={cn('flex items-center justify-between px-2 py-1.5 rounded-lg', hovered === i && 'bg-white/[0.05]')}
                onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-[11px] text-dark-400 truncate">{item.name}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0 ml-1">
                  <span className="text-[11px] font-semibold text-white">{formatCurrency(item.value)}</span>
                  <span className="text-[10px] text-dark-600 w-7 text-right">{((item.value / total) * 100).toFixed(0)}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================
// RECENT TRANSACTIONS
// ============================================

function RecentTransactions({ transactions }: { transactions: RecentTxn[] }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all');
  const filtered = transactions.filter((tx) =>
    filter === 'all' ? true : filter === 'income' ? tx.is_income : !tx.is_income
  );

  return (
    <div className={cn(card, 'h-full')}>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Recent Transactions</h3>
          <p className="text-xs text-dark-500 mt-0.5">Latest activity</p>
        </div>
        <button onClick={() => navigate('/transactions')} className="flex items-center gap-1 text-xs text-primary-400 hover:text-primary-300 font-medium">
          View All <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex bg-dark-800/60 border border-dark-700/50 rounded-xl p-1 mb-4">
        {(['all', 'income', 'expense'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={cn('flex-1 py-1.5 rounded-lg text-[11px] font-semibold capitalize transition-all',
              filter === f ? 'bg-dark-700 text-white shadow-sm' : 'text-dark-500 hover:text-dark-300')}>
            {f}
          </button>
        ))}
      </div>
      <div className="space-y-0.5 min-h-[180px]">
        {filtered.map((tx) => (
          <div key={tx.id} onClick={() => navigate('/transactions')}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.04] transition-colors cursor-pointer group">
            <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-sm font-bold text-white bg-gradient-to-br',
              tx.is_income ? 'from-emerald-500 to-teal-600' : 'from-slate-600 to-slate-700')}>
              {tx.merchant.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-dark-200 group-hover:text-white leading-tight truncate">{tx.merchant}</p>
              <span className="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-md mt-0.5 bg-dark-700 text-dark-400">
                {tx.category}
              </span>
            </div>
            <div className="text-right flex-shrink-0">
              <p className={cn('text-sm font-semibold tabular-nums', tx.is_income ? 'text-emerald-400' : 'text-white')}>
                {tx.is_income ? '+' : '−'}{formatCurrency(Math.abs(tx.amount))}
              </p>
              <p className="text-[11px] text-dark-600 mt-0.5">
                {new Date(`${tx.date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </p>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-dark-700">
            <Receipt className="w-8 h-8 mb-2" />
            <p className="text-xs">No {filter} transactions</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================
// TAX SUMMARY
// ============================================

function TaxSummary({ overview, paid }: { overview: Overview; paid: number }) {
  const navigate = useNavigate();
  const t = overview.tax;
  const pct = t.estimated_annual > 0 ? Math.min(100, (paid / t.estimated_annual) * 100) : 0;
  const quarter = t.next_deadline ? quarterForDue(t.next_deadline) : null;

  return (
    <div className={card}>
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-amber-500/60 via-orange-500/40 to-transparent" />
      <div className="flex items-center justify-between mb-5">
        <div>
          <h3 className="text-sm font-semibold text-white">Tax Summary</h3>
          <p className="text-xs text-dark-500 mt-0.5">{new Date().getFullYear()} · federal + Illinois + self-employment, from IRS tables</p>
        </div>
        {t.days_until_deadline !== null && quarter && (
          <button onClick={() => navigate('/tax')}
            className={cn('flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold',
              t.days_until_deadline <= 14 ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20')}>
            <Clock className="w-3 h-3" />
            {t.days_until_deadline} days until {quarter}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-4">
          <div>
            <div className="flex justify-between text-xs mb-2">
              <span className="text-dark-500">Estimated payments recorded this year</span>
              <span className="text-white font-semibold">{pct.toFixed(0)}% of estimate</span>
            </div>
            <div className="h-2 bg-dark-800 rounded-full overflow-hidden">
              <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 1, delay: 0.3 }}
                className="h-full bg-gradient-to-r from-primary-500 to-violet-500 rounded-full" />
            </div>
            <div className="flex justify-between text-[11px] mt-1.5">
              <span className="text-dark-600">Recorded: {formatCurrency(paid)}</span>
              <span className="text-dark-600">Estimated: {formatCurrency(t.estimated_annual)}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'YTD Deductible', value: formatCurrency(overview.ytd_summary.tax_deductible), sub: 'Schedule C expenses' },
              { label: 'Effective Rate', value: `${t.effective_rate.toFixed(1)}%`, sub: 'Of gross income, YTD' },
            ].map((tile) => (
              <div key={tile.label} onClick={() => navigate('/tax')}
                className="p-4 bg-dark-800/60 rounded-xl border border-dark-700/50 hover:border-dark-600 cursor-pointer transition-all">
                <p className="text-[10px] text-dark-500 font-semibold uppercase tracking-widest">{tile.label}</p>
                <p className="text-2xl font-bold text-white mt-2 mb-1 tracking-tight">{tile.value}</p>
                <p className="text-[11px] font-medium text-primary-400">{tile.sub}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="p-5 bg-gradient-to-br from-amber-500/10 to-orange-500/5 border border-amber-500/20 rounded-xl flex flex-col">
          <div className="flex-1">
            <p className="text-[10px] text-amber-500 font-bold uppercase tracking-widest mb-3">{quarter ?? 'Next'} Estimated Due</p>
            <p className="text-[32px] font-bold text-white leading-none tracking-tight">{formatCurrency(t.quarterly_due)}</p>
            {t.next_deadline && <p className="text-xs text-amber-500/60 mt-2">Due {fmtDate(t.next_deadline)}</p>}
          </div>
          <button onClick={() => navigate('/tax')}
            className="mt-5 w-full py-1.5 text-[11px] font-medium text-amber-500/70 hover:text-amber-400 transition-colors text-center">
            View full report →
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================
// MAIN DASHBOARD
// ============================================

export default function Dashboard() {
  const { user } = useAuthStore();
  const { data, error, loading, reload } = useDashboardData();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [showSummary, setShowSummary] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  if (error && !data) {
    return (
      <div className={cn(card, 'max-w-xl')}>
        <h2 className="text-white font-semibold mb-2">Could not load the dashboard</h2>
        <p className="text-sm text-dark-400 mb-4">{error}</p>
        <Button variant="primary" size="sm" onClick={() => void reload()}>Try again</Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-36 rounded-2xl bg-dark-900/70 border border-dark-800" />)}
      </div>
    );
  }

  const o = data.overview;
  const alerts = [
    ...(o.tax.next_deadline && o.tax.days_until_deadline !== null && o.tax.days_until_deadline <= 45 ? [{
      id: 'tax', type: 'warning' as const,
      title: `${quarterForDue(o.tax.next_deadline)} estimated tax due in ${o.tax.days_until_deadline} days`,
      message: `${formatCurrency(o.tax.quarterly_due)} due ${fmtDate(o.tax.next_deadline)} (federal + Illinois + self-employment estimate).`,
    }] : []),
    ...o.alerts.map((a, i) => ({ id: `api-${i}`, type: (a.severity === 'warning' ? 'warning' : 'info') as 'warning' | 'info', title: a.title, message: a.message })),
  ].filter((a) => !dismissed.includes(a.id));

  return (
    <>
      <SummaryModal isOpen={showSummary} onClose={() => setShowSummary(false)} data={data} />
      <motion.div variants={containerVariants} initial="hidden" animate="visible" className="space-y-5">
        <motion.div variants={itemVariants}>
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <h1 className="text-2xl sm:text-[28px] font-bold text-white tracking-tight leading-none">
              {greeting}, {user?.full_name?.split(' ')[0] || 'there'}
            </h1>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button onClick={() => void reload()} disabled={loading}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium text-dark-400 hover:text-white hover:bg-white/[0.06] disabled:opacity-40 transition-all">
                <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />
                {loading ? 'Refreshing...' : 'Refresh'}
              </button>
              <Button variant="primary" size="sm" leftIcon={<Info className="w-3.5 h-3.5" />} onClick={() => setShowSummary(true)}>
                Summary
              </Button>
            </div>
          </div>
        </motion.div>

        <AnimatePresence>
          {alerts.length > 0 && (
            <motion.div variants={itemVariants} className="space-y-2">
              {alerts.map((a) => (
                <AlertCard key={a.id} type={a.type} title={a.title} message={a.message}
                  icon={a.type === 'warning' ? <AlertTriangle className="w-4 h-4" /> : <Info className="w-4 h-4" />}
                  dismissible onDismiss={() => setDismissed((p) => [...p, a.id])} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div variants={itemVariants}>
          <StatsCards overview={o} months={data.months} />
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <motion.div variants={itemVariants} className="lg:col-span-2">
            <IncomeExpensesChart months={data.months} forecast={data.forecast} />
          </motion.div>
          <motion.div variants={itemVariants} className="lg:row-span-2">
            <ForecastPanel forecast={data.forecast} error={data.forecastError} />
          </motion.div>
          <motion.div variants={itemVariants} className="lg:col-span-2">
            <HealthScoreCard health={o.financial_health} />
          </motion.div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <motion.div variants={itemVariants} className="lg:col-span-2">
            <RecentTransactions transactions={data.recent} />
          </motion.div>
          <motion.div variants={itemVariants}>
            <ExpenseBreakdownChart categories={data.categories} start={o.period_summary.start} end={o.period_summary.end} />
          </motion.div>
        </div>

        <motion.div variants={itemVariants}>
          <TaxSummary overview={o} paid={data.taxPaid} />
        </motion.div>
      </motion.div>
    </>
  );
}
