/* Live data for the dashboard: every number shown comes from the API. */
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../services/api';

export interface Overview {
  financial_health: { score: number; status: string; factors: Record<string, number> };
  balances: { total: number; available: number };
  period_summary: { start: string; end: string; income: number; expenses: number; net: number; savings_rate: number };
  ytd_summary: { income: number; expenses: number; business_expenses: number; tax_deductible: number };
  cash_flow: { runway_months: number; burn_rate: number };
  tax: {
    estimated_annual: number; effective_rate: number; next_deadline: string | null;
    days_until_deadline: number | null; quarterly_due: number;
  };
  data_quality: { uncategorized_count: number; categorization_rate: number };
  alerts: { type: string; severity: string; title: string; message: string }[];
}

export interface MonthRow { month: string; income: number; expenses: number; net: number }

export interface ForecastPoint {
  period: string; projected_income: number; income_range: [number, number];
  projected_expenses: number; expenses_range: [number, number]; ending_balance: number;
  confidence: number; tax_liability: number;
}

export interface Forecast {
  starting_balance: number;
  runway_months: number;
  cash_crunch_risk: boolean;
  realistic: { forecasts: ForecastPoint[]; assumptions: string[] };
  pessimistic: { forecasts: ForecastPoint[] } | null;
  optimistic: { forecasts: ForecastPoint[] } | null;
}

export interface RecentTxn {
  id: string; date: string; amount: number; merchant: string; category: string; is_income: boolean;
}

export interface DashboardData {
  overview: Overview;
  months: MonthRow[];
  forecast: Forecast | null;
  forecastError: string | null;
  recent: RecentTxn[];
  categories: { name: string; value: number }[];
  taxPaid: number;
}

function errorDetail(e: unknown): string {
  const err = e as { response?: { data?: { detail?: string } }; message?: string };
  return err.response?.data?.detail || err.message || 'Request failed';
}

export function useDashboardData() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overview, monthly, recent] = await Promise.all([
        apiClient.get<Overview>('/dashboard/overview'),
        apiClient.get<{ months: MonthRow[] }>('/cashflow/monthly', { params: { months: 12 } }),
        apiClient.get<{ transactions: RecentTxn[] }>('/transactions', { params: { limit: 6 } }),
      ]);
      const { start, end } = overview.data.period_summary;
      const [summary, tax] = await Promise.all([
        apiClient.get<{ by_category: Record<string, number> }>('/transactions/summary',
          { params: { start_date: start, end_date: end } }),
        apiClient.get<{ payments: { total_paid: number } }>('/tax/summary'),
      ]);

      // The forecast is a paid feature and needs 4+ months of history; show why if it is missing.
      let forecast: Forecast | null = null;
      let forecastError: string | null = null;
      try {
        forecast = (await apiClient.post<Forecast>('/cashflow/forecast', { months: 3, include_scenarios: true })).data;
      } catch (e) {
        forecastError = errorDetail(e);
      }

      const categories = Object.entries(summary.data.by_category)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);

      setData({
        overview: overview.data,
        months: monthly.data.months,
        forecast,
        forecastError,
        recent: recent.data.transactions,
        categories,
        taxPaid: tax.data.payments.total_paid,
      });
    } catch (e) {
      setError(errorDetail(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return { data, error, loading, reload: load };
}
