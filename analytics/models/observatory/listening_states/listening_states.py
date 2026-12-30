"""
Listening States. Version 2: archetypal analysis of listening sessions.

THE QUESTION
    Which dimensions characterise the way I engage with music, and how do they change?

WHAT IS DESCRIBED
    A session: music without a silence of more than half an hour, of five plays or more.
    Only HOW it was heard is measured (FEATURES), never who was playing or when. All seven
    measurements can be made from Spotify's export and from ListenBrainz alike.

THE MODEL
    Four archetypes: extremes, each a mixture of real sessions. Every session is a mixture of
    the four, in shares that add up to 1. They are reference points along a continuous
    spectrum. They are not types of session, and no session is put into one.

KEEPING THE YEARS COMPARABLE
    The archetypes, the scale of the features and the limit for "does not fit" are learned once,
    from everything up to LEARN_UNTIL, and then frozen. They are kept with the result, in private
    storage, and read back by the next run, so finished years do not change when new plays arrive.
    Before LEARN_UNTIL has passed they are provisional and learned again in every run.
    To make a new version on purpose: raise VERSION and LEARN_UNTIL. All years are then recalculated.

NOTICING SOMETHING NEW
    By definition 5% of ordinary sessions do not fit the frozen archetypes. A quarter with clearly
    more sets off an alarm. One is a reason to look, two in a row are a reason for a new version.

BESIDE THE MODEL
    Album playing and repeats are counted directly. These numbers never depend on a version.

VALIDATION
    - The same archetypes from separate halves of the weeks, and without the most unusual sessions.
    - A hidden feature of an unseen session is told from the others better than by the average.
    - Three factors, a different method, see the same differences between sessions.
    - Known archetypes are recovered from invented sessions.

The experiments behind these choices are in listening_states_exploration.ipynb, sections 9 to 12.

Run from analytics/models:
    python -m observatory.listening_states.listening_states [result.json]
"""
from __future__ import annotations

import datetime
import json
import sys
from bisect import bisect_left
from collections import Counter, defaultdict
from itertools import permutations
from math import comb
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

from ..contracts import VERSIONS, ArchetypesResult, Definition, Music, Period, check_envelope

FEATURE = "listening_states"
STORED = "listening_sessions.json"             # its file in private storage. The weekly model was in listening_states.json
VERSION = 1                                    # of the archetypes, see KEEPING THE YEARS COMPARABLE
LEARN_UNTIL = datetime.date(2026, 12, 31)

SILENCE = 30 * 60     # seconds without music that end a session
FEWEST = 5            # plays a session needs before it says anything about habits
WARMUP = 90           # days at the start in which everything still looks new
DAY = 86_400

FEATURES = ["New songs", "New artists", "Known songs", "Known artists", "Heavy rotation", "Artist variety", "Album in order"]
SHARES = [0, 1, 5, 6]  # the features between 0 and 1, see prepare()

# Archetype ID: (name, description). Which archetype gets which ID follows from its profile, see name_archetypes()
NAMES = {
    "selection": ("Selection", "Many different artists, already known, and not what was on repeat that week."),
    "rotation": ("Rotation", "Songs and artists heard often in the last days and months."),
    "discovery": ("Discovery", "Songs and artists heard for the first time."),
    "immersion": ("Immersion", "Few artists, with albums played in order."),
}
IDS = list(NAMES)
K = len(IDS)

STARTS = 8            # random starting points; the best result is kept
FACTORS = 3
UNUSUAL = 0.05        # share of ordinary sessions that do not fit, by definition
ALARM = 2.5           # standard errors above UNUSUAL that set off the alarm
FEWEST_IN_QUARTER = 30
RESAMPLES = 1000
MOSTLY = 0.5          # share of an archetype above which a session is not mixed; share of plays in order that makes an album session
FEWEST_DAYS = 3       # days on which an artist or album must have been heard to be named
AVERAGE_MINUTES = 120 # of ordinary listening, added before two shares are compared, so that a few plays cannot look like a strong link
FEWEST_SESSIONS = 300


# ─── Step 1: sessions, and how each was heard ────────────────────────────────

def moment(text: str) -> float:
    at = datetime.datetime.fromisoformat(text.replace("Z", "+00:00"))
    return (at if at.tzinfo else at.replace(tzinfo=datetime.timezone.utc)).timestamp()


def span(l: dict) -> tuple[float, float]:
    """When a play began and ended. The clock rules of lib.listening_time: Last.fm logs the start, all others the end."""
    seconds = l["ms"] / 1000
    if not l.get("measured_ts") and "lastfm" in (l.get("client") or "").lower():
        start = moment(l["listened_at"])
        return start, start + seconds
    end = moment(l.get("measured_ts") or l["listened_at"])
    return end - seconds, end


def without_strays(plays: list[dict]) -> list[dict]:
    """A few plays from years before the archive really begins would use up the warm-up."""
    begin = 0
    for i in range(1, len(plays)):
        if i >= 50:
            break
        if plays[i]["start"] - plays[i - 1]["end"] > WARMUP * DAY:
            begin = i
    return plays[begin:]


def different_among_five(names: list[str]) -> float:
    """Different artists to expect among five random plays. A long session does not look varied only because it is long."""
    n = len(names)
    return sum(1 - comb(n - c, 5) / comb(n, 5) for c in Counter(names).values())


def sessions_of(listens: list[dict], credits: list[dict], timezone: str) -> list[dict]:
    """Every session with FEWEST plays or more after the warm-up. `listens` have been through lib.identity."""
    zone, lead = ZoneInfo(timezone), {}
    for c in credits:
        if c["role"] == "primary":
            lead.setdefault(c["listen_id"], c["artist_key"])
    plays = []
    for l in listens:
        start, end = span(l)
        plays.append({"id": l["id"], "start": start, "end": end, "minutes": l["ms"] / 60_000, "measured": bool(l.get("measured_ts")), "title": l["track_name"], "artist": l["artist_name"], "record": l.get("album_name"), "song": l["song_key"], "album": l["album_key"], "lead": lead.get(l["id"]) or l["artist_name"].lower()})
    plays = without_strays(sorted(plays, key=lambda p: (p["end"], p["id"])))
    if not plays:
        return []

    grouped, latest = [], None
    for p in plays:
        if latest is None or p["start"] - latest > SILENCE:
            grouped.append([])
        grouped[-1].append(p)
        latest = p["end"] if latest is None else max(latest, p["end"])

    starts = {"song": defaultdict(list), "lead": defaultdict(list)}
    for p in plays:
        for kind, times in starts.items():
            times[p[kind]].append(p["start"])
    for times in starts.values():
        for t in times.values():
            t.sort()

    def earlier(kind: str, key: str, opened: float, days: int | None = None) -> int:
        """Plays before the session opened. It looks only backwards, and never at the session itself."""
        t = starts[kind][key]
        return bisect_left(t, opened) - (bisect_left(t, opened - days * DAY) if days else 0)

    local = lambda at: datetime.datetime.fromtimestamp(at, zone).date()
    first_day, out = local(min(p["start"] for p in plays)) + datetime.timedelta(days=WARMUP), []
    for played in grouped:
        opened = min(p["start"] for p in played)
        day, n = local(opened), len(played)
        if n < FEWEST or day < first_day:
            continue
        in_order = sum(b["album"] is not None and b["album"] == a["album"] and b["song"] != a["song"] for a, b in zip(played, played[1:]))
        out.append({
            "opened": opened, "day": day, "week": day - datetime.timedelta(days=day.weekday()), "plays": played,
            "repeats": n - len({p["song"] for p in played}), "in_order": in_order,
            "x": [
                sum(earlier("song", p["song"], opened) == 0 for p in played) / n,
                sum(earlier("lead", p["lead"], opened) == 0 for p in played) / n,
                float(np.mean([np.log1p(earlier("song", p["song"], opened, 90)) for p in played])),
                float(np.mean([np.log1p(earlier("lead", p["lead"], opened, 90)) for p in played])),
                float(np.mean([np.log1p(earlier("song", p["song"], opened, 7)) for p in played])),
                different_among_five([p["lead"] for p in played]),
                in_order / (n - 1),
            ],
            # The same seven in units anybody can read, only for explaining: the model never sees them
            "plain": [
                sum(earlier("song", p["song"], opened) == 0 for p in played) / n,
                sum(earlier("lead", p["lead"], opened) == 0 for p in played) / n,
                float(np.median([earlier("song", p["song"], opened, 90) for p in played])),
                float(np.median([earlier("lead", p["lead"], opened, 90) for p in played])),
                sum(earlier("song", p["song"], opened, 7) > 0 for p in played) / n,
                different_among_five([p["lead"] for p in played]),
                in_order / (n - 1),
            ],
        })
    return sorted(out, key=lambda s: s["opened"])


def prepare(x: np.ndarray) -> np.ndarray:
    """Shares are stretched near 0 and 1, so that a few extreme sessions weigh less."""
    x = np.array(x, dtype=float).reshape(-1, len(FEATURES))
    x[:, 5] = (x[:, 5] - 1) / 4                # 1 to 5 artists among five plays
    x[:, SHARES] = np.arcsin(np.sqrt(np.clip(x[:, SHARES], 0, 1)))
    return x


def scale_of(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return x.mean(axis=0), np.maximum(x.std(axis=0, ddof=1), 1e-6)


# ─── Step 2: archetypal analysis (Cutler and Breiman, 1994) ──────────────────

def mixture(x: np.ndarray, archetypes: np.ndarray) -> np.ndarray:
    """Each session as the mixture of the archetypes nearest to it. Exact: every combination is tried, and the best without a negative share wins."""
    k, n = len(archetypes), len(x)
    inner, toward = archetypes @ archetypes.T, x @ archetypes.T
    best, out = np.full(n, np.inf), np.zeros((n, k))
    for code in range(1, 2 ** k):
        on = [j for j in range(k) if code >> j & 1]
        q = len(on)
        system = np.ones((q + 1, q + 1))
        system[:q, :q], system[q, q] = inner[np.ix_(on, on)] + 1e-9 * np.eye(q), 0
        try:
            solved = np.linalg.inv(system)
        except np.linalg.LinAlgError:
            continue
        share = np.column_stack([toward[:, on], np.ones(n)]) @ solved[:, :q]
        cost = ((share @ inner[np.ix_(on, on)]) * share).sum(axis=1) - 2 * (share * toward[:, on]).sum(axis=1)
        take = (share >= -1e-9).all(axis=1) & (cost < best - 1e-12)
        best[take] = cost[take]
        out[take] = 0
        out[np.ix_(take, on)] = np.maximum(share[take], 0)
    return out


def nearest_mixture(target: np.ndarray, points: np.ndarray) -> np.ndarray:
    """The point nearest to `target` that is a mixture of real `points` (Lawson and Hanson's active sets, with a heavy extra row so that the shares add up to 1)."""
    heavy = 50.0
    e = np.vstack([points.T, np.full(len(points), heavy)])
    gram, g = e.T @ e, e.T @ np.append(target, heavy)
    share, on = np.zeros(len(points)), []
    for _ in range(200):
        pull = g - gram[:, on] @ share[on]
        pull[on] = -np.inf
        j = int(pull.argmax())
        if pull[j] < 1e-6 * heavy:
            break
        on.append(j)
        while on:
            v = np.linalg.solve(gram[np.ix_(on, on)] + 1e-9 * np.eye(len(on)), g[on])
            if (v > 0).all():
                share[on] = v
                break
            now = share[on]
            step = min(now[i] / (now[i] - v[i]) for i in range(len(on)) if v[i] <= 0)
            share[on] = now + step * (v - now)
            gone = [i for i in on if share[i] <= 1e-12]
            share[gone] = 0
            on = [i for i in on if i not in gone]
    return share @ points / share.sum()


def fit(x: np.ndarray, k: int, rng, starts: int = STARTS, steps: int = 60) -> np.ndarray:
    """k archetypes, one per row. Only outlying sessions can carry one, so only those are looked at."""
    seen = (x @ rng.normal(size=(x.shape[1], 400))).argmax(axis=0)
    far = x[np.unique(np.concatenate([seen, x.argmax(axis=0), x.argmin(axis=0)]))]
    best, least = None, np.inf
    for _ in range(starts):
        z = far[[rng.integers(len(far))]]
        while len(z) < k:                      # begin far apart
            d = np.linalg.norm(far[:, None] - z[None], axis=2)
            z = np.vstack([z, far[(d.sum(axis=1) * (d.min(axis=1) > 1e-9) * rng.uniform(0.6, 1, len(far))).argmax()]])
        share, before = mixture(x, z), np.inf
        for _ in range(steps):
            for j in range(k):
                weight = share[:, j]
                if (weight ** 2).sum() < 1e-9:
                    continue
                others = [i for i in range(k) if i != j]
                z[j] = nearest_mixture(weight @ (x - share[:, others] @ z[others]) / (weight ** 2).sum(), far)
            share = mixture(x, z)
            left = ((x - share @ z) ** 2).sum()
            if before - left < 1e-5 * left:
                break
            before = left
        if left < least:
            best, least = z.copy(), left
    return best


def name_archetypes(z: np.ndarray) -> np.ndarray:
    """The rows of z in the order of IDS: the most album playing, the most new artists, the most heavy rotation, and the one that remains."""
    row, free = {}, list(range(len(z)))
    for name, feature in (("immersion", "Album in order"), ("discovery", "New artists"), ("rotation", "Heavy rotation")):
        row[name] = max(free, key=lambda i: z[i, FEATURES.index(feature)])
        free.remove(row[name])
    row["selection"] = free[0]
    return z[[row[i] for i in IDS]]


def outside(x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """How far each session lies from the nearest mixture of the archetypes."""
    return np.linalg.norm(x - mixture(x, z) @ z, axis=1)


def folds(weeks: list[datetime.date], n: int, rng) -> np.ndarray:
    """Stretches of four weeks stay together, so that no session is judged with help from the days around it."""
    block = np.array([w.toordinal() // 28 for w in weeks])
    names = np.unique(block)
    of = dict(zip(names, rng.permutation(np.arange(len(names)) % n)))
    return np.array([of[b] for b in block])


def learn(sessions: list[dict], provisional: bool) -> Definition:
    rng = np.random.default_rng(VERSION)
    raw = prepare([s["x"] for s in sessions])
    middle, spread = scale_of(raw)
    x = (raw - middle) / spread
    z = name_archetypes(fit(x, K, rng))
    # The limit comes from sessions that the archetypes had not seen
    part, unseen = folds([s["week"] for s in sessions], 5, rng), np.zeros(len(x))
    for f in range(5):
        unseen[part == f] = outside(x[part == f], fit(x[part != f], K, rng, 4))
    return {
        "version": VERSION, "provisional": provisional, "learned_from": sessions[0]["day"].isoformat(), "learned_until": sessions[-1]["day"].isoformat(), "sessions": len(sessions),
        "features": FEATURES, "middle": middle.tolist(), "spread": spread.tolist(), "archetypes": z.tolist(), "limit": float(np.quantile(unseen, 1 - UNUSUAL)),
    }


def definition_for(sessions: list[dict], today: datetime.date, previous: dict | None) -> Definition:
    """The frozen archetypes of the last run, or new ones when there are none for this VERSION."""
    old = (previous or {}).get("definition")
    if old and old["version"] == VERSION and not old["provisional"]:
        if old["features"] != FEATURES:
            raise ValueError("The features changed: raise VERSION to learn new archetypes")
        return old
    if old and old["version"] > VERSION:
        raise ValueError("The stored archetypes are newer than this script")
    return learn([s for s in sessions if s["day"] <= LEARN_UNTIL], provisional=today <= LEARN_UNTIL)


# ─── Step 3: can it be trusted? ──────────────────────────────────────────────

def agreement(a: np.ndarray, b: np.ndarray) -> float:
    """Do two sets of archetypes see the same? The correlation of their shares, for the pair that agrees least."""
    k = a.shape[1]
    r = np.nan_to_num(np.corrcoef(a.T, b.T)[:k, k:])
    best = max(permutations(range(k)), key=lambda p: sum(r[i, j] for i, j in enumerate(p)))
    return float(min(r[i, j] for i, j in enumerate(best)))


def told(x: np.ndarray, z: np.ndarray) -> float:
    """Each feature is hidden in turn and told from the others. 1: perfect, 0: no better than the average."""
    guess = np.empty_like(x)
    for j in range(x.shape[1]):
        rest = [i for i in range(x.shape[1]) if i != j]
        guess[:, j] = mixture(x[:, rest], z[:, rest]) @ z[:, j]
    return float(1 - ((x - guess) ** 2).sum() / ((x - x.mean(axis=0)) ** 2).sum())


def factor_scores(x: np.ndarray, k: int = FACTORS, rounds: int = 1000) -> np.ndarray:
    """Factor analysis by maximum likelihood (EM). It asks what the features have in common, and knows nothing of archetypes."""
    s = np.cov(x.T)
    value, vector = np.linalg.eigh(s)
    load, noise = vector[:, -k:] * np.sqrt(value[-k:]), np.diag(s) * 0.5
    for _ in range(rounds):
        back = load.T @ np.linalg.inv(load @ load.T + np.diag(noise))
        spread = np.eye(k) - back @ load + back @ s @ back.T
        load = s @ back.T @ np.linalg.inv(spread)
        noise = np.maximum(np.diag(s - load @ back @ s), 0.01 * np.diag(s))
    return (x - x.mean(axis=0)) @ (load.T @ np.linalg.inv(load @ load.T + np.diag(noise))).T


def explained_by(y: np.ndarray, scores: np.ndarray) -> float:
    design = np.column_stack([np.ones(len(scores)), scores])
    left = y - design @ np.linalg.lstsq(design, y, rcond=None)[0]
    return float(1 - left.var() / max(y.var(), 1e-12))


def check(name: str, value: float, required: float) -> dict:
    return {"name": name, "value": round(float(value), 3), "required": required, "passed": bool(value >= required)}


def validate(sessions: list[dict], d: Definition) -> dict:
    """On the sessions the archetypes were learned from, so that the answer stays the same while they are frozen."""
    rng = np.random.default_rng(100 + VERSION)
    mine = [s for s in sessions if d["learned_from"] <= s["day"].isoformat() <= d["learned_until"]]
    raw, weeks, z = prepare([s["x"] for s in mine]), [s["week"] for s in mine], np.array(d["archetypes"])
    x = (raw - d["middle"]) / d["spread"]
    shares = mixture(x, z)

    def elsewhere(train: np.ndarray, starts: int = 4) -> tuple[np.ndarray, np.ndarray]:
        """Archetypes learned from some of the sessions, with a scale of their own, and all sessions on that scale."""
        middle, spread = scale_of(raw[train])
        y = (raw - middle) / spread
        return y, fit(y[train], K, rng, starts)

    halves = []
    for _ in range(4):
        half = folds(weeks, 2, rng) == 0
        halves.append(agreement(mixture(*elsewhere(half)), mixture(*elsewhere(~half))))
    distance = np.einsum("ij,jk,ik->i", x - x.mean(axis=0), np.linalg.inv(np.cov(x.T)), x - x.mean(axis=0))
    ordinary = agreement(shares, mixture(*elsewhere(distance <= np.quantile(distance, 0.95))))
    part, hidden = folds(weeks, 5, rng), []
    for f in range(5):
        y, w = elsewhere(part != f)
        hidden.append(told(y[part == f], w))
    scores = factor_scores(x)
    invented = rng.dirichlet(np.full(K, 0.6), 1000)
    made = invented @ z + rng.normal(scale=0.3, size=(1000, len(FEATURES)))
    checks = [
        check("Same archetypes from separate halves of the weeks", min(halves), 0.8),
        check("Same archetypes without the most unusual sessions", ordinary, 0.8),
        check("A hidden feature told in unseen weeks", np.mean(hidden), 0.2),
        check("Three factors see the same differences", min(explained_by(shares[:, j], scores) for j in range(K)), 0.6),
        check("Known archetypes recovered from invented sessions", agreement(invented, mixture(made, fit(made, K, rng, 4))), 0.9),
    ]
    return {"passed": all(c["passed"] for c in checks), "checks": checks}


# ─── Step 4: the result ──────────────────────────────────────────────────────

def quarter_of(day: datetime.date) -> datetime.date:
    return datetime.date(day.year, 3 * ((day.month - 1) // 3) + 1, 1)


def resampled(shares: np.ndarray, weeks: list[datetime.date], rng) -> np.ndarray:
    """The average shares in RESAMPLES imagined versions of the period. Whole weeks are drawn, because sessions of one week are alike."""
    names, at = np.unique([w.toordinal() for w in weeks], return_inverse=True)
    total, count = np.zeros((len(names), shares.shape[1])), np.bincount(at)
    np.add.at(total, at, shares)
    drawn = rng.multinomial(len(names), np.full(len(names), 1 / len(names)), RESAMPLES)
    return drawn @ total / (drawn @ count)[:, None]


def standing_out(sessions: list[dict], shares: np.ndarray, credited: dict, names: dict, records: dict) -> list[Music]:
    """Per archetype, the artists and albums that take more of its time than of all the time in these sessions.

    A session that is 60% Rotation gives 60% of its minutes to Rotation. `times` is how many times larger the
    share is than usual; with AVERAGE_MINUTES of ordinary listening mixed in, little listening stays close to 1."""
    amounts = {"artists": defaultdict(lambda: np.zeros(K)), "albums": defaultdict(lambda: np.zeros(K))}
    days, heard, total = defaultdict(set), defaultdict(set), np.zeros(K)
    for n, (s, share) in enumerate(zip(sessions, shares)):
        for p in s["plays"]:
            given = p["minutes"] * share
            total += given
            for a, part in credited[p["id"]]:
                amounts["artists"][a] += given * part
                days[a].add(s["day"])
                heard[a].add(n)
            if p["album"]:
                amounts["albums"][p["album"]] += given
                days[p["album"]].add(s["day"])
                heard[p["album"]].add(n)
    out: list[Music] = []
    for j in range(K):
        found = {}
        for kind, of in amounts.items():
            rows = []
            for key, v in of.items():
                here, usual = v[j] / max(total[j], 1e-9), v.sum() / total.sum()
                if here > usual and len(days[key]) >= FEWEST_DAYS:
                    times = (v[j] + AVERAGE_MINUTES * usual) / (total[j] + AVERAGE_MINUTES) / usual
                    rows.append((usual - here, str(key), {"share": round(float(here), 4), "usual": round(float(usual), 4), "times": round(float(times), 2), "sessions": len(heard[key]), "image_url": None}, key))
            found[kind] = [(key, row) for _, _, row, key in sorted(rows, key=lambda x: x[:2])[:6]]
        out.append({"artists": [{"name": names[key], **row} for key, row in found["artists"]],
                    "albums": [{"name": records[key][0], "artist_name": records[key][1], **row} for key, row in found["albums"]]})
    return out


def mostly_album(s: dict) -> bool:
    return s["in_order"] >= MOSTLY * (len(s["plays"]) - 1)


def build(listens: list[dict], credits: list[dict], timezone: str, today: datetime.date, previous: dict | None = None) -> tuple[ArchetypesResult, dict, list[dict]]:
    """The result, its validation, and every session on its own for the explorer.

    `genres` stays empty here: they are worked out on the site (analytics/site/eras/taxonomy.ts), so
    data/jobs/observatory.ts fills it in from the sessions (analytics/site/observatory/behaviour.ts)."""
    sessions = sessions_of(listens, credits, timezone)
    if len(sessions) < FEWEST_SESSIONS:
        raise ValueError(f"Fewer than {FEWEST_SESSIONS} sessions: too few to look for archetypes")
    d = definition_for(sessions, today, previous)
    validation = validate(sessions, d)
    z, rng = np.array(d["archetypes"]), np.random.default_rng(0)
    x = (prepare([s["x"] for s in sessions]) - d["middle"]) / d["spread"]
    shares, unfit = mixture(x, z), outside(x, z) > d["limit"]
    rounded = lambda v, n=3: [round(float(a), n) for a in v]
    ranges = lambda middle, low, high: [{"share": m, "low": lo, "high": hi} for m, lo, hi in zip(rounded(middle), rounded(low), rounded(high))]
    names = {c["artist_key"]: c["artist_name"] for c in credits}
    records = {p["album"]: (p["record"], names.get(p["lead"], p["artist"])) for s in sessions for p in s["plays"] if p["album"]}
    credited = defaultdict(list)
    for c in credits:
        credited[c["listen_id"]].append((c["artist_key"], c["share"]))

    def groups(key) -> list[tuple]:
        found = defaultdict(list)
        for i, s in enumerate(sessions):
            found[key(s)].append(i)
        return sorted(found.items())

    def period(name: str, i: list[int]) -> tuple[Period, np.ndarray]:
        mine = [sessions[j] for j in i]
        drawn = resampled(shares[i], [s["week"] for s in mine], rng)
        plays, first, last = sum(len(s["plays"]) for s in mine), mine[0]["day"], mine[-1]["day"]
        partial = name != "all" and (first > datetime.date(first.year, 1, 14) or today.year == last.year)
        return {
            "id": name, "start": first.isoformat(), "end": last.isoformat(), "partial": partial, "sessions": len(i),
            "minutes": round(sum(p["minutes"] for s in mine for p in s["plays"])), "mixed": round(float((shares[i].max(axis=1) <= MOSTLY).mean()), 3),
            "shares": ranges(shares[i].mean(axis=0), *np.quantile(drawn, [0.025, 0.975], axis=0)),
            "album_plays": round(sum(s["in_order"] for s in mine) / (plays - len(mine)), 4), "album_sessions": sum(map(mostly_album, mine)),
            "repeated_plays": round(sum(s["repeats"] for s in mine) / plays, 4), "music": standing_out(mine, shares[i], credited, names, records),
        }, drawn

    years = [period(str(year), i) for year, i in groups(lambda s: s["day"].year)]
    changes = []
    for (a, one), (b, two) in zip(years, years[1:]):
        exact = [q["share"] - p["share"] for p, q in zip(a["shares"], b["shares"])]
        changes.append({"before": a["id"], "after": b["id"], "shares": ranges(exact, *np.quantile(two - one, [0.025, 0.975], axis=0))})
    quarters = []
    for quarter, i in groups(lambda s: quarter_of(s["day"])):
        limit = UNUSUAL + ALARM * np.sqrt(UNUSUAL * (1 - UNUSUAL) / len(i))
        quarters.append({"quarter": quarter.isoformat(), "sessions": len(i), "shares": rounded(shares[i].mean(axis=0)), "unfit": round(float(unfit[i].mean()), 3), "limit": round(float(limit), 3),
                         "alarm": bool(len(i) >= FEWEST_IN_QUARTER and unfit[i].mean() > limit)})
    begin = min(p["start"] for p in sessions[0]["plays"])
    ever = sum(l["ms"] / 60_000 for l in listens if span(l)[0] >= begin)

    plain = np.array([s["plain"] for s in sessions])
    zone, told_apart, each = ZoneInfo(timezone), Counter(), []
    local = lambda at: datetime.datetime.fromtimestamp(at, zone).strftime("%Y-%m-%dT%H:%M")
    for i, s in enumerate(sessions):
        told_apart[s["day"]] += 1
        each.append({
            "id": f"{s['day'].isoformat()}-{told_apart[s['day']]}", "start": local(s["opened"]), "span": round((max(p["end"] for p in s["plays"]) - s["opened"]) / 60),
            "week": s["week"].isoformat(), "shares": rounded(shares[i]), "z": rounded(x[i], 2), "fits": not unfit[i], "album": round(s["in_order"] / (len(s["plays"]) - 1), 3),
            "measured": all(p["measured"] for p in s["plays"]),
            "tracks": [{"at": local(p["start"])[11:], "title": p["title"], "artist": p["artist"], "lead": names.get(p["lead"], p["artist"]), "album": p["record"], "minutes": round(p["minutes"], 2),
                        "credits": [[names[a], part] for a, part in credited[p["id"]]]} for p in s["plays"]],
        })
    return {
        "definition": d,
        "archetypes": [{"archetype_id": a, "label": NAMES[a][0], "description": NAMES[a][1], "profile": [{"feature": f, "z": round(float(v), 2)} for f, v in zip(FEATURES, z[j])]} for j, a in enumerate(IDS)],
        "typical": {"average": rounded(plain.mean(axis=0), 2), "archetypes": [{"sessions": int(own.sum()), "values": rounded(plain[own].mean(axis=0), 2) if own.any() else None} for own in (shares > MOSTLY).T]},
        "covered": round(sum(p["minutes"] for s in sessions for p in s["plays"]) / ever, 3),
        "periods": [period("all", list(range(len(sessions))))[0], *(p for p, _ in years)],
        "months": [{"month": m, "sessions": len(i), "shares": rounded(shares[i].mean(axis=0))} for m, i in groups(lambda s: s["day"].isoformat()[:7])],
        "quarters": quarters, "changes": changes, "genres": [],
    }, validation, each


def run() -> dict:
    """Describe the archive. Saves nothing."""
    from lib.attribution import load_archive
    from lib.config import archive_timezone
    from lib.identity import identify

    from ..musical_universe.musical_universe import saved

    timezone, now = archive_timezone(), datetime.datetime.now(datetime.timezone.utc)
    listens, credits = load_archive()
    listens = identify(listens, credits)
    today = now.astimezone(ZoneInfo(timezone)).date()
    result, validation, sessions = build(listens, credits, timezone, today, (saved("observatory", STORED) or {}).get("result"))
    envelope = {
        "schema_version": VERSIONS[FEATURE], "feature": FEATURE, "simulated": False, "generated_at": now.isoformat(),
        "data_start": result["periods"][0]["start"], "data_end": result["periods"][0]["end"],
        "model": {"name": "Archetypal analysis", "version": f"2.{result['definition']['version']}"},
        "validation": validation, "result": result,
    }
    if found := check_envelope(envelope):
        raise ValueError(f"The result does not fit the schema: {found[:5]}")
    return {**envelope, "sessions": sessions}   # not part of the published result: the job stores them in files of their own


if __name__ == "__main__":
    out = run()
    for c in out["validation"]["checks"]:
        print("PASS" if c["passed"] else "FAIL", c["name"], c["value"], "(needs", c["required"], ")")
    r = out["result"]
    d = r["definition"]
    print(f"\nArchetypes {d['version']}{' (provisional)' if d['provisional'] else ''}, from {d['sessions']} sessions between {d['learned_from']} and {d['learned_until']}")
    for j, a in enumerate(r["archetypes"]):
        print(f"\n{a['label']}. {a['description']}")
        print("  ", ", ".join(f"{p['feature']} {p['z']:+.1f}" for p in a["profile"]))
        for p in r["periods"]:
            m = p["music"][j]
            print("  ", p["id"], ", ".join(f"{n['name']} {n['times']:.1f}x" for n in m["artists"][:3]), "|", ", ".join(f"{n['name']} {n['times']:.1f}x" for n in m["albums"][:3]))
    print()
    for p in r["periods"]:
        print(p["id"], p["sessions"], "sessions:", ", ".join(f"{a} {s['share']:.0%} ({s['low']:.0%} to {s['high']:.0%})" for a, s in zip(IDS, p["shares"])),
              f"| no majority {p['mixed']:.0%} | albums {p['album_plays']:.1%} of plays, {p['album_sessions']} sessions | repeats {p['repeated_plays']:.1%}")
    for c in r["changes"]:
        print(c["before"], "to", c["after"], ", ".join(f"{a} {100 * s['share']:+.1f} ({100 * s['low']:+.1f} to {100 * s['high']:+.1f})" for a, s in zip(IDS, c["shares"])))
    print("average session", r["typical"]["average"])
    for a, t in zip(IDS, r["typical"]["archetypes"]):
        print(a, t["sessions"], "sessions above half:", t["values"])
    for q in r["quarters"]:
        print(q["quarter"], q["sessions"], f"do not fit {q['unfit']:.1%} (alarm at {q['limit']:.1%})", "ALARM" if q["alarm"] else "")
    print(f"{len(out['sessions'])} sessions hold {r['covered']:.0%} of the listening time since {out['data_start']}")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(out))
