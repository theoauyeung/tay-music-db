"""
Does rotation.py work? Replays a local Spotify export as if it had run every day.

    python validate_rotation.py --history ../../data/my_spotify_data/raw/audio/*.json [--type track]

Reads the export and the thresholds; writes nothing. Pass marks were set before
the first run (22 December 2026):
  correct     a second implementation gives the same lists on every day compared
  meaningful  >= 70% of listed entries are played in the next 30 days, and at
              least 20 points more than near misses on the same day
  readable    the median list has 3 to 20 entries; empty on < 10% of days
  stable      < 10% of departures return within 14 days
Whether the lists feel right is for the listener to judge, not this script.
"""
from __future__ import annotations

import argparse
import bisect
import datetime as dt
import json
from collections import defaultdict
from statistics import median

from lib.attribution import Catalogue, attribute_listens, parse_config
from rotation import classify, local_day, plays_by_type, thresholds
from zoneinfo import ZoneInfo

TZ = "America/Los_Angeles"
BURN_IN = 90  # days of history before the first list: everything looks new at the start
AHEAD = 30


def load(paths: list[str]) -> list[dict]:
    """Countable streams, deduplicated. Continuous history only (a few strays date from 2017 to 2020)."""
    rows = {}
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for r in json.load(f):
                if (r.get("spotify_track_uri") and r["master_metadata_track_name"] and r["master_metadata_album_artist_name"]
                        and r["ms_played"] >= 30_000 and not r["incognito_mode"] and r["ts"] >= "2023-11"):
                    rows[(r["ts"], r["spotify_track_uri"])] = r
    return [{"id": str(i), "listened_at": r["ts"].replace("Z", "+00:00"), "track_name": r["master_metadata_track_name"],
             "artist_name": r["master_metadata_album_artist_name"], "album_name": r["master_metadata_album_album_name"],
             "artist_mbid": None, "recording_mbid": None, "release_group_mbid": None, "source": "listenbrainz"}
            for i, (_, r) in enumerate(sorted(rows.items()))]


class Replay:
    """The rule written a second time, from its description, on per-day sums."""

    def __init__(self, plays: list[dict]):
        tz = ZoneInfo(TZ)
        self.days: dict[str, list[int]] = {}
        self.sums: dict[str, list[float]] = {}   # running weighted plays
        perday: dict[str, dict[int, float]] = defaultdict(lambda: defaultdict(float))
        for p in plays:
            perday[p["key"]][local_day(p["listened_at"], tz).toordinal()] += p["credit"]
        for k, d in perday.items():
            self.days[k] = sorted(d)
            run, out = 0.0, [0.0]
            for day in self.days[k]:
                run += d[day]
                out.append(run)
            self.sums[k] = out

    def state(self, key: str, today: int, t: dict):
        """(kind, weighted plays, distinct days) of an entry that is new or returned in the window, else None."""
        days = self.days[key]
        n = bisect.bisect_right(days, today)
        i = bisect.bisect_left(days, today - t["lookback_days"])
        if i >= n:
            return None
        if i == 0:
            start, kind = 0, "new"
        else:
            starts = [j for j in range(i, n) if days[j] - days[j - 1] >= t["back_min_inactivity"]]
            if not starts:
                return None
            start, kind = starts[-1], "back"
        return kind, round(self.sums[key][n] - self.sums[key][start], 6), n - start

    def lists(self, today: int, t: dict):
        listed, near = {"new": set(), "back": set()}, {"new": set(), "back": set()}
        for key in self.days:
            s = self.state(key, today, t)
            if s:
                kind, score, distinct = s
                if score >= t[f"{kind}_min_listens"] and distinct >= t[f"{kind}_min_days"]:
                    listed[kind].add(key)
                elif score >= 2:
                    near[kind].add(key)  # at least two plays, but not enough
        return listed, near

    def played_after(self, key: str, today: int) -> bool:
        days = self.days[key]
        i = bisect.bisect_right(days, today)
        return i < len(days) and days[i] <= today + AHEAD


def verdict(ok: bool) -> str:
    return "PASS" if ok else "FAIL"


def validate(entity: str, plays: list[dict], t: dict) -> dict:
    replay = Replay(plays)
    first = min(d[0] for d in replay.days.values()) + BURN_IN
    last = max(d[-1] for d in replay.days.values())
    daily = {d: replay.lists(d, t) for d in range(first, last + 1)}

    # Correct: the real classify() on every 14th day, given only the plays up to then
    order = sorted(plays, key=lambda p: p["listened_at"])
    ords = [local_day(p["listened_at"], ZoneInfo(TZ)).toordinal() for p in order]
    compared = wrong = 0
    for d in range(first, last + 1, 14):
        got = classify(entity, order[:bisect.bisect_right(ords, d)], dt.date.fromordinal(d), t, TZ)
        for kind, rows in zip(("new", "back"), got):
            compared += 1
            wrong += {r["entity_id"] for r in rows} != daily[d][0][kind]
    print(f"\n== {entity}: {last - first + 1} days, {len(replay.days)} entries, thresholds {t}")
    print(f"  correct     {verdict(wrong == 0)}  {compared - wrong}/{compared} lists identical")

    for kind in ("new", "back"):
        sizes = [len(daily[d][0][kind]) for d in daily]
        empty = sum(s == 0 for s in sizes) / len(sizes)
        hit = {"listed": [0, 0], "near": [0, 0]}
        for d in range(first, last - AHEAD + 1, 30):  # windows that do not overlap
            for name, group in zip(hit, daily[d]):
                for key in group[kind]:
                    hit[name][0] += replay.played_after(key, d)
                    hit[name][1] += 1
        listed, near = (h[0] / max(h[1], 1) for h in hit.values())
        left = back = 0
        absent: dict[str, int] = {}
        for d in range(first + 1, last + 1):
            for key in daily[d - 1][0][kind] - daily[d][0][kind]:
                absent[key] = d
                left += d + 14 <= last
            for key in daily[d][0][kind] - daily[d - 1][0][kind]:
                if key in absent and d - absent[key] <= 14 and absent[key] + 14 <= last:
                    back += 1
        print(f"  {kind:<4} meaningful {verdict(listed >= .7 and listed - near >= .2)}  played again within {AHEAD} days: listed {listed:.0%} of {hit['listed'][1]}, near misses {near:.0%} of {hit['near'][1]}")
        print(f"       readable   {verdict(3 <= median(sizes) <= 20 and empty < .1)}  median {median(sizes):.0f}, largest {max(sizes)}, empty {empty:.0%} of days")
        print(f"       stable     {verdict(back < .1 * max(left, 1))}  {back} of {left} departures came back within 14 days")
    return daily


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--history", nargs="+", required=True)
    ap.add_argument("--type", choices=("track", "artist", "album"), action="append")
    a = ap.parse_args()
    listens = load(a.history)
    # Guests only where the title names them: the export lists album artists alone
    credits = [c for c in attribute_listens(listens, Catalogue([], []), parse_config(None)) if c["role"] != "contributor"]
    by_type = plays_by_type(listens, credits)
    for entity in a.type or ("track", "artist", "album"):
        validate(entity, by_type[entity], thresholds(entity))
