import random
from datetime import date

from app.services.ml.forecaster import add_months, forecast_series, monthly_totals


def test_refuses_short_history():
    assert forecast_series([1000, 1200, 900]) is None


def test_constant_series_is_exact():
    f = forecast_series([3000.0] * 8, horizon=3)
    assert f.points == [3000.0] * 3
    assert f.backtest_mae == 0 and f.accuracy == 1.0
    assert f.low == f.high == f.points


def test_level_shift_prefers_recent_methods():
    f = forecast_series([1000] * 6 + [5000] * 6, horizon=1)
    assert f.method in ("last_month", "mean_3")
    assert f.points[0] == 5000


def test_seasonality_detected_with_two_years():
    year = [2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 9000]
    f = forecast_series(year * 2 + year[:11], horizon=1)  # next month is the December spike
    assert f.method == "seasonal_12"
    assert f.points[0] == 9000


def test_intervals_widen_with_horizon_and_contain_point():
    rng = random.Random(0)
    hist = [4000 + rng.gauss(0, 800) for _ in range(18)]
    f = forecast_series(hist, horizon=3)
    widths = [h - lo for lo, h in zip(f.low, f.high)]
    assert widths[0] <= widths[1] <= widths[2]
    assert all(lo <= p <= h for lo, p, h in zip(f.low, f.points, f.high))
    assert 0 <= f.accuracy <= 1


def test_never_negative():
    f = forecast_series([0, 0, 50, 0, 0, 0, 0], horizon=2)
    assert min(f.low + f.points) >= 0


def test_monthly_totals_fills_gaps_and_drops_current_month():
    today = date(2026, 6, 10)
    rows = [(date(2026, 1, 5), 100), (date(2026, 1, 20), -50), (date(2026, 3, 2), 70),
            (date(2026, 6, 1), 999)]
    months, totals = monthly_totals(rows, today=today)
    assert months == [date(2026, m, 1) for m in (1, 2, 3, 4, 5)]
    assert totals == [150, 0, 70, 0, 0]


def test_add_months_crosses_year():
    assert add_months(date(2026, 11, 1), 3) == date(2027, 2, 1)
    assert add_months(date(2026, 1, 1), -1) == date(2025, 12, 1)
