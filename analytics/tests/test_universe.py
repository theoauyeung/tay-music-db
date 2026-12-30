"""The Musical Universe on invented listening: three circles of artists and one favourite who is everywhere."""
import datetime
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "models"))

import numpy as np
import pytest

from observatory.musical_universe import musical_universe as u
from observatory.contracts import check_envelope

START = datetime.datetime(2030, 1, 7, tzinfo=datetime.timezone.utc)


def play(i, minute, artists, title="song"):
    at = (START + datetime.timedelta(minutes=minute)).isoformat()
    listen = {"id": i, "listened_at": at, "ms": 180_000, "track_name": title, "artist_name": artists[0]}
    credits = [{"listen_id": i, "listened_at": at, "artist_key": a, "artist_name": a, "role": "primary" if n == 0 else "featured", "share": 0.8 if n == 0 and len(artists) > 1 else 1.0 if n == 0 else 0.2} for n, a in enumerate(artists)]
    return listen, credits


def archive(rows):
    listens, credits = zip(*[play(str(i), *r) for i, r in enumerate(rows)])
    return list(listens), [c for cs in credits for c in cs]


def test_a_silence_ends_a_sitting_and_a_long_sitting_is_cut():
    s = u.find_stretches(*archive([(0, ["a"]), (4, ["b", "guest"]), (90, ["c"])]))
    assert [x["artists"] for x in s] == [{"a", "b"}, {"c"}]
    s = u.find_stretches(*archive([(4 * i, ["a"]) for i in range(u.STRETCH + 1)]))
    assert len(s) == 2 and s[0]["sitting"] == s[1]["sitting"]


def test_chance_keeps_the_size_of_every_stretch_and_the_count_of_every_artist():
    heard = (np.random.default_rng(0).random((60, 8)) < np.linspace(0.1, 0.7, 8)).astype(float)
    p = u.chances(heard, rounds=300)
    assert np.allclose(p.sum(axis=0), heard.sum(axis=0), atol=0.01) and np.allclose(p.sum(axis=1), heard.sum(axis=1), atol=0.01)


def test_the_chance_of_many_meetings():
    assert u.surprise(np.array([[2.0]]), np.array([[1.0]]))[0, 0] == pytest.approx(1 - 2 * np.exp(-1))


def test_random_listening_gives_almost_no_links():
    rng = np.random.default_rng(3)
    heard, weeks = (rng.random((900, 30)) < 0.2).astype(float), np.repeat(np.arange(52), 18)[:900]
    assert (u.session_weights(heard, weeks, 0.0001) > 0).sum() <= 4


def test_genre_tags_decide_what_is_alike_and_places_do_not():
    tags = {"a": [{"name": "britpop", "count": 5}], "b": [{"name": "Britpop", "count": 2}], "c": [{"name": "deep house", "count": 3}, {"name": "british", "count": 9}], "d": [{"name": "british", "count": 9}]}
    alike = u.alikeness(["a", "b", "c", "d"], tags)
    assert alike[0, 1] == pytest.approx(1) and alike[0, 2] == 0 and alike[2, 3] == 0


def test_collaborations_count_different_songs():
    keys, w = u.collaboration_weights(*archive([(0, ["a", "b"], "x"), (4, ["a", "b"], "x"), (8, ["a", "c"], "y"), (12, ["a", "c"], "z")]))
    assert keys == ["a", "b", "c"] and w[0, 1] == 1 and w[0, 2] == pytest.approx(np.log2(3)) and w[1, 2] == 0


@pytest.fixture(scope="module")
def built():
    rng, rows = np.random.default_rng(5), []
    circles = [[f"{g} {i}" for i in range(8)] for g in ("rock", "house", "jazz")]
    for day in range(600):
        circle = circles[day % 3]
        artists = [*rng.choice(circle, 4), *rng.choice(sum(circles, []), 1), "everywhere"]
        rows += [(day * 1440 + 4 * n, [a] if n else [a, "guest one", "guest two"], f"song {rng.integers(3)}") for n, a in enumerate(artists)]
    tags = {f"{g}{i}": [{"name": t, "count": 3}] for g, t in (("rock", "indie rock"), ("house", "deep house"), ("jazz", "jazz")) for i in range(8)}
    return u.build(*archive(rows), tags, "UTC")


def test_the_circles_are_found_and_the_favourite_joins_neither(built):
    result, validation = built
    net = next(n for n in result["networks"] if n["kind"] == "session")
    group = {n["artist_id"]: n["community_id"] for n in net["nodes"]}
    found = {g: {group[f"{g} {i}"] for i in range(8)} for g in ("rock", "house", "jazz")}
    assert all(len(x) == 1 for x in found.values()) and len(set.union(*found.values())) == 3
    assert "everywhere" not in group
    assert next(c for c in validation["checks"] if "reappear" in c["name"])["passed"]


def test_the_map_is_readable_and_stays_put(built):
    result, _ = built
    minutes = {a["artist_id"]: a["minutes"] for a in result["artists"]}
    net = result["networks"][0]
    at = np.array([[n["x"] * u.WIDTH, n["y"] * u.HEIGHT] for n in net["nodes"]])
    radius = 7 + 28 * np.sqrt(np.array([minutes[n["artist_id"]] for n in net["nodes"]]) / max(minutes.values()))
    apart = np.linalg.norm(at[:, None] - at[None], axis=2) + np.eye(len(at)) * 1e9
    assert (apart > (radius[:, None] + radius[None]) * 0.95).all()
    assert ((0 < at) & (at < [u.WIDTH, u.HEIGHT])).all()


def test_the_result_fits_the_schema(built):
    result, validation = built
    assert check_envelope({"schema_version": 1, "feature": u.FEATURE, "simulated": True, "generated_at": "2030-01-01T00:00:00Z", "data_start": "2030-01-01", "data_end": "2031-01-01",
                           "model": {"name": "x", "version": "1"}, "validation": validation, "result": result}) == []
    drawn = {n["artist_id"] for n in result["networks"][0]["nodes"]}
    assert all(e["source"] in drawn and 0 < e["weight"] <= 1 for e in result["networks"][0]["edges"])
