"""
Estimated play length and skips. MIRRORS analytics/site/listening-time.ts
(estimateListenDurations, findSkips); analytics/tests/fixtures/skip-cases.json
is run against both, so change them together.

A play counts its track length (submitted, else MusicBrainz, else the average
known length, else 3.5 minutes). Spotify's connection logs the end of a play: it
is cut to the time since the previous play ended. Last.fm logs the start: it is
cut where the next play began. A play found in an imported Spotify history uses
Spotify's own time. A second copy of a play from the other connection runs 0 ms.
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


CLOCK_MS = 10_000          # the two connections' clocks may differ by this much
LATE_END_MS = 15_000       # Spotify reports an end up to this long after Last.fm logged the next start
EARLY_START_MS = 120_000   # Last.fm sometimes logs a start this much too early
PAUSED_MS = 10_800_000     # a song paused halfway may end this much later than it would have


def _via_lastfm(l: dict) -> bool:
    return "lastfm" in (l.get("client") or "").lower()


def _in_order(spans: list[dict]) -> list[dict]:
    """The order things happened: an end reported late goes before the start of the next song."""
    return sorted(spans, key=lambda s: (s["start"] + LATE_END_MS if s["kind"] == "start" else s["end"], s["l"]["id"]))


def _same_song(a: dict, b: dict) -> bool:
    from lib.identity import song_title

    titles = [s["l"].get("track_name") for s in (a, b)]
    return all(titles) and song_title(titles[0]) == song_title(titles[1])


def _find_stray_ends(spans: list[dict]) -> set[str]:
    """Ends reported in the middle of a play: one start, then two ends too close together for two full plays. The last is real."""
    stray: set[str] = set()
    events, start = _in_order(spans), None
    for s, after in zip(events, events[1:] + [None]):
        if s["kind"] == "start":
            start = s
            continue
        unfinished = (start and s["kind"] == "end" and s["known"] and _same_song(start, s)
                      and s["end"] - start["start"] < s["ms"] - LATE_END_MS)
        if (unfinished and after and after["kind"] != "start" and not _via_lastfm(after["l"]) and after["known"]
                and _same_song(s, after) and after["end"] - s["end"] < s["ms"] - LATE_END_MS):
            stray.add(s["l"]["id"])
        else:
            start = None
    return stray


def _find_doubles(spans: list[dict]) -> set[str]:
    """Plays stored once per connection: paired one to one, closest first; the measured or Spotify copy stays."""
    from lib.identity import song_title

    doubles = _find_stray_ends(spans)
    spans = [s for s in spans if s["l"]["id"] not in doubles]
    others: dict[str, list[dict]] = {}
    for s in spans:
        if not _via_lastfm(s["l"]) and s["l"].get("track_name"):
            others.setdefault(song_title(s["l"]["track_name"]), []).append(s)
    pairs = []
    for a in spans:
        if not _via_lastfm(a["l"]) or not a["l"].get("track_name"):
            continue
        for b in others.get(song_title(a["l"]["track_name"]), []):
            if a["kind"] == "measured" and b["kind"] == "measured":
                continue
            if b["start"] - EARLY_START_MS <= a["start"] <= max(b["end"] - CLOCK_MS, b["start"] + CLOCK_MS):
                pairs.append((abs(a["start"] - b["start"]), a["l"]["id"], a, b))
    paired: set[str] = set()
    for _, _, a, b in sorted(pairs, key=lambda p: p[:2]):
        ids = {a["l"]["id"], b["l"]["id"]}
        if ids & paired:
            continue
        paired |= ids
        doubles.add(b["l"]["id"] if a["kind"] == "measured" else a["l"]["id"])

    # Paused halfway, or reported late: a start and a later end of the same song, each without a partner, are one play
    waiting: dict[str, list[dict]] = {}
    for s in _in_order([s for s in spans if s["l"]["id"] not in doubles | paired and s["l"].get("track_name")]):
        starts = waiting.setdefault(song_title(s["l"]["track_name"]), [])
        if s["kind"] == "start":
            starts.append(s)
            continue
        if _via_lastfm(s["l"]) or not starts or s["start"] - starts[-1]["start"] > PAUSED_MS:
            continue
        a = starts.pop()
        doubles.add(a["l"]["id"])
        # Logged as started again before it could have finished: still the same play
        while starts and s["known"] and a["start"] - starts[-1]["start"] < s["ms"] - LATE_END_MS:
            a = starts.pop()
            doubles.add(a["l"]["id"])
    return doubles


def estimate_ms(listens: list[dict], track_durations: dict[str, int | None]) -> dict[str, float]:
    """Estimated milliseconds per play id. `listens` must be the whole archive."""
    def measured(l: dict) -> float | None:
        return float(l["measured_ms"]) if l.get("measured_ts") and l.get("measured_ms") is not None else None

    def known(l: dict) -> int | None:
        d = l.get("duration_ms") if (l.get("duration_ms") or 0) > 0 else None
        if d is None and l.get("recording_mbid"):
            d = track_durations.get(l["recording_mbid"])
        return d if d and d > 0 else None

    lengths = [d for d in (known(l) for l in listens if measured(l) is None) if d]
    fallback = int(sum(lengths) / len(lengths) + 0.5) if lengths else DEFAULT_TRACK_MS
    spans = []
    for l in listens:
        real = measured(l)
        ms = real if real is not None else known(l) or fallback
        at = _instant(l["measured_ts"] if real is not None else l["listened_at"]).timestamp() * 1000
        if real is None and _via_lastfm(l):
            spans.append({"l": l, "start": at, "end": at + ms, "ms": ms, "known": known(l) is not None, "kind": "start"})
        else:
            spans.append({"l": l, "start": at - ms, "end": at, "ms": ms, "known": real is not None or known(l) is not None, "kind": "measured" if real is not None else "end"})

    doubles = _find_doubles(spans)
    ordered = _in_order([s for s in spans if s["l"]["id"] not in doubles])
    out: dict[str, float] = {i: 0 for i in doubles}
    prev = None
    for i, s in enumerate(ordered):
        ms, end = s["ms"], s["end"]
        if s["kind"] == "start":
            if i + 1 < len(ordered):
                n = ordered[i + 1]
                until = n["start"] if n["start"] >= s["start"] else n["end"]
                ms = min(ms, max(0, until - s["start"]))
            end = s["start"] + ms
        elif s["kind"] == "end" and prev is not None:
            ms = min(ms, max(0, s["end"] - prev))
        out[s["l"]["id"]] = ms
        prev = end if prev is None else max(prev, end)
    return out


def find_skips(listens: list[dict], track_durations: dict[str, int | None], min_ms: int = MIN_LISTEN_MS) -> set[str]:
    """Ids of plays that ran under `min_ms`. `listens`: every play, every source."""
    return {i for i, ms in estimate_ms(listens, track_durations).items() if ms < min_ms}
