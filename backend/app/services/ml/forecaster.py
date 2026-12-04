"""
Monthly cash-flow forecasting from a user's own history.

For each series (income, expenses) a few simple methods are compared by a
rolling-origin backtest: forecast month t from months < t, for each of the last
months, and keep the method with the lowest mean absolute error. Prediction
intervals come from that method's backtest errors (empirical 10th / 90th
percentiles, widened with the square root of the horizon), so their width
reflects how wrong the method has actually been for this user.

Freelance income is noisy and short; with fewer than MIN_MONTHS complete
months, no forecast is made rather than inventing one.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date
from typing import Callable, Dict, Iterable, List, Optional, Sequence, Tuple

MIN_MONTHS = 4
BACKTEST_MONTHS = 6


def _mean(xs: Sequence[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def _quantile(xs: Sequence[float], q: float) -> float:
    s = sorted(xs)
    if not s:
        return 0.0
    pos = (len(s) - 1) * q
    lo, hi = math.floor(pos), math.ceil(pos)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


# Each method maps history (oldest first) and a horizon (1 = next month) to a point forecast.
METHODS: Dict[str, Callable[[Sequence[float], int], float]] = {
    "last_month": lambda h, k: h[-1],
    "mean_3": lambda h, k: _mean(h[-3:]),
    "mean_6": lambda h, k: _mean(h[-6:]),
    "median_6": lambda h, k: _quantile(h[-6:], 0.5),
    # Same month last year; only offered with 2+ years of history.
    "seasonal_12": lambda h, k: h[-12 + (k - 1) % 12],
}


@dataclass
class SeriesForecast:
    method: str
    points: List[float]
    low: List[float]
    high: List[float]
    backtest_mae: float
    backtest_wape: Optional[float]
    history_months: int
    method_errors: Dict[str, float] = field(default_factory=dict)

    @property
    def accuracy(self) -> Optional[float]:
        """1 - WAPE on the backtest, clipped to [0, 1]; None when history sums to zero."""
        if self.backtest_wape is None:
            return None
        return max(0.0, min(1.0, 1 - self.backtest_wape))


def forecast_series(history: Sequence[float], horizon: int = 3) -> Optional[SeriesForecast]:
    """history: complete months, oldest first. Returns None if too short to judge."""
    history = [max(0.0, float(v)) for v in history]
    if len(history) < MIN_MONTHS or horizon < 1:
        return None

    candidates = [m for m in METHODS if m != "seasonal_12" or len(history) >= 24]
    # A full year once there are two, so seasonal effects show up in the backtest.
    n_test = 12 if len(history) >= 24 else min(BACKTEST_MONTHS, len(history) - 3)
    errors: Dict[str, List[float]] = {m: [] for m in candidates}
    actuals: List[float] = []
    for t in range(len(history) - n_test, len(history)):
        past = history[:t]
        actuals.append(history[t])
        for m in candidates:
            if m == "seasonal_12" and len(past) < 12:
                errors[m].append(float("nan"))
                continue
            errors[m].append(history[t] - METHODS[m](past, 1))

    def mae(m: str) -> float:
        e = [abs(x) for x in errors[m] if not math.isnan(x)]
        return _mean(e) if len(e) == len(actuals) else float("inf")

    maes = {m: mae(m) for m in candidates}
    best = min(candidates, key=lambda m: (maes[m], list(METHODS).index(m)))
    resid = [x for x in errors[best] if not math.isnan(x)]
    lo_q, hi_q = _quantile(resid, 0.10), _quantile(resid, 0.90)

    points, low, high = [], [], []
    for k in range(1, horizon + 1):
        p = max(0.0, METHODS[best](history, k))
        widen = math.sqrt(k)
        points.append(round(p, 2))
        low.append(round(max(0.0, p + lo_q * widen), 2))
        high.append(round(max(0.0, p + hi_q * widen), 2))

    total = sum(actuals)
    return SeriesForecast(
        method=best,
        points=points,
        low=low,
        high=high,
        backtest_mae=round(maes[best], 2),
        backtest_wape=round(maes[best] * len(actuals) / total, 4) if total > 0 else None,
        history_months=len(history),
        method_errors={m: round(v, 2) for m, v in maes.items() if math.isfinite(v)},
    )


def month_starts(first: date, last: date) -> List[date]:
    """First day of every month from first's month to last's month, inclusive."""
    out, y, m = [], first.year, first.month
    while (y, m) <= (last.year, last.month):
        out.append(date(y, m, 1))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def add_months(d: date, n: int) -> date:
    y, m = divmod(d.month - 1 + n, 12)
    return date(d.year + y, m + 1, 1)


def monthly_totals(rows: Iterable[Tuple[date, float]], today: Optional[date] = None,
                   max_months: int = 36) -> Tuple[List[date], List[float]]:
    """
    Sums (date, amount) rows into complete calendar months, oldest first.
    Months with no rows count as zero; the current, unfinished month is excluded.
    """
    today = today or date.today()
    current = today.replace(day=1)
    sums: Dict[date, float] = {}
    for d, amount in rows:
        key = d.replace(day=1)
        if key < current:
            sums[key] = sums.get(key, 0.0) + abs(float(amount))
    if not sums:
        return [], []
    first = max(min(sums), add_months(current, -max_months))
    months = month_starts(first, add_months(current, -1))
    return months, [round(sums.get(m, 0.0), 2) for m in months]
