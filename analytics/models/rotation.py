"""
New in Rotation and Back in Rotation classification.

Songs, artists and albums are classified by one rule, straight from the plays in
`listens`, imported Spotify history included. Artists use role-weighted credits
(lib/attribution.py), so a guest spot is not a play of the artist's own music.
Writes to rotation_snapshots. Runs after each daily pipeline (analytics.yml).
With a file name it also saves entries(): when each song and artist entered, for the
lists on the weekly and monthly pages (published by data/jobs/rotation-entries.ts).
"""
from __future__ import annotations

import datetime
import json
import sys
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from lib.attribution import load_archive
from lib.config import DEFAULT_TIMEZONE, archive_timezone, get_int
from lib.db import get_client
from lib.identity import identify


EntityType = Literal["track", "artist", "album"]
TRACKING_START = datetime.date(2026, 12, 14)  # imported plays before this are background, never in a week or month
# Weeks also start on these days, as on the site (weekStart in analytics/site/calendar.ts)
EXTRA_WEEK_STARTS = [datetime.date.fromisoformat(d) for d in json.loads((Path(__file__).resolve().parents[1] / "week-starts.json").read_text())]
LAST_RUN_KEY = "rotation.last_run"  # read by analytics/site/rotation.ts


def _return_day(days: list[datetime.date], since: datetime.date, min_gap: int) -> tuple[datetime.date, int] | None:
    """The latest day in the window that followed a break of at least `min_gap`
    days, and the length of that break. `days`: sorted, distinct."""
    for before, day in reversed(list(zip(days, days[1:]))):
        if day < since:
            return None
        if (day - before).days >= min_gap:
            return day, (day - before).days
    return None


def week_end(day: datetime.date) -> datetime.date:
    """The last day of the week `day` is in: Sunday, or the day before a week that starts early."""
    sunday = day + datetime.timedelta(days=6 - day.weekday())
    return min([sunday, *(s - datetime.timedelta(days=1) for s in EXTRA_WEEK_STARTS if s > day)])


def local_day(listened_at, tz: ZoneInfo) -> datetime.date:
    """The calendar day a play ended on, in the archive timezone (the site counts days the same way)."""
    when = listened_at if isinstance(listened_at, datetime.datetime) else datetime.datetime.fromisoformat(str(listened_at))
    if when.tzinfo is None:
        when = when.replace(tzinfo=datetime.timezone.utc)
    return when.astimezone(tz).date()


def classify(entity_type: EntityType, plays: list[dict], today: datetime.date, t: dict,
             timezone: str = DEFAULT_TIMEZONE) -> tuple[list[dict], list[dict]]:
    """New / back in rotation. `plays`: key, listened_at, credit, primary, names.

    New: first ever play inside the window. Back: returned inside the window after
    a long enough break, counting only plays since the return. The listen
    thresholds apply to weighted streams; recent_listens stores actual plays. For
    artists any credited appearance, guest spots included, counts as having heard
    them, so it also ends a break.
    """
    tz = ZoneInfo(timezone)
    since = today - datetime.timedelta(days=t["lookback_days"])
    by_key: dict[str, list[dict]] = {}
    for p in plays:
        by_key.setdefault(p["key"], []).append({**p, "day": local_day(p["listened_at"], tz)})

    new, back = [], []
    for key, rows in by_key.items():
        days = sorted({r["day"] for r in rows})
        if days[0] >= since:
            kind, start, gap = "new", days[0], None
        else:
            found = _return_day(days, since, t["back_min_inactivity"])
            if not found:
                continue
            kind, (start, gap) = "back", found
        recent = [r for r in rows if r["day"] >= start]
        score = round(sum(r["credit"] for r in recent), 6)
        distinct = len({r["day"] for r in recent})
        if score < t[f"{kind}_min_listens"] or distinct < t[f"{kind}_min_days"]:
            continue
        criteria = (
            {"min_listens": t["new_min_listens"], "min_days": t["new_min_days"], "lookback_days": t["lookback_days"]}
            if kind == "new" else
            {"min_inactivity_days": t["back_min_inactivity"], "min_resurgence_listens": t["back_min_listens"],
             "min_resurgence_days": t["back_min_days"]}
        )
        (new if kind == "new" else back).append({
            "snapshot_date": today.isoformat(), "rotation_type": kind, "entity_type": entity_type, "entity_id": key,
            "recent_listens": len(recent), "distinct_days": distinct, "inactivity_days": gap,
            "resurgence_date": start.isoformat() if kind == "back" else None,
            "qualifying_criteria": {**criteria, **max(rows, key=lambda r: str(r["listened_at"]))["names"],
                                    "weighted_streams": round(score, 2), "primary_listens": sum(r["primary"] for r in recent)},
        })
    for group in (new, back):
        group.sort(key=lambda s: (-s["qualifying_criteria"]["weighted_streams"], s["entity_id"]))
        for i, s in enumerate(group):
            s["rank"] = i + 1
    return new, back


def entries(entity_type: EntityType, plays: list[dict], today: datetime.date, t: dict,
            timezone: str = DEFAULT_TIMEZONE, since: datetime.date = TRACKING_START) -> list[dict]:
    """The day each song or artist first met the rule classify() applies, for days from `since` on.

    A snapshot says what is in rotation on one day. This says when it entered, so a
    finished week keeps its list. `entered_week`: the day it met the lower bar for the
    weekly page, with plays from the calendar week it started in; either date can be None.
    `days`: actual plays per day since the start.
    """
    tz = ZoneInfo(timezone)
    by_key: dict[str, dict[datetime.date, list[dict]]] = {}
    for p in plays:
        by_key.setdefault(p["key"], {}).setdefault(local_day(p["listened_at"], tz), []).append(p)

    found = []
    for key, by_day in by_key.items():
        days = sorted(d for d in by_day if d <= today)
        for i, start in enumerate(days):
            gap = (start - days[i - 1]).days if i else None
            if gap is not None and gap < t["back_min_inactivity"]:
                continue
            kind = "back" if i else "new"
            window = [d for d in days[i:] if (d - start).days <= t["lookback_days"]]

            def met(among: list[datetime.date], min_listens: int, min_days: int) -> str | None:
                score = 0.0
                for n, day in enumerate(among, 1):
                    score += sum(p["credit"] for p in by_day[day])
                    if round(score, 6) >= min_listens and n >= min_days:
                        return day.isoformat() if day >= since else None
                return None

            entered = met(window, t[f"{kind}_min_listens"], t[f"{kind}_min_days"])
            entered_week = met([d for d in window if d <= week_end(start)], t["week_min_listens"], t["week_min_days"])
            if entered or entered_week:
                names = max(by_day[days[-1]], key=lambda p: str(p["listened_at"]))["names"]
                found.append({
                    "kind": kind, "entity_type": entity_type, "entity_id": key,
                    "name": names.get("track_name") or names["artist_name"], "artist_name": names["artist_name"],
                    "entered": entered, "entered_week": entered_week, "started": start.isoformat(), "away_days": gap,
                    "days": {d.isoformat(): len(by_day[d]) for d in window},
                })
    return sorted(found, key=lambda e: (e["entered"] or e["entered_week"], e["entity_type"], e["entity_id"]))


def plays_by_type(listens: list[dict], credits: list[dict]) -> dict[str, list[dict]]:
    """The archive as plays of songs, artists and albums, ready for classify()."""
    def whole(l: dict, key: str, names: dict) -> dict:
        return {"key": key, "listened_at": l["listened_at"], "credit": 1.0, "primary": True, "names": names}

    identified = identify(listens, credits)
    return {
        "track": [whole(l, l["song_key"], {"track_name": l["track_name"], "artist_name": l["artist_name"]}) for l in identified],
        "album": [whole(l, l["album_key"], {"album_name": l["album_name"], "artist_name": l["artist_name"]})
                  for l in identified if l["album_key"]],
        "artist": [{"key": c["artist_key"], "listened_at": c["listened_at"], "credit": c["credit"],
                    "primary": c["role"] == "primary", "names": {"artist_name": c["artist_name"]}} for c in credits],
    }


def thresholds(entity_type: EntityType) -> dict:
    return {
        "lookback_days": get_int(f"new_in_rotation.{entity_type}.lookback_days", 30),
        "new_min_listens": get_int(f"new_in_rotation.{entity_type}.min_listens", 5),
        "new_min_days": get_int(f"new_in_rotation.{entity_type}.min_days", 3),
        "back_min_inactivity": get_int("back_in_rotation.min_inactivity_days", 90),
        "back_min_listens": get_int("back_in_rotation.min_resurgence_listens", 4),
        "back_min_days": get_int("back_in_rotation.min_resurgence_days", 2),
        # The weekly page: a week is too short for the bars above (checked over three years, 2026-12-23)
        "week_min_listens": get_int("rotation.week.min_listens", 3),
        "week_min_days": get_int("rotation.week.min_days", 2),
    }


def run(save_entries: str | None = None) -> dict[str, dict[str, int]]:
    """Classify everything and write today's snapshots, replacing an earlier run of the same day."""
    timezone = archive_timezone()
    today = datetime.datetime.now(ZoneInfo(timezone)).date()
    plays = plays_by_type(*load_archive())
    result, snapshots = {}, []
    for et in ("track", "artist", "album"):
        new, back = classify(et, plays[et], today, thresholds(et), timezone)
        snapshots += new + back
        result[et] = {"new": len(new), "back": len(back)}
    if save_entries:
        write_entries(plays, today, timezone, save_entries)
    db = get_client()
    db.table("rotation_snapshots").delete().eq("snapshot_date", today.isoformat()).execute()
    for i in range(0, len(snapshots), 500):
        db.table("rotation_snapshots").insert(snapshots[i:i + 500]).execute()
    # Last, so the site keeps showing the previous run until this one is complete.
    db.table("analytics_config").upsert({
        "key": LAST_RUN_KEY, "value": today.isoformat(),
        "description": "Date of the last completed rotation run (written by the daily job)",
    }).execute()
    return result


def write_entries(plays: dict[str, list[dict]], today: datetime.date, timezone: str, path: str) -> None:
    found = [e for et in ("track", "artist") for e in entries(et, plays[et], today, thresholds(et), timezone)]
    Path(path).write_text(json.dumps({"version": 1, "through": today.isoformat(), "entries": found}))


if __name__ == "__main__":
    for et, r in run(sys.argv[1] if len(sys.argv) > 1 else None).items():
        print(f"{et}: new={r['new']}, back={r['back']}")
