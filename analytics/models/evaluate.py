"""
The figures behind the Results on /methodology, measured on the real archive.

    python evaluate.py evaluations.json

Each part repeats a model's own test and keeps the detail that the test averages away:
    journey     every quarter's genres on one map
    eras        do 60-, 90- and 120-day windows find the same shifts?
    obsession   three weeks after a peak are seen, the next four are predicted
    forecast    the year's total, forecast from the first of every month

Averages only: no song or artist is named. The output is still listening data, so it
goes to private storage (data/jobs/evaluations.ts) and never into this repository.
"""
from __future__ import annotations

import datetime
import json
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

from observatory import obsession_analysis as obsession, wrapped_forecast as forecast

WINDOWS = (60, 90, 120)  # days on each side of a date; a quarter, as used by Musical Eras, is about 90
SHUFFLES = 300
FORECAST_YEARS = 2  # the seasonal guess needs a full year before the one it predicts


def local_day(moment: str, timezone: str) -> datetime.date:
    return datetime.datetime.fromisoformat(moment.replace("Z", "+00:00")).astimezone(ZoneInfo(timezone)).date()


def month_starts(first: datetime.date, last: datetime.date) -> list[datetime.date]:
    months = range(first.year * 12 + first.month - 1, last.year * 12 + last.month)
    days = [datetime.date(m // 12, m % 12 + 1, 1) for m in months]
    return [d for d in days if first <= d <= last]


# ─── Musical Eras ────────────────────────────────────────────────────────────

def divergence(p: np.ndarray, q: np.ndarray) -> float:
    """Jensen-Shannon divergence between two sets of minutes, 0 to 1 (as jsd() in eras/stats.ts)."""
    p, q = p / p.sum(), q / q.sum()
    middle = (p + q) / 2

    def distance(x):
        heard = x > 0
        return (x[heard] * np.log2(x[heard] / middle[heard])).sum()

    return float((distance(p) + distance(q)) / 2)


def artist_grid(listens: list[dict], credits: list[dict], timezone: str) -> tuple[datetime.date, np.ndarray]:
    """Minutes per day (rows) and artist (columns), from the first steady month on."""
    first = forecast.start
    day = {l["id"]: (local_day(l["listened_at"], timezone) - first).days for l in listens}
    minutes = {l["id"]: l["ms"] / 60_000 for l in listens}
    column: dict[str, int] = {}
    cells = [(day[c["listen_id"]], column.setdefault(c["artist_key"], len(column)), minutes[c["listen_id"]] * c["share"])
             for c in credits if day.get(c["listen_id"], -1) >= 0]
    grid = np.zeros((max(d for d, _, _ in cells) + 1, len(column)))
    for d, a, m in cells:
        grid[d, a] += m
    return first, grid


def evaluate_eras(listens: list[dict], credits: list[dict], timezone: str) -> dict:
    first, grid = artist_grid(listens, credits, timezone)
    widest = max(WINDOWS)
    dates = month_starts(first + datetime.timedelta(days=widest), first + datetime.timedelta(days=len(grid) - widest))
    rng = np.random.default_rng(1)
    points, beyond_chance = [], []
    for date in dates:
        at = (date - first).days
        points.append({"date": date.isoformat(), **{f"d{w}": round(divergence(grid[at - w:at].sum(axis=0), grid[at:at + w].sum(axis=0)), 4) for w in WINDOWS}})
        # Is the change larger than when the same 26 weeks are dealt out at random?
        weeks = grid[at - 91:at + 91].reshape(26, 7, -1).sum(axis=1)
        real = divergence(weeks[:13].sum(axis=0), weeks[13:].sum(axis=0))
        dealt = [divergence(weeks[o[:13]].sum(axis=0), weeks[o[13:]].sum(axis=0)) for o in (rng.permutation(26) for _ in range(SHUFFLES))]
        beyond_chance.append(real > np.quantile(dealt, 0.95))
    lines = {w: np.array([p[f"d{w}"] for p in points]) for w in WINDOWS}
    return {
        "points": points,
        "agreement": {f"d{w}": round(float(np.corrcoef(lines[90], lines[w])[0, 1]), 3) for w in (60, 120)},
        "beyond_chance": {"dates": int(sum(beyond_chance)), "of": len(dates)},
        "period": [dates[0].isoformat(), dates[-1].isoformat()],
    }


def evaluate_journey(chapters: list[dict]) -> dict | None:
    """Principal components of the genre mix of each quarter, as worked out for Musical Eras.

    Square roots of shares are used, so that straight distances compare mixes fairly (Hellinger distance)."""
    quarters = [c for c in chapters if c["ms"] >= 5 * 3_600_000 and sum(g["share"] for g in c["genres"] if g["id"] != "unclassified") >= 0.6]
    if len(quarters) < 6:
        return None
    genres = sorted({g["id"] for c in quarters for g in c["genres"]} - {"unclassified"})
    shares = np.array([[next((g["share"] for g in c["genres"] if g["id"] == name), 0) for name in genres] for c in quarters])
    shares /= shares.sum(axis=1, keepdims=True)
    roots = np.sqrt(shares)
    centred = roots - roots.mean(axis=0)
    left, size, axes = np.linalg.svd(centred, full_matrices=False)
    at = left[:, :2] * size[:2]
    for axis in range(2):  # the sign of a component is arbitrary: time runs to the right and up
        if at[-1, axis] < at[0, axis]:
            at[:, axis], axes[axis] = -at[:, axis], -axes[axis]
    years, usual = sorted({c["year"] for c in quarters}), shares.mean(axis=0)
    typical = {y: shares[[c["year"] == y for c in quarters]].mean(axis=0) for y in years}
    stands_out = {y: int((mix - usual).argmax()) for y, mix in typical.items()}
    return {
        "quarters": [{"id": c["id"], "x": round(float(x), 4), "y": round(float(y), 4)} for c, (x, y) in zip(quarters, at)],
        # A year goes by the genre furthest above the average quarter
        "years": [{"year": y, "genre": genres[g], "share": round(float(typical[y][g]), 4), "usual": round(float(usual[g]), 4)} for y, g in stands_out.items()],
        "axes": [{"explained": round(float(size[a] ** 2 / (size ** 2).sum()), 4), "low": genres[int(axes[a].argmin())], "high": genres[int(axes[a].argmax())]} for a in range(2)],
    }


# ─── Anatomy of an Obsession ─────────────────────────────────────────────────

def evaluate_obsessions(listens: list[dict], credits: list[dict], timezone: str, today: datetime.date) -> dict:
    """The test in obsession_analysis.validate(), week by week. Plays are in % of the peak week."""
    seen, hidden = obsession.SEEN, obsession.HIDDEN
    episodes = obsession.detect_episodes(obsession.build_features(listens, credits, timezone, today))
    tests = [e for e in episodes if e["peak"] + seen + hidden <= len(e["item"]["plays"])]
    powers = [obsession.fit_decay(obsession.decline(e))["power"] for e in tests]
    observed, predicted = [], []
    guesses = {"average": [], "last week": [], "half of last week": []}
    for e in tests:
        plays = np.array(e["item"]["plays"][e["peak"]:e["peak"] + seen + hidden], dtype=float)
        others = [p for p, o in zip(powers, tests) if o["item"]["key"] != e["item"]["key"]]
        fit = obsession.fit_decay(plays[:seen].tolist(), usual_power=float(np.median(others)))
        observed.append(plays)
        predicted.append(fit["height"] * obsession.decay(fit["power"], np.arange(seen + hidden)))
        for name, value in (("average", plays[:seen].mean()), ("last week", plays[seen - 1]), ("half of last week", plays[seen - 1] / 2)):
            guesses[name].append(np.full(hidden, value))
    observed, predicted = np.array(observed), np.array(predicted)
    peak = observed[:, :1]

    # The range for one obsession comes from how far off the predictions for the others were
    miss = (observed - predicted) / peak
    keys = np.array([e["item"]["key"] for e in tests])
    low, high = (np.array([np.quantile(miss[keys != k], q, axis=0) for k in keys]) for q in (0.1, 0.9))
    held = (miss >= low) & (miss <= high)
    line = (predicted / peak).mean(axis=0)
    error = {"model": predicted[:, seen:], **{name: np.array(g) for name, g in guesses.items()}}
    share = observed / peak
    return {
        "seen_weeks": seen,
        "weeks": [{
            "day": 7 * k, "observed": round(float(share[:, k].mean()), 4), "predicted": round(float(line[k]), 4),
            "low": round(max(0.0, float(line[k] + low[:, k].mean())), 4) if k >= seen else None,
            "high": round(float(line[k] + high[:, k].mean()), 4) if k >= seen else None,
            "each": sorted(round(float(x), 3) for x in share[:, k]),
        } for k in range(seen + hidden)],
        "errors": {name: round(float(np.abs(observed[:, seen:] - guess).mean()), 3) for name, guess in error.items()},
        "inside_range": round(float(held[:, seen:].mean()), 3),
        "tested": len(tests),
        "period": [min(e["item"]["weeks"][e["peak"]] for e in tests).isoformat(), max(e["item"]["weeks"][e["peak"]] for e in tests).isoformat()],
    }


# ─── Wrapped Forecast ────────────────────────────────────────────────────────

def evaluate_forecast(listens: list[dict], timezone: str, last_day: datetime.date) -> dict:
    """The replay in wrapped_forecast.validate(), by month, with a seasonal guess added."""
    f = forecast
    total = f.daily_minutes([{**l, "song_key": "", "album_key": None} for l in listens], [], timezone, last_day)["total"]
    # Only the settings for the total are needed here, so only those are scored
    starts = range(f.window, len(total) - f.window + 1, f.window)
    scores = np.array([[f.miss(f.simulate_total(total, now, f.window, [option], 400, np.random.default_rng(now)).sum(axis=1), total[now:now + f.window].sum())
                        / max(1, total[now:now + f.window].sum()) for now in starts] for option in f.LEVELS])
    end = len(total)
    rows = []
    for year in range(last_day.year - FORECAST_YEARS + 1, last_day.year + 1):
        first = f.position(datetime.date(year, 1, 1))
        finish = min(f.position(datetime.date(year, 12, 31)) + 1, end)
        for month in range(2, 13):
            now = f.position(datetime.date(year, month, 1))
            if finish - now < 14:
                continue
            weeks = f.simulate_total(total, now, finish - now, f.supported(f.LEVELS, scores, now), 500, np.random.default_rng((year - 2024) * 12 + month - 1))
            truth, heard = total[now:finish].sum(), total[first:finish].sum()
            low, middle, high = np.quantile(weeks.sum(axis=1), [0.1, 0.5, 0.9])
            guesses = {
                "model": middle,
                "daily_average": total[first:now].mean() * (finish - now),
                "seasonal": total[now - 365:finish - 365].sum(),
                "last_8_weeks": total[now - 56:now].mean() * (finish - now),
            }
            rows.append({"month": month, "held": bool(low <= truth <= high), **{name: abs(g - truth) / heard for name, g in guesses.items()}})
    names = ("model", "daily_average", "seasonal", "last_8_weeks")
    months = [{"month": m, **{n: round(float(np.mean([r[n] for r in rows if r["month"] == m])), 4) for n in names}} for m in sorted({r["month"] for r in rows})]
    return {
        "months": months, "errors": {n: round(float(np.mean([r[n] for r in rows])), 4) for n in names},
        "inside_range": round(float(np.mean([r["held"] for r in rows])), 3), "tested": len(rows),
        "years": [last_day.year - FORECAST_YEARS + 1, last_day.year], "until": last_day.isoformat(),
    }


def evaluate(listens: list[dict], credits: list[dict], chapters: list[dict], timezone: str, now: datetime.datetime) -> dict:
    today = now.astimezone(ZoneInfo(timezone)).date()
    yesterday = today - datetime.timedelta(days=1)
    past = [l for l in listens if local_day(l["listened_at"], timezone) <= yesterday]
    ids = {l["id"] for l in past}
    return {
        "schema_version": 1, "generated_at": now.isoformat(),
        "journey": evaluate_journey(chapters),
        "eras": evaluate_eras(past, [c for c in credits if c["listen_id"] in ids], timezone),
        "obsession": evaluate_obsessions(listens, credits, timezone, today),
        "forecast": evaluate_forecast(past, timezone, yesterday),
    }


if __name__ == "__main__":
    from lib.attribution import load_archive
    from lib.config import archive_timezone
    from observatory.musical_universe import saved

    chapters = (saved("eras", "archive.json") or {"chapters": []})["chapters"]
    out = evaluate(*load_archive(), chapters, archive_timezone(), datetime.datetime.now(datetime.timezone.utc))
    Path(sys.argv[1]).write_text(json.dumps(out))
    print("Evaluated:", ", ".join(k for k in out if isinstance(out[k], dict)))
