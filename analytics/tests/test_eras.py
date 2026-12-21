"""Tests for era detection logic using synthetic listening distributions."""
import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np
import pandas as pd
import pytest

from eras import build_weekly_distributions, run_pelt


def make_synthetic_listens(weeks: int, artist_probs: list[dict]) -> pd.DataFrame:
    """
    Generate synthetic listen records with controllable artist distributions per phase.

    artist_probs: list of {artist: share} dicts, one per phase.
    Each phase covers an equal number of weeks.
    """
    rows = []
    base = pd.Timestamp("2026-12-14", tz="America/Los_Angeles").tz_convert("UTC")
    phase_weeks = weeks // len(artist_probs)

    for phase_idx, probs in enumerate(artist_probs):
        for week in range(phase_weeks):
            week_offset = (phase_idx * phase_weeks + week) * 7
            week_start = base + pd.Timedelta(days=week_offset)
            for artist, share in probs.items():
                listens_this_week = max(1, int(share * 50))  # ~50 listens/week total
                for j in range(listens_this_week):
                    rows.append({
                        "listened_at": (week_start + pd.Timedelta(hours=j)).isoformat(),
                        "artist_mbid": artist,
                        "artist_name": artist,
                    })

    df = pd.DataFrame(rows)
    df["listened_at"] = pd.to_datetime(df["listened_at"], utc=True)
    df["artist_key"] = df["artist_mbid"]
    return df


class TestWeeklyDistributions:
    def test_distributions_sum_to_one(self):
        df = make_synthetic_listens(8, [{"artist_a": 0.6, "artist_b": 0.4}])
        distributions, _ = build_weekly_distributions(df, top_n_artists=10)
        row_sums = distributions.sum(axis=1)
        assert all(abs(s - 1.0) < 1e-6 for s in row_sums), "Each week must sum to 1.0"

    def test_no_zero_probabilities(self):
        df = make_synthetic_listens(4, [{"artist_a": 1.0}])
        distributions, _ = build_weekly_distributions(df, top_n_artists=10)
        assert (distributions.values > 0).all(), "Laplace smoothing must eliminate zeros"


class TestWeeksInArchiveTimezone:
    def test_sunday_evening_pacific_stays_in_its_week(self):
        # 05:00 UTC on Monday 21 Dec is 21:00 on Sunday 20 Dec in Los Angeles.
        df = pd.DataFrame({"listened_at": pd.to_datetime(["2026-12-15T20:00:00Z", "2026-12-21T05:00:00Z"], utc=True),
                           "artist_key": ["a", "a"]})
        distributions, _ = build_weekly_distributions(df, top_n_artists=5)
        assert [str(d) for d in distributions.index] == ["2026-12-14"]
        distributions, _ = build_weekly_distributions(df, top_n_artists=5, timezone="UTC")
        assert [str(d) for d in distributions.index] == ["2026-12-14", "2026-12-21"]


class TestPeltDetection:
    def test_detects_clear_changepoint(self):
        """With a dramatic shift in artist mix, PELT should find at least one boundary."""
        phase1 = {"artist_a": 0.8, "artist_b": 0.2}
        phase2 = {"artist_c": 0.9, "artist_d": 0.1}
        df = make_synthetic_listens(20, [phase1, phase2])
        distributions, _ = build_weekly_distributions(df, top_n_artists=10)

        breakpoints = run_pelt(distributions, penalty=0.5, min_segment=2)
        assert len(breakpoints) >= 1, "Should detect at least one changepoint in clearly different phases"

    def test_no_changepoint_on_stable_listening(self):
        """With consistent artist mix throughout, PELT should find no boundaries."""
        phase = {"artist_a": 0.5, "artist_b": 0.3, "artist_c": 0.2}
        df = make_synthetic_listens(16, [phase, phase])
        distributions, _ = build_weekly_distributions(df, top_n_artists=10)

        breakpoints = run_pelt(distributions, penalty=5.0, min_segment=2)
        assert len(breakpoints) == 0, "Stable listening should produce no changepoints"

    def test_min_segment_respected(self):
        """Each detected era must span at least min_segment weeks."""
        phase1 = {"artist_a": 0.9}
        phase2 = {"artist_b": 0.9}
        df = make_synthetic_listens(20, [phase1, phase2])
        distributions, _ = build_weekly_distributions(df, top_n_artists=10)

        min_seg = 3
        breakpoints = run_pelt(distributions, penalty=0.1, min_segment=min_seg)

        # Verify segments
        all_boundaries = [0] + breakpoints + [len(distributions)]
        for i in range(len(all_boundaries) - 1):
            seg_len = all_boundaries[i + 1] - all_boundaries[i]
            assert seg_len >= min_seg, f"Segment of length {seg_len} violates min_segment={min_seg}"

    def test_empty_distributions_raises(self):
        with pytest.raises(Exception):
            run_pelt(pd.DataFrame(), penalty=0.1, min_segment=2)
