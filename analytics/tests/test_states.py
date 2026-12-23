"""Listening States on invented weeks, whose true states are known."""
import datetime
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np
import pytest

from observatory import listening_states as h
from observatory.contracts import StatesResult, problems

MONDAY = datetime.date(2030, 1, 7)
WEEK = datetime.timedelta(weeks=1)


def play(i, at, artist="a", song="s", album="r", ms=600_000):
    return ({"id": str(i), "listened_at": at.isoformat(), "ms": ms, "track_name": song, "artist_name": artist, "album_name": album, "song_key": f"{artist}|{song}", "album_key": f"{artist}|{album}" if album else None},
            {"listen_id": str(i), "listened_at": at.isoformat(), "artist_key": artist, "artist_name": artist, "role": "primary", "share": 1.0})


def archive(weeks=78):
    """Two ways of listening, in turns of six weeks: one song at night, or whole albums in the morning by many artists."""
    rng, rows, truth = np.random.default_rng(0), [], []
    for w in range(weeks):
        night = w // 6 % 2 == 0
        truth.append(night)
        for day in range(7):
            at = datetime.datetime.combine(MONDAY + w * WEEK + datetime.timedelta(days=day), datetime.time(22 if night else 8), datetime.timezone.utc)
            for n in range(int(rng.integers(5, 9))):
                rows.append((at + datetime.timedelta(minutes=11 * n), "one", "again" if rng.random() < 0.7 else f"b{n}", None) if night
                            else (at + datetime.timedelta(minutes=11 * n), f"artist {day}", f"track {n}", "album"))
    listens, credits = zip(*[play(i, *r) for i, r in enumerate(rows)])
    return list(listens), list(credits), np.array(truth)


def test_a_week_is_described_by_its_habits():
    start = datetime.datetime(2030, 1, 7, 8, tzinfo=datetime.timezone.utc)
    rows = []
    for w in range(1 + h.WARMUP):
        rows.append(play(f"early{w}", start + w * WEEK, ms=3_600_000))
    monday = start + (1 + h.WARMUP) * WEEK
    minute = lambda m: monday + datetime.timedelta(minutes=m)
    rows += [play("1", minute(0), song="x"), play("2", minute(10), song="y"), play("3", minute(20), song="y"),
             play("4", minute(15 * 60), artist="new", ms=1_800_000)]
    listens, credits = map(list, zip(*rows))
    weeks, x = h.week_table(listens, credits, "UTC", monday.date() + WEEK)
    assert weeks == [monday.date()]
    f = dict(zip(h.FEATURES, x[0]))
    assert np.exp(f["Listening time"]) == pytest.approx(60)
    assert f["Variety of artists"] == pytest.approx(np.log(2))
    assert f["Repeated songs"] == pytest.approx(1 / 4)
    assert f["New artists"] ** 2 == pytest.approx(1 / 4)
    assert f["Albums in order"] ** 2 == pytest.approx(1 / 4)  # y after x; not y after itself
    assert np.exp(f["Length of sittings"]) == pytest.approx(30)
    assert (f["Late nights"], f["Mornings"]) == (pytest.approx(1 / 4), pytest.approx(3 / 4))


def test_the_week_that_is_not_over_is_left_out():
    listens, credits, _ = archive(12)
    stray = play("stray", datetime.datetime(2026, 1, 7, tzinfo=datetime.timezone.utc))  # years before: does not use up the warm-up
    listens, credits = [stray[0], *listens], [stray[1], *credits]
    weeks, _ = h.week_table(listens, credits, "UTC", MONDAY + 11 * WEEK + datetime.timedelta(days=3))
    assert weeks[0] == MONDAY + 5 * WEEK and weeks[-1] == MONDAY + 10 * WEEK


def test_the_likelihood_adds_up_over_every_path():
    rng = np.random.default_rng(1)
    z, m = rng.normal(size=(4, 2)), {"mean": rng.normal(size=(2, 2)), "var": np.ones((2, 2)), "start": np.array([0.3, 0.7]), "move": np.array([[0.9, 0.1], [0.4, 0.6]])}
    d = np.exp(h.log_density(z, m["mean"][None], m["var"][None])[0])
    total = 0
    for path in np.ndindex(2, 2, 2, 2):
        p = m["start"][path[0]] * d[0, path[0]]
        for t in range(1, 4):
            p *= m["move"][path[t - 1], path[t]] * d[t, path[t]]
        total += p
    chance, fits = h.read(z, m)
    assert fits == pytest.approx(np.log(total)) and np.allclose(chance.sum(axis=1), 1)


def test_known_states_are_found_again():
    m = {"mean": np.array([[2.0, 0], [-2, 0], [0, 3]]), "var": np.full((3, 2), 0.5), "start": np.ones(3) / 3, "move": np.full((3, 3), 0.1) + 0.7 * np.eye(3)}
    z, truth = h.simulate(m, 200, np.random.default_rng(3))
    found = h.read(z, h.fit(z, 3, np.random.default_rng(4)))[0].argmax(axis=1)
    assert h.agreement(truth, found) > 0.9
    assert abs(h.agreement(truth, np.random.default_rng(5).permutation(truth))) < 0.1


def test_the_number_of_states_does_not_flicker():
    study = lambda k, scores, returns=5: {"k": k, "scores": np.array(scores, dtype=float), "restarts": 1, "without": 1, "returns": returns}
    close, far = study(3, [1, 5, 1, 5.4]), study(4, [9, 9, 9, 9])
    first = study(2, [3, 3, 3, 3])
    assert h.choose([first, close], 2) is first      # a little better is not enough
    assert h.choose([first, close], None) is close
    assert h.choose([first, far], 2) is far
    assert h.choose([first, {**far, "returns": 1}], None) is first  # seen once: not a state


def test_states_keep_their_ids():
    weeks = [f"2030-01-{d:02}" for d in range(1, 7)]
    old = {"states": [{"state_id": "s1"}, {"state_id": "s4"}], "timeline": [{"week": w, "state_id": i} for w, i in zip(weeks, ["s1", "s1", "s1", "s4", "s4"])]}
    assert h.match_states(weeks, np.array([1, 1, 1, 0, 0, 0]), 2, old) == ["s4", "s1"]
    assert h.match_states(weeks, np.array([1, 1, 1, 0, 0, 2]), 3, old) == ["s4", "s1", "s5"]
    assert h.match_states(weeks, np.array([1, 1, 1, 0, 0, 0]), 2, None) == ["s2", "s1"]


def test_the_whole_model_finds_two_habits(monkeypatch):
    monkeypatch.setattr(h, "COUNTS", (2, 3))
    listens, credits, truth = archive()
    result, validation = h.build(listens, credits, "UTC", MONDAY + 78 * WEEK)
    assert problems(result, StatesResult) == []
    assert len(result["states"]) == 2 and validation["passed"], validation
    labels = np.array([t["state_id"] == result["timeline"][1]["state_id"] for t in result["timeline"]])
    assert abs(h.agreement(labels.astype(int), truth[5:].astype(int))) > 0.9
    assert {a["name"] for s in result["states"] for a in s["artists"]} >= {"one"}
    for row in result["transitions"]:
        assert sum(row) == pytest.approx(1, abs=0.01)
    again, _ = h.build(listens, credits, "UTC", MONDAY + 78 * WEEK, result)
    assert again["timeline"] == result["timeline"]
