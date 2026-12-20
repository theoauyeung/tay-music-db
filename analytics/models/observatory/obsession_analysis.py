"""
Anatomy of an Obsession. PLACEHOLDER: documents the design, fits nothing.

OBJECTIVE
    Find the stretches when a song or artist took over, and describe each one:
    discovery, peak, decline, any return, and how fast it faded (its half-life).

INPUT
    lib.attribution.load_archive() and rotation.plays_by_type(): the plays of every
    song and artist, with role-weighted artist credits. A guest spot is not a play
    of the artist's own music.

CANDIDATE FEATURES
    Weekly plays per song and artist, and their share of all plays that week; days
    since the first play; gaps between plays; plays per session; number of days
    played. Shares matter: a busy week lifts everything and is not an obsession.

CANDIDATE METHODS
    1. Burst detection: Kleinberg's two-state automaton on daily plays against the
       archive's own daily volume. Baseline to beat: a rolling z-score.
    2. Decay: negative binomial regression with exponential decay from the peak.
       Compare with a power law, which often fits cultural attention better.
       Half-life = ln 2 / decay rate, reported with an interval.
    3. Survival analysis (Kaplan-Meier, then Cox) for how long obsessions last.
       Ongoing ones are censored, not dropped, or durations come out too short.
    4. Recurrence: time from the end of one episode to the next; a Hawkes process
       if there are enough returns.

OUTPUT
    contracts.ObsessionResult. `plays` stays the observed count and `fitted` the
    model's curve. half_life_days is null when the decline is too short to fit.

VALIDATION
    - Hide the last weeks of finished episodes; predict them; compare with a flat
      average and with "same as last week".
    - Recover known half-lives from simulated plays.
    - Intervals must contain the truth about as often as they claim.
    - Episodes should survive small changes to the burst threshold.
    - Read the ten largest episodes against memory.

DATA MATURITY
    Minimums in readiness.json. Also needed, and only countable once episodes are
    found: about 15 finished ones before any claim about a typical obsession.
    The plays before tracking began are unseen, so a favourite from earlier years
    looks like a discovery. The Spotify history import fixes this.

Plan: docs/observatory-roadmap.md. Run from analytics/models:
    python -m observatory.obsession_analysis
"""
from __future__ import annotations

from .contracts import ObsessionResult

FEATURE = "obsession_analysis"


def build_features(listens: list[dict], credits: list[dict]):
    """Weekly plays and share of listening, per song and per artist."""
    raise NotImplementedError


def detect_episodes(features):
    """Start, peak and end of each burst."""
    raise NotImplementedError


def fit_decay(episodes):
    """Half-life with an interval, and the fitted weekly curve, for each episode."""
    raise NotImplementedError


def validate(features) -> dict:
    """Held-out checks, as contracts.Validation."""
    raise NotImplementedError


def run() -> ObsessionResult:
    raise NotImplementedError(f"{FEATURE} is not built yet: see docs/observatory-roadmap.md")


if __name__ == "__main__":
    run()
