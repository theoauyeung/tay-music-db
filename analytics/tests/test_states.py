"""Listening States on invented sessions, whose true archetypes are known."""
import datetime
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np
import pytest

from observatory.listening_states import listening_states as h
from observatory.contracts import ArchetypesResult, problems

START = datetime.datetime(2030, 1, 7, 8, tzinfo=datetime.timezone.utc)
DAY, MINUTE = datetime.timedelta(days=1), datetime.timedelta(minutes=1)
F = {name: i for i, name in enumerate(h.FEATURES)}


def play(i, ends, artist="a", song="s", album=None, ms=180_000, **more):
    return ({"id": str(i), "listened_at": ends.isoformat(), "ms": ms, "track_name": song, "artist_name": artist, "album_name": album, "song_key": f"{artist}|{song}", "album_key": f"{artist}|{album}" if album else None, **more},
            {"listen_id": str(i), "artist_key": artist, "artist_name": artist, "role": "primary", "share": 1.0})


def split(rows):
    listens, credits = zip(*rows)
    return list(listens), list(credits)


def archive(days=330):
    """One session a day, in turns: old favourites, this week's songs, music never heard before, a whole album."""
    rng, rows = np.random.default_rng(0), []
    for d in range(days):
        at, kind = START + d * DAY, d % 4
        for n in range(int(rng.integers(8, 13))):
            if kind == 0:
                a = int(rng.integers(60)); row = (f"old {a}", f"song {rng.integers(6)}", None)
            elif kind == 1:
                row = (f"hit {d // 28}", f"song {rng.integers(5)}", None) if rng.random() < 0.8 else (f"old {rng.integers(60)}", "song 0", None)
            elif kind == 2:
                row = (f"new {d} {n}", "song", None)
            else:
                row = (f"band {d // 4 % 5}", f"track {d} {n}", f"album {d}")
            rows.append(play(f"{d}-{n}", at + 4 * n * MINUTE, *row))
    return split(rows)


@pytest.fixture(scope="module")
def built():
    listens, credits = archive()
    with pytest.MonkeyPatch.context() as m:
        m.setattr(h, "LEARN_UNTIL", (START + 250 * DAY).date())
        m.setattr(h, "WARMUP", 14)
        m.setattr(h, "RESAMPLES", 200)
        m.setattr(h, "FEWEST_SESSIONS", 100)
        yield listens, credits, *h.build(listens, credits, "UTC", (START + 340 * DAY).date())


def test_a_play_ends_when_it_is_logged_except_on_lastfm():
    at = START.timestamp()
    assert h.span(play(1, START)[0]) == (at - 180, at)
    assert h.span(play(1, START, client="lastfm-import")[0]) == (at, at + 180)
    exact = play(1, START, client="lastfm", measured_ts=(START + MINUTE).isoformat())[0]
    assert h.span(exact) == (at + 60 - 180, at + 60)


def test_a_session_is_described_by_what_came_before_it():
    rows = [play("first", START), play("z", START + 60 * DAY, "a", "x"), play("y", START + 97 * DAY, "a", "x")]
    opened = START + 100 * DAY
    songs = [("a", "x", "r"), ("a", "y", "r"), ("a", "y", "r"), ("b", "1", None), ("c", "1", None)]
    rows += [play(f"n{i}", opened + 4 * i * MINUTE, a, s, r) for i, (a, s, r) in enumerate(songs)]
    rows += [play("later", opened + 5 * DAY, "b", "1")]   # what comes later changes nothing
    (s,) = h.sessions_of(*split(rows), "UTC")
    x = s["x"]
    assert x[F["New songs"]] == pytest.approx(4 / 5)
    assert x[F["New artists"]] == pytest.approx(2 / 5)
    assert x[F["Known songs"]] == pytest.approx(np.log(3) / 5)       # x, twice in 90 days
    assert x[F["Known artists"]] == pytest.approx(3 * np.log(3) / 5)
    assert x[F["Heavy rotation"]] == pytest.approx(np.log(2) / 5)    # once in 7 days
    assert x[F["Artist variety"]] == pytest.approx(3)
    assert x[F["Album in order"]] == pytest.approx(1 / 4)            # y after x; not y after itself
    assert (s["repeats"], s["in_order"]) == (1, 1)
    assert s["plain"] == pytest.approx([4 / 5, 2 / 5, 0, 2, 1 / 5, 3, 1 / 4])


def test_silence_ends_a_session_and_short_ones_are_left_out():
    day = START + 100 * DAY
    six = [play(f"a{i}", day + 4 * i * MINUTE) for i in range(6)]
    after = [play(f"b{i}", day + (20 + 32 + 4 * i) * MINUTE) for i in range(4)]   # 29 silent minutes: the same session
    apart = [play(f"c{i}", day + (20 + 34 + 4 * i) * MINUTE) for i in range(4)]   # 31: another, too short to count
    first = [play("first", START), play("again", START + 50 * DAY)]
    assert [len(s["plays"]) for s in h.sessions_of(*split(first + six + after), "UTC")] == [10]
    assert [len(s["plays"]) for s in h.sessions_of(*split(first + six + apart), "UTC")] == [6]


def test_a_few_strays_do_not_use_up_the_warm_up():
    stray = play("stray", START - 700 * DAY)
    listens, credits = split([stray] + [play(f"{d}-{i}", START + d * DAY + 4 * i * MINUTE) for d in range(100) for i in range(5)])
    assert h.sessions_of(listens, credits, "UTC")[0]["day"] == (START + h.WARMUP * DAY).date()


def test_shares_are_the_nearest_mixture():
    rng = np.random.default_rng(1)
    z, x = rng.normal(size=(4, 7)), rng.normal(size=(60, 7))
    w = h.mixture(x, z)
    assert (w >= 0).all() and np.allclose(w.sum(axis=1), 1)
    left = ((x - w @ z) ** 2).sum(axis=1)
    for _ in range(500):   # no random mixture comes nearer
        assert (left <= ((x - rng.dirichlet(np.ones(4) * 0.5, 60) @ z) ** 2).sum(axis=1) + 1e-9).all()
    inside = rng.dirichlet(np.ones(4), 60)
    assert np.allclose(h.mixture(inside @ z, z), inside, atol=1e-5)
    target = x[0] * 3
    p = h.nearest_mixture(target, x)
    assert ((x - p) @ (target - p)).max() < 1e-2   # nothing in the cloud lies further toward the target


def test_known_archetypes_are_found_again():
    rng = np.random.default_rng(2)
    z = 4 * np.eye(7)[:4]
    truth = rng.dirichlet(np.full(4, 0.5), 600)
    x = truth @ z + rng.normal(scale=0.2, size=(600, 7))
    assert h.agreement(truth, h.mixture(x, h.fit(x, 4, rng))) > 0.95
    assert h.agreement(truth, rng.permutation(truth)) < 0.3


def test_factors_see_what_features_have_in_common():
    rng = np.random.default_rng(3)
    hidden = rng.normal(size=(800, 3))
    x = hidden @ rng.normal(size=(3, 7)) + rng.normal(scale=0.3, size=(800, 7))
    assert min(h.explained_by(hidden[:, j], h.factor_scores(x)) for j in range(3)) > 0.8


def test_the_whole_model(built):
    _, _, result, validation, sessions = built
    assert problems(result, ArchetypesResult) == []
    assert not result["definition"]["provisional"]
    z = {a["archetype_id"]: {p["feature"]: p["z"] for p in a["profile"]} for a in result["archetypes"]}
    assert list(z) == h.IDS
    assert max(z, key=lambda a: z[a]["Album in order"]) == "immersion"
    assert max(z, key=lambda a: z[a]["New artists"]) == "discovery"
    assert max(z, key=lambda a: z[a]["Heavy rotation"]) == "rotation"
    everything, year = result["periods"]
    assert (everything["id"], year["id"], year["partial"], everything["partial"]) == ("all", "2030", True, False)
    for p in result["periods"]:
        assert sum(s["share"] for s in p["shares"]) == pytest.approx(1, abs=0.01)
        assert all(s["low"] <= s["share"] <= s["high"] for s in p["shares"])
    assert year["album_sessions"] / year["sessions"] == pytest.approx(1 / 4, abs=0.02)
    immersion = dict(zip(h.IDS, year["music"]))["immersion"]
    assert immersion["artists"] and all(a["name"].startswith("band") and a["times"] > 1 and a["share"] > a["usual"] for a in immersion["artists"])
    assert sum(m["sessions"] for m in result["months"]) == year["sessions"] == len(sessions)
    typical = {i: x["values"] for i, x in zip(h.IDS, result["typical"]["archetypes"])}
    assert typical["discovery"][F["New songs"]] > 0.7 > 0.2 > typical["rotation"][F["New songs"]]
    assert typical["immersion"][F["Album in order"]] > 0.7 and typical["rotation"][F["Heavy rotation"]] > 0.5
    assert result["changes"] == []   # one year only


def test_every_session_can_be_looked_up(built):
    _, _, result, _, sessions = built
    assert len({s["id"] for s in sessions}) == len(sessions)
    for s in sessions[:20]:
        assert sum(s["shares"]) == pytest.approx(1, abs=0.01) and len(s["z"]) == len(h.FEATURES)
        assert s["id"].startswith(s["start"][:10]) and s["tracks"][0]["at"] == s["start"][11:]
        assert not s["measured"]
    share = np.mean([s["shares"] for s in sessions], axis=0)
    assert share == pytest.approx([s["share"] for s in result["periods"][0]["shares"]], abs=0.002)


def test_both_sources_are_described_alike():
    """The same plays, once from Spotify's export and once from ListenBrainz, whose play times are only estimates."""
    listens, credits = archive(120)
    exported = [{**l, "client": None, "measured_ts": l["listened_at"], "ms": l["ms"] - 20_000} for l in listens]
    one, two = h.sessions_of(listens, credits, "UTC"), h.sessions_of(exported, credits, "UTC")
    assert [s["x"] for s in one] == [s["x"] for s in two]


def test_little_listening_makes_no_strong_link():
    plays = lambda who, n: [{"id": f"{who}{i}", "minutes": 4, "album": None} for i in range(n)]
    day = START.date()
    sessions = [{"day": day + i * DAY, "plays": plays("often", 25) + (plays("rare", 1) if i < 3 else [])} for i in range(6)] + [{"day": day + i * DAY, "plays": plays("other", 50)} for i in range(6)]
    credited = {f"{w}{i}": [(w, 1.0)] for w in ("often", "rare", "other") for i in range(50)}
    shares = np.array([[1.0, 0, 0, 0]] * 6 + [[0, 1.0, 0, 0]] * 6)
    found = {a["name"]: a for a in h.standing_out(sessions, shares, credited, {w: w for w in ("often", "rare", "other")}, {})[0]["artists"]}
    raw = found["often"]["share"] / found["often"]["usual"]
    assert 1 < found["often"]["times"] < raw
    assert "other" not in found


def test_checks_of_the_invented_archive(built):
    validation = built[3]
    checks = {c["name"]: c for c in validation["checks"]}
    assert checks["Same archetypes from separate halves of the weeks"]["passed"]
    assert checks["Known archetypes recovered from invented sessions"]["value"] > 0.8   # this small archive has blunter archetypes than a real one


def test_frozen_archetypes_keep_the_past_and_notice_the_new(built):
    listens, credits, before, *_ = built
    strange = [play(f"x{d}-{n}", START + (331 + d) * DAY + 4 * n * MINUTE, f"new {d}", f"song {n}", f"album {d}") for d in range(60) for n in range(10)]   # whole albums by artists never heard before
    more, given = split(strange)
    after, *_ = h.build(listens + more, credits + given, "UTC", (START + 400 * DAY).date(), before)
    assert after["definition"] == before["definition"]
    months = {m["month"]: m for m in after["months"]}
    assert all(months[m["month"]] == m for m in before["months"][:-1])
    assert not any(q["alarm"] for q in before["quarters"])
    assert after["quarters"][-1]["alarm"]


def test_archetypes_change_only_on_purpose(built, monkeypatch):
    listens, credits, before, *_ = built
    sessions, today = h.sessions_of(listens, credits, "UTC"), (START + 340 * DAY).date()
    frozen = {"definition": {**before["definition"], "limit": 99.0}}
    assert h.definition_for(sessions, today, frozen)["limit"] == 99                                                    # kept
    assert h.definition_for(sessions, today, {"definition": {**frozen["definition"], "provisional": True}})["limit"] < 99   # not final yet
    assert h.definition_for(sessions, h.LEARN_UNTIL, None)["provisional"]
    assert h.definition_for(sessions, today, {"states": [], "timeline": []})["version"] == h.VERSION                    # the result of the weekly model
    monkeypatch.setattr(h, "VERSION", 2)
    assert h.definition_for(sessions, today, frozen)["version"] == 2
    monkeypatch.setattr(h, "VERSION", 0)
    with pytest.raises(ValueError):
        h.definition_for(sessions, today, frozen)
