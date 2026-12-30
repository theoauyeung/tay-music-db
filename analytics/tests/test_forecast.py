import datetime
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np

from observatory.forecast import wrapped_forecast as w
from observatory.contracts import ForecastResult, problems

DAY = datetime.timedelta(days=1)


def play(i, at, ms):
    return {"id": i, "listened_at": at, "ms": ms, "track_name": "Song", "artist_name": "A", "song_key": "s", "album_name": None, "album_key": None}


def test_minutes_per_day_and_artist():
    plays = [
        play("1", "2023-12-02T07:59:00Z", 120_000),  # still 1 December in California
        play("2", "2023-12-02T20:00:00Z", 60_000),
        play("3", "2023-12-09T20:00:00Z", 60_000),   # after the last day: left out
    ]
    credits = [{"listen_id": "1", "artist_key": "a", "artist_name": "A", "credit": 0.75},
               {"listen_id": "1", "artist_key": "b", "artist_name": "B", "credit": 0.25}]
    days = w.daily_minutes(plays, credits, "America/Los_Angeles", datetime.date(2023, 12, 3))
    assert days["total"].tolist() == [2, 1, 0]
    assert days["artists"]["amount"].sum(axis=0).tolist() == [1.5, 0.5]
    assert days["songs"]["names"] == [{"key": "s", "name": "Song", "artist": "A"}]
    assert days["albums"]["names"] == []
    assert days["plays"].tolist() == [1, 1, 0] and days["songs"]["amount"].sum() == 2  # songs count plays, not minutes


def test_weeks_end_today():
    assert w.by_week(np.arange(10), 9).tolist() == [2 + 3 + 4 + 5 + 6 + 7 + 8]


def test_recent_weeks_count_more():
    weights = w.recency(20, 8)
    assert abs(weights.sum() - 1) < 1e-9
    assert abs(weights[-9] / weights[-1] - 0.5) < 1e-9


def test_simulated_total_is_near_a_steady_habit():
    weeks = w.simulate_total(np.full(200, 100.0), 200, 10, w.LEVELS, 4000, np.random.default_rng(1))
    assert weeks.shape == (4000, 2)
    assert 940 < np.median(weeks.sum(axis=1)) < 1060  # ten days of 100 minutes


def test_nothing_is_left_on_new_years_eve():
    weeks = w.simulate_total(np.full(200, 100.0), 200, 0, w.LEVELS, 50, np.random.default_rng(1))
    assert weeks.sum(axis=1).tolist() == [0] * 50


def habits(*per_day, days=400):
    """Invented listening: each artist gets the same minutes every day."""
    names = [{"key": f"k{i}", "name": f"Artist {i}", "artist": None} for i in range(len(per_day))]
    minutes = np.tile(np.array(per_day, dtype=float), (days, 1))
    return {"names": names, "amount": minutes}, minutes.sum(axis=1)


def test_a_clear_leader_probably_stays_first():
    table, total = habits(60, 20, 10)
    rng = np.random.default_rng(1)
    weeks = w.simulate_total(total, 300, 30, w.LEVELS, 500, rng)
    columns, final = w.simulate_shares(table, total, 31, 300, weeks, w.SHARES, rng)
    chance = w.chance_of_first(final)
    assert columns[0] == 0 and chance[0] > 0.9
    assert abs(chance.sum() - 1) < 1e-9


def test_artists_never_add_up_to_more_than_the_total():
    table, total = habits(60, 20, 10)
    rng = np.random.default_rng(1)
    weeks = w.simulate_total(total, 300, 100, w.LEVELS, 200, rng)
    _, final = w.simulate_shares(table, total, 31, 300, weeks, w.SHARES, rng)
    assert (final.sum(axis=1) <= total[31:300].sum() + weeks.sum(axis=1) + 1e-6).all()


def test_miss_punishes_wrong_and_vague_futures():
    good, wrong, vague = np.array([9.0, 10, 11]), np.array([19.0, 20, 21]), np.array([0.0, 10, 20])
    assert w.miss(good, 10) < w.miss(vague, 10) < w.miss(wrong, 10)
    assert w.miss(np.array([7.0, 7, 7]), 10) == 3  # without a spread it is the plain error


def test_only_clearly_worse_options_are_dropped():
    now = 6 * w.window  # five finished stretches
    scores = np.array([[1.0, 2, 1, 2, 1], [2, 1, 2, 1, 1.5], [5, 6, 5, 6, 5]])
    assert w.supported(["a", "b", "c"], scores, now) == ["a", "b"]


def test_a_short_history_keeps_every_option():
    scores = np.array([[1.0, 1, 1, 1], [9, 9, 9, 9]])
    assert w.supported(["a", "b"], scores, 4 * w.window) == ["a", "b"]  # three finished stretches
    assert w.supported(["a", "b"], scores, 5 * w.window) == ["a"]       # four


def test_learning_ignores_stretches_that_are_not_finished():
    scores = np.array([[1.0, 1, 1, 1, 99], [2, 2, 2, 2, 0]])
    assert w.supported(["a", "b"], scores, 6 * w.window - 1) == ["a"]


def test_scores_cover_every_option_and_stretch():
    table, total = habits(60, 20, 10)
    scores = w.score_options({"total": total, "plays": total, "artists": table, "songs": table, "albums": table}, draws=5)
    assert scores["total"].shape == (len(w.LEVELS), 3)  # 400 days: one stretch to start from, three to test
    assert scores["songs"].shape == (len(w.SHARES), 3)
    assert (scores["artists"] > 0).all()


def year_of_listening(last_day):
    """Steady, slightly noisy listening from the start of the history to `last_day`."""
    n = w.position(last_day) + 1
    minutes = np.random.default_rng(2).gamma(4, [15, 10, 5, 3], (n, 4))
    names = [{"key": f"k{i}", "name": f"Name {i}", "artist": None} for i in range(4)]
    table = {"names": names, "amount": minutes}
    return {"total": minutes.sum(axis=1), "plays": minutes.sum(axis=1), "artists": table, "songs": table, "albums": table}


NO_SCORES = {**{k: np.zeros((len(w.LEVELS), 0)) for k in ("total", "plays")}, **{k: np.zeros((len(w.SHARES), 0)) for k in ("artists", "songs", "albums")}}


def test_validation_replays_every_month():
    last_day = datetime.date(2026, 11, 30)
    result = w.validate(year_of_listening(last_day), NO_SCORES, last_day)
    checks = {c["name"]: c["value"] for c in result["checks"]}
    assert checks["Months replayed"] == 32  # April 2024 to November 2026
    assert checks["Totals inside the 80% range"] > 0.7


def test_the_result_fits_the_sites_schema():
    as_of = datetime.date(2025, 9, 30)
    result = w.forecast(year_of_listening(as_of), NO_SCORES, as_of)
    assert problems(result, ForecastResult) == []
    assert result["trajectory"][-1]["date"] == "2025-12-31"
    assert result["projected_minutes"]["low"] > result["observed_minutes"]
    assert result["rankings"]["artists"][0]["observed_rank"] == 1


def test_a_finished_year_is_no_longer_a_forecast():
    as_of = datetime.date(2025, 12, 31)
    result = w.forecast(year_of_listening(as_of), NO_SCORES, as_of)
    total = result["projected_minutes"]
    assert total["low"] == total["high"] == result["observed_minutes"]
    assert result["number_one"][0]["probability"] == 1


def test_the_forecast_cannot_see_the_future():
    as_of = datetime.date(2025, 6, 30)
    known, more = year_of_listening(as_of), year_of_listening(as_of + 100 * DAY)
    for kind in ("artists", "songs", "albums"):
        more[kind] = {**more[kind], "amount": more[kind]["amount"].copy()}
        more[kind]["amount"][:len(known["total"])] = known[kind]["amount"]
    for whole in ("total", "plays"):
        more[whole][:len(known["total"])] = known["total"]
    assert w.forecast(known, NO_SCORES, as_of) == w.forecast(more, NO_SCORES, as_of)


def test_songs_are_ranked_by_plays():
    """A long song has more minutes, a short one more plays."""
    as_of, plays = datetime.date(2025, 9, 30), []
    for day in range(w.position(as_of) + 1):
        date = w.start + day * DAY
        plays += [{**play(f"{day}-{i}", f"{date}T20:0{i}:00Z", ms), "song_key": key, "track_name": key} for i, (key, ms) in enumerate([("long", 900_000), ("short", 60_000), ("short", 60_000)])]
    days = w.daily_minutes(plays, [], "UTC", as_of)
    songs = w.forecast({**days, "artists": year_of_listening(as_of)["artists"], "albums": year_of_listening(as_of)["albums"]}, NO_SCORES, as_of)["rankings"]["songs"]
    assert [x["name"] for x in songs] == ["short", "long"]
    assert songs[0]["projected_plays"]["estimate"] > 1.5 * songs[1]["projected_plays"]["estimate"]


def test_the_new_year_opens_on_the_first_of_january():
    """On 1 January 2026 the last finished day is 31 December 2025, and the forecast is already for 2026."""
    as_of = datetime.date(2025, 12, 31)
    result = w.forecast(year_of_listening(as_of), NO_SCORES, as_of, 2026)
    assert problems(result, ForecastResult) == []
    assert (result["year"], result["as_of"], result["observed_minutes"]) == (2026, "2026-01-01", 0)
    assert all(p["observed"] is None for p in result["trajectory"])
    assert result["trajectory"][0]["date"] == "2026-01-07" and result["trajectory"][-1]["date"] == "2026-12-31"
    assert result["projected_minutes"]["low"] > 0
    for ranked in result["rankings"].values():
        assert len(ranked) >= 4 and all(x["observed_rank"] is None for x in ranked)
    # The day after, one day of the new year has been heard
    later = w.forecast(year_of_listening(as_of + DAY), NO_SCORES, as_of + DAY, 2026)
    assert later["observed_minutes"] > 0 and later["trajectory"][0] == {"date": "2026-01-01", "observed": later["observed_minutes"], "projected": None}
