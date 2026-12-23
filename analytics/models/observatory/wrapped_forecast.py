"""
Wrapped Forecast. Version 2: simulated weeks with drifting shares; songs are ranked by plays.

OBJECTIVE
    Say where the year will end: total minutes, the artist, song and album
    rankings, and the chance of each artist finishing first. Always with ranges.

INPUT
    lib.attribution.load_archive(), and minutes per play estimated as in
    analytics/site/listening-time.ts (to be mirrored here: the forecast must start
    from the same total the site shows).

CANDIDATE FEATURES
    Daily minutes; weekday, month and holidays; recent level and trend; each
    artist's recent share against their share of the year; days since last played;
    how many unheard artists join each week.

CANDIDATE METHODS
    1. Baselines: the year's daily average carried forward, and last year's shape.
       If these are not beaten, they are the forecast.
    2. Total: Bayesian structural time series on daily minutes (level, weekday,
       season), with many zero days handled explicitly.
    3. Shares: a Dirichlet model drifting week by week, with room for artists who
       have not been heard yet.
    4. Monte Carlo: simulate the rest of the year thousands of times and rank each
       one. Every interval and probability is a count over those simulations, so
       the total and the rankings always agree.

OUTPUT
    contracts.ForecastResult. Each day is observed or projected, never both. One
    snapshot is kept per month and never rewritten afterwards, or the record of
    past predictions would be worthless.

VALIDATION
    - Replay: forecast from each past month with only what was known then.
    - 80% ranges should hold the truth about 80% of the time.
    - Totals scored with CRPS, number-one probabilities with the Brier score, both
      against the baselines.

DATA MATURITY
    Minimums in readiness.json. One year shows a season once and cannot separate it
    from chance; two or three are better. The Spotify history import may supply
    them. Spotify's Wrapped stops counting before the year ends and uses its own
    artist weights, so this forecasts this archive's year, not Wrapped itself.

LIKELY NEW PACKAGES (free; not added yet): numpyro or pymc.

Plan: docs/observatory-roadmap.md. Run from analytics/models:
    python -m observatory.wrapped_forecast
"""
from __future__ import annotations
import os 
import sys
import datetime
import json
import numpy as np 
from pathlib import Path
from itertools import product
from zoneinfo import ZoneInfo

from .contracts import ForecastResult, check_envelope

FEATURE = "wrapped_forecast"

draws = 2000 
# simulated rest of year iterations 
start = datetime.date(2023, 12, 1) # first full month of history 
smallest_share = 0.001 # starting share of an artist not yet heard, to avoid zero probability
top = 150 # artists, songs or albums simulated one by one
window = 91 # settings are tested on stretches of 13 weeks that do not overlap 

# The model tries every combination and keeps the ones your history supports (step 4).
LEVELS = list(product(
    (2, 4, 8, 16),              # memory: weeks after which a past week counts half
    (0.05, 0.08, 0.11, 0.15),   # drift: how far your listening can wander in a week
))
SHARES = list(product(
    (3, 8),                     # memory, for who you listen to
    (0.2, 0.35, 0.5),           # drift: how far an artist's share can wander in a week
    (0.9, 0.95, 1.0),           # pull: how much of the distance from its usual share is left after a week
    (20, 60, 180),              # newcomers: room for artists you have not heard yet
))


# ─── Step 1: listening per day ─────────────────────────────────────────────────

def daily_minutes(listens: list[dict], credits: list[dict], timezone: str, last_day: datetime.date) -> dict:
    """Minutes per day in total, per artist and per album; plays per day in total and per song. Stops at `last_day`."""
    zone = ZoneInfo(timezone)
    day_of = {l["id"]: datetime.datetime.fromisoformat(l["listened_at"].replace("Z", "+00:00")).astimezone(zone).date() for l in listens}
    listens = [l for l in listens if start <= day_of[l["id"]] <= last_day]
    minutes = {l["id"]: l["ms"] / 60_000 for l in listens}
    n_days = (last_day - start).days + 1

    total, plays = np.zeros(n_days), np.zeros(n_days)
    for l in listens:
        plays[(day_of[l["id"]] - start).days] += 1
        total[(day_of[l["id"]] - start).days] += minutes[l["id"]]

    def table(rows):
        """rows: (listen id, key, name, artist, minutes or plays)"""
        index, names, cells = {}, [], []
        for listen, key, name, artist, amount in rows:
            if key not in index:
                index[key] = len(index)
                names.append({"key": key, "name": name, "artist": artist})
            cells.append(((day_of[listen] - start).days, index[key], amount))
        grid = np.zeros((n_days, len(index)), dtype=np.float32)
        for day, column, value in cells:
            grid[day, column] += value
        return {"names": names, "amount": grid}

    return {
        "total": total,
        "plays": plays,
        "artists": table((c["listen_id"], c["artist_key"], c["artist_name"], None, minutes[c["listen_id"]] * c["credit"]) for c in credits if c["listen_id"] in minutes),
        "songs": table((l["id"], l["song_key"], l["track_name"], l["artist_name"], 1) for l in listens),
        "albums": table((l["id"], l["album_key"], l["album_name"], l["artist_name"], minutes[l["id"]]) for l in listens if l["album_key"]),
    }



# ─── Step 2: how much you will listen ────────────────────────────────────────

def position(day: datetime.date) -> int:
    return (day - start).days


def by_week(daily: np.ndarray, now: int) -> np.ndarray:
    """Add days up into 7-day weeks that end just before day number `now`."""
    weeks = now // 7
    return daily[now - weeks * 7:now].reshape(weeks, 7, *daily.shape[1:]).sum(axis=1)


def recency(weeks: int, memory: float) -> np.ndarray:
    """Weights that add up to 1; a week `memory` weeks ago counts half as much as the last one."""
    weights = 0.5 ** (np.arange(weeks)[::-1] / memory)
    return weights / weights.sum()


def simulate_total(total: np.ndarray, now: int, days_left: int, options: list, draws: int, rng) -> np.ndarray:
    """Minutes in each week to come, one row per imagined future. The options share the futures equally."""
    past = by_week(total, now)
    n = int(np.ceil(days_left / 7))
    parts = []
    for rows, (memory, drift) in zip(np.array_split(np.arange(draws), len(options)), options):
        size = (len(rows), n)
        picked = rng.choice(past, size=size, p=recency(len(past), memory))    # borrow real weeks, mostly recent
        parts.append(picked * np.exp(np.cumsum(rng.normal(0, drift, size), axis=1)))  # and let the level wander
    weeks = rng.permutation(np.concatenate(parts))
    if n:
        weeks[:, -1] *= (days_left - 7 * (n - 1)) / 7  # the last week may be cut off by New Year
    return weeks

# ─── Step 3: who you will listen to ──────────────────────────────────────────

def simulate_shares(table: dict, total: np.ndarray, first: int, now: int, weeks: np.ndarray, options: list, rng) -> tuple[np.ndarray, np.ndarray]:
    """Minutes, or plays for songs, at the end of the year: which columns were simulated, and one row per imagined future.

    The columns after those are artists you have not heard yet."""
    past, past_total = by_week(table["amount"], now), by_week(total, now)
    usual_share = past.sum(axis=0) / past_total.sum()
    so_far = table["amount"][first:now].sum(axis=0)
    size = past[-8:].sum(axis=0) / max(1, past_total[-8:].sum()) + usual_share + so_far / max(1, total[first:now].sum())
    columns = np.argsort(-size)[:top]

    final = np.zeros((len(weeks), len(columns) + max(newcomers for *_, newcomers in options)))
    final[:, :len(columns)] = so_far[columns]
    for rows, (memory, drift, pull, newcomers) in zip(np.array_split(np.arange(len(weeks)), len(options)), options):
        recent = recency(len(past), memory)
        now_share = recent @ past[:, columns] / max(1, recent @ past_total)
        everyone_else = max(0.02, 1 - now_share.sum())
        now_share, usual = (np.log(np.maximum(np.append(x, np.zeros(newcomers)), smallest_share)) for x in (now_share, usual_share[columns]))
        gap = np.tile(now_share - usual, (len(rows), 1))   # above 0: more than usual lately
        for week in weeks[rows].T:
            gap = pull * gap + rng.normal(0, drift, gap.shape)  # obsessions fade, others grow
            share = np.exp(usual + gap)
            share /= share.sum(axis=1, keepdims=True) + everyone_else
            final[rows, :gap.shape[1]] += share * week[:, None]
    return columns, final


def chance_of_first(final: np.ndarray) -> np.ndarray:
    """In what part of the imagined futures each column came first."""
    return np.bincount(final.argmax(axis=1), minlength=final.shape[1]) / len(final)

# ─── Step 4: learn the settings ──────────────────────────────────────────────

def miss(imagined: np.ndarray, truth) -> np.ndarray:
    """How wrong a set of futures was, in minutes. Too wide and too sure both cost (the CRPS score)."""
    x = np.sort(imagined, axis=0)
    n = len(x)
    spread = np.tensordot(2 * np.arange(1, n + 1) - n - 1, x, axes=1) / n**2
    return np.abs(x - truth).mean(axis=0) - spread


def counted_in(kind: str) -> str:
    """Songs are ranked by plays, artists and albums by minutes: the name of the matching total."""
    return "plays" if kind == "songs" else "total"


def score_options(days: dict, draws: int = 100) -> dict:
    """Forecast every past stretch of 13 weeks with every option. One row per option, one column per stretch."""
    total = days["total"]
    starts = range(window, len(total) - window + 1, window)
    scores = {whole: np.zeros((len(LEVELS), len(starts))) for whole in ("total", "plays")}
    scores |= {kind: np.zeros((len(SHARES), len(starts))) for kind in ("artists", "songs", "albums")}
    for s, now in enumerate(starts):
        end = now + window
        for whole in ("total", "plays"):
            truth = days[whole][now:end].sum()
            for i, option in enumerate(LEVELS):
                weeks = simulate_total(days[whole], now, window, [option], 4 * draws, np.random.default_rng(now))
                scores[whole][i, s] = miss(weeks.sum(axis=1), truth) / max(1, truth)
        for kind in ("artists", "songs", "albums"):
            amount, whole = days[kind]["amount"], days[counted_in(kind)]
            weeks = simulate_total(whole, now, window, LEVELS, draws, np.random.default_rng(now))
            truth, new = amount[now:end].sum(axis=0), amount[:now].sum(axis=0) == 0
            for i, option in enumerate(SHARES):
                columns, final = simulate_shares(days[kind], whole, now, now, weeks, [option], np.random.default_rng(now))
                known, unknown = final[:, :len(columns)], final[:, len(columns):].sum(axis=1)
                scores[kind][i, s] = (miss(known, truth[columns]).sum() + miss(unknown, truth[new].sum())) / max(1, whole[now:end].sum())
    return scores


def supported(options: list, scores: np.ndarray, now: int) -> list:
    """The options that did about as well as the best one, judged only on stretches finished before `now`."""
    seen = scores[:, :max(0, now // window - 1)]
    n = seen.shape[1]
    if n < 4:
        return options  # too little history to judge: keep them all
    behind = seen - seen[seen.mean(axis=1).argmin()]
    doubt = behind.std(axis=1, ddof=1) / np.sqrt(n)  # with little data the doubt is large, so many stay
    return [o for o, keep in zip(options, behind.mean(axis=1) <= doubt) if keep]

# ─── Step 5: does it work? ───────────────────────────────────────────────────

def validate(days: dict, scores: dict, last_day: datetime.date) -> dict:
    """Go back to the first of every past month, forecast with only what was known then, and compare."""
    errors = {"model": [], "year so far": [], "last 8 weeks": []}
    total_held, held = [], {"artists": [], "songs": []}
    total, end = days["total"], position(last_day) + 1
    for month in range(3, 12 * 10):
        start = datetime.date(2024 + month // 12, month % 12 + 1, 1)  # from April 2024
        now, first = position(start), position(datetime.date(start.year, 1, 1))
        finish = min(position(datetime.date(start.year, 12, 31)) + 1, end)
        if finish - now < 14:
            break
        rng = np.random.default_rng(month)
        weeks = simulate_total(total, now, finish - now, supported(LEVELS, scores["total"], now), 500, rng)
        truth, year = total[now:finish].sum(), total[first:finish].sum()
        low, middle, high = np.quantile(weeks.sum(axis=1), [0.1, 0.5, 0.9])
        total_held.append(low <= truth <= high)

        rate = total[first:now].mean() if now > first else total[now - 365:now].mean()
        errors["model"].append(abs(middle - truth) / year)
        errors["year so far"].append(abs(rate * (finish - now) - truth) / year)
        errors["last 8 weeks"].append(abs(total[now - 56:now].mean() * (finish - now) - truth) / year)

        for kind in held:
            if kind == "songs":
                weeks = simulate_total(days["plays"], now, finish - now, supported(LEVELS, scores["plays"], now), 500, rng)
            columns, final = simulate_shares(days[kind], days[counted_in(kind)], first, now, weeks, supported(SHARES, scores[kind], now), rng)
            known = final[:, :len(columns)]
            top = np.argsort(-np.median(known, axis=0))[:10]
            low, high = np.quantile(known[:, top], [0.1, 0.9], axis=0)
            truth = days[kind]["amount"][first:finish].sum(axis=0)[columns[top]]
            held[kind].append(np.mean((low <= truth) & (truth <= high)))

    mean = {name: float(np.mean(e)) for name, e in errors.items()}
    checks = [
        check("Error below 'year so far' guess", 1 - mean["model"] / mean["year so far"], 0.1),
        check("Error below 'last 8 weeks' guess", 1 - mean["model"] / mean["last 8 weeks"], 0.0),
        check("Totals inside the 80% range", np.mean(total_held), 0.7),
        check("Top 10 artists inside their 80% range", np.mean(held["artists"]), 0.7),
        check("Top 10 songs inside their 80% range", np.mean(held["songs"]), 0.7),
        check("Months replayed", len(total_held), 24),
    ]
    return {"passed": all(c["passed"] for c in checks), "checks": checks}


def check(name: str, value: float, required: float) -> dict:
    return {"name": name, "value": round(float(value), 3), "required": required, "passed": bool(value >= required)}


# ─── Step 6: put it together ─────────────────────────────────────────────────

def interval(values: np.ndarray) -> dict:
    low, middle, high = np.quantile(values, [0.1, 0.5, 0.9])
    return {"estimate": round(float(middle)), "low": round(float(low)), "high": round(float(high)), "level": 0.8}


def ranking(table: dict, columns: np.ndarray, final: np.ndarray, first: int, now: int, amount: str) -> list[dict]:
    """The ten most likely to lead at the end of the year, with their rank today. `amount`: what is ranked."""
    so_far = table["amount"][first:now].sum(axis=0)
    rank_now = {int(c): i + 1 for i, c in enumerate(np.argsort(-so_far)) if so_far[c] > 0}
    known = final[:, :len(columns)]
    return [{
        "rank": i + 1, "name": table["names"][columns[j]]["name"], "artist_name": table["names"][columns[j]]["artist"], "image_url": None,
        amount: interval(known[:, j]), "observed_rank": rank_now.get(int(columns[j])),
    } for i, j in enumerate(np.argsort(-np.median(known, axis=0))[:10])]


def forecast(days: dict, scores: dict, as_of: datetime.date, year: int | None = None) -> ForecastResult:
    """The whole result, using nothing later than `as_of`. `year`: its year unless said otherwise.

    On 1 January the last finished day belongs to the old year: the new one then opens with nothing heard yet."""
    year = year or as_of.year
    new_year = datetime.date(year, 1, 1)
    rng = np.random.default_rng(as_of.toordinal())
    first, now = position(new_year), position(as_of) + 1
    days_left = (datetime.date(year, 12, 31) - as_of).days
    weeks = simulate_total(days["total"], now, days_left, supported(LEVELS, scores["total"], now), draws, rng)
    observed = float(days["total"][first:now].sum())
    # Songs have futures of their own, counted in plays
    plays = simulate_total(days["plays"], now, days_left, supported(LEVELS, scores["plays"], now), draws, np.random.default_rng(as_of.toordinal()))
    finals = {kind: simulate_shares(days[kind], days[counted_in(kind)], first, now, plays if kind == "songs" else weeks, supported(SHARES, scores[kind], now), rng)
              for kind in ("artists", "songs", "albums")}

    so_far = np.cumsum(days["total"][first:now])
    seen = sorted({*range(0, len(so_far), 7), len(so_far) - 1}) if len(so_far) else []
    trajectory = [{"date": (start + datetime.timedelta(days=first + i)).isoformat(), "observed": round(float(so_far[i])), "projected": None} for i in seen]
    running = observed + np.cumsum(weeks, axis=1)
    for i in range(weeks.shape[1]):
        low90, low50, middle, high50, high90 = (round(float(q)) for q in np.quantile(running[:, i], [0.05, 0.25, 0.5, 0.75, 0.95]))
        date = as_of + datetime.timedelta(days=min(7 * (i + 1), days_left))
        trajectory.append({"date": date.isoformat(), "observed": None, "projected": {"estimate": middle, "low50": low50, "high50": high50, "low90": low90, "high90": high90}})

    columns, final = finals["artists"]
    chance, names = chance_of_first(final), days["artists"]["names"]
    first_place = [{"artist_id": names[columns[j]]["key"], "name": names[columns[j]]["name"], "image_url": None, "probability": round(float(chance[j]), 3)}
                   for j in np.argsort(-chance[:len(columns)])[:5] if chance[j] >= 0.005]
    return {
        "year": year, "as_of": max(as_of, new_year).isoformat(), "observed_minutes": round(observed),
        "projected_minutes": interval(observed + weeks.sum(axis=1)), "trajectory": trajectory, "number_one": first_place,
        "rankings": {kind: ranking(days[kind], *finals[kind], first, now, "projected_plays" if kind == "songs" else "projected_minutes") for kind in finals}, "snapshots": [],
    }


def snapshot(result: ForecastResult) -> dict:
    best = result["number_one"][0]
    return {"as_of": result["as_of"], "projected_minutes": result["projected_minutes"], "leader": best["name"], "leader_probability": best["probability"]}


def run() -> dict:
    """Forecast this year from every finished day. Saves nothing."""
    from lib.attribution import load_archive
    from lib.config import archive_timezone
    from lib.identity import identify

    timezone = archive_timezone()
    now = datetime.datetime.now(datetime.timezone.utc)
    today = now.astimezone(ZoneInfo(timezone)).date()
    as_of = today - datetime.timedelta(days=1)
    listens, credits = load_archive()
    days = daily_minutes(identify(listens, credits), credits, timezone, as_of)
    scores = score_options(days)
    result = forecast(days, scores, as_of, today.year)  # from 1 January, the new year
    # What it would have said at the end of each earlier month this year
    month_ends = [d for m in range(2, 13) if (d := datetime.date(today.year, m, 1) - datetime.timedelta(days=1)) < as_of]
    result["snapshots"] = [snapshot(forecast(days, scores, d)) for d in month_ends] + [snapshot(result)]
    envelope = {
        "schema_version": 1, "feature": FEATURE, "simulated": False,
        "generated_at": now.isoformat(), "data_start": start.isoformat(), "data_end": as_of.isoformat(),
        "model": {"name": "simulated weeks with drifting shares", "version": "2"},
        "validation": validate(days, scores, as_of), "result": result,
    }
    if found := check_envelope(envelope):
        raise ValueError(f"The result does not fit the schema: {found[:5]}")
    return envelope


if __name__ == "__main__":
    out = run()
    for c in out["validation"]["checks"]:
        print("PASS" if c["passed"] else "FAIL", c["name"], c["value"], "(needs", c["required"], ")")
    r = out["result"]
    total = r["projected_minutes"]
    print(f"\n{r['year']}: {r['observed_minutes']} minutes by {r['as_of']}; heading for {total['estimate']} ({total['low']} to {total['high']})")
    print("Chance of finishing first:", ", ".join(f"{a['name']} {a['probability']:.0%}" for a in r["number_one"]))
    for kind, rows in r["rankings"].items():
        print(f"\nLikely top {kind}")
        for x in rows:
            unit = "plays" if kind == "songs" else "minutes"
            m = x[f"projected_{unit}"]
            print(f"  {x['rank']}. {x['name']}: {m['low']} to {m['high']} {unit} (now number {x['observed_rank']})")
    print("\nWhat it would have said earlier")
    for s in r["snapshots"]:
        m = s["projected_minutes"]
        print(f"  {s['as_of']}: {m['estimate']} ({m['low']} to {m['high']}), {s['leader']} {s['leader_probability']:.0%}")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(out))