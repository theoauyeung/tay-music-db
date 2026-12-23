"""Tests for era detection logic on invented weeks."""
import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np
import pandas as pd

from eras import MIN_WEEKS, find_boundaries, weekly_counts


def noisy(weeks: list[dict], plays: int = 100, seed: int = 0) -> pd.DataFrame:
    """Weekly counts drawn from each week's artist mix."""
    rng = np.random.default_rng(seed)
    names = sorted({a for w in weeks for a in w})
    return pd.DataFrame([rng.multinomial(plays, [w.get(a, 0) for a in names]) for w in weeks], columns=names).astype(float)


class TestWeeksInArchiveTimezone:
    def test_sunday_evening_pacific_stays_in_its_week(self):
        # 05:00 UTC on Monday 21 Dec is 21:00 on Sunday 20 Dec in Los Angeles.
        df = pd.DataFrame({"listened_at": pd.to_datetime(["2026-12-15T20:00:00Z", "2026-12-21T05:00:00Z"], utc=True),
                           "artist_key": ["a", "a"], "weight": [1.0, 1.0]})
        counts = weekly_counts(df)
        assert [str(d) for d in counts.index] == ["2026-12-14"]
        counts = weekly_counts(df, "UTC")
        assert [str(d) for d in counts.index] == ["2026-12-14", "2026-12-21"]


class TestBoundaries:
    A, B = {"a": 0.6, "b": 0.3, "c": 0.1}, {"d": 0.7, "e": 0.2, "a": 0.1}

    def test_finds_a_clear_change_in_the_right_week(self):
        assert find_boundaries(noisy([self.A] * 12 + [self.B] * 12)) == [12]

    def test_steady_listening_is_one_era(self):
        assert find_boundaries(noisy([self.A] * 40)) == []

    def test_one_odd_week_is_not_an_era(self):
        assert find_boundaries(noisy([self.A] * 15 + [self.B] + [self.A] * 15)) == []

    def test_no_era_is_shorter_than_the_minimum(self):
        found = find_boundaries(noisy([self.A] * 10 + [self.B] * 6 + [self.A] * 10))
        edges = [0, *found, 26]
        assert found and all(b - a >= MIN_WEEKS for a, b in zip(edges, edges[1:]))

    def test_the_same_weeks_give_the_same_eras(self):
        counts = noisy([self.A] * 12 + [self.B] * 12, seed=3)
        assert find_boundaries(counts) == find_boundaries(counts)

    def test_too_little_history(self):
        assert find_boundaries(noisy([self.A] * 4 + [self.B] * 3)) == []


class TestStart:
    def test_a_stray_play_years_earlier_starts_no_era(self):
        days = ["2020-04-15"] + [f"2026-12-{d:02d}" for d in (1, 8, 15, 22)]
        df = pd.DataFrame({"listened_at": pd.to_datetime([f"{d}T20:00:00Z" for d in days], utc=True), "artist_key": "a", "weight": 1.0})
        assert str(weekly_counts(df).index[0]) == "2026-11-30"
