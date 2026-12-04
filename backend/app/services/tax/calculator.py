"""
Federal + Illinois tax estimate for a self-employed individual (Schedule C).

One implementation used by the tax endpoints and the financial context, so every
screen shows the same number.

Sources:
  * Federal brackets, standard deduction: Rev. Proc. 2023-34 (2024), Rev. Proc.
    2024-40 (2025, standard deduction as amended by the One Big Beautiful Bill
    Act), Rev. Proc. 2025-32 (2026).
  * Social Security wage base: SSA (2024 $168,600, 2025 $176,100, 2026 $184,500).
  * Illinois: flat 4.95% on base income minus the personal exemption
    ($2,775 / $2,850 / $2,925 per exemption for 2024 / 2025 / 2026).

Simplifications (stated in every result under "assumptions"):
  * Illinois base income is taken as federal AGI (no IL additions/subtractions).
  * QBI deduction is 20% of qualified business income, limited to 20% of taxable
    income before QBI; above the threshold where phase-ins start, a flag is set
    because wage/property limits may reduce it.
  * No credits, no other income, no AMT.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Optional, Tuple

D = Decimal
CENT = D("0.01")
ZERO = D("0")

SUPPORTED_STATUSES = ("single", "married_filing_jointly", "married_filing_separately")
RATES = (D("0.10"), D("0.12"), D("0.22"), D("0.24"), D("0.32"), D("0.35"), D("0.37"))

# Upper bounds of each bracket below the top one (single, married filing jointly).
# Married filing separately = half of joint in every year here.
_BRACKETS = {
    2024: {
        "single": (11600, 47150, 100525, 191950, 243725, 609350),
        "married_filing_jointly": (23200, 94300, 201050, 383900, 487450, 731200),
    },
    2025: {
        "single": (11925, 48475, 103350, 197300, 250525, 626350),
        "married_filing_jointly": (23850, 96950, 206700, 394600, 501050, 751600),
    },
    2026: {
        "single": (12400, 50400, 105700, 201775, 256225, 640600),
        "married_filing_jointly": (24800, 100800, 211400, 403550, 512450, 768700),
    },
}
_STANDARD_DEDUCTION = {
    2024: {"single": 14600, "married_filing_jointly": 29200},
    2025: {"single": 15750, "married_filing_jointly": 31500},
    2026: {"single": 16100, "married_filing_jointly": 32200},
}
_SS_WAGE_BASE = {2024: 168600, 2025: 176100, 2026: 184500}
# Taxable income above which QBI wage/property limits begin to phase in.
_QBI_THRESHOLD = {
    2024: {"single": 191950, "married_filing_jointly": 383900},
    2025: {"single": 197300, "married_filing_jointly": 394600},
    2026: {"single": 201750, "married_filing_jointly": 403500},
}
_IL_EXEMPTION = {2024: 2775, 2025: 2850, 2026: 2925}
IL_RATE = D("0.0495")
# Additional Medicare tax thresholds are fixed by statute (not indexed).
_ADDL_MEDICARE = {"single": 200000, "married_filing_jointly": 250000, "married_filing_separately": 125000}


def _q(x: Decimal) -> Decimal:
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


def _year(tax_year: int) -> int:
    """Uses the closest year we have tables for."""
    return min(max(tax_year, min(_BRACKETS)), max(_BRACKETS))


def _by_status(table: Dict[str, int], status: str) -> D:
    if status == "married_filing_separately":
        return D(table["married_filing_jointly"]) / 2
    return D(table[status])


@dataclass
class QuarterlyDeadline:
    quarter: int
    period_start: date
    period_end: date
    federal_due: date
    state_due: date


def _mlk_day(year: int) -> date:
    first = date(year, 1, 1)
    first_monday = first + timedelta(days=(7 - first.weekday()) % 7)
    return first_monday + timedelta(weeks=2)


def _emancipation_day_observed(year: int) -> date:
    d = date(year, 4, 16)
    if d.weekday() == 5:
        return d - timedelta(days=1)
    if d.weekday() == 6:
        return d + timedelta(days=1)
    return d


def next_business_day(d: date) -> date:
    """IRS rule: a due date on a weekend or legal holiday moves to the next business day."""
    holidays = {_mlk_day(d.year), _emancipation_day_observed(d.year)}
    while d.weekday() >= 5 or d in holidays:
        d += timedelta(days=1)
    return d


class TaxCalculator:
    def __init__(self, filing_status: str = "single", state: str = "IL", tax_year: Optional[int] = None):
        if filing_status not in SUPPORTED_STATUSES:
            raise ValueError(f"filing_status must be one of {SUPPORTED_STATUSES}")
        self.filing_status = filing_status
        self.state = (state or "IL").upper()
        self.tax_year = int(tax_year or date.today().year)
        self.table_year = _year(self.tax_year)

    # ------------------------------------------------------------ components
    def calculate_self_employment_tax(self, net_profit: Decimal) -> Dict[str, Decimal]:
        net_profit = D(net_profit)
        if net_profit <= 0:
            zero = D("0")
            return {"social_security_tax": zero, "medicare_tax": zero, "additional_medicare_tax": zero,
                    "total_se_tax": zero, "se_tax_deduction": zero}
        earnings = net_profit * D("0.9235")
        ss = min(earnings, D(_SS_WAGE_BASE[self.table_year])) * D("0.124")
        medicare = earnings * D("0.029")
        addl = max(earnings - D(_ADDL_MEDICARE[self.filing_status]), D("0")) * D("0.009")
        se = ss + medicare + addl
        return {
            "social_security_tax": _q(ss),
            "medicare_tax": _q(medicare),
            "additional_medicare_tax": _q(addl),
            "total_se_tax": _q(se),
            # Only the 15.3% part is deductible; the 0.9% additional Medicare tax is not.
            "se_tax_deduction": _q((ss + medicare) / 2),
        }

    def brackets(self) -> List[Tuple[Decimal, Optional[Decimal], Decimal]]:
        table = _BRACKETS[self.table_year]
        if self.filing_status == "single":
            bounds = [D(b) for b in table["single"]]
        else:
            divisor = 2 if self.filing_status == "married_filing_separately" else 1
            bounds = [D(b) / divisor for b in table["married_filing_jointly"]]
        lows = [D("0")] + bounds
        highs: List[Optional[Decimal]] = bounds + [None]
        return list(zip(lows, highs, RATES))

    def calculate_federal_tax(self, taxable_income: Decimal) -> Dict[str, Any]:
        taxable_income = D(taxable_income)
        if taxable_income <= 0:
            return {"federal_tax": D("0"), "bracket": "0%", "marginal_rate": D("0"), "effective_rate": D("0")}
        tax = D("0")
        marginal = RATES[0]
        for low, high, rate in self.brackets():
            if taxable_income <= low:
                break
            top = taxable_income if high is None else min(taxable_income, high)
            tax += (top - low) * rate
            marginal = rate
        return {
            "federal_tax": _q(tax),
            "bracket": f"{int(marginal * 100)}%",
            "marginal_rate": marginal,
            "effective_rate": (tax / taxable_income).quantize(D("0.0001")),
        }

    def standard_deduction(self) -> Decimal:
        table = _STANDARD_DEDUCTION[self.table_year]
        if self.filing_status == "married_filing_separately":
            return D(table["single"])
        return D(table[self.filing_status])

    def calculate_state_tax(self, agi: Decimal) -> Dict[str, Any]:
        if self.state != "IL":
            return {"state": self.state, "supported": False, "tax": None, "rate": None}
        exemptions = 2 if self.filing_status == "married_filing_jointly" else 1
        exemption = D(_IL_EXEMPTION[self.table_year]) * exemptions
        base = max(D(agi) - exemption, D("0"))
        return {"state": "IL", "supported": True, "tax": _q(base * IL_RATE), "rate": IL_RATE,
                "exemption": exemption}

    # ------------------------------------------------------------ full estimate
    def calculate_full_tax_liability(
        self,
        gross_income: Decimal,
        business_expenses: Decimal,
        other_deductions: Decimal = ZERO,
        use_itemized: bool = False,
        itemized_deductions: Decimal = ZERO,
    ) -> Dict[str, Any]:
        gross_income, business_expenses = D(gross_income), D(business_expenses)
        net_profit = max(gross_income - business_expenses, D("0"))
        se = self.calculate_self_employment_tax(net_profit)

        agi = max(net_profit - se["se_tax_deduction"] - D(other_deductions), D("0"))
        standard = self.standard_deduction()
        deduction = max(D(itemized_deductions), standard) if use_itemized else standard
        before_qbi = max(agi - deduction, D("0"))

        qbi_income = max(net_profit - se["se_tax_deduction"], D("0"))
        qbi = min(qbi_income, before_qbi) * D("0.20")
        threshold = _by_status(_QBI_THRESHOLD[self.table_year], self.filing_status)
        taxable = max(before_qbi - qbi, D("0"))

        federal = self.calculate_federal_tax(taxable)
        state = self.calculate_state_tax(agi)
        state_tax = state["tax"] or D("0")
        total = federal["federal_tax"] + state_tax + se["total_se_tax"]

        return {
            "tax_year": self.tax_year,
            "tables_year": self.table_year,
            "filing_status": self.filing_status,
            "summary": {
                "gross_income": float(gross_income),
                "business_expenses": float(business_expenses),
                "net_profit": float(net_profit),
                "agi": float(agi),
                "deduction": float(deduction),
                "deduction_type": "itemized" if use_itemized and D(itemized_deductions) > standard else "standard",
                "qbi_deduction": float(_q(qbi)),
                "taxable_income": float(_q(taxable)),
            },
            "federal": {
                "tax": float(federal["federal_tax"]),
                "bracket": federal["bracket"],
                "marginal_rate": float(federal["marginal_rate"]),
            },
            "state": {
                "state": state["state"],
                "supported": state["supported"],
                "tax": float(state["tax"]) if state["tax"] is not None else None,
                "rate": float(state["rate"]) if state["rate"] is not None else None,
            },
            "self_employment": {
                "tax": float(se["total_se_tax"]),
                "social_security": float(se["social_security_tax"]),
                "medicare": float(se["medicare_tax"] + se["additional_medicare_tax"]),
                "deduction": float(se["se_tax_deduction"]),
            },
            "total": {
                "tax_liability": float(_q(total)),
                "effective_rate": float((total / gross_income).quantize(D("0.0001"))) if gross_income > 0 else 0.0,
                "quarterly_payment": float(_q(total / 4)),
            },
            "flags": {
                "qbi_may_be_limited": bool(before_qbi > threshold),
                "tables_extrapolated": self.table_year != self.tax_year,
            },
            "assumptions": [
                "Self-employment income only; no credits, other income or AMT.",
                "Illinois base income taken as federal AGI." if self.state == "IL"
                else f"State tax for {self.state} is not calculated.",
            ],
        }

    def calculate_tax_reserve(self, income_amount: Decimal, ytd_income: Decimal = ZERO,
                              ytd_expenses: Decimal = ZERO) -> Dict[str, Any]:
        """How much of a new payment to set aside: the increase in annual tax it causes."""
        income_amount, ytd_income = D(income_amount), D(ytd_income)
        def total(income: Decimal) -> Decimal:
            return D(str(self.calculate_full_tax_liability(income, ytd_expenses)["total"]["tax_liability"]))

        before, after = total(ytd_income), total(ytd_income + income_amount)
        reserve = after - before
        return {
            "income_amount": float(income_amount),
            "total_reserve": float(_q(reserve)),
            "reserve_percentage": float(_q(reserve / income_amount * 100)) if income_amount > 0 else 0.0,
        }

    # ------------------------------------------------------------ deadlines
    def get_quarterly_deadlines(self, year: Optional[int] = None) -> List[QuarterlyDeadline]:
        y = year or self.tax_year
        periods = [
            (1, date(y, 1, 1), date(y, 3, 31), date(y, 4, 15)),
            (2, date(y, 4, 1), date(y, 5, 31), date(y, 6, 15)),
            (3, date(y, 6, 1), date(y, 8, 31), date(y, 9, 15)),
            (4, date(y, 9, 1), date(y, 12, 31), date(y + 1, 1, 15)),
        ]
        out = []
        for q, start, end, due in periods:
            due = next_business_day(due)
            out.append(QuarterlyDeadline(q, start, end, due, due))
        return out

    def next_deadline(self, today: Optional[date] = None) -> Optional[QuarterlyDeadline]:
        today = today or date.today()
        for y in (today.year - 1, today.year):
            for d in self.get_quarterly_deadlines(y):
                if d.federal_due >= today:
                    return d
        return None

    @staticmethod
    def get_current_quarter(today: Optional[date] = None) -> int:
        month = (today or date.today()).month
        if month <= 3:
            return 1
        if month <= 5:
            return 2
        if month <= 8:
            return 3
        return 4
