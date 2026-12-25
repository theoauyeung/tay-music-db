"""
Wrapped Forecast. Version 2: simulated weeks with drifting shares; songs are ranked by plays.

WHAT IT DOES
    Says where the year will end: total minutes, the top artists, songs and albums,
    and each artist's chance of finishing first. Always with a range, never one number.

THE IDEA
    In plain words: nobody knows the rest of the year, so the model plays it out 2,000
    times, each time with different luck. Endings that come up often are likely.
    In statistics: a Monte Carlo simulation. Every estimate, range and probability is
    a count over simulated futures. Artists and albums share the futures of the total
    minutes, so they always agree with it. Songs have their own, counted in plays.

THE STEPS (each has its own section below)
    1. Add up the listening of every day so far.
    2. How much: build each future week from a real past week, then let the overall
       level of listening change a little from week to week.
    3. Who: split each future week among artists, whose shares also change every week.
    4. Learn the settings by forecasting past stretches whose answer is known.
    5. Test the whole forecast on past months.
    6. Count the futures and write the result.

THE FORMULAS (the symbols used on /methodology and in the video)
    Total for the year:   T = y + sum over h of  W_h * exp(e_1 + ... + e_h)
        T    the year's total minutes
        y    minutes already played
        h    a week still to come: 1 is next week
        W_h  a real past week, copied at random. Recent weeks are picked more often
             (a bootstrap, weighted by recency).
        e_j  epsilon: a random change in how much you listen in week j. +0.07 is about
             7% more, -0.05 about 5% less. Drawn from a normal distribution (a bell
             curve) centred on 0, so small changes are common and big ones rare.
             Strictly it is a change in the logarithm, which is close to a percentage.
        exp  turns the added-up changes into a multiplier: 0.07 - 0.05 = 0.02, and
             exp(0.02) = 1.02, so that week is 2% bigger than the one it copies.
        Each change carries over to all later weeks. That is a random walk, and it is
        why the forecast gets less certain the further ahead it looks.

    An artist's share:    z_now = rho * z_last_week + eta
                          share = u * exp(z) / (the same for every artist, added up, + o)
        u    the artist's usual share of your listening, over the whole history
        z    the gap between their share now and their usual one, as a logarithm.
             0 is as usual; above 0 is more than usual, such as an obsession.
        rho  how much of that gap is left a week later. At 0.9 it loses a tenth every
             week, so an obsession fades. At 1 nothing fades.
        eta  the week's surprise: a random change to the gap, also from a bell curve.
             It stands for whatever the model cannot foresee, such as a new album.
        o    the share of all the artists too small to simulate one by one
        A value that keeps part of its last value and adds a random change is an
        autoregressive process, AR(1). Dividing by the sum makes the shares add up to
        100%, like a softmax.

IS IT ANY GOOD?
    - Settings are compared with the CRPS, a score for forecasts that are ranges. It is
      roughly the average miss, and it gets worse for being wrong and for being vague.
    - The forecast is replayed from past months with only what was known then. It must
      beat two simple guesses, and its 80% ranges must hold the truth at least 70% of
      the time (`validate`).
    - One snapshot is kept per month end, to show how the forecast has moved.

LIMITS
    A few years of history are too few to learn seasons, and new releases cannot be
    foreseen. Spotify's Wrapped stops counting before the year ends and weighs artists
    its own way, so this forecasts this archive's year, not Wrapped itself.

OUTPUT
    contracts.ForecastResult. Each day is observed or projected, never both.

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
# how many versions of the rest of the year are imagined (Monte Carlo draws)
start = datetime.date(2023, 12, 1) # first full month of history 
smallest_share = 0.001 # an artist not heard yet starts at 0.1%: from exactly 0 they could never grow, and log(0) does not exist
top = 150 # artists, songs or albums simulated one by one; the rest are lumped together
window = 91 # settings are tested on stretches of 91 days (13 weeks) that do not overlap 

# Nobody knows in advance how fast habits change, so each setting has several candidate
# values. The model tries every combination (a grid search: 16 here, 54 below) and keeps
# the ones that forecast your past well (step 4).

# How much you listen, in total:
LEVELS = list(product(
    (2, 4, 8, 16),              # memory: a week this many weeks old is half as likely to be copied as the latest one (a half-life)
    (0.05, 0.08, 0.11, 0.15),   # drift (sigma): typical size of the weekly change in your level; 0.05 is about 5%. The standard deviation of epsilon
))
# How that listening is divided among artists, songs or albums:
SHARES = list(product(
    (3, 8),                     # memory: the same half-life, used to work out each artist's share right now
    (0.2, 0.35, 0.5),           # drift: typical size of a week's surprise for one artist; 0.2 is about 20% of their share. The standard deviation of eta
    (0.9, 0.95, 1.0),           # pull (rho): how much of the gap from their usual share is left a week later; 1.0 means obsessions never fade
    (20, 60, 180),              # newcomers: empty places kept for artists you have not heard yet
))


# ─── Step 1: listening per day ─────────────────────────────────────────────────
# Turns the list of plays into tables with one row per day and one column per artist,
# song or album. Everything after this works on those tables.

def daily_minutes(listens: list[dict], credits: list[dict], timezone: str, last_day: datetime.date) -> dict:
    """Minutes per day in total, per artist and per album; plays per day in total and per song. Stops at `last_day`."""
    zone = ZoneInfo(timezone)
    # The calendar day of each play where you live, not in UTC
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
        grid = np.zeros((n_days, len(index)), dtype=np.float32)  # days down, artists (or songs, albums) across
        for day, column, value in cells:
            grid[day, column] += value
        return {"names": names, "amount": grid}

    return {
        "total": total,
        "plays": plays,
        # A song by several artists is divided between them: `credit` is each one's part
        "artists": table((c["listen_id"], c["artist_key"], c["artist_name"], None, minutes[c["listen_id"]] * c["credit"]) for c in credits if c["listen_id"] in minutes),
        "songs": table((l["id"], l["song_key"], l["track_name"], l["artist_name"], 1) for l in listens),
        "albums": table((l["id"], l["album_key"], l["album_name"], l["artist_name"], minutes[l["id"]]) for l in listens if l["album_key"]),
    }



# ─── Step 2: how much you will listen ────────────────────────────────────────
# Plain: to imagine next week, copy a real week from the past, then make it a little bigger
#   or smaller, because habits change. Repeat for every week until New Year.
# Technical: a recency-weighted bootstrap of weekly totals, multiplied by a level that
#   follows a random walk on the log scale.

def position(day: datetime.date) -> int:
    """Which row of the tables a date is: days since the history starts."""
    return (day - start).days


def by_week(daily: np.ndarray, now: int) -> np.ndarray:
    """Add days up into 7-day weeks that end just before day number `now`."""
    weeks = now // 7  # whole weeks only: a few days at the very start may be left over
    return daily[now - weeks * 7:now].reshape(weeks, 7, *daily.shape[1:]).sum(axis=1)


def recency(weeks: int, memory: float) -> np.ndarray:
    """How likely each past week is to be copied. The chances add up to 1.

    A week that is `memory` weeks older than another is half as likely (exponential decay).
    With memory 4, compared with the latest week: 4 weeks earlier 1/2, 8 weeks 1/4, 12 weeks 1/8."""
    weights = 0.5 ** (np.arange(weeks)[::-1] / memory)
    return weights / weights.sum()


def simulate_total(total: np.ndarray, now: int, days_left: int, options: list, draws: int, rng) -> np.ndarray:
    """Minutes in each week to come: one row per imagined future, one column per week.

    This is W_h * exp(e_1 + ... + e_h) from the top of the file. The options that passed
    step 4 share the futures equally, so doubt about the settings widens the range too
    (model averaging)."""
    past = by_week(total, now)
    n = int(np.ceil(days_left / 7))  # weeks left, counting a cut-off last one
    parts = []
    for rows, (memory, drift) in zip(np.array_split(np.arange(draws), len(options)), options):
        size = (len(rows), n)
        # W: copy real past weeks at random, recent ones more often
        picked = rng.choice(past, size=size, p=recency(len(past), memory))
        # Read the next line from the inside out:
        #   rng.normal  epsilon: a random change for every week, up or down, usually about `drift` in size
        #   cumsum      adds each change to the ones before it, because a change in habits lasts
        #   exp         turns the sum into a multiplier: 0 leaves the week as it is, 0.02 makes it 2% bigger
        # Example: +0.07 in week 1 and -0.05 in week 2 give 1.07 times week 1 and 1.02 times week 2.
        parts.append(picked * np.exp(np.cumsum(rng.normal(0, drift, size), axis=1)))
    weeks = rng.permutation(np.concatenate(parts))  # shuffle, so the options here do not line up with those of step 3
    if n:
        weeks[:, -1] *= (days_left - 7 * (n - 1)) / 7  # the last week may be cut off by New Year
    return weeks

# ─── Step 3: who you will listen to ──────────────────────────────────────────
# Plain: every artist has a usual share of your listening and a share right now. Someone you
#   are obsessed with is far above usual. Each week that gap shrinks a little, because
#   obsessions fade, and also changes at random, because taste is full of surprises.
# Technical: the log-ratio of the current share to the long-run share follows an AR(1)
#   process for each artist; shares are then normalised to add up to 1 and multiplied by
#   the simulated weeks of step 2.

def simulate_shares(table: dict, total: np.ndarray, first: int, now: int, weeks: np.ndarray, options: list, rng) -> tuple[np.ndarray, np.ndarray]:
    """Minutes, or plays for songs, at the end of the year: which columns were simulated, and one row per imagined future.

    The columns after those are artists you have not heard yet. Songs and albums go
    through the same steps; "artist" below stands for any of them."""
    past, past_total = by_week(table["amount"], now), by_week(total, now)
    usual_share = past.sum(axis=0) / past_total.sum()     # u: share of the whole history
    so_far = table["amount"][first:now].sum(axis=0)       # already played this year
    # Simulate the artists who matter most: big in the last 8 weeks, over all time or this year
    size = past[-8:].sum(axis=0) / max(1, past_total[-8:].sum()) + usual_share + so_far / max(1, total[first:now].sum())
    columns = np.argsort(-size)[:top]

    final = np.zeros((len(weeks), len(columns) + max(newcomers for *_, newcomers in options)))
    final[:, :len(columns)] = so_far[columns]  # every future starts from what has already been played
    for rows, (memory, drift, pull, newcomers) in zip(np.array_split(np.arange(len(weeks)), len(options)), options):
        recent = recency(len(past), memory)
        now_share = recent @ past[:, columns] / max(1, recent @ past_total)  # share right now: recent weeks count most
        everyone_else = max(0.02, 1 - now_share.sum())  # o: all the artists not simulated one by one, at least 2%
        # Add the empty places for newcomers, then take logarithms. On a log scale doubling and
        # halving are steps of the same size, and a share can never fall below zero.
        now_share, usual = (np.log(np.maximum(np.append(x, np.zeros(newcomers)), smallest_share)) for x in (now_share, usual_share[columns]))
        gap = np.tile(now_share - usual, (len(rows), 1))   # z: 0 is as usual, above 0 is more than usual lately
        for week in weeks[rows].T:
            # pull * gap  keeps part of last week's gap: 0.9 keeps 90%, so an obsession fades (rho)
            # rng.normal  adds the week's surprise, up or down, usually about `drift` in size (eta)
            gap = pull * gap + rng.normal(0, drift, gap.shape)
            share = np.exp(usual + gap)                                # from logarithms back to shares: u * exp(z)
            share /= share.sum(axis=1, keepdims=True) + everyone_else  # divide by the sum, so all shares add up to 100%
            final[rows, :gap.shape[1]] += share * week[:, None]        # share of the week times its minutes, added to the year
    return columns, final


def chance_of_first(final: np.ndarray) -> np.ndarray:
    """In what part of the imagined futures each column came first: 900 wins in 2,000 futures is a 45% chance."""
    return np.bincount(final.argmax(axis=1), minlength=final.shape[1]) / len(final)

# ─── Step 4: learn the settings ──────────────────────────────────────────────
# Plain: go back in time, forecast the next 13 weeks with every combination of settings, and
#   see which came closest to what really happened.
# Technical: a grid search with rolling-origin evaluation, scored by the CRPS. Every
#   combination close to the best is kept, not just the winner, to avoid overfitting.

def miss(imagined: np.ndarray, truth) -> np.ndarray:
    """How wrong a set of futures was, in minutes (or plays). Lower is better.

    This is the CRPS, the continuous ranked probability score: E|X - x| - E|X - X'| / 2.
      E|X - x|       how far the imagined outcomes X were from the truth x, on average
      E|X - X'| / 2  half the average distance between two imagined outcomes, taken off
                     so that honest doubt is not punished twice
    Being sure and wrong scores badly, and so does a range so wide that it says nothing.
    If all the futures were the same, it would simply be the size of the miss."""
    x = np.sort(imagined, axis=0)
    n = len(x)
    # E|X - X'| / 2 without comparing every pair: once sorted, each value's position is enough
    spread = np.tensordot(2 * np.arange(1, n + 1) - n - 1, x, axes=1) / n**2
    return np.abs(x - truth).mean(axis=0) - spread


def counted_in(kind: str) -> str:
    """Songs are ranked by plays, artists and albums by minutes: the name of the matching total."""
    return "plays" if kind == "songs" else "total"


def score_options(days: dict, draws: int = 100) -> dict:
    """Forecast every past stretch of 13 weeks with every option. One row per option, one column per stretch.

    Scores are divided by what was really played, so that busy and quiet stretches count alike."""
    total = days["total"]
    starts = range(window, len(total) - window + 1, window)
    scores = {whole: np.zeros((len(LEVELS), len(starts))) for whole in ("total", "plays")}
    scores |= {kind: np.zeros((len(SHARES), len(starts))) for kind in ("artists", "songs", "albums")}
    for s, now in enumerate(starts):
        end = now + window  # the model sees only the days before `now`; now to `end` is the answer
        for whole in ("total", "plays"):
            truth = days[whole][now:end].sum()
            for i, option in enumerate(LEVELS):
                weeks = simulate_total(days[whole], now, window, [option], 4 * draws, np.random.default_rng(now))  # the same luck for every option, for a fair comparison
                scores[whole][i, s] = miss(weeks.sum(axis=1), truth) / max(1, truth)
        for kind in ("artists", "songs", "albums"):
            amount, whole = days[kind]["amount"], days[counted_in(kind)]
            weeks = simulate_total(whole, now, window, LEVELS, draws, np.random.default_rng(now))
            truth, new = amount[now:end].sum(axis=0), amount[:now].sum(axis=0) == 0
            for i, option in enumerate(SHARES):
                columns, final = simulate_shares(days[kind], whole, now, now, weeks, [option], np.random.default_rng(now))
                # Artists already heard are scored one by one, newcomers together: nobody can name them in advance
                known, unknown = final[:, :len(columns)], final[:, len(columns):].sum(axis=1)
                scores[kind][i, s] = (miss(known, truth[columns]).sum() + miss(unknown, truth[new].sum())) / max(1, whole[now:end].sum())
    return scores


def supported(options: list, scores: np.ndarray, now: int) -> list:
    """The options that did about as well as the best one, judged only on stretches finished before `now`.

    With so few stretches the best may only have been lucky. An option stays if it is behind
    by no more than chance could explain: one standard error of its average distance from
    the best (the one-standard-error rule, on paired differences)."""
    seen = scores[:, :max(0, now // window - 1)]
    n = seen.shape[1]
    if n < 4:
        return options  # too little history to judge: keep them all
    behind = seen - seen[seen.mean(axis=1).argmin()]  # how much worse than the best, stretch by stretch
    doubt = behind.std(axis=1, ddof=1) / np.sqrt(n)  # the standard error: with little data the doubt is large, so many stay
    return [o for o, keep in zip(options, behind.mean(axis=1) <= doubt) if keep]

# ─── Step 5: does it work? ───────────────────────────────────────────────────
# Plain: pretend it is the first of an earlier month, make the forecast, and check it against
#   what really happened. A good model beats simple guesses and is honest about its doubt.
# Technical: a rolling-origin backtest of the median's error against two baselines, and of
#   the coverage of the 80% intervals.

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
        # 8 in 10 futures lie between the 10% and 90% marks; half lie below the middle one (the median)
        low, middle, high = np.quantile(weeks.sum(axis=1), [0.1, 0.5, 0.9])
        total_held.append(low <= truth <= high)

        # The simple guesses: carry on at this year's daily average, or at the pace of the last 8 weeks
        rate = total[first:now].mean() if now > first else total[now - 365:now].mean()
        errors["model"].append(abs(middle - truth) / year)
        errors["year so far"].append(abs(rate * (finish - now) - truth) / year)
        errors["last 8 weeks"].append(abs(total[now - 56:now].mean() * (finish - now) - truth) / year)

        # Did the top 10 artists and songs also land inside their own ranges?
        for kind in held:
            if kind == "songs":
                weeks = simulate_total(days["plays"], now, finish - now, supported(LEVELS, scores["plays"], now), 500, rng)
            columns, final = simulate_shares(days[kind], days[counted_in(kind)], first, now, weeks, supported(SHARES, scores[kind], now), rng)
            known = final[:, :len(columns)]
            top = np.argsort(-np.median(known, axis=0))[:10]
            low, high = np.quantile(known[:, top], [0.1, 0.9], axis=0)
            truth = days[kind]["amount"][first:finish].sum(axis=0)[columns[top]]
            held[kind].append(np.mean((low <= truth) & (truth <= high)))

    # The first two values are how much smaller the model's error is: 0.1 means 10% smaller.
    # The next three are how often the truth was inside an 80% range. The mark is 70%, because
    # few months are replayed and they overlap, so the count is rough.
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
# Plain: line up the 2,000 endings. The middle one is the forecast; leaving out the lowest and
#   the highest tenth gives the range.
# Technical: the median and the 10th and 90th percentiles of the simulated distribution.

def interval(values: np.ndarray) -> dict:
    """The middle future, and the range that holds 8 in 10 of them (an 80% prediction interval)."""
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

    # The line on the chart: what was really played (one point a week), then the projection with
    # two bands, holding 50% and 90% of the futures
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
    """The headline of one forecast, kept to show how it moved over the year."""
    best = result["number_one"][0]
    return {"as_of": result["as_of"], "projected_minutes": result["projected_minutes"], "leader": best["name"], "leader_probability": best["probability"]}


def run() -> dict:
    """Forecast this year from every finished day: learn the settings, forecast, test. Saves nothing."""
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