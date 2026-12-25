"""Runs the cases shared with the TypeScript implementation (analytics/tests/attribution.test.ts)."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import pandas as pd
import pytest

from eras import compute_era_stats
from lib.attribution import DEFAULT_CONFIG, Catalogue, Evidence, attribute_listens, credit_weights, parse_config, resolve_roles

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "attribution-cases.json")
with open(FIXTURE, encoding="utf-8") as f:
    CASES = json.load(f)["cases"]


@pytest.mark.parametrize("c", CASES, ids=[c["name"] for c in CASES])
def test_shared_cases(c):
    roles = resolve_roles(Evidence(c["title"], c["artist"], None, [(None, n, j) for n, j in c["mb"]],
                                   [(None, n) for n in c["spotify"]] if c["spotify"] else None, c["release"]))
    w = credit_weights([r.role for r in roles], DEFAULT_CONFIG)
    assert [[r.name, r.role, pytest.approx(x)] for r, x in zip(roles, w)] == c["expect"]


def test_config_falls_back_field_by_field():
    assert parse_config(None) == DEFAULT_CONFIG
    assert parse_config({"scheme": "nope", "featuredShare": 4}) == DEFAULT_CONFIG
    assert parse_config({"featuredShare": 0.35})["featuredShare"] == 0.35


def test_era_stats_count_plays_once_and_weight_artists():
    listens = [{"id": str(i), "listened_at": "2027-01-05T00:00:00Z", "track_name": "X", "artist_name": "Lead feat. Guest",
                "artist_mbid": None, "recording_mbid": None} for i in range(10)]
    df = pd.DataFrame(attribute_listens(listens, Catalogue(listens, []), DEFAULT_CONFIG))
    df["date"] = pd.to_datetime(df["listened_at"], utc=True).dt.date
    df["weight"] = df["share"]
    stats = compute_era_stats(df, df["date"].min(), None, None)
    assert stats["total_listens"] == 10
    assert [(a["artist_name"], a["count"], a["listen_share"]) for a in stats["dominant_artists"]] == [("Lead", 10, 0.9), ("Guest", 10, 0.1)]
