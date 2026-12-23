"""The figures behind the methodology page, on invented listening."""
import datetime
import json
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np
import pytest

import evaluate as e


def test_divergence_runs_from_same_to_nothing_in_common():
    assert e.divergence(np.array([1.0, 3.0]), np.array([2.0, 6.0])) == pytest.approx(0)
    assert e.divergence(np.array([1.0, 0.0]), np.array([0.0, 5.0])) == pytest.approx(1)


def test_month_starts_stay_inside():
    d = datetime.date
    assert e.month_starts(d(2030, 11, 2), d(2031, 1, 1)) == [d(2030, 12, 1), d(2031, 1, 1)]


def test_the_map_puts_alike_quarters_together():
    def quarter(year, n, **share):
        return {"id": f"{year}-q{n}", "year": year, "ms": 1e9, "genres": [{"id": k, "share": v} for k, v in {"unclassified": 0.1, **share}.items()]}

    folk = [quarter(2030, n, folk=0.6 + n / 100, rock=0.3 - n / 100, jazz=0) for n in (1, 2, 3, 4)]
    soul = [quarter(2031, n, soul=0.7 - n / 100, rock=0.2 + n / 100, jazz=0) for n in (1, 2, 3, 4)]
    too_quiet = {**quarter(2032, 1, jazz=0.9), "ms": 1000}
    j = e.evaluate_journey([*folk, *soul, too_quiet])
    x = [q["x"] for q in j["quarters"]]
    assert len(x) == 8 and max(x[:4]) < 0 < min(x[4:])  # time runs to the right
    assert [(y["year"], y["genre"]) for y in j["years"]] == [(2030, "folk"), (2031, "soul")]
    assert (j["axes"][0]["low"], j["axes"][0]["high"]) == ("folk", "soul") and j["axes"][0]["explained"] > 0.9
    assert e.evaluate_journey(folk) is None  # too few to map


@pytest.fixture(scope="module")
def result():
    """Three years: artist "early" gives way to "late" halfway, and a new song takes over every six weeks."""
    listens, credits = [], []
    rng = np.random.default_rng(0)
    first = datetime.datetime(2023, 12, 1, 20, tzinfo=datetime.timezone.utc)
    for day in range(1100):
        song, age = divmod(day, 42)
        plays = [("early" if day < 550 else "late", "steady song")] * int(rng.integers(3, 8))
        plays += [(f"new {song}", f"hit {song}")] * int(rng.poisson(4 / (1 + age // 7)))
        for n, (artist, title) in enumerate(plays):
            i = f"{day}-{n}"
            at = (first + datetime.timedelta(days=day, minutes=4 * n)).isoformat()
            listens.append({"id": i, "listened_at": at, "ms": 200_000, "track_name": title, "artist_name": artist, "album_name": None, "recording_mbid": None, "source": "x"})
            credits.append({"listen_id": i, "listened_at": at, "artist_key": artist, "artist_mbid": None, "artist_name": artist, "role": "primary", "credit": 1.0, "share": 1.0})
    return e.evaluate(listens, credits, [], "UTC", first + datetime.timedelta(days=1100))


def test_the_shift_is_found_by_every_window(result):
    middle = datetime.date(2023, 12, 1) + datetime.timedelta(days=550)
    for w in e.WINDOWS:
        peak = max(result["eras"]["points"], key=lambda p: p[f"d{w}"])
        assert abs((datetime.date.fromisoformat(peak["date"]) - middle).days) <= 31


def test_the_held_out_weeks_are_scored(result):
    o = result["obsession"]
    assert o["tested"] >= 15 and len(o["weeks"]) == 7
    assert [w["low"] is None for w in o["weeks"]] == [True] * 3 + [False] * 4
    assert o["errors"]["model"] < o["errors"]["average"]


def test_the_forecast_is_replayed_and_names_nobody(result):
    f = result["forecast"]
    assert f["years"] == [2025, 2026] and f["tested"] >= 20
    assert all(0 <= m[k] < 1 for m in f["months"] for k in ("model", "daily_average", "seasonal", "last_8_weeks"))
    assert "hit" not in json.dumps(result) and "steady" not in json.dumps(result)
