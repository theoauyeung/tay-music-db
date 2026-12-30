import base64
import datetime
import os
import sys
sys.path[:0] = [os.path.join(os.path.dirname(__file__), "..", "models"), os.path.dirname(__file__)]

import numpy as np
import pytest

from observatory.forecast import forecast_archive as a
from observatory.forecast import wrapped_forecast as w
from test_forecast import year_of_listening

LAST = datetime.date(2025, 11, 30)


@pytest.fixture(scope="module")
def listening():
    days = year_of_listening(LAST)
    return days, w.score_options(days)


@pytest.fixture(scope="module")
def simulated(listening):
    return w.simulate(*listening, datetime.date(2025, 9, 30), 2025, keep=True)


def unpacked(text, kind):
    return np.frombuffer(base64.b64decode(text), dtype=kind)


def test_chances_are_counted_future_by_future():
    final = np.array([[3, 2, 1], [3, 1, 2], [1, 3, 2], [3, 2, 1]])
    chances = a.rank_chances(final)
    assert chances[:, 0].tolist() == [0.75, 0.25, 0]
    assert chances.sum(axis=0)[:3].tolist() == [1, 1, 1] and chances.sum(axis=1).tolist() == [1, 1, 1]


def test_keeping_the_paths_does_not_change_the_futures(listening, simulated):
    plain = w.simulate(*listening, datetime.date(2025, 9, 30), 2025, keep=False)
    for kind in a.KINDS:
        assert np.array_equal(plain["finals"][kind][1], simulated["finals"][kind][1])


def test_a_past_forecast_cannot_see_what_came_later(listening):
    days, scores = listening
    as_of = datetime.date(2025, 6, 30)
    before = a.past_forecast(days, w.simulate(days, scores, as_of, 2025, keep=False), "replayed", LAST)
    now = w.position(as_of) + 1
    changed = {**days, "total": days["total"].copy(), "plays": days["plays"].copy(), **{k: {**days[k], "amount": days[k]["amount"].copy()} for k in a.KINDS}}
    changed["total"][now:] *= 5
    changed["plays"][now:] *= 5
    for kind in a.KINDS:
        changed[kind]["amount"][now:] = changed[kind]["amount"][now:, ::-1] * 5
    after = a.past_forecast(changed, w.simulate(changed, w.score_options(changed), as_of, 2025, keep=False), "replayed", LAST)
    assert before == after


def test_the_kept_years_say_the_same_as_the_forecast(listening, simulated):
    days, _ = listening
    past, kept = a.past_forecast(days, simulated, "replayed", LAST), a.futures(days, simulated)
    total = unpacked(kept["total"], "<u4").reshape(kept["draws"], -1)
    assert abs(np.median(total[:, -1]) - past["total"]["estimate"]) <= 1
    assert (np.diff(total.astype(int), axis=1) >= 0).all()
    top = unpacked(kept["top"], "<u2").reshape(kept["draws"], -1)
    leader = past["artists"][0]
    won = (top[:, 0] == kept["ids"].index(leader["id"])).mean()
    assert abs(won - leader["first"]) < 1e-3
    assert kept["dates"][-1] == "2025-12-31"


def test_the_years_by_artist_add_up(listening, simulated):
    days, _ = listening
    s = a.scenario(days, simulated)
    future = unpacked(s["future"], "<u2").reshape(s["draws"], len(s["ids"]) + s["others"], len(s["days"])) / s["scale"]
    columns, final = simulated["finals"]["artists"]
    names = [days["artists"]["names"][c]["key"] for c in columns]
    j = names.index(s["ids"][0])
    assert np.abs(s["so_far"][0] + future[:, 0, -1] - final[:, j]).max() < 0.5
    assert s["days"][-1] == 92


def test_nothing_is_left_to_simulate_on_the_last_day():
    assert a.checkpoints(0) == [] and a.spans(0) == []
    assert a.checkpoints(2) == [1, 2] and a.checkpoints(52)[-1] == 52 and len(a.checkpoints(52)) == a.POINTS
    assert a.spans(10) == [4, 10] and a.spans(4) == [4]


def test_what_happened(listening):
    days, _ = listening
    o = a.outcomes(days, 2025, LAST)
    first, end = w.position(datetime.date(2025, 1, 1)), w.position(LAST) + 1
    assert o["total"] == round(days["total"][first:end].sum()) and not o["complete"]
    assert o["running"][-1] == [LAST.isoformat(), o["total"]]
    ranks = sorted(o["artists"].values())
    assert [r for r, _ in ranks] == list(range(1, len(ranks) + 1))
    assert [m for _, m in ranks] == sorted((m for _, m in ranks), reverse=True)


def test_dates_to_replay():
    dates = a.replay_dates(2026, datetime.date(2026, 2, 10), True, datetime.date(2025, 12, 31))
    assert dates[0] == datetime.date(2025, 12, 31) and datetime.date(2026, 1, 31) in dates
    assert all(a.month_end(d) or d.weekday() == 0 for d in dates) and max(dates) < datetime.date(2026, 2, 10)
    assert len(a.replay_dates(2025, datetime.date(2026, 2, 10), False, datetime.date(2024, 12, 31))) == 12
