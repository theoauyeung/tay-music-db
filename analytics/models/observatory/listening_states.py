"""
Listening States. Version 1: a Gaussian hidden Markov model of weeks.

THE QUESTION
    Does listening keep returning to a few recognisable modes?

WHAT DESCRIBES A WEEK
    How music was heard, never who was playing: see FEATURES and week_table().

THE MODEL
    Every full week belongs to one hidden state, and the state of one week affects
    the next. Each state has its own average and spread for every feature. With so few
    weeks, spreads are pulled a little towards the archive's own (PULL).

HOW MANY STATES
    Learned: two to five are tried. Those that come back from other starting points and
    recur are kept, and the one that describes unseen weeks best is chosen. The last
    run's number stays unless another is clearly better, so the page does not flicker.

VALIDATION
    - The same states from other random starting points, and with weeks left out.
    - Unseen weeks described better than by one average state, and better than by a
      Gaussian mixture, which is the same model blind to the order of weeks.
    - Known states recovered from simulated weeks.
    - Every state has come back at least three times.

NAMES
    States are named by hand, in NAMES, only after they have been found. An ID stays with
    its state when the model is fitted again, because states are matched to the last run's.

Run from analytics/models:
    python -m observatory.listening_states [result.json]
"""
from __future__ import annotations

import datetime
import json
import sys
from collections import Counter, defaultdict
from itertools import permutations
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

from .contracts import StatesResult, check_envelope

FEATURE = "listening_states"

# State ID: (name, description). Written by hand.
NAMES: dict[str, tuple[str, str | None]] = {
    "s1": ("Obsession", "A few artists and a lot of repeats, often late at night."),
    "s2": ("After Hours", "A wider mix of artists, more late nights and few mornings."),
    "s3": ("Routine", "Many different artists, more mornings and few late nights."),
    "s4": ("Discovery", "Albums played in order, and more artists heard for the first time."),
    "s5": ("Quiet", "The least music, in short sittings."),
}

FEATURES = ["Listening time", "Variety of artists", "Repeated songs", "New artists", "Albums in order", "Length of sittings", "Late nights", "Mornings"]
SILENCE = 30 * 60   # seconds without music that end a sitting
WARMUP = 4          # weeks in which every artist still looks new, used only to learn who is known
SHORTEST = 60       # minutes a week needs before it says anything about habits
COUNTS = (2, 3, 4, 5)
STARTS = 12         # random starting points per fit; the likeliest result is kept
PULL = 4            # imaginary weeks with the archive's own spread, added to every state
FOLDS = 8           # stretches of weeks hidden in turn
SAME = 0.7          # adjusted Rand index at which two sets of states count as the same
SAME_WITHOUT = 0.6  # the same, when an eighth of the weeks is left out
RETURNS = 3         # separate stays a state needs


# ─── Step 1: describe each week ──────────────────────────────────────────────

def week_table(listens: list[dict], credits: list[dict], timezone: str, today: datetime.date) -> tuple[list[datetime.date], np.ndarray]:
    """Mondays of the full weeks, and one row of FEATURES for each. `listens` have been through lib.identity."""
    zone, plays = ZoneInfo(timezone), []
    for l in listens:
        end = datetime.datetime.fromisoformat(l["listened_at"].replace("Z", "+00:00"))
        plays.append((end, end.astimezone(zone), l))
    plays.sort(key=lambda p: (p[0], p[2]["id"]))
    shares, first = defaultdict(list), {}
    for c in credits:
        shares[c["listen_id"]].append((c["artist_key"], c["share"]))

    weeks, before = defaultdict(list), None
    sitting = 0
    for end, local, l in plays:
        minutes = l["ms"] / 60_000
        gap = None if before is None else (end - before[0]).total_seconds() - minutes * 60
        if gap is None or gap > SILENCE:
            sitting += 1
            before = None
        monday = local.date() - datetime.timedelta(days=local.weekday())
        artists = shares[l["id"]] or [(l["artist_name"].lower(), 1.0)]
        for a, _ in artists:
            first.setdefault(a, monday)
        in_order = before is not None and l["album_key"] is not None and l["album_key"] == before[1]["album_key"] and l["song_key"] != before[1]["song_key"]
        weeks[monday].append({
            "minutes": minutes, "song": l["song_key"], "artists": artists, "hour": local.hour, "sitting": sitting,
            "in_order": in_order, "new": first[artists[0][0]] == monday,
        })
        before = (end, l)

    enough = sorted(w for w, p in weeks.items() if sum(x["minutes"] for x in p) >= SHORTEST)
    if not enough:
        return [], np.zeros((0, len(FEATURES)))
    begin = enough[0] + datetime.timedelta(weeks=1 + WARMUP)  # a few stray plays start nothing, and the first week may be half a week
    this_week = today - datetime.timedelta(days=today.weekday())
    kept = [w for w in enough if begin <= w < this_week]
    return kept, np.array([describe(weeks[w]) for w in kept])


def describe(plays: list[dict]) -> list[float]:
    """FEATURES for one week. Amounts are logarithms and small shares square roots, so that one extreme week weighs less."""
    minutes, n = sum(p["minutes"] for p in plays), len(plays)
    by_artist = Counter()
    for p in plays:
        for a, share in p["artists"]:
            by_artist[a] += p["minutes"] * share
    part = np.array([v for v in by_artist.values() if v > 0]) / sum(by_artist.values())
    return [
        np.log(minutes),
        -(part * np.log(part)).sum(),
        1 - len({p["song"] for p in plays}) / n,
        np.sqrt(sum(p["new"] for p in plays) / n),
        np.sqrt(sum(p["in_order"] for p in plays) / n),
        np.log(minutes / len({p["sitting"] for p in plays})),
        sum(p["hour"] >= 22 or p["hour"] < 5 for p in plays) / n,
        sum(5 <= p["hour"] < 12 for p in plays) / n,
    ]


def standardise(x: np.ndarray, like: np.ndarray | None = None) -> np.ndarray:
    like = x if like is None else like
    return (x - like.mean(axis=0)) / np.maximum(like.std(axis=0), 1e-6)


# ─── Step 2: infer the hidden states ─────────────────────────────────────────

def log_density(z: np.ndarray, mean: np.ndarray, var: np.ndarray) -> np.ndarray:
    """How typical every week is of every state, for many fits at once: [fit, week, state]."""
    away = (z[None, :, None, :] - mean[:, None]) ** 2 / var[:, None]
    return -0.5 * (away + np.log(2 * np.pi * var[:, None])).sum(axis=3)


def pass_through(density: np.ndarray, begins: np.ndarray, start: np.ndarray, move: np.ndarray):
    """Forward-backward: chance of each state in each week, expected moves, and the log-likelihood.

    `begins` marks weeks that do not follow the one before, because weeks between them are hidden."""
    fits, n, k = density.shape
    most = density.max(axis=2, keepdims=True)
    here = np.exp(density - most)
    ahead, size = np.zeros_like(here), np.zeros((fits, n))
    for t in range(n):
        a = start if begins[t] else np.einsum("fi,fij->fj", ahead[:, t - 1], move)
        a = a * here[:, t]
        size[:, t] = a.sum(axis=1)
        ahead[:, t] = a / size[:, t, None]
    back, moves = np.ones_like(here), np.zeros((fits, k, k))
    for t in range(n - 2, -1, -1):
        if not begins[t + 1]:
            q = here[:, t + 1] * back[:, t + 1] / size[:, t + 1, None]
            moves += ahead[:, t, :, None] * move * q[:, None]
            back[:, t] = np.einsum("fij,fj->fi", move, q)
    return ahead * back, moves, np.log(size).sum(axis=1) + most[:, :, 0].sum(axis=1)


def fit(z: np.ndarray, k: int, rng, ordered: bool = True, begins: np.ndarray | None = None, starts: int = STARTS, rounds: int = 80) -> dict:
    """Expectation-maximisation from many random starts at once. Not `ordered`: a Gaussian mixture."""
    n, d = z.shape
    begins = np.arange(n) == 0 if begins is None else begins
    mean = np.stack([z[rng.choice(n, k, replace=False)] for _ in range(starts)])
    var, start = np.ones((starts, k, d)), np.full((starts, k), 1 / k)
    move = np.tile(0.7 * np.eye(k) + 0.3 / k if ordered else np.full((k, k), 1 / k), (starts, 1, 1))
    before = -np.inf
    for _ in range(rounds):
        chance, moves, fits = pass_through(log_density(z, mean, var), begins, start, move)
        if np.all(fits - before < 1e-3):
            break
        before = fits
        weight = chance.sum(axis=1)[..., None] + 1e-9
        mean = np.einsum("fnk,nd->fkd", chance, z) / weight
        spread = np.einsum("fnk,nd->fkd", chance, z ** 2) - weight * mean ** 2
        var = np.maximum((spread + PULL) / (weight + PULL), 0.05)
        start = weight[..., 0] / weight[..., 0].sum(axis=1, keepdims=True)
        move = (moves + 1) / (moves + 1).sum(axis=2, keepdims=True) if ordered else np.repeat(start[:, None], k, axis=1)
    fits = pass_through(log_density(z, mean, var), begins, start, move)[2]
    b = int(np.argmax(fits))
    return {"mean": mean[b], "var": var[b], "start": start[b], "move": move[b]}


def read(z: np.ndarray, m: dict, begins: np.ndarray | None = None) -> tuple[np.ndarray, float]:
    """Chance of each state in each week, and the log-likelihood of the weeks."""
    begins = np.arange(len(z)) == 0 if begins is None else begins
    chance, _, fits = pass_through(log_density(z, m["mean"][None], m["var"][None]), begins, m["start"][None], m["move"][None])
    return chance[0], float(fits[0])


# ─── Step 3: test, and choose how many ───────────────────────────────────────

def agreement(a: np.ndarray, b: np.ndarray) -> float:
    """Adjusted Rand index: 1 for the same groups, 0 for no more agreement than chance."""
    table = np.zeros((a.max() + 1, b.max() + 1))
    np.add.at(table, (a, b), 1)
    pairs = lambda v: (v * (v - 1) / 2).sum()
    rows, columns = pairs(table.sum(axis=1)), pairs(table.sum(axis=0))
    chance = rows * columns / pairs(np.array([len(a)]))
    most = (rows + columns) / 2
    return 1.0 if most == chance else float((pairs(table) - chance) / (most - chance))


def stays(labels: np.ndarray) -> list[tuple[int, int, int]]:
    """Unbroken stays: (state, first week, number of weeks)."""
    edges = [0, *(np.flatnonzero(np.diff(labels)) + 1), len(labels)]
    return [(int(labels[a]), int(a), int(b - a)) for a, b in zip(edges, edges[1:])]


def returns(labels: np.ndarray, k: int) -> int:
    """Separate stays of the state that has the fewest."""
    counts = Counter(s for s, _, _ in stays(labels))
    return min(counts[s] for s in range(k))


def hidden_weeks(x: np.ndarray, k: int, ordered: bool = True) -> tuple[np.ndarray, list[np.ndarray]]:
    """Log-likelihood of each hidden stretch under a model that never saw it, and that model's states for the weeks it did see."""
    scores, seen = [], []
    for f, hidden in enumerate(np.array_split(np.arange(len(x)), FOLDS)):
        rest = np.setdiff1d(np.arange(len(x)), hidden)
        z = standardise(x, x[rest])  # scaled without the hidden weeks as well
        begins = np.diff(rest, prepend=-2) != 1
        m = fit(z[rest], k, np.random.default_rng(f), ordered, begins)
        scores.append(read(z[hidden], m)[1])
        seen.append((rest, read(z[rest], m, begins)[0].argmax(axis=1)))
    return np.array(scores), seen


def simulate(m: dict, n: int, rng) -> tuple[np.ndarray, np.ndarray]:
    states = [rng.choice(len(m["start"]), p=m["start"])]
    for _ in range(n - 1):
        states.append(rng.choice(len(m["start"]), p=m["move"][states[-1]]))
    states = np.array(states)
    return rng.normal(m["mean"][states], np.sqrt(m["var"][states])), states


def study(x: np.ndarray, k: int, repeats: int = 6) -> dict:
    """The model with `k` states and how well it holds up."""
    z = standardise(x)
    fits = [fit(z, k, np.random.default_rng(100 + r)) for r in range(repeats)]
    m = max(fits, key=lambda m: read(z, m)[1])
    labels = read(z, m)[0].argmax(axis=1)
    others = [read(z, o)[0].argmax(axis=1) for o in fits]
    scores, seen = hidden_weeks(x, k)
    return {
        "k": k, "model": m, "scores": scores,
        "restarts": float(np.mean([agreement(a, b) for i, a in enumerate(others) for b in others[:i]])),
        "without": float(np.mean([agreement(labels[rest], found) for rest, found in seen])),
        "returns": returns(labels, k),
    }


def choose(studies: list[dict], previous: int | None) -> dict:
    """The number of states that describes unseen weeks best, among those that hold up. The last run's stays unless clearly beaten."""
    sound = [s for s in studies if s["restarts"] >= SAME and s["without"] >= SAME_WITHOUT and s["returns"] >= RETURNS] or studies
    best = max(sound, key=lambda s: s["scores"].sum())
    kept = next((s for s in sound if s["k"] == previous), None)
    if kept is None:
        return best
    lead = best["scores"] - kept["scores"]
    return best if lead.mean() > lead.std(ddof=1) / np.sqrt(len(lead)) else kept


def check(name: str, value: float, required: float) -> dict:
    return {"name": name, "value": round(float(value), 3), "required": required, "passed": bool(value >= required)}


def validate(x: np.ndarray, s: dict) -> dict:
    n, k = len(x), s["k"]
    average, mixture = hidden_weeks(x, 1)[0], hidden_weeks(x, k, ordered=False)[0]
    recovered = []
    for r in range(8):
        rng = np.random.default_rng(r)
        z, truth = simulate(s["model"], n, rng)
        z = standardise(z)
        recovered.append(agreement(truth, read(z, fit(z, k, rng))[0].argmax(axis=1)))
    checks = [
        check("Same states from other starting points", s["restarts"], SAME),
        check("Same states with an eighth of the weeks left out", s["without"], SAME_WITHOUT),
        check("Unseen weeks: gain over one average state", (s["scores"] - average).sum() / n, 0.05),
        check("Unseen weeks: gain over ignoring their order", (s["scores"] - mixture).sum() / n, 0.05),
        check("Known states recovered from simulated weeks", np.mean(recovered), SAME),
        check("Separate stays of the rarest state", s["returns"], RETURNS),
    ]
    return {"passed": all(c["passed"] for c in checks), "checks": checks}


# ─── Step 4: describe the states ─────────────────────────────────────────────

def match_states(weeks: list[str], labels: np.ndarray, k: int, previous: dict | None) -> list[str]:
    """An ID for every state. One that covers the same weeks as a state of the last run keeps that ID."""
    old = {t["week"]: t["state_id"] for t in (previous or {}).get("timeline", [])}
    ids = sorted({s["state_id"] for s in (previous or {}).get("states", [])}, key=lambda i: int(i[1:]))
    shared = Counter((int(s), old[w]) for w, s in zip(weeks, labels) if w in old)
    size = max(k, len(ids))
    options = ids + [None] * (size - len(ids))
    best = max(permutations(options, k), key=lambda p: sum(shared[s, i] for s, i in enumerate(p))) if ids else (None,) * k
    best = [i if i and shared[s, i] else None for s, i in enumerate(best)]
    # New states are numbered in the order in which they first appear
    number = max((int(i[1:]) for i in ids), default=0)
    for s in dict.fromkeys(labels.tolist()):
        if best[s] is None:
            number += 1
            best[s] = f"s{number}"
    return best


def in_words(z: list[float]) -> str:
    """What stands out, until somebody writes a better description."""
    WORDS = [("more listening", "less listening"), ("more artists", "fewer artists"), ("more repeats", "fewer repeats"), ("more new artists", "fewer new artists"),
             ("more albums in order", "fewer albums in order"), ("longer sittings", "shorter sittings"), ("more late nights", "fewer late nights"), ("more mornings", "fewer mornings")]
    strongest = [i for i in np.argsort(-np.abs(z)) if abs(z[i]) >= 0.3][:3]
    said = [WORDS[i][0 if z[i] > 0 else 1] for i in strongest]
    if not said:
        return "Close to an average week."
    text = said[0] if len(said) == 1 else f"{', '.join(said[:-1])} and {said[-1]}"
    return f"{text[0].upper()}{text[1:]} than usual."


def typical(amounts: dict, inside: set, top: int) -> list:
    """What takes up more of the time in these weeks than in the others, by the size of the difference."""
    here, there = Counter(), Counter()
    for (week, key), minutes in amounts.items():
        (here if week in inside else there)[key] += minutes
    a, b = sum(here.values()) or 1, sum(there.values()) or 1
    return sorted((k for k in here), key=lambda k: (-(here[k] / a - there[k] / b), str(k)))[:top]


def build(listens: list[dict], credits: list[dict], timezone: str, today: datetime.date, previous: dict | None = None) -> tuple[StatesResult, dict]:
    weeks, x = week_table(listens, credits, timezone, today)
    if len(weeks) < 40:
        raise ValueError("Fewer than 40 full weeks: too few to look for states")
    studies = [study(x, k) for k in COUNTS]
    for t in studies:
        print(f"{t['k']} states: unseen {t['scores'].sum() / len(x):.3f}, starts {t['restarts']:.2f}, left out {t['without']:.2f}, stays {t['returns']}")
    s = choose(studies, len(previous["states"]) if previous else None)
    validation = validate(x, s)
    z, k = standardise(x), s["k"]
    chance, _ = read(z, s["model"])
    labels, names = chance.argmax(axis=1), [w.isoformat() for w in weeks]
    ids = match_states(names, labels, k, previous)
    order = sorted(range(k), key=lambda i: int(ids[i][1:]))
    runs = stays(labels)

    zone, week_of, artist_name, record = ZoneInfo(timezone), {}, {}, {}
    by_artist, by_album = Counter(), Counter()
    length = {}
    for l in listens:
        day = datetime.datetime.fromisoformat(l["listened_at"].replace("Z", "+00:00")).astimezone(zone).date()
        w = (day - datetime.timedelta(days=day.weekday())).isoformat()
        week_of[l["id"]], length[l["id"]] = w, l["ms"] / 60_000
        if l["album_key"]:
            by_album[w, l["album_key"]] += length[l["id"]]
            record[l["album_key"]] = (l["album_name"], l["artist_name"])
    for c in credits:
        if c["listen_id"] in week_of:
            by_artist[week_of[c["listen_id"]], c["artist_key"]] += length[c["listen_id"]] * c["share"]
            artist_name[c["artist_key"]] = c["artist_name"]
    counted = set(names)
    by_artist, by_album = ({key: v for key, v in m.items() if key[0] in counted} for m in (by_artist, by_album))

    states = []
    for i in order:
        inside = {w for w, l in zip(names, labels) if l == i}
        profile = z[labels == i].mean(axis=0).tolist()
        name, description = NAMES.get(ids[i], (None, None))
        mine = [n for state, _, n in runs if state == i]
        states.append({
            "state_id": ids[i], "label": name, "description": description or in_words(profile),
            "share_of_weeks": round(len(inside) / len(weeks), 3), "average_weeks": round(float(np.mean(mine)), 1),
            "profile": [{"feature": f, "z": round(v, 2)} for f, v in zip(FEATURES, profile)],
            "artists": [{"name": artist_name[a], "image_url": None} for a in typical(by_artist, inside, 3)],
            "albums": [{"name": record[a][0], "artist_name": record[a][1], "image_url": None} for a in typical(by_album, inside, 2)],
        })
    return {
        "states": states,
        "current": {"state_id": ids[labels[-1]], "probability": round(float(chance[-1].max()), 3), "since": names[runs[-1][1]]},
        "timeline": [{"week": w, "state_id": ids[l], "probability": round(float(c.max()), 3)} for w, l, c in zip(names, labels, chance)],
        "transitions": [[round(float(s["model"]["move"][a, b]), 3) for b in order] for a in order],
    }, validation


def run() -> dict:
    """Find the states in the archive. Saves nothing."""
    from lib.attribution import load_archive
    from lib.config import archive_timezone
    from lib.identity import identify

    from .musical_universe import saved

    timezone, now = archive_timezone(), datetime.datetime.now(datetime.timezone.utc)
    listens, credits = load_archive()
    listens = identify(listens, credits)
    result, validation = build(listens, credits, timezone, now.astimezone(ZoneInfo(timezone)).date(), (saved("observatory", f"{FEATURE}.json") or {}).get("result"))
    last = datetime.date.fromisoformat(result["timeline"][-1]["week"]) + datetime.timedelta(days=6)
    envelope = {
        "schema_version": 1, "feature": FEATURE, "simulated": False, "generated_at": now.isoformat(),
        "data_start": result["timeline"][0]["week"], "data_end": last.isoformat(),
        "model": {"name": "Gaussian hidden Markov model", "version": "1"},
        "validation": validation, "result": result,
    }
    if found := check_envelope(envelope):
        raise ValueError(f"The result does not fit the schema: {found[:5]}")
    return envelope


if __name__ == "__main__":
    out = run()
    for c in out["validation"]["checks"]:
        print("PASS" if c["passed"] else "FAIL", c["name"], c["value"], "(needs", c["required"], ")")
    r = out["result"]
    for s in r["states"]:
        print(f"\n{s['state_id']} {s['label'] or ''}: {s['share_of_weeks']:.0%} of weeks, {s['average_weeks']} weeks at a time. {s['description']}")
        print("  ", ", ".join(f"{p['feature']} {p['z']:+.1f}" for p in s["profile"]))
        print("  ", ", ".join(a["name"] for a in s["artists"]), "|", ", ".join(a["name"] for a in s["albums"]))
    print("\n" + "".join(t["state_id"][1:] for t in r["timeline"]))
    print(f"Now: {r['current']['state_id']}, {r['current']['probability']:.0%} likely, since {r['current']['since']}")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(out))
