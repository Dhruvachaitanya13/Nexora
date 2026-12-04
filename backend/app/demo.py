"""
Deterministic demo data: an Illinois freelance designer with two years of history.

    python -m app.demo            # creates tables if needed, (re)seeds the demo user
    login: demo@nexora.dev / Demo-pass-2026!

Amounts follow Plaid's sign convention (negative = money in).
Only the demo user's own rows are replaced.
"""
from __future__ import annotations

import random
from datetime import date, timedelta

from app.core.security import get_password_hash
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.models.account import Account, AccountType
from app.models.tax import PaymentStatus, Quarter, TaxPayment
from app.models.transaction import ScheduleCCategory, Transaction, TransactionType
from app.models.user import SubscriptionTier, User, UserStatus
from app.services.ml.forecaster import add_months
from app.services.tax.calculator import TaxCalculator

DEMO_EMAIL = "demo@nexora.dev"
DEMO_PASSWORD = "Demo-pass-2026!"
MONTHS = 24

# client, mean monthly invoice, probability they pay in a given month
CLIENTS = [("Northwind Studio", 4200, 0.95), ("Lakeshore Health", 2600, 0.7), ("Fulton Coffee Co", 900, 0.5)]
# merchant, Schedule C category, monthly amount, day of month
RECURRING = [
    ("Adobe Creative Cloud", ScheduleCCategory.OFFICE_EXPENSE, 59.99, 3),
    ("Figma", ScheduleCCategory.OFFICE_EXPENSE, 15.00, 5),
    ("Google Workspace", ScheduleCCategory.OFFICE_EXPENSE, 14.00, 7),
    ("WeWork Fulton Market", ScheduleCCategory.RENT_PROPERTY, 450.00, 1),
    ("Comcast Business", ScheduleCCategory.UTILITIES, 89.00, 12),
    ("Blue Cross Blue Shield IL", ScheduleCCategory.INSURANCE, 410.00, 15),
]
# merchant, Schedule C category or personal category, mean amount, visits per month
VARIABLE = [
    ("Intelligentsia Coffee", ScheduleCCategory.MEALS, 18, 6),
    ("Amazon", ScheduleCCategory.SUPPLIES, 60, 1.5),
    ("CTA Ventra", ScheduleCCategory.TRAVEL, 25, 2),
    ("Jewel-Osco", "Groceries", 85, 4),
    ("ComEd", "Utilities", 70, 1),
    ("Lyft", ScheduleCCategory.TRAVEL, 22, 1.5),
]


def _poisson(rng: random.Random, lam: float) -> int:
    k, p, threshold = 0, 1.0, pow(2.718281828, -lam)
    while True:
        p *= rng.random()
        if p <= threshold:
            return k
        k += 1


def generate(user_id, account_id, today: date | None = None, seed: int = 7) -> list[Transaction]:
    rng = random.Random(seed)
    today = today or date.today()
    first = add_months(today.replace(day=1), -MONTHS)
    rows: list[Transaction] = []

    def add(d: date, amount: float, name: str, *, income=False, category=None, recurring=False, personal=None):
        if d >= today:
            return
        rows.append(Transaction(
            user_id=user_id, account_id=account_id, transaction_date=d,
            amount=round(-amount if income else amount, 2), name=name, merchant_name=name,
            merchant_name_normalized=name.lower(), is_income=income, is_expense=not income,
            is_business_expense=category is not None, is_tax_deductible=category is not None,
            schedule_c_category=category, user_category=personal, is_recurring=recurring, is_subscription=recurring,
            transaction_type=TransactionType.CREDIT if income else TransactionType.DEBIT,
        ))

    for i in range(MONTHS + 1):
        month = add_months(first, i)
        days = (add_months(month, 1) - month).days
        growth = 1 + 0.01 * i  # rates rise slowly
        holiday = 0.6 if month.month in (7, 12) else 1.0  # quieter summer and December
        for client, mean, p in CLIENTS:
            if rng.random() < p:
                amount = max(200, rng.gauss(mean * growth * holiday, mean * 0.25))
                add(month + timedelta(days=rng.randrange(days)), amount, client, income=True)
        for name, cat, amount, day in RECURRING:
            add(month.replace(day=min(day, days)), amount, name, category=cat, recurring=True)
        for name, cat, mean, per_month in VARIABLE:
            for _ in range(_poisson(rng, per_month)):
                business = isinstance(cat, ScheduleCCategory)
                add(month + timedelta(days=rng.randrange(days)), max(3, rng.gauss(mean, mean * 0.3)), name,
                    category=cat if business else None, personal=None if business else cat)
        add(month, 1950.0, "Apartment rent", recurring=True, personal="Rent")
        if month.month in (1, 4, 6, 9):  # federal estimated tax payments (not deductible)
            add(month.replace(day=15), 3400.0, "IRS USATAXPYMT", personal="Taxes")
        if month.month == 3:  # annual conference
            add(month.replace(day=20), 1150.0, "Config Conference", category=ScheduleCCategory.TRAVEL)
    return rows


def tax_payments(user_id, txns: list[Transaction]) -> list[TaxPayment]:
    """Records each seeded IRS payment against the quarter it pays (January pays last year's Q4)."""
    quarter_of = {1: Quarter.Q4, 4: Quarter.Q1, 6: Quarter.Q2, 9: Quarter.Q3}
    out = []
    for t in txns:
        if t.name != "IRS USATAXPYMT":
            continue
        d = t.transaction_date
        year = d.year - 1 if d.month == 1 else d.year
        q = quarter_of[d.month]
        due = TaxCalculator(tax_year=year).get_quarterly_deadlines()[int(q.value[1]) - 1].federal_due
        out.append(TaxPayment(
            user_id=user_id, tax_year=str(year), quarter=q, amount_due=t.amount, amount_paid=t.amount,
            amount_remaining=0.0, due_date=due, paid_date=d, status=PaymentStatus.PAID,
            payment_method="IRS Direct Pay", federal_amount=t.amount,
        ))
    return out


def seed(db) -> User:
    user = db.query(User).filter(User.email == DEMO_EMAIL).one_or_none()
    if user is None:
        user = User(
            email=DEMO_EMAIL, email_normalized=DEMO_EMAIL, full_name="Demo Freelancer",
            hashed_password=get_password_hash(DEMO_PASSWORD),
        )
        db.add(user)
    user.status = UserStatus.ACTIVE
    user.is_verified = True
    user.subscription_tier = SubscriptionTier.PROFESSIONAL
    db.flush()

    db.query(TaxPayment).filter(TaxPayment.user_id == user.id).delete()
    db.query(Transaction).filter(Transaction.user_id == user.id).delete()
    db.query(Account).filter(Account.user_id == user.id).delete()
    account = Account(user_id=user.id, account_name="Business Checking", account_type=AccountType.DEPOSITORY,
                      is_manual=True, is_business_account=True, is_primary=True)
    db.add(account)
    db.flush()

    txns = generate(user.id, account.id)
    db.add_all(txns)
    db.add_all(tax_payments(user.id, txns))
    account.current_balance = round(8000 - sum(t.amount for t in txns), 2)
    account.available_balance = account.current_balance
    db.commit()
    return user


def main() -> None:
    import app.models  # noqa: F401  (registers every table)

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        user = seed(db)
        n = db.query(Transaction).filter(Transaction.user_id == user.id).count()
    print(f"Seeded {n} transactions for {DEMO_EMAIL} (password: {DEMO_PASSWORD})")


if __name__ == "__main__":
    main()
