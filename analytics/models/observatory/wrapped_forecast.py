"""
Wrapped Forecast. PLACEHOLDER: documents the design, fits nothing.

OBJECTIVE
    Say where the year will end: total minutes, the artist, song and album
    rankings, and the chance of each artist finishing first. Always with ranges.

INPUT
    lib.attribution.load_archive(), and minutes per play estimated as in
    analytics/site/listening-time.ts (to be mirrored here: the forecast must start
    from the same total the site shows).

CANDIDATE FEATURES
    Daily minutes; weekday, month and holidays; recent level and trend; each
    artist's recent share against their share of the year; days since last played;
    how many unheard artists join each week.

CANDIDATE METHODS
    1. Baselines: the year's daily average carried forward, and last year's shape.
       If these are not beaten, they are the forecast.
    2. Total: Bayesian structural time series on daily minutes (level, weekday,
       season), with many zero days handled explicitly.
    3. Shares: a Dirichlet model drifting week by week, with room for artists who
       have not been heard yet.
    4. Monte Carlo: simulate the rest of the year thousands of times and rank each
       one. Every interval and probability is a count over those simulations, so
       the total and the rankings always agree.

OUTPUT
    contracts.ForecastResult. Each day is observed or projected, never both. One
    snapshot is kept per month and never rewritten afterwards, or the record of
    past predictions would be worthless.

VALIDATION
    - Replay: forecast from each past month with only what was known then.
    - 80% ranges should hold the truth about 80% of the time.
    - Totals scored with CRPS, number-one probabilities with the Brier score, both
      against the baselines.

DATA MATURITY
    Minimums in readiness.json. One year shows a season once and cannot separate it
    from chance; two or three are better. The Spotify history import may supply
    them. Spotify's Wrapped stops counting before the year ends and uses its own
    artist weights, so this forecasts this archive's year, not Wrapped itself.

LIKELY NEW PACKAGES (free; not added yet): numpyro or pymc.

Plan: docs/observatory-roadmap.md. Run from analytics/models:
    python -m observatory.wrapped_forecast
"""
from __future__ import annotations

import datetime

from .contracts import ForecastResult

FEATURE = "wrapped_forecast"


def build_features(listens: list[dict], credits: list[dict], as_of: datetime.date):
    """Daily minutes and weekly shares, using nothing later than `as_of`."""
    raise NotImplementedError


def fit(features):
    """Posterior for the daily total and for the drifting shares."""
    raise NotImplementedError


def simulate_year(posterior, draws: int):
    """Simulated remainders of the year, from which every figure is counted."""
    raise NotImplementedError


def validate(features) -> dict:
    """Replay past months against the baselines, as contracts.Validation."""
    raise NotImplementedError


def run() -> ForecastResult:
    raise NotImplementedError(f"{FEATURE} is not built yet: see docs/observatory-roadmap.md")


if __name__ == "__main__":
    run()
