"""Skips: the same cases as analytics/tests/listening-time.test.ts."""
import json
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import pytest

from lib.listening_time import estimate_ms, find_skips

FX = json.load(open(os.path.join(os.path.dirname(__file__), "fixtures", "skip-cases.json")))


def test_finds_the_plays_that_ran_under_30_seconds():
    assert sorted(find_skips(FX["listens"], FX["tracks"], FX["min_ms"])) == FX["skipped"]


def test_a_higher_minimum_skips_more():
    assert "g" in find_skips(FX["listens"], FX["tracks"], 90_000)


def test_order_of_rows_does_not_matter():
    assert sorted(find_skips(list(reversed(FX["listens"])), FX["tracks"], FX["min_ms"])) == FX["skipped"]


CASES = json.load(open(os.path.join(os.path.dirname(__file__), "fixtures", "connection-cases.json")))["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_time_by_connection(case):
    for rows in (case["listens"], case["listens"][::-1]):
        assert estimate_ms(rows, {}) == case["ms"]


PAUSED = json.load(open(os.path.join(os.path.dirname(__file__), "fixtures", "paused-cases.json")))


def test_a_song_paused_and_finished_later_counts_once():
    for case in PAUSED["cases"]:
        assert sorted(find_skips(case["listens"], {}, 30_000)) == case["skipped"], case["name"]
