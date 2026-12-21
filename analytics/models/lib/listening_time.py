"""
Estimated play length and skips. MIRRORS analytics/site/listening-time.ts
(estimateListenDurations, findSkips); analytics/tests/fixtures/skip-cases.json
is run against both, so change them together.

A play counts its track length (submitted, else MusicBrainz, else the average
known length, else 3.5 minutes), cut to the time since the previous play ended.
A play that ran under the minimum (30 s, as in Spotify Wrapped) is a skip: not a
listen. The first play after a break cannot be measured and counts.
"""
from __future__ import annotations

import datetime

DEFAULT_TRACK_MS = 210_000
MIN_LISTEN_MS = 30_000
MIN_LISTEN_KEY = "listens.min_ms_played"


def _instant(value) -> datetime.datetime:
    when = value if isinstance(value, datetime.datetime) else datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return when if when.tzinfo else when.replace(tzinfo=datetime.timezone.utc)


def estimate_ms(listens: list[dict], track_durations: dict[str, int | None]) -> dict[str, int]:
    """Estimated milliseconds per play id. `listens` must be the whole archive."""
    ordered = sorted(listens, key=lambda l: _instant(l["listened_at"]))

    def known(l: dict) -> int | None:
        d = l.get("duration_ms") if (l.get("duration_ms") or 0) > 0 else None
        if d is None and l.get("recording_mbid"):
            d = track_durations.get(l["recording_mbid"])
        return d if d and d > 0 else None

    lengths = [d for d in (known(l) for l in ordered) if d]
    fallback = int(sum(lengths) / len(lengths) + 0.5) if lengths else DEFAULT_TRACK_MS
    out: dict[str, int] = {}
    prev = None
    for l in ordered:
        ms = known(l) or fallback
        end = _instant(l["listened_at"])
        if prev is not None:
            gap = (end - prev).total_seconds() * 1000
            if 0 <= gap < ms:
                ms = gap
        prev = end
        out[l["id"]] = ms
    return out


def find_skips(listens: list[dict], track_durations: dict[str, int | None], min_ms: int = MIN_LISTEN_MS) -> set[str]:
    """Ids of plays that ran under `min_ms`. `listens`: every play, every source."""
    return {i for i, ms in estimate_ms(listens, track_durations).items() if ms < min_ms}
