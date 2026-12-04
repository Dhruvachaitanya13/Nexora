import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api.deps import FEATURE_MIN_TIER, TIER_ORDER, check_feature_access
from app.models.user import SubscriptionTier


def _run(feature, tier):
    user = SimpleNamespace(subscription_tier=SubscriptionTier(tier))
    return asyncio.run(check_feature_access(feature)(current_user=user))


def test_tier_order_matches_model_enum():
    assert TIER_ORDER == [t.value for t in SubscriptionTier]
    assert set(FEATURE_MIN_TIER.values()) <= set(TIER_ORDER)


@pytest.mark.parametrize("tier", ["professional", "business", "enterprise"])
def test_paid_tiers_can_forecast(tier):
    assert _run("forecasting", tier)


@pytest.mark.parametrize("tier", ["free", "starter"])
def test_lower_tiers_cannot_forecast(tier):
    with pytest.raises(HTTPException) as e:
        _run("forecasting", tier)
    assert e.value.status_code == 403


def test_unlisted_feature_open_to_all():
    assert _run("something_new", "starter")
