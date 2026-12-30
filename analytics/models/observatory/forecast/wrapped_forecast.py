"""
Year-End Forecast 

WHAT IT ANSWERS
    Where will this year end? How many minutes in total, which artists, songs and albums
    on top, and how likely is each artist to finish first? Every answer is a range or a
    probability, because the rest of the year has not happened yet.

HOW IT WORKS
    In plain words
        The program plays out the rest of the year 2,000 times. Each version is a year
        that could happen, built from weeks that did happen. If an artist finishes first
        in 1,080 of the 2,000, their chance is 54%.
    In statistics
        A Monte Carlo simulation with two parts: a recency-weighted bootstrap of weekly
        listening whose level follows a random walk, and an AR(1) process for the
        log-share of each artist. Estimates are medians of the simulated outcomes, ranges
        are their quantiles, and probabilities are how often something occurs in them.

THE SIX STEPS (each is a section below)
    1. Tables          minutes and plays per day
    2. How much        total listening in every week still to come
    3. Who             how each of those weeks is divided among artists, songs or albums
    4. Settings        which settings forecast past listening best
    5. Test            does the whole forecast beat simple guesses on past months?
    6. Result          count the 2,000 futures and write down what they say

THE TWO FORMULAS
    How much:   T = y + sum over h of [ W_h * exp(e_1 + ... + e_h) ]

        T     total minutes at the end of the year
        y     minutes already played
        W_h   the minutes of a real past week, drawn at random for future week h.
              Recent weeks are drawn more often.
        e_h   a random change in the level of listening in week h, normally distributed
              around 0. It is on the log scale, where +0.07 means about 7% more.

        Example. Week 1 copies a week of 800 minutes and draws +0.07: 800 * exp(0.07) = 858.
        Week 2 copies one of 700 and draws -0.05: 700 * exp(0.07 - 0.05) = 714. The +0.07 of
        week 1 still counts, because a change in habits lasts. Changes that add up are a
        random walk, and the reason why the range widens the further ahead it looks.

    Who:        z_h = rho * z_(h-1) + n_h        share_h = u * exp(z_h) / (sum over all + o)

        u     the artist's usual share: their part of all listening since the history starts
        z     how far their share is from usual now, on the log scale. 0 is as usual,
              0.69 is twice as much (exp(0.69) = 2), -0.69 is half.
        rho   persistence: how much of that distance is left a week later
        n_h   the week's surprise, normally distributed around 0
        o     the share of everyone too small to simulate one by one. It stays as it is today.

        Example. An artist is usually 5% of listening and 15% at the moment: three times as
        much, so z = 1.10. With rho = 0.9 and no surprises z is 0.65 five weeks later, which
        is 1.9 times as much, or about 10%. The obsession fades, but not at once. This is mean reversion.

    Artist minutes in a week = minutes of the week * share of the artist.
    So 800 minutes at a 15% share are 120 minutes.

UNITS
    Artists and albums are measured in minutes and are divided from the same simulated
    weeks, so within one future they fit its total. Songs are ranked by plays everywhere on
    the site, so they have simulated weeks of their own, counted in plays.

WHAT IT CANNOT DO
    - Seasons. Three years are too few to learn that summers or holidays differ.
    - News. A new release is only possible as a random surprise, never foreseen.
    - Newcomers by name. Room is kept for music never heard before (`newcomers`), so that
      the known artists do not get all of the listening. How much they get together is
      tested. How far one of them gets is not: over 13 weeks the model gave a newcomer a 10%
      chance of a top 10 where it happened in 40% of the tests. Do not publish that number.
    - Spotify Wrapped. That ends before the year does and counts artists in its own way.
      This is a forecast of the listening in this archive.

FILES
    Result    contracts.ForecastResult, checked before it is returned
    Archive   forecast_archive.py: earlier forecasts and the simulated years, for the site
    Storage   data/jobs/observatory.ts. This script saves nothing by itself.

RUN (from analytics/models)
    python -m observatory.forecast.wrapped_forecast                                    print the forecast
    python -m observatory.forecast.wrapped_forecast result.json                        and write it to a file
    python -m observatory.forecast.wrapped_forecast result.json --replay-from=2025     and replay all earlier forecasts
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

from ..contracts import ForecastResult, check_envelope

FEATURE = "wrapped_forecast"
MODEL_VERSION = "2"

# ─── Constants ───────────────────────────────────────────────────────────────

draws = 2000                        # simulated futures (Monte Carlo draws). Enough that a probability of 50% is off by about 1 point
start = datetime.date(2023, 12, 1)  # first full month of history
smallest_share = 0.001              # 0.1%, the least anyone starts from. A share of 0 could never grow, and its logarithm does not exist
top = 150                           # artists, songs or albums simulated one by one. The rest stay together as `o`
window = 91                         # days in one test stretch of step 4: 13 weeks, about a season

# ─── Candidate settings ──────────────────────────────────────────────────────
# Nobody can say in advance how fast habits change. So each setting gets a few plausible
# values, every combination is tried on past listening (a grid search), and step 4 keeps the
# ones that did well.

# How much is played: 4 * 4 = 16 combinations
LEVELS = list(product(
    (2, 4, 8, 16),              # memory, a half-life in weeks: how much older a past week must be to be drawn half as often
    (0.05, 0.08, 0.11, 0.15),   # drift, the standard deviation of e: 0.05 means the level usually changes by up to about 5% a week
))
# Who is played: 2 * 3 * 3 * 3 = 54 combinations
SHARES = list(product(
    (3, 8),                     # memory, a half-life in weeks: which weeks count towards an artist's share "now"
    (0.2, 0.35, 0.5),           # drift, the standard deviation of n: 0.2 means a share usually changes by up to about 20% a week (of itself)
    (0.9, 0.95, 1.0),           # pull, called rho above: the part of the distance from usual that is left after a week. 1.0: nothing fades
    (20, 60, 180),              # newcomers: places kept for music never heard before, each starting at `smallest_share`
))


# ─── Step 1: listening per day ─────────────────────────────────────────────────
# Plain: a big table for artists, one for songs and one for albums. Each row is a day, each
#   column an artist (or song, or album), each cell what was played that day.
# Technical: dense day-by-entity matrices. From here on a date is a row number, see position().

def daily_minutes(listens: list[dict], credits: list[dict], timezone: str, last_day: datetime.date) -> dict:
    """The tables of step 1, up to and including `last_day`.

    total, plays      one number per day: all minutes, all plays
    artists, albums   minutes per day (a play is divided among its artists by `credit`)
    songs             plays per day"""
    zone = ZoneInfo(timezone)
    # A play counts on the day it was at home. In UTC an evening in California is already tomorrow
    day_of = {l["id"]: datetime.datetime.fromisoformat(l["listened_at"].replace("Z", "+00:00")).astimezone(zone).date() for l in listens}
    listens = [l for l in listens if start <= day_of[l["id"]] <= last_day]
    minutes = {l["id"]: l["ms"] / 60_000 for l in listens}
    n_days = (last_day - start).days + 1

    total, plays = np.zeros(n_days), np.zeros(n_days)
    for l in listens:
        plays[(day_of[l["id"]] - start).days] += 1
        total[(day_of[l["id"]] - start).days] += minutes[l["id"]]

    def table(rows):
        """From rows of (listen id, key, name, artist, amount) to {names of the columns, day-by-column matrix}."""
        index, names, cells = {}, [], []
        for listen, key, name, artist, amount in rows:
            if key not in index:
                index[key] = len(index)
                names.append({"key": key, "name": name, "artist": artist})
            cells.append(((day_of[listen] - start).days, index[key], amount))
        grid = np.zeros((n_days, len(index)), dtype=np.float32)  # float32: half the memory, precise enough
        for day, column, value in cells:
            grid[day, column] += value
        return {"names": names, "amount": grid}

    return {
        "total": total,
        "plays": plays,
        # `credit` is each artist's part of a play. The parts of one play add up to 1
        "artists": table((c["listen_id"], c["artist_key"], c["artist_name"], None, minutes[c["listen_id"]] * c["credit"]) for c in credits if c["listen_id"] in minutes),
        "songs": table((l["id"], l["song_key"], l["track_name"], l["artist_name"], 1) for l in listens),
        "albums": table((l["id"], l["album_key"], l["album_name"], l["artist_name"], minutes[l["id"]]) for l in listens if l["album_key"]),
    }



# ─── Step 2: how much you will listen ────────────────────────────────────────
# Plain: to simulate a future week, copy a real one from the past, then make it a little
#   bigger or smaller, because habits change. Do this for every week until New Year.
# Technical: a bootstrap of weekly totals with exponentially decaying weights, multiplied by
#   the exponential of a Gaussian random walk. Copying real weeks keeps their true spread,
#   quiet and extreme weeks included, without assuming a distribution for them.

def position(day: datetime.date) -> int:
    """The row of a date in the tables: 0 is the first day of the history."""
    return (day - start).days


def by_week(daily: np.ndarray, now: int) -> np.ndarray:
    """Weekly sums of a daily table, oldest first. The last week ends the day before row `now`.

    So these are the last 7 days, the 7 before, and so on, not calendar weeks. Up to 6 days
    at the very start of the history do not fill a week and are left out."""
    weeks = now // 7
    return daily[now - weeks * 7:now].reshape(weeks, 7, *daily.shape[1:]).sum(axis=1)


def recency(weeks: int, memory: float) -> np.ndarray:
    """The weight of each past week, oldest first. The weights add up to 1.

    Exponential decay: `memory` weeks further back means half the weight. With memory 4, next
    to the latest week: 1/2 four weeks earlier, 1/4 eight weeks earlier, 1/8 twelve weeks earlier."""
    weights = 0.5 ** (np.arange(weeks)[::-1] / memory)
    return weights / weights.sum()


def simulate_total(total: np.ndarray, now: int, days_left: int, options: list, draws: int, rng) -> np.ndarray:
    """Minutes (or plays) in every week still to come: one row per future, one column per week.

    This is W_h * exp(e_1 + ... + e_h) of the top comment. Every setting in `options` makes an
    equal part of the futures. Not knowing which setting is right is a doubt as well, and this
    way it is part of the range (model averaging)."""
    past = by_week(total, now)
    n = int(np.ceil(days_left / 7))  # weeks left, counting an incomplete last one
    parts = []
    for rows, (memory, drift) in zip(np.array_split(np.arange(draws), len(options)), options):
        size = (len(rows), n)
        # W: draw past weeks, with replacement, so the same week can come back
        picked = rng.choice(past, size=size, p=recency(len(past), memory))
        # From the inside out:
        #   rng.normal  e: one random change per week, up or down, on the log scale
        #   cumsum      each week keeps the changes of all weeks before it (the random walk)
        #   exp         from the log scale to a multiplier: 0 is 1.00, 0.02 is 1.02
        # Ups and downs are equally likely, so the median stays level. But doubling adds more than
        # halving takes away, which is why the ranges reach further up than down.
        parts.append(picked * np.exp(np.cumsum(rng.normal(0, drift, size), axis=1)))
    weeks = rng.permutation(np.concatenate(parts))  # mix the settings, or those of step 3, dealt out in the same order, would always meet the same ones
    if n:
        weeks[:, -1] *= (days_left - 7 * (n - 1)) / 7  # New Year may cut the last week short: 3 days count for 3/7
    return weeks


# ─── Step 3: who you will listen to ──────────────────────────────────────────
# Plain: every artist has a usual share of the listening and a share right now. In an
#   obsession the share now is far above usual. Week by week it returns towards usual, and
#   on the way it changes at random, because taste is full of surprises.
# Technical: the log-ratio of current to long-run share follows an AR(1) process, independent
#   for each artist. Shares are normalised as in a softmax and multiplied by the weeks of step 2.

def simulate_shares(table: dict, total: np.ndarray, first: int, now: int, weeks: np.ndarray, options: list, rng, paths: dict | None = None) -> tuple[np.ndarray, np.ndarray]:
    """The amount of every artist at the end of the year, in every future. "Artist" also stands for song or album.

    first, now   rows of 1 January and of the first day that is not known yet
    weeks        the simulated weeks of step 2, in the unit of the table
    paths        {number of weeks: None}: filled with the amounts after that many weeks. It
                 only takes notes. The futures are the same with or without it.

    Returns (columns, final). `columns`: which columns of the table were simulated. `final`: one
    row per future; its first len(columns) columns belong to them, the rest are places for newcomers."""
    past, past_total = by_week(table["amount"], now), by_week(total, now)
    usual_share = past.sum(axis=0) / past_total.sum()     # u: over the whole history, every week counting the same
    so_far = table["amount"][first:now].sum(axis=0)       # already played this year, and certain
    # Who may still matter: anyone big in the last 8 weeks, over all time or this year
    size = past[-8:].sum(axis=0) / max(1, past_total[-8:].sum()) + usual_share + so_far / max(1, total[first:now].sum())
    columns = np.argsort(-size)[:top]

    final = np.zeros((len(weeks), len(columns) + max(newcomers for *_, newcomers in options)))
    final[:, :len(columns)] = so_far[columns]  # every future starts from there
    for rows, (memory, drift, pull, newcomers) in zip(np.array_split(np.arange(len(weeks)), len(options)), options):
        recent = recency(len(past), memory)
        now_share = recent @ past[:, columns] / max(1, recent @ past_total)  # share now: an average in which recent weeks count most
        everyone_else = max(0.02, 1 - now_share.sum())  # o: everyone not simulated one by one. Never below 2%, or known artists would get everything
        # Append the places for newcomers, then take logarithms. On the log scale doubling and
        # halving are steps of the same size, and no share can fall below zero.
        now_share, usual = (np.log(np.maximum(np.append(x, np.zeros(newcomers)), smallest_share)) for x in (now_share, usual_share[columns]))
        gap = np.tile(now_share - usual, (len(rows), 1))   # z, the same at the start of every future
        for passed, week in enumerate(weeks[rows].T, 1):
            # z_h = rho * z_(h-1) + n_h: closer to usual, plus the surprise of the week
            gap = pull * gap + rng.normal(0, drift, gap.shape)
            share = np.exp(usual + gap)                                # u * exp(z), not yet adding up to 1
            share /= share.sum(axis=1, keepdims=True) + everyone_else  # now they do, together with everyone else
            final[rows, :gap.shape[1]] += share * week[:, None]        # share of the week * minutes of the week
            if paths and passed in paths:
                if paths[passed] is None:
                    paths[passed] = np.zeros(final.shape, dtype=np.float32)
                paths[passed][rows] = final[rows]
    return columns, final


def chance_of_first(final: np.ndarray) -> np.ndarray:
    """The part of the futures in which each column came first: 900 of 2,000 is 45%."""
    return np.bincount(final.argmax(axis=1), minlength=final.shape[1]) / len(final)


# ─── Step 4: learn the settings ──────────────────────────────────────────────
# Plain: go back in time, forecast the next 13 weeks with every combination of settings, and
#   see which came closest to what was really played.
# Technical: rolling-origin evaluation of the grid on non-overlapping windows, scored by the
#   CRPS. All combinations close to the best are kept, which guards against overfitting.

def miss(imagined: np.ndarray, truth) -> np.ndarray:
    """How wrong a set of futures was, in minutes (or plays). Lower is better.

    The CRPS, or continuous ranked probability score: E|X - x| - E|X - X'| / 2.
      E|X - x|       average distance of the simulated outcomes X from the truth x
      E|X - X'| / 2  half the average distance between two simulated outcomes
    The first part punishes being wrong and being vague. The second gives some of it back for
    being vague, just enough that stating the honest amount of doubt scores best. If all
    futures are the same, it is simply the size of the miss."""
    x = np.sort(imagined, axis=0)
    n = len(x)
    # E|X - X'| / 2 without comparing all pairs: in sorted order, the position of each value is enough
    spread = np.tensordot(2 * np.arange(1, n + 1) - n - 1, x, axes=1) / n**2
    return np.abs(x - truth).mean(axis=0) - spread


def counted_in(kind: str) -> str:
    """The total that matches a table: plays for songs, minutes for artists and albums."""
    return "plays" if kind == "songs" else "total"


def score_options(days: dict, draws: int = 100) -> dict:
    """The CRPS of every setting on every past stretch of 13 weeks: one row per setting, one column per stretch.

    Each score is divided by what was really played, so that busy and quiet stretches count the same."""
    total = days["total"]
    starts = range(window, len(total) - window + 1, window)
    scores = {whole: np.zeros((len(LEVELS), len(starts))) for whole in ("total", "plays")}
    scores |= {kind: np.zeros((len(SHARES), len(starts))) for kind in ("artists", "songs", "albums")}
    for s, now in enumerate(starts):
        end = now + window  # known: everything before row `now`. The answer: rows now to end
        for whole in ("total", "plays"):
            truth = days[whole][now:end].sum()
            for i, option in enumerate(LEVELS):
                weeks = simulate_total(days[whole], now, window, [option], 4 * draws, np.random.default_rng(now))  # the same seed, so that settings differ by merit and not by luck
                scores[whole][i, s] = miss(weeks.sum(axis=1), truth) / max(1, truth)
        for kind in ("artists", "songs", "albums"):
            amount, whole = days[kind]["amount"], days[counted_in(kind)]
            weeks = simulate_total(whole, now, window, LEVELS, draws, np.random.default_rng(now))
            truth, new = amount[now:end].sum(axis=0), amount[:now].sum(axis=0) == 0
            for i, option in enumerate(SHARES):
                columns, final = simulate_shares(days[kind], whole, now, now, weeks, [option], np.random.default_rng(now))
                # Known artists are scored one by one, newcomers only as a sum: nobody can name them in advance
                known, unknown = final[:, :len(columns)], final[:, len(columns):].sum(axis=1)
                scores[kind][i, s] = (miss(known, truth[columns]).sum() + miss(unknown, truth[new].sum())) / max(1, whole[now:end].sum())
    return scores


def supported(options: list, scores: np.ndarray, now: int) -> list:
    """The settings that did about as well as the best one, judged only on stretches that were over by `now`.

    With so few stretches the best one may just have been lucky. So a setting stays if its
    average distance from the best is within one standard error of that distance (the
    one-standard-error rule, on paired differences). Forecasts replayed for an earlier date use
    this too, so they learn nothing from what came later."""
    seen = scores[:, :max(0, now // window - 1)]
    n = seen.shape[1]
    if n < 4:
        return options  # fewer than 4 stretches, a year of tests: too little to rule anything out
    behind = seen - seen[seen.mean(axis=1).argmin()]  # distance from the best, stretch by stretch
    doubt = behind.std(axis=1, ddof=1) / np.sqrt(n)  # the standard error of its average
    return [o for o, keep in zip(options, behind.mean(axis=1) <= doubt) if keep]


# ─── Step 5: does it work? ───────────────────────────────────────────────────
# Plain: pretend it is the first of an earlier month, make the forecast, and hold it against
#   what was really played. A good model beats simple guesses and is honest about its doubt.
# Technical: a rolling-origin backtest. It compares the relative absolute error of the median
#   with two baselines, and counts how often the 80% intervals cover the truth.

def validate(days: dict, scores: dict, last_day: datetime.date) -> dict:
    """Replay the forecast from the first of every month since April 2024, and check it.

    A result that fails is not published, and the site keeps the last good one. The current year
    is checked as far as it has been heard."""
    errors = {"model": [], "year so far": [], "last 8 weeks": []}
    total_held, held = [], {"artists": [], "songs": []}
    total, end = days["total"], position(last_day) + 1
    for month in range(3, 12 * 10):
        start = datetime.date(2024 + month // 12, month % 12 + 1, 1)  # month 3 is April 2024, after four months of history
        now, first = position(start), position(datetime.date(start.year, 1, 1))
        finish = min(position(datetime.date(start.year, 12, 31)) + 1, end)
        if finish - now < 14:
            break
        rng = np.random.default_rng(month)
        weeks = simulate_total(total, now, finish - now, supported(LEVELS, scores["total"], now), 500, rng)
        truth, year = total[now:finish].sum(), total[first:finish].sum()
        # The 80% range leaves out the lowest and the highest tenth. The middle is the median
        low, middle, high = np.quantile(weeks.sum(axis=1), [0.1, 0.5, 0.9])
        total_held.append(low <= truth <= high)

        # Two guesses without a model: go on as this year so far (in January: as the year before), or as in the last 8 weeks
        rate = total[first:now].mean() if now > first else total[now - 365:now].mean()
        errors["model"].append(abs(middle - truth) / year)
        errors["year so far"].append(abs(rate * (finish - now) - truth) / year)
        errors["last 8 weeks"].append(abs(total[now - 56:now].mean() * (finish - now) - truth) / year)

        # The same question for each of the projected top 10: did the truth fall inside the range?
        for kind in held:
            if kind == "songs":
                weeks = simulate_total(days["plays"], now, finish - now, supported(LEVELS, scores["plays"], now), 500, rng)
            columns, final = simulate_shares(days[kind], days[counted_in(kind)], first, now, weeks, supported(SHARES, scores[kind], now), rng)
            known = final[:, :len(columns)]
            top = np.argsort(-np.median(known, axis=0))[:10]
            low, high = np.quantile(known[:, top], [0.1, 0.9], axis=0)
            truth = days[kind]["amount"][first:finish].sum(axis=0)[columns[top]]
            held[kind].append(np.mean((low <= truth) & (truth <= high)))

    # Checks 1 and 2: how much smaller the average error is than that of the guess. 0.1 is 10% smaller.
    # Checks 3 to 5: how often an 80% range held the truth. Ideally that is 0.8. The mark is 0.7,
    #   because the months of a year share the same ending, so they are far from independent.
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
    """One line of the test report. It passes when `value` reaches `required`."""
    return {"name": name, "value": round(float(value), 3), "required": required, "passed": bool(value >= required)}


# ─── Step 6: put it together ─────────────────────────────────────────────────
# Plain: line up the 2,000 endings from low to high. The middle one is the forecast. Leave out
#   the lowest and the highest tenth, and the rest is the range.
# Technical: median and 10th and 90th percentiles of the simulated outcomes.
#
# simulate()   makes the futures: steps 2 and 3 with the settings of step 4
# summarise()  counts them. It draws nothing at random
# forecast()   both, for one date
# run()        everything, from the archive to the finished result

def interval(values: np.ndarray) -> dict:
    """The median of the futures and the range that holds the middle 80% (a prediction interval)."""
    low, middle, high = np.quantile(values, [0.1, 0.5, 0.9])
    return {"estimate": round(float(middle)), "low": round(float(low)), "high": round(float(high)), "level": 0.8}


def ranking(table: dict, columns: np.ndarray, final: np.ndarray, first: int, now: int, amount: str) -> list[dict]:
    """The projected top 10: ordered by median amount, each with its range and its rank today.

    `amount`: name of the field for the projection. Newcomers are left out, since they have no name."""
    so_far = table["amount"][first:now].sum(axis=0)
    rank_now = {int(c): i + 1 for i, c in enumerate(np.argsort(-so_far)) if so_far[c] > 0}
    known = final[:, :len(columns)]
    return [{
        "rank": i + 1, "name": table["names"][columns[j]]["name"], "artist_name": table["names"][columns[j]]["artist"], "image_url": None,
        amount: interval(known[:, j]), "observed_rank": rank_now.get(int(columns[j])),
    } for i, j in enumerate(np.argsort(-np.median(known, axis=0))[:10])]


def simulate(days: dict, scores: dict, as_of: datetime.date, year: int | None = None, keep: bool = False) -> dict:
    """The 2,000 futures, from what was known at the end of the day `as_of`.

    year   the year to forecast. Needed on 1 January, when the last finished day is still in the
           old year: the new one then starts with nothing heard.
    keep   also remember the artists along the way, for the simulated years on the site

    The date is the seed, so the same day and the same data always give the same futures."""
    from .forecast_archive import checkpoints, spans

    year = year or as_of.year
    rng = np.random.default_rng(as_of.toordinal())
    first, now = position(datetime.date(year, 1, 1)), position(as_of) + 1
    days_left = (datetime.date(year, 12, 31) - as_of).days
    options = {**{k: supported(LEVELS, scores[k], now) for k in ("total", "plays")}, **{k: supported(SHARES, scores[k], now) for k in ("artists", "songs", "albums")}}
    weeks = simulate_total(days["total"], now, days_left, options["total"], draws, rng)
    # Songs are counted in plays, so they need weeks of their own
    plays = simulate_total(days["plays"], now, days_left, options["plays"], draws, np.random.default_rng(as_of.toordinal()))
    n = weeks.shape[1]
    paths = {w: None for w in (*checkpoints(n), *spans(n))} if keep else None
    finals = {kind: simulate_shares(days[kind], days[counted_in(kind)], first, now, plays if kind == "songs" else weeks, options[kind], rng, paths if kind == "artists" else None)
              for kind in ("artists", "songs", "albums")}
    return {"year": year, "as_of": as_of, "first": first, "now": now, "days_left": days_left, "options": options,
            "observed": float(days["total"][first:now].sum()), "weeks": weeks, "finals": finals, "paths": paths}


def summarise(days: dict, sim: dict) -> ForecastResult:
    """What the futures say: totals, the line on the chart, chances of finishing first and rankings."""
    year, as_of, first, now, days_left = (sim[k] for k in ("year", "as_of", "first", "now", "days_left"))
    weeks, observed, finals = sim["weeks"], sim["observed"], sim["finals"]
    new_year = datetime.date(year, 1, 1)

    # The line on the chart. Until today: minutes really played, one point a week. After today: the
    # median, with bands that hold 50% and 90% of the futures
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
        "rankings": {kind: ranking(days[kind], *finals[kind], first, now, "projected_plays" if kind == "songs" else "projected_minutes") for kind in finals}, "snapshots": [],  # added by run()
    }


def forecast(days: dict, scores: dict, as_of: datetime.date, year: int | None = None) -> ForecastResult:
    """The whole result as it could have been worked out at the end of the day `as_of`."""
    return summarise(days, simulate(days, scores, as_of, year))


def snapshot(result: ForecastResult) -> dict:
    """The headline of a forecast. The site keeps the first one stored for each month end."""
    best = result["number_one"][0]
    return {"as_of": result["as_of"], "projected_minutes": result["projected_minutes"], "leader": best["name"], "leader_probability": best["probability"]}


def run(replay_from: int | None = None) -> dict:
    """Load the archive, learn the settings, forecast this year, test it. Saves nothing.

    replay_from   also replay every earlier forecast since that year. Only needed to fill the
                  archive for the first time: a normal run replays the last five weeks."""
    from .forecast_archive import build
    from lib.attribution import load_archive
    from lib.config import archive_timezone
    from lib.identity import identify

    timezone = archive_timezone()
    now = datetime.datetime.now(datetime.timezone.utc)
    today = now.astimezone(ZoneInfo(timezone)).date()
    as_of = today - datetime.timedelta(days=1)  # today is not over yet
    listens, credits = load_archive()
    days = daily_minutes(identify(listens, credits), credits, timezone, as_of)
    scores = score_options(days)
    current = simulate(days, scores, as_of, today.year, keep=True)  # today's year: on 1 January that is already the new one
    result = summarise(days, current)
    # The same forecast from each earlier month end of this year, with only what was known then
    month_ends = [d for m in range(2, 13) if (d := datetime.date(today.year, m, 1) - datetime.timedelta(days=1)) < as_of]
    result["snapshots"] = [snapshot(forecast(days, scores, d)) for d in month_ends] + [snapshot(result)]
    envelope = {
        "schema_version": 1, "feature": FEATURE, "simulated": False,
        "generated_at": now.isoformat(), "data_start": start.isoformat(), "data_end": as_of.isoformat(),
        "model": {"name": "simulated weeks with drifting shares", "version": MODEL_VERSION},
        "validation": validate(days, scores, as_of), "result": result,
    }
    if found := check_envelope(envelope):
        raise ValueError(f"The result does not fit the schema: {found[:5]}")
    # Not part of the result: data/jobs/observatory.ts takes it out and stores it in files of its own
    return {**envelope, "archive": build(days, scores, current, today, replay_from, workers=4 if replay_from else 1)}


if __name__ == "__main__":
    replay = next((int(a.split("=")[1]) for a in sys.argv if a.startswith("--replay-from=")), None)
    out = run(replay)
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