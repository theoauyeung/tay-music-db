"""Tests for rotation classification, with invented plays."""
import datetime
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

from lib.identity import song_title
from rotation import classify, entries, plays_by_type, week_end

T = {"lookback_days": 30, "new_min_listens": 5, "new_min_days": 3,
     "back_min_inactivity": 30, "back_min_listens": 3, "back_min_days": 2,
     "week_min_listens": 3, "week_min_days": 2}
TODAY = datetime.date(2027, 3, 1)


def at(age: int) -> str:
    return (TODAY - datetime.timedelta(days=age)).isoformat() + "T12:00:00+00:00"


def plays(key, ages, credit=1.0, primary=True):
    return [{"key": key, "listened_at": at(a), "credit": credit, "primary": primary, "names": {"artist_name": key}} for a in ages]


def ids(ages, **over):
    new, back = classify("track", plays("x", ages), TODAY, {**T, **over})
    return len(new), len(back)


class TestNew:
    def test_enough_plays_on_enough_days(self):
        assert ids([15, 10, 8, 5, 2]) == (1, 0)

    def test_too_few_plays_or_days(self):
        assert ids([10, 8, 5, 2]) == (0, 0)
        assert ids([5, 5, 5, 2, 2]) == (0, 0)

    def test_heard_before_the_window_is_not_new(self):
        assert ids([45, 25, 10, 8, 5, 2]) == (0, 0)

    def test_days_are_counted_in_the_archive_timezone(self):
        # Five plays on three UTC days, but the two late-evening Pacific plays
        # (03:00 and 04:00 UTC) fall on the day before: two Pacific days only.
        day = lambda age, hour: f"{(TODAY - datetime.timedelta(days=age)).isoformat()}T{hour:02d}:00:00+00:00"
        rows = [{"key": "x", "listened_at": t, "credit": 1.0, "primary": True, "names": {}}
                for t in (day(5, 18), day(5, 20), day(4, 3), day(4, 4), day(3, 18))]
        assert len(classify("track", rows, TODAY, T, "UTC")[0]) == 1
        assert len(classify("track", rows, TODAY, T, "America/Los_Angeles")[0]) == 0


class TestBack:
    def test_return_after_a_long_break(self):
        new, back = classify("track", plays("x", [90, 5, 4, 3]), TODAY, T)
        assert new == []
        s = back[0]
        assert (s["inactivity_days"], s["resurgence_date"], s["recent_listens"]) == (85, "2027-02-24", 3)

    def test_constantly_played_is_not_back(self):
        # The bug: measured from today, the last play before the window is always 30+ days ago.
        assert ids(list(range(0, 120, 2))) == (0, 0)

    def test_a_short_break_across_the_window_edge_is_not_back(self):
        assert ids([40, 20, 10, 5, 2]) == (0, 0)

    def test_the_break_must_reach_the_minimum(self):
        assert ids([39, 10, 9, 8]) == (0, 0)  # 29 days
        assert ids([40, 10, 9, 8]) == (0, 1)  # 30 days

    def test_an_old_return_is_not_repeated(self):
        assert ids([200, 60, 45, 35, 20, 10, 5]) == (0, 0)

    def test_only_plays_since_the_return_count(self):
        assert ids([60, 28, 27, 26, 5], back_min_inactivity=20) == (0, 0)

    def test_too_few_plays_since_return(self):
        assert ids([90, 5, 4]) == (0, 0)
        assert ids([90, 5, 5, 5]) == (0, 0)


class TestArtistsUseWeightedCredit:
    def test_a_frequent_guest_is_not_new_in_rotation(self):
        ages = [1, 2, 3, 4, 5, 6]
        new, _ = classify("artist", plays("lead", ages, 0.9) + plays("guest", ages, 0.1, False), TODAY, T)
        assert [s["entity_id"] for s in new] == ["lead"]
        assert new[0]["recent_listens"] == 6  # actual plays, not the score
        assert new[0]["qualifying_criteria"]["weighted_streams"] == 5.4


def listen(i, age, title="Wings", source="listenbrainz", rec=None, group=None, album="Sky"):
    return {"id": str(i), "listened_at": at(age), "track_name": title, "artist_name": "Lead", "album_name": album,
            "recording_mbid": rec, "release_group_mbid": group, "source": source}


def by_type(listens):
    return plays_by_type(listens, [{"listen_id": l["id"], "listened_at": l["listened_at"], "artist_key": "L",
                                    "artist_name": "Lead", "role": "primary", "credit": 1.0} for l in listens])


class TestArchive:
    def test_an_old_favourite_from_imported_history_is_not_new(self):
        recent = [listen(i, a, rec="r1", group="g1") for i, a in enumerate([5, 4, 3, 2, 1])]
        assert len(classify("track", by_type(recent)["track"], TODAY, T)[0]) == 1
        history = [listen(i + 10, a, source="spotify_history", rec="r9") for i, a in enumerate(range(6, 200, 5))]
        p = by_type(recent + history)
        for kind in ("track", "album", "artist"):
            assert classify(kind, p[kind], TODAY, T) == ([], [])

    def test_unmatched_and_differently_titled_plays_are_one_song(self):
        p = by_type([listen(1, 5, rec="r1"), listen(2, 4), listen(3, 3, "WINGS (feat. Guest)")])["track"]
        assert {x["key"] for x in p} == {"r1"}

    def test_an_unmatched_song_still_counts(self):
        p = by_type([listen(i, a) for i, a in enumerate([90, 5, 4, 3])])["track"]
        assert [s["entity_id"] for s in classify("track", p, TODAY, T)[1]] == ["L|wings"]

    def test_versions_stay_apart(self):
        assert song_title("Wings (Live)") != song_title("Wings")


class TestRun:
    def test_records_the_run_last_even_when_nothing_qualifies(self, monkeypatch):
        import rotation
        calls = []

        class Table:
            def __init__(self, name): self.name = name
            def __getattr__(self, op):
                def call(*args):
                    if op in ("delete", "insert", "upsert"):
                        calls.append((self.name, op, *args))
                    return self
                return call

        monkeypatch.setattr(rotation, "get_client", lambda: type("Db", (), {"table": staticmethod(Table)}))
        monkeypatch.setattr(rotation, "load_archive", lambda: ([], []))
        monkeypatch.setattr(rotation, "get_int", lambda key, default: default)
        monkeypatch.setattr(rotation, "archive_timezone", lambda: "America/Los_Angeles")
        rotation.run()
        assert [c[:2] for c in calls] == [("rotation_snapshots", "delete"), ("analytics_config", "upsert")]
        assert calls[-1][2]["key"] == "rotation.last_run"
        from zoneinfo import ZoneInfo
        assert calls[-1][2]["value"] == datetime.datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()


class TestEntries:
    RULE = {**T, "back_min_inactivity": 90, "back_min_listens": 4}

    def found(self, ages, since=300, **over):
        return entries("track", plays("x", ages), TODAY, {**self.RULE, **over}, "UTC", TODAY - datetime.timedelta(days=since))

    def test_enters_on_the_day_the_rule_is_first_met(self):
        [e] = self.found([10, 9, 9, 8, 7, 2])
        assert (e["kind"], e["started"], e["entered"], e["away_days"]) == ("new", "2027-02-19", "2027-02-22", None)
        assert sum(e["days"].values()) == 6

    def test_a_return_needs_four_plays_after_ninety_days(self):
        assert self.found([200, 50, 49, 48], since=100) == []
        [e] = self.found([200, 50, 49, 48, 47], since=100)
        assert (e["kind"], e["away_days"], e["entered"]) == ("back", 150, "2027-01-13")
        assert self.found([130, 50, 49, 48, 47], since=100) == []

    def test_entries_before_the_first_day_are_left_out(self):
        assert self.found([40, 39, 38, 37, 36], since=30) == []

    def test_the_weekly_bar_counts_only_the_week_it_started_in(self):
        # TODAY is a Monday: 7 days ago too, 8 days ago the Sunday before
        [e] = self.found([7, 6, 5])
        assert (e["entered"], e["entered_week"]) == (None, "2027-02-24")
        assert self.found([8, 7, 6]) == []
        [e] = self.found([8, 7, 6, 5, 4])
        assert (e["entered"], e["entered_week"]) == ("2027-02-25", None)
        assert self.found([7, 7, 7]) == []

    def test_the_week_cut_at_the_new_year(self):
        assert [week_end(datetime.date(*d)).isoformat() for d in [(2026, 12, 27), (2026, 12, 28), (2026, 12, 31), (2027, 1, 1), (2027, 1, 4)]] \
            == ["2026-12-27", "2026-12-31", "2026-12-31", "2027-01-03", "2027-01-10"]
        assert self.found([60, 59, 58]) == []  # begun on 31 December, so January's plays are another week's
        [e] = self.found([59, 58, 58])
        assert e["entered_week"] == "2027-01-02"

    def test_agrees_with_classify_replayed_every_day(self):
        import random
        rng = random.Random(4)
        for _ in range(60):
            ages = sorted({rng.randrange(0, 260) for _ in range(rng.randrange(3, 40))} | set(rng.sample(range(60), 5)), reverse=True)
            rows, seen = plays("x", ages), {}
            for back in range(260, -1, -1):
                day = TODAY - datetime.timedelta(days=back)
                past = [r for r in rows if r["listened_at"][:10] <= day.isoformat()]
                if past:
                    for s in sum(classify("track", past, day, self.RULE, "UTC"), []):
                        start = s["resurgence_date"] or past[0]["listened_at"][:10]
                        seen.setdefault((s["rotation_type"], start), day.isoformat())
            assert {(e["kind"], e["started"]): e["entered"] for e in self.found(ages) if e["entered"]} == seen
