# Nexora

Cash-flow and tax planning for freelancers in Illinois: it estimates federal, Illinois and self-employment tax from the published 2024–2026 tables, forecasts the next months of income and spending from the user's own history, and shows both on one dashboard.

![Dashboard with the seeded demo freelancer](docs/dashboard.png)

*Everything on this screen comes from the API, for a seeded demo account with 24 months of transactions.*

## What it does

**Tax estimate** (`backend/app/services/tax/calculator.py`). This one implementation is used by the tax endpoints, the dashboard and the forecast.
- Federal brackets and standard deduction per year: Rev. Proc. 2023-34, Rev. Proc. 2024-40 (as amended by the OBBBA) and Rev. Proc. 2025-32.
- Self-employment tax, with the Social Security wage base for each year and the 0.9% additional Medicare tax. Only the deductible half is subtracted.
- QBI deduction, limited to 20% of taxable income. The result is flagged when the wage/property limits could apply.
- Illinois: 4.95% on AGI minus the personal exemption for that year. Other states are reported as "not calculated" rather than guessed.
- Quarterly due dates move past weekends and federal holidays (for example, June 15 → June 17, 2024).

**Cash-flow forecast** (`backend/app/services/ml/forecaster.py`):
- Income and spending are summed per *complete* calendar month. Months with no transactions count as zero, and estimated-tax payments are excluded because the tax model adds them in the months they are due.
- Several methods compete in a rolling-origin backtest: last month, the 3- and 6-month mean, the 6-month median, and the same month last year (with two or more years of history). The method with the lowest error is used.
- The 80% bands come from that method's own backtest errors, widened with the square root of the horizon. The optimistic and pessimistic scenarios are those bands, not fixed multipliers.
- With fewer than 4 complete months of history, the API returns 422 and says why. It does not invent a baseline.

**Also in the API** (140 endpoints, `/docs`): JWT auth with argon2, accounts, transactions, invoices, goals, Plaid sandbox sync, and an OpenAI-backed advisor. The advisor returns 503 when no key is configured.

## Run it

```bash
cp .env.example .env              # set SECRET_KEY and ENCRYPTION_KEY
docker compose up --build         # PostgreSQL 16 + API, seeded with the demo user
open http://localhost:8000/docs   # demo@nexora.dev / Demo-pass-2026!

cd frontend && npm ci && npm run dev   # http://localhost:5173
```

Without Docker you need PostgreSQL 14+ (the models use JSONB, ARRAY, UUID and INET):

```bash
cd backend
python3.12 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
POSTGRES_HOST=localhost POSTGRES_USER=... POSTGRES_PASSWORD=... POSTGRES_DB=... .venv/bin/python -m app.demo
.venv/bin/uvicorn app.main:app --reload
```

## Tests and CI

`cd backend && pytest` runs 41 tests:
- **Unit:** tax figures checked by hand against the published tables, the forecaster (level shifts, seasonality, interval widths, gaps), and the subscription gate.
- **Integration**, against a real PostgreSQL: auth, per-user data isolation, the tax estimate end to end, a forecast on seeded data, a 422 on short history, 403 for the free tier, and 503 when AI is not configured. These are skipped when no database is reachable.

CI runs ruff on the new modules, the tests against a PostgreSQL service, the frontend production build, and a Docker build that checks `/health`.

## Known limitations

- The frontend type check (`tsc -b`) reports about 190 errors in pages not yet updated. `vite build` succeeds, and CI builds with it.
- Several pages still show sample data and are not connected to the API: Transactions, Accounts, Tax, Budgets, Goals, Invoices and Reports. The Dashboard, Advisor and Chicago Hub are connected.
- Tax: self-employment income only, with no credits, AMT or other income. Head-of-household status is not supported yet.
- The forecast is a monthly statistical baseline. It knows nothing about invoices you have sent but that are not yet paid.

## Layout

```
backend/app/
  api/v1/endpoints/    FastAPI routers
  services/tax/        tax calculator
  services/ml/         monthly forecaster
  services/ai/         financial context, forecast assembly, OpenAI advisor
  demo.py              deterministic demo data (python -m app.demo)
backend/tests/         unit + PostgreSQL integration tests
frontend/src/          React 19 + Vite + Tailwind
```
