import datetime
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import rotation
from observatory.obsession import obsession_analysis as o
from observatory.contracts import Episode, problems

MONDAY = datetime.date(2024, 1, 1)

def song(plays, key="song"):
    """An invented song with these plays per week."""
    weeks = [MONDAY + datetime.timedelta(weeks=i) for i in range(len(plays))]
    return {"kind": "track", "key": key, "name": "Song", "artist": "Artist", "first_day": MONDAY, "weeks": weeks, "plays": plays}

def test_counts_plays_per_finished_week(monkeypatch):
    def play(at, primary=True):
        return {"key": "a", "listened_at": at, "primary": primary, "names": {"track_name": "Song", "artist_name": "Artist"}}

    plays = [
        play("2024-01-08T07:59:00Z"),         # still Sunday 7 January in California
        play("2024-01-08T08:01:00Z"),         # Monday 8 January
        play("2024-01-09T20:00:00Z", False),  # a guest spot: not counted
        play("2024-01-23T20:00:00Z"),         # the current, unfinished week: not counted
    ]
    monkeypatch.setattr(rotation, "plays_by_type", lambda listens, credits: {"track": plays, "artist": []})
    [item] = o.build_features([], [], "America/Los_Angeles", datetime.date(2024, 1, 24))
    assert item["plays"] == [1, 1, 0]
    assert item["first_day"] == datetime.date(2024, 1, 7)

def test_a_song_on_repeat_counts_five_times_a_day():
    def listen(i, at, title):
        return {"id": i, "listened_at": at, "track_name": title, "artist_name": "Artist"}

    listens = [listen(i, f"2024-01-10T{10 + i}:00:00Z", "Loop") for i in range(8)]
    listens += [listen(8, "2024-01-10T20:00:00Z", "Other"), listen(9, "2024-01-11T20:00:00Z", "loop")]
    kept, credits = o.limit_repeats(listens, [{"listen_id": i} for i in range(10)], "America/Los_Angeles")
    assert [l["id"] for l in kept] == [0, 1, 2, 3, 4, 8, 9]
    assert [c["listen_id"] for c in credits] == [0, 1, 2, 3, 4, 8, 9]


def test_finds_start_peak_and_end():
    [e] = o.detect_episodes([song([1, 0, 0, 0, 6, 20, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0])])
    assert (e["start"], e["peak"], e["end"], e["finished"]) == (4, 5, 7, True)

def test_a_steady_favourite_is_not_an_obsession():
    assert o.detect_episodes([song([9, 10, 9, 11, 10, 9, 10, 9])]) == []

def test_an_obsession_can_still_be_going():
    [e] = o.detect_episodes([song([1] + [0] * 20 + [5, 20, 12])])
    assert not e["finished"]

def test_a_return_needs_a_real_dip():
    assert o.find_returns([20, 10, 2, 12, 5]) == [3]
    assert o.find_returns([20, 10, 9, 12, 5]) == []

def test_recovers_a_known_half_life():
    life = o.half_life(o.fit_decay([120, 60, 40, 30, 24, 20, 17, 15]))  # power 1: half after one week
    assert life["low"] <= 7 <= life["high"]
    assert abs(life["estimate"] - 7) < 0.5

def test_no_half_life_without_a_decline():
    assert o.half_life(o.fit_decay([10, 10, 10, 10])) is None

def test_the_decline_starts_at_the_peak():
    [e] = o.detect_episodes([song([1, 0, 0, 0, 6, 20, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0])])
    assert o.decline(e) == [20, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0]

def test_ranges_contain_the_truth_about_80_percent_of_the_time():
    assert 0.7 <= o.simulated_coverage() <= 0.9

def test_validation_passes_when_songs_really_fade():
    songs = [song([1] + [0] * 20 + [40 + n, 20, 13, 10, 8, 7, 6, 5, 4, 4, 3, 3, 3], key=f"song {n}") for n in range(20)]
    result = o.validate(o.detect_episodes(songs))
    assert result["passed"]
    assert [c["name"] for c in result["checks"]][-1] == "Obsessions tested"

def test_the_result_fits_the_sites_schema():
    [e] = o.detect_episodes([song([1, 0, 0, 0, 6, 20, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0])])
    result = o.to_result(e)
    assert problems(result, Episode) == []
    assert (result["peak_plays"], result["total_plays"], result["duration_days"]) == (20, 41, 28)
    assert result["peak_week"] == "2024-02-05"
    assert result["weekly"][0]["fitted"] is None  # no curve before the peak
