"""
Anatomy of an Obsession. Version 1: weekly bursts with a power-law fade.
The notes below are the original design; CANDIDATE METHODS not used here are
kept for a later version, only if they predict better.

OBJECTIVE
    Find the stretches when a song or artist took over, and describe each one:
    discovery, peak, decline, any return, and how fast it faded (its half-life).

INPUT
    lib.attribution.load_archive() and rotation.plays_by_type(): the plays of every
    song and artist, with role-weighted artist credits. A guest spot is not a play
    of the artist's own music.

CANDIDATE FEATURES
    Weekly plays per song and artist, and their share of all plays that week; days
    since the first play; gaps between plays; plays per session; number of days
    played. Shares matter: a busy week lifts everything and is not an obsession.

CANDIDATE METHODS
    1. Burst detection: Kleinberg's two-state automaton on daily plays against the
       archive's own daily volume. Baseline to beat: a rolling z-score.
    2. Decay: negative binomial regression with exponential decay from the peak.
       Compare with a power law, which often fits cultural attention better.
       Half-life = ln 2 / decay rate, reported with an interval.
    3. Survival analysis (Kaplan-Meier, then Cox) for how long obsessions last.
       Ongoing ones are censored, not dropped, or durations come out too short.
    4. Recurrence: time from the end of one episode to the next; a Hawkes process
       if there are enough returns.

OUTPUT
    contracts.ObsessionResult. `plays` stays the observed count and `fitted` the
    model's curve. half_life_days is null when the decline is too short to fit.

VALIDATION
    - Hide the last weeks of finished episodes; predict them; compare with a flat
      average and with "same as last week".
    - Recover known half-lives from simulated plays.
    - Intervals must contain the truth about as often as they claim.
    - Episodes should survive small changes to the burst threshold.
    - Read the ten largest episodes against memory.

DATA MATURITY
    Minimums in readiness.json. Also needed, and only countable once episodes are
    found: about 15 finished ones before any claim about a typical obsession.
    The plays before tracking began are unseen, so a favourite from earlier years
    looks like a discovery. The Spotify history import fixes this.

Plan: docs/observatory-roadmap.md. Run from analytics/models:
    python -m observatory.obsession.obsession_analysis
"""
from __future__ import annotations

import datetime
from zoneinfo import ZoneInfo
from collections import Counter 
import sys
import json 
from pathlib import Path
import numpy as np
from ..contracts import ObsessionResult, check_envelope

FEATURE = "obsession_analysis"

MIN_PEAK = {"track": 8, "artist": 25}
# plays in the best week 
TIMES_USUAL = 4 
# best week against average week
QUIET = 0.15 
QUIET_WEEKS = 4 
# how many quiet weeks end an obsession 
FADE_WEEKS = 12 
# weeks from the peak sed to measure fade 
POWERS = np.geomspace(0.1, 8, 400)
# speed of fading to test 
LEAN = 0.3
# how firmly to lean toward the faster fade when the data are ambiguous
LEVEL = 0.8 
# ranges should be correct about this often; 0.8 is a good balance between coverage and precision
CUTOFF = 1.642 
# chi square value that gives 80% coverage for 1 df, used to make intervals from the likelihood ratio
MAX_A_DAY = 5
# plays of one song that count per day, so a song left on repeat overnight is not an obsession
HIDE = {"Taylor Swift"}
# artists never shown, nor their songs; still used to test the model

def monday(date: datetime.date) -> datetime.date:
    """The Monday of the week containing `date`."""
    return date - datetime.timedelta(days=date.weekday())

def limit_repeats(listens: list[dict], credits: list[dict], timezone: str) -> tuple[list[dict], list[dict]]:
    """Keep the first MAX_A_DAY plays of each song per day, for the song and for its artists."""
    seen, kept = Counter(), []
    for l in sorted(listens, key=lambda l: l["listened_at"]):
        when = datetime.datetime.fromisoformat(l["listened_at"].replace("Z", "+00:00"))
        song = (l["artist_name"].lower(), l["track_name"].lower(), when.astimezone(ZoneInfo(timezone)).date())
        seen[song] += 1
        if seen[song] <= MAX_A_DAY:
            kept.append(l)
    ids = {l["id"] for l in kept}
    return kept, [c for c in credits if c["listen_id"] in ids]


def build_features(listens: list[dict], credits: list[dict], timezone: str, today:datetime.date):
    """Weekly plays and share of listening, per song and per artist."""
    from rotation import plays_by_type

    plays = plays_by_type(*limit_repeats(listens, credits, timezone))
    this_week = monday(today)
    found = {}
    for kind in ("track", "artist"):
        for p in plays[kind]:
            if not p["primary"]:
                continue 
            # guest spot is not a play of the artist's own music
            when = datetime.datetime.fromisoformat(p["listened_at"].replace("Z", "+00:00"))
            day = when.astimezone(ZoneInfo(timezone)).date()
            if monday(day) == this_week:
                continue # unfinished week would not be comparable with past weeks
            item = found.setdefault((kind, p["key"]), {
                    "kind": kind, "key": p["key"], "first_day": day, "counts": Counter(),
                    "name": p["names"].get("track_name") or p["names"]["artist_name"],
                    "artist": p["names"]["artist_name"],
                })
            item["first_day"] = min(item["first_day"], day)
            item["counts"][monday(day)] += 1

    features = []
    for item in found.values():
        counts = item.pop("counts")
        start = monday(item["first_day"])
        n_weeks = (this_week - start).days // 7
        item["weeks"] = [start + datetime.timedelta(weeks = i) for i in range(n_weeks)]
        item["plays"] = [counts.get(w, 0) for w in item["weeks"]]
        features.append(item)
    return features 


def detect_episodes(features: list[dict]) -> list[dict]:
    """Start, peak and end of each burst. The biggest burst of a song is taken first."""
    episodes = []
    for item in features:
        plays = item["plays"]
        need = max(MIN_PEAK[item["kind"]], TIMES_USUAL * sum(plays) / len(plays))
        free = [True] * len(plays)  # weeks not yet part of an episode
        while True:
            open_weeks = [i for i in range(len(plays)) if free[i] and plays[i] >= need]
            if not open_weeks:
                break
            peak = max(open_weeks, key=lambda i: plays[i])
            start = edge(plays, free, peak, step=-1)
            end = edge(plays, free, peak, step=+1)
            for i in range(start, end + 1):
                free[i] = False
            episodes.append({"item": item, "start": start, "peak": peak, "end": end,
                             "finished": end + QUIET_WEEKS < len(plays)})
    return episodes


def edge(plays: list[int], free: list[bool], peak: int, step: int) -> int:
    """Walk away from the peak until QUIET_WEEKS quiet weeks in a row."""
    last_loud, quiet, i = peak, 0, peak + step
    while 0 <= i < len(plays) and free[i] and quiet < QUIET_WEEKS:
        if plays[i] > QUIET * plays[peak]:
            last_loud, quiet = i, 0
        else:
            quiet += 1
        i += step
    return last_loud


def find_returns(plays: list[int]) -> list[int]:
    """Weeks where plays climb back to half the peak after falling under a quarter of it."""
    returns, low = [], False
    for i in range(plays.index(max(plays)), len(plays)):
        if plays[i] < max(plays) / 4:
            low = True
        elif low and plays[i] >= max(plays) / 2:
            returns.append(i)
            low = False
    return returns

def decay(power, weeks):
    """Share of the peak left after some weeks: drops fast at first, then slowly"""
    return (1.0 + weeks) **(-power)

def fit_decay(plays: list[int], usual_power: float | None = None) -> dict:
    """Fit the decay function to the plays data."""
    y = np.array(plays, dtype = float)
    weeks = np.arange(len(y))
    shapes = np.array([decay(power, weeks) for power in POWERS]) # one row per power 
    heights = y.sum() / shapes.sum(axis = 1) # one height per power
    expected = heights[:, None] * shapes
    fit = (y * np.log(expected) - expected).sum(axis = 1) # Poisson log likelihood 

    # Real plays jump around more than Poisson allows: widen range to match
    best = expected[fit.argmax()]
    spread = max(1.0, ((y - best) **2 / best).sum() /max(1, len(y)-2))
    fit = fit / spread 
    if usual_power: # lean toward the usual decay when the data are ambiguous
        fit = fit - 0.5 * (np.log(POWERS / usual_power) / LEAN) ** 2
    
    likely = POWERS[2 * (fit.max() - fit) < CUTOFF]
    i = int(fit.argmax())
    return {"power": float(POWERS[i]), "low": float(likely.min()), "high": float(likely.max()), "height": float(heights[i])}

def half_life(fit: dict) -> dict | None:
    """Days until plays halve, or None when the plays cannot tell."""
    if fit["low"] <= POWERS[0] or fit["high"] >= POWERS[-1]:
        return None

    def days(power):
        return round(7 * (2 ** (1 / power) - 1), 1)

    return {"estimate": days(fit["power"]), "low": days(fit["high"]), "high": days(fit["low"]), "level": LEVEL}


def decline(episode: dict) -> list[int]:
    """Weekly plays from the peak on, for at most FADE_WEEKS weeks."""
    return episode["item"]["plays"][episode["peak"]:episode["peak"] + FADE_WEEKS]

SEEN, HIDDEN = 3, 4 
# fit on 3 weeks, predict next 4 

def validate(episodes: list[dict]) -> dict:
    """Hide the weeks after each peak, predict them, and compare with three simple guesses """
    tests = [e for e in episodes if e["peak"] + SEEN + HIDDEN <= len(e["item"]["plays"])]
    powers = [fit_decay(decline(e))["power"] for e in tests]
    errors = {"model": [], "average": [], "last week": [], "half of last week": []}
    for n, e in enumerate(tests):
        window = e["item"]["plays"][e["peak"]:e["peak"] + SEEN + HIDDEN]
        seen, hidden = window[:SEEN], np.array(window[SEEN:])
        others = [p for m, p in enumerate(powers) if tests[m]["item"]["key"] != e["item"]["key"]]
        fit = fit_decay(seen, usual_power = float(np.median(others)))
        guess = fit["height"] * decay(fit["power"], np.arange(SEEN,SEEN+HIDDEN))
        errors["model"].append(np.abs(hidden - guess).mean())
        errors["average"].append(np.abs(hidden - np.mean(seen)).mean())
        errors["last week"].append(np.abs(hidden - seen[-1]).mean())
        errors["half of last week"].append(np.abs(hidden - seen[-1] / 2).mean())
    mean = {name: float(np.mean(e)) for name, e in errors.items()}      

    # "half of last week" is a strong guess: beating it at all is enough, and the page says how small the lead is
    bars = {"average": 0.1, "last week": 0.1, "half of last week": 0.0}
    checks = [check(f"Error below '{name}' guess", 1 - mean["model"] / mean[name], bar) for name, bar in bars.items()]
    checks.append(check("Known half-lives inside the 80% range", simulated_coverage(), 0.7))
    checks.append(check("Obsessions tested", len(tests), 15))
    return {"passed": all(c["passed"] for c in checks), "checks": checks}

def check(name: str, value: float, required: float) -> dict:
    return {"name": name, "value": round(float(value), 3), "required": required, "passed": bool(value >= required)}


def simulated_coverage(runs: int = 500) -> float:
    """Invent fades with a known power and count how often the range contains it."""
    rng = np.random.default_rng(1)
    hits = 0
    for _ in range(runs):
        power, height = rng.uniform(0.5, 2.0), rng.uniform(10, 40)
        fit = fit_decay(rng.poisson(height * decay(power, np.arange(FADE_WEEKS))).tolist())
        hits += fit["low"] <= power <= fit["high"]
    return hits / runs

def to_result(e: dict) -> dict:
    """One episode in the shape the site expects (contracts.Episode)."""
    item, start, end = e["item"], e["start"], e["end"]
    plays, weeks = item["plays"][start:end + 1], item["weeks"][start:end + 1]
    peak = e["peak"] - start
    fit = fit_decay(decline(e))
    life = half_life(fit) if len(decline(e)) >= 4 else None
    last_day = weeks[-1] + datetime.timedelta(days=6)
    curve = [None if life is None or i < peak else round(fit["height"] * decay(fit["power"], i - peak), 1) for i in range(len(plays))]
    return {
        "id": f"{item['kind']}:{item['key']}:{weeks[peak]}", "entity_type": item["kind"], "entity_id": item["key"],
        "name": item["name"], "artist_name": item["artist"], "image_url": None,
        "discovered_on": item["first_day"].isoformat(), "peak_week": weeks[peak].isoformat(),
        "ended_on": last_day.isoformat() if e["finished"] else None,
        "peak_plays": max(plays), "total_plays": sum(plays), "duration_days": (last_day - weeks[0]).days + 1,
        "half_life_days": life, "resurgences": [weeks[i].isoformat() for i in find_returns(plays)],
        "weekly": [{"week": w.isoformat(), "plays": p, "fitted": f} for w, p, f in zip(weeks, plays, curve)],
    }


def run() -> dict:
    """Fit everything on the archive. Saves nothing."""
    from lib.attribution import load_archive
    from lib.config import archive_timezone

    timezone = archive_timezone()
    now = datetime.datetime.now(datetime.timezone.utc)
    today = now.astimezone(ZoneInfo(timezone)).date()
    features = build_features(*load_archive(), timezone, today)
    episodes = detect_episodes(features)
    shown = [e for e in episodes if e["item"]["artist"] not in HIDE]
    result: ObsessionResult = {"episodes": [to_result(e) for e in sorted(shown, key=lambda e: -sum(e["item"]["plays"][e["start"]:e["end"] + 1]))]}
    envelope = {
        "schema_version": 1, "feature": FEATURE, "simulated": False,
        "generated_at": now.isoformat(), "data_start": min(f["first_day"] for f in features).isoformat(), "data_end": today.isoformat(),
        "model": {"name": "weekly bursts with a power-law fade", "version": "1"},
        "validation": validate(episodes), "result": result,
    }
    if found := check_envelope(envelope):
        raise ValueError(f"The result does not fit the schema: {found[:5]}")
    return envelope


if __name__ == "__main__":
    out = run()
    for c in out["validation"]["checks"]:
        print("PASS" if c["passed"] else "FAIL", c["name"], c["value"], "(needs", c["required"], ")")
    for kind in ("track", "artist"):
        print(f"\nBiggest {kind} obsessions")
        for e in [e for e in out["result"]["episodes"] if e["entity_type"] == kind][:10]:
            life = e["half_life_days"]
            print(f"  {e['peak_week']}  {e['name']} ({e['artist_name']}): {e['total_plays']} plays, {e['duration_days']} days,",
                  f"half-life {life['estimate']} ({life['low']} to {life['high']})" if life else "half-life unknown")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(out))
