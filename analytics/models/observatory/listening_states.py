"""
Listening State Detection. PLACEHOLDER: documents the design, fits nothing.

OBJECTIVE
    Discover the recurring ways of listening in the archive, when each one was in
    force, and which tends to follow which. The states are learned: names such as
    "comfort listening" are written by hand afterwards, if they fit at all.

INPUT
    lib.attribution.load_archive() with lib.identity, grouped into sessions (a
    30-minute silence ends one) and weeks.

CANDIDATE FEATURES (per week)
    Volume: minutes, and days with listening.
    Diversity: entropy of artist shares, as in eras.py.
    Repetition: share of plays that repeat a song already played that week.
    Discovery: share of plays by artists never heard before.
    Album completion: share of plays in runs through one album in order.
    Sessions: typical length, and time of day.

CANDIDATE METHODS
    1. Gaussian mixture on standardised weeks: the baseline, blind to order.
    2. Hidden Markov model with the same features: adds how states follow each
       other. Keep it only if it beats the mixture on unseen weeks.
    3. Sticky HMM if states flicker from week to week.
    Two to five states, chosen by held-out likelihood and BIC, not by taste.

OUTPUT
    contracts.StatesResult. State IDs are matched to the previous run's, so a
    state keeps its ID, and any name given to it, when the model is refitted.

VALIDATION
    - Fit from many random starts; the same states must come back (ARI >= 0.7).
    - Held-out likelihood above a single average state.
    - Recover known states from simulated weeks.
    - No state that is only "a quiet week" or that lasts a single week.
    - Compare the changes with eras.py: related, but not the same thing. Eras are
      about who is played, states about how.

DATA MATURITY
    Minimums in readiness.json. One week is one observation, so a state seen twice
    has not been established: each should come back at least three times. Early
    weeks overstate discovery, since every artist is new to a new archive. The
    Spotify history import fixes this.

LIKELY NEW PACKAGES (free; not added yet): hmmlearn, scikit-learn.

Plan: docs/observatory-roadmap.md. Run from analytics/models:
    python -m observatory.listening_states
"""
from __future__ import annotations

from .contracts import StatesResult

FEATURE = "listening_states"


def build_features(listens: list[dict], credits: list[dict]):
    """One row per week, standardised against the archive's own average."""
    raise NotImplementedError


def fit(features, n_states: int):
    """States, the weekly sequence and the transition matrix."""
    raise NotImplementedError


def match_states(fitted, previous):
    """Carry state IDs, and the names given to them, over from the last run."""
    raise NotImplementedError


def validate(features) -> dict:
    """Stability and held-out checks, as contracts.Validation."""
    raise NotImplementedError


def run() -> StatesResult:
    raise NotImplementedError(f"{FEATURE} is not built yet: see docs/observatory-roadmap.md")


if __name__ == "__main__":
    run()
