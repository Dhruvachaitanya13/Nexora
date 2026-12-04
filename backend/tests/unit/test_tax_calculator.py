"""Tax calculator checked against hand-computed values from the published tables."""
from datetime import date
from decimal import Decimal as D

import pytest

from app.services.tax.calculator import TaxCalculator, next_business_day


def test_2026_single_brackets_match_rev_proc_2025_32():
    calc = TaxCalculator("single", tax_year=2026)
    # 12,400 * 10% + (50,400 - 12,400) * 12% + (60,000 - 50,400) * 22%
    expected = D("1240") + D("4560") + D("2112")
    assert calc.calculate_federal_tax(D("60000"))["federal_tax"] == expected
    assert calc.calculate_federal_tax(D("60000"))["bracket"] == "22%"


def test_married_filing_separately_is_half_of_joint():
    mfs = TaxCalculator("married_filing_separately", tax_year=2026)
    assert [b[1] for b in mfs.brackets()][:6] == [D("12400"), D("50400"), D("105700"),
                                                  D("201775"), D("256225"), D("384350")]


def test_standard_deduction_by_year():
    assert TaxCalculator("single", tax_year=2024).standard_deduction() == D("14600")
    assert TaxCalculator("single", tax_year=2025).standard_deduction() == D("15750")  # OBBBA
    assert TaxCalculator("married_filing_jointly", tax_year=2026).standard_deduction() == D("32200")


def test_self_employment_tax_caps_social_security_at_wage_base():
    calc = TaxCalculator("single", tax_year=2026)
    se = calc.calculate_self_employment_tax(D("300000"))
    assert se["social_security_tax"] == D("22878.00")  # 184,500 * 12.4%
    earnings = D("300000") * D("0.9235")
    assert se["medicare_tax"] == (earnings * D("0.029")).quantize(D("0.01"))
    assert se["additional_medicare_tax"] == ((earnings - 200000) * D("0.009")).quantize(D("0.01"))
    # Additional Medicare tax is not part of the deductible half.
    half = (se["social_security_tax"] + se["medicare_tax"]) / 2
    assert abs(se["se_tax_deduction"] - half) <= D("0.01")


def test_full_liability_worked_example_2026():
    r = TaxCalculator("single", tax_year=2026).calculate_full_tax_liability(D("100000"), D("20000"))
    s = r["summary"]
    # Net profit 80,000; SE earnings 73,880; SE tax 11,303.64; half 5,651.82
    assert r["self_employment"]["tax"] == pytest.approx(11303.64)
    assert s["agi"] == pytest.approx(74348.18)
    # Taxable before QBI = 74,348.18 - 16,100; QBI = 20% of that (it is below QBI income)
    before_qbi = 74348.18 - 16100
    assert s["qbi_deduction"] == pytest.approx(before_qbi * 0.2, abs=0.01)
    assert s["taxable_income"] == pytest.approx(before_qbi * 0.8, abs=0.01)
    # Illinois: (AGI - 2,925) * 4.95%
    assert r["state"]["tax"] == pytest.approx((74348.18 - 2925) * 0.0495, abs=0.01)
    assert r["flags"]["qbi_may_be_limited"] is False


def test_illinois_tax_never_negative_and_other_states_not_guessed():
    calc = TaxCalculator("single", tax_year=2026)
    assert calc.calculate_full_tax_liability(D("2000"), D("0"))["state"]["tax"] == 0
    ca = TaxCalculator("single", state="CA", tax_year=2026).calculate_full_tax_liability(D("90000"), D("0"))
    assert ca["state"] == {"state": "CA", "supported": False, "tax": None, "rate": None}


def test_high_income_flags_qbi_limits():
    r = TaxCalculator("single", tax_year=2026).calculate_full_tax_liability(D("400000"), D("0"))
    assert r["flags"]["qbi_may_be_limited"] is True


def test_unsupported_filing_status_rejected():
    with pytest.raises(ValueError):
        TaxCalculator("head_of_household")


def test_years_outside_tables_use_nearest_and_say_so():
    r = TaxCalculator("single", tax_year=2030).calculate_full_tax_liability(D("50000"), D("0"))
    assert r["tables_year"] == 2026 and r["flags"]["tables_extrapolated"] is True


@pytest.mark.parametrize("year,expected", [
    (2024, [date(2024, 4, 15), date(2024, 6, 17), date(2024, 9, 16), date(2025, 1, 15)]),
    (2026, [date(2026, 4, 15), date(2026, 6, 15), date(2026, 9, 15), date(2027, 1, 15)]),
    (2022, [date(2022, 4, 18), date(2022, 6, 15), date(2022, 9, 15), date(2023, 1, 17)]),
])
def test_quarterly_due_dates_roll_past_weekends_and_holidays(year, expected):
    assert [d.federal_due for d in TaxCalculator(tax_year=year).get_quarterly_deadlines()] == expected


def test_mlk_day_moves_january_deadline():
    # Jan 15, 2029 is a Monday and Martin Luther King Jr. Day.
    assert next_business_day(date(2029, 1, 15)) == date(2029, 1, 16)


def test_reserve_is_marginal_tax_on_new_income():
    calc = TaxCalculator("single", tax_year=2026)
    r = calc.calculate_tax_reserve(D("10000"), ytd_income=D("60000"))
    assert 20 < r["reserve_percentage"] < 40
