import pytest
from sqlalchemy import text

from app.db.session import engine

try:
    with engine.connect() as conn:
        conn.execute(text("select 1"))
except Exception as exc:  # pragma: no cover
    pytest.skip(f"PostgreSQL not reachable: {exc}", allow_module_level=True)

from fastapi.testclient import TestClient  # noqa: E402

import app.models  # noqa: E402,F401
from app.db.base import Base  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.demo import DEMO_EMAIL, DEMO_PASSWORD, seed  # noqa: E402
from app.main import app  # noqa: E402

API = "/api/v1"


@pytest.fixture(scope="module")
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed(db)
    with TestClient(app) as c:
        yield c
    Base.metadata.drop_all(bind=engine)


def login(client, email=DEMO_EMAIL, password=DEMO_PASSWORD):
    r = client.post(f"{API}/auth/login", data={"username": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def auth(client):
    return login(client)


def test_health(client):
    assert client.get("/health").json()["status"] == "ok"


def test_protected_routes_need_a_token(client):
    for path in ("/accounts", "/transactions", "/tax/summary", "/dashboard/overview"):
        assert client.get(API + path).status_code == 401


def test_register_and_login(client):
    body = {"email": "new.user@nexora.dev", "password": "Another-pass-2026!", "full_name": "New User"}
    assert client.post(f"{API}/auth/register", json=body).status_code in (200, 201)
    assert client.post(f"{API}/auth/register", json=body).status_code in (400, 409)
    login(client, body["email"], body["password"])


def test_wrong_password_rejected(client):
    r = client.post(f"{API}/auth/login", data={"username": DEMO_EMAIL, "password": "wrong-Password-1!"})
    assert r.status_code in (400, 401)


def test_transactions_are_scoped_to_the_user(client, auth):
    mine = client.get(f"{API}/transactions", headers=auth).json()
    assert mine["total"] > 500
    other = login(client, "new.user@nexora.dev", "Another-pass-2026!")
    assert client.get(f"{API}/transactions", headers=other).json()["total"] == 0


def test_tax_estimate_matches_calculator(client, auth):
    r = client.post(f"{API}/tax/estimate", headers=auth, json={
        "tax_year": "2026", "gross_income": 100000, "deductions": 20000,
        "filing_status": "single", "state": "IL"})
    assert r.status_code == 200, r.text
    b = r.json()["breakdown"]
    assert b["self_employment"]["tax"] == pytest.approx(11303.64)
    assert b["total"]["tax_liability"] == pytest.approx(20182.92, abs=0.02)


def test_tax_estimate_rejects_unsupported_status(client, auth):
    r = client.post(f"{API}/tax/estimate", headers=auth, json={"gross_income": 1, "filing_status": "head_of_household"})
    assert r.status_code == 422


def test_tax_summary_and_deadlines(client, auth):
    s = client.get(f"{API}/tax/summary", headers=auth).json()
    assert s["income"]["gross_income"] > 0 and s["estimated_tax"]["total"] > 0
    d = client.get(f"{API}/tax/deadlines", headers=auth)
    assert d.status_code == 200


def test_forecast_uses_backtested_history(client, auth):
    r = client.post(f"{API}/cashflow/forecast", headers=auth, json={"months": 3})
    assert r.status_code == 200, r.text
    f = r.json()
    points = f["realistic"]["forecasts"]
    assert len(points) == 3
    assert "chosen by backtest" in f["realistic"]["assumptions"][0]
    for p in points:
        lo, hi = p["income_range"]
        assert lo <= p["projected_income"] <= hi
        assert 0 <= p["confidence"] <= 1


def test_forecast_refuses_without_history(client):
    other = login(client, "new.user@nexora.dev", "Another-pass-2026!")
    with SessionLocal() as db:
        from app.models.user import SubscriptionTier, User
        u = db.query(User).filter(User.email == "new.user@nexora.dev").one()
        u.subscription_tier = SubscriptionTier.PROFESSIONAL
        db.commit()
    r = client.post(f"{API}/cashflow/forecast", headers=other, json={"months": 3})
    assert r.status_code == 422
    assert "complete months" in r.json()["detail"]


def test_free_tier_cannot_forecast(client):
    body = {"email": "free.user@nexora.dev", "password": "Free-pass-2026!", "full_name": "Free User"}
    client.post(f"{API}/auth/register", json=body)
    headers = login(client, body["email"], body["password"])
    assert client.post(f"{API}/cashflow/forecast", headers=headers, json={"months": 3}).status_code == 403


def test_ai_endpoints_report_unconfigured(client, auth):
    r = client.post(f"{API}/ai/chat", headers=auth, json={"message": "How much tax should I set aside?"})
    assert r.status_code == 503
