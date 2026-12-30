"""
What the Forecast pages need beside the forecast itself: who may still win, how that has
changed, and the simulated years one by one.

Nothing here is a second model. Every number is read from the 2,000 futures of
wrapped_forecast.simulate(), and nothing is drawn at random here.

    past_forecast()  one forecast in short: total, rankings, and for each contender the
                     chance of every final place, counted future by future
    futures()        each simulated year: its total along the way and its final top ten
    scenario()       each simulated year by artist, so that the site can change the listening
                     and count again
    outcomes()       what happened in the end, to hold the forecasts against

PUBLISHED OR REPLAYED
    `published`  the forecast the site showed at the time. Kept for good.
    `replayed`   worked out later (`made_on`), from plays up to `as_of` only. The learned
                 settings obey the same rule: see supported(). Two things are of today: the
                 recipe of the model, and the archive, which was completed with Spotify's
                 history export in December 2026.
data/jobs/observatory.ts never replaces a forecast that is stored already.
"""
from __future__ import annotations

import base64
import datetime

import numpy as np

from . import wrapped_forecast as f

PLACES = 10       # final places that are counted one by one
CONTENDERS = 16   # rows per ranking in a past forecast
LATELY = 28       # days that count as recent, for momentum
POINTS = 13       # dates at which the path of a simulated year is kept
PATHS = 5         # artists per simulated year with a path of their own
NAMED = 60        # artists the scenarios can change
SPANS = (4, 13, 26)  # weeks a change of habits can last, beside "until the end of the year"
KINDS = ("artists", "songs", "albums")


def packed(values: np.ndarray, kind: str) -> str:
    """Numbers as base64, a tenth of the size of JSON. Little-endian, last axis fastest."""
    return base64.b64encode(np.ascontiguousarray(values, dtype=kind).tobytes()).decode()


def rank_chances(final: np.ndarray) -> np.ndarray:
    """For each column, in what part of the futures it finished 1st, 2nd, ... 10th."""
    places = np.argsort(-final, axis=1, kind="stable")[:, :PLACES]
    counts = np.zeros((final.shape[1], PLACES))
    for place in range(places.shape[1]):
        counts[:, place] = np.bincount(places[:, place], minlength=final.shape[1])
    return counts / len(final)


def contenders(table: dict, total: np.ndarray, columns: np.ndarray, final: np.ndarray, first: int, now: int) -> list[dict]:
    """The rows of one ranking. Music not heard yet has a part in the futures, but no name and so no row."""
    amount, known = table["amount"], final[:, :len(columns)]
    chances = rank_chances(final)[:len(columns)]
    low, middle, high = np.quantile(known, [0.1, 0.5, 0.9], axis=0)
    by_middle = np.argsort(-middle, kind="stable")
    place = {int(j): i + 1 for i, j in enumerate(by_middle)}
    so_far = amount[first:now].sum(axis=0)
    rank_now = {int(c): i + 1 for i, c in enumerate(np.argsort(-so_far, kind="stable")) if so_far[c] > 0}
    likely = np.lexsort((-middle, -chances.sum(axis=1)))
    chosen = {int(j) for j in likely[:CONTENDERS] if chances[j].sum() >= 0.01} | {int(j) for j in by_middle[:PLACES]}
    recent = amount[max(0, now - LATELY):now].sum(axis=0) / max(1, total[max(0, now - LATELY):now].sum())
    share = so_far / max(1, total[first:now].sum())
    return [{
        "id": table["names"][columns[j]]["key"],
        "now": rank_now.get(int(columns[j])), "place": place[j], "so_far": round(float(so_far[columns[j]])),
        "low": round(float(low[j])), "estimate": round(float(middle[j])), "high": round(float(high[j])),
        "first": round(float(chances[j, 0]), 4), "top5": round(float(chances[j, :5].sum()), 4), "top10": round(float(chances[j].sum()), 4),
        "places": [round(float(p), 4) for p in chances[j]],
        "lately": round(float(recent[columns[j]]), 4), "share": round(float(share[columns[j]]), 4),
    } for j in sorted(chosen, key=lambda j: place[j])]


def settings_kept(sim: dict) -> dict:
    """The settings that passed the test, as the smallest and largest value of each."""
    ends = lambda options, i: [min(o[i] for o in options), max(o[i] for o in options)]
    level, shares = sim["options"]["total"], sim["options"]["artists"]
    return {"level": {"kept": len(level), "of": len(f.LEVELS), "memory": ends(level, 0), "drift": ends(level, 1)},
            "shares": {"kept": len(shares), "of": len(f.SHARES), "memory": ends(shares, 0), "drift": ends(shares, 1), "pull": ends(shares, 2)}}


def past_forecast(days: dict, sim: dict, how: str, made_on: datetime.date) -> dict:
    result = f.summarise(days, sim)
    return {
        "as_of": sim["as_of"].isoformat(), "how": how, "made_on": made_on.isoformat(), "model": f.MODEL_VERSION,
        "observed": result["observed_minutes"], "total": result["projected_minutes"],
        # [date, low 90, low 50, middle, high 50, high 90]
        "path": [[p["date"], *(p["projected"][k] for k in ("low90", "low50", "estimate", "high50", "high90"))] for p in result["trajectory"] if p["projected"]],
        "settings": settings_kept(sim),
        **{kind: contenders(days[kind], days[f.counted_in(kind)], *sim["finals"][kind], sim["first"], sim["now"]) for kind in KINDS},
    }


# ─── The simulated years ─────────────────────────────────────────────────────

def checkpoints(weeks: int) -> list[int]:
    """Weeks at which the path of a year is kept: all of them, or POINTS spread evenly. The last is always one."""
    return sorted({round(x) for x in np.linspace(1, weeks, min(POINTS, weeks))}) if weeks else []


def spans(weeks: int) -> list[int]:
    return [s for s in SPANS if s < weeks] + ([weeks] if weeks else [])


def date_after(sim: dict, weeks: int) -> str:
    return (sim["as_of"] + datetime.timedelta(days=min(7 * weeks, sim["days_left"]))).isoformat()


def futures(days: dict, sim: dict) -> dict | None:
    """Every simulated year. None on the last day, when there is nothing left to simulate."""
    at = checkpoints(sim["weeks"].shape[1])
    if not at:
        return None
    columns, final = sim["finals"]["artists"]
    top = np.argsort(-final, axis=1, kind="stable")[:, :PLACES]
    # Only artists that reach a top ten somewhere get a name in the file. All music not heard yet shares the number 65535
    named = np.unique(top[top < len(columns)])
    number = np.full(final.shape[1], 65535)
    number[named] = np.arange(len(named))
    rows = np.arange(len(final))[:, None]
    running = sim["observed"] + np.cumsum(sim["weeks"], axis=1)[:, [w - 1 for w in at]]
    paths = np.stack([sim["paths"][w][rows, top[:, :PATHS]] for w in at], axis=2)
    return {
        "as_of": sim["as_of"].isoformat(), "year": sim["year"], "draws": len(final), "observed": round(sim["observed"]),
        "dates": [date_after(sim, w) for w in at],
        "ids": [days["artists"]["names"][columns[j]]["key"] for j in named],
        "so_far": [round(float(days["artists"]["amount"][sim["first"]:sim["now"], columns[j]].sum())) for j in named],
        "places": PLACES, "with_path": PATHS,
        "total": packed(running.round(), "<u4"),                    # year, date
        "top": packed(number[top], "<u2"),                          # year, place
        "amount": packed(final[rows, top].round(), "<u4"),          # year, place
        "path": packed(paths.round(), "<u4"),                       # year, place, date
    }


def scenario(days: dict, sim: dict) -> dict | None:
    """Minutes still to come in every simulated year, by artist and by how long a change may last.

    The artists most likely to reach the top ten are named. In each year the ten biggest of
    all the others are kept without a name, so that the places can be counted again."""
    lengths = spans(sim["weeks"].shape[1])
    if not lengths:
        return None
    columns, final = sim["finals"]["artists"]
    so_far = np.zeros(final.shape[1])
    so_far[:len(columns)] = days["artists"]["amount"][sim["first"]:sim["now"]].sum(axis=0)[columns]
    chance = rank_chances(final).sum(axis=1)
    order = np.lexsort((-np.median(final, axis=0), -chance))
    named = order[order < len(columns)][:NAMED]
    rest = np.setdiff1d(np.arange(final.shape[1]), named)
    rows = np.arange(len(final))[:, None]
    others = rest[np.argsort(-final[:, rest], axis=1, kind="stable")[:, :PLACES]]
    future = np.stack([np.concatenate([sim["paths"][w][:, named] - so_far[named], sim["paths"][w][rows, others] - so_far[others]], axis=1) for w in lengths], axis=2)
    future = np.maximum(future, 0)
    scale = 65535 / max(1.0, float(future.max()))
    return {
        "as_of": sim["as_of"].isoformat(), "year": sim["year"], "draws": len(final), "observed": round(sim["observed"], 2),
        "days": [min(7 * w, sim["days_left"]) for w in lengths],
        "ids": [days["artists"]["names"][columns[j]]["key"] for j in named],
        "so_far": [round(float(so_far[j]), 2) for j in named], "others": others.shape[1], "scale": scale,
        "future": packed((future * scale).round(), "<u2"),                                       # year, artist then others, length
        "others_so_far": packed(so_far[others], "<f4"),                                          # year, other
        "total": packed(np.cumsum(sim["weeks"], axis=1)[:, [w - 1 for w in lengths]], "<f4"),     # year, length
    }


# ─── What happened ───────────────────────────────────────────────────────────

def outcomes(days: dict, year: int, last_day: datetime.date) -> dict:
    """The year as it was heard: its total week by week, and [rank, amount] of everything played in it."""
    first = f.position(datetime.date(year, 1, 1))
    end = min(f.position(datetime.date(year, 12, 31)), f.position(last_day)) + 1
    running = np.cumsum(days["total"][first:end])
    at = sorted({*range(0, len(running), 7), len(running) - 1}) if len(running) else []
    found = {}
    for kind in KINDS:
        amount = days[kind]["amount"][first:end].sum(axis=0)
        rank = np.empty(len(amount), dtype=int)
        rank[np.argsort(-amount, kind="stable")] = np.arange(1, len(amount) + 1)
        found[kind] = {n["key"]: [int(rank[c]), round(float(amount[c]))] for c, n in enumerate(days[kind]["names"]) if amount[c] > 0}
    return {"year": year, "until": min(last_day, datetime.date(year, 12, 31)).isoformat(), "complete": last_day >= datetime.date(year, 12, 31),
            "total": round(float(running[-1])) if len(running) else 0,
            "running": [[(f.start + datetime.timedelta(days=first + i)).isoformat(), round(float(running[i]))] for i in at], **found}


# ─── All of it ───────────────────────────────────────────────────────────────

def month_end(day: datetime.date) -> bool:
    return (day + datetime.timedelta(days=1)).day == 1


def replay_dates(year: int, last_day: datetime.date, every_week: bool, since: datetime.date) -> list[datetime.date]:
    """The eve of the year, every month end, and the Mondays (the site publishes on Tuesday what is known on Monday)."""
    eve = datetime.date(year - 1, 12, 31)
    days_ = [eve + datetime.timedelta(days=i) for i in range(365)]
    return [d for d in days_ if since <= d < last_day and d.year <= year and (month_end(d) or (every_week and d.weekday() == 0)) and d < datetime.date(year, 12, 31)]


_shared: dict = {}


def _share(days, scores, made_on):
    _shared.update(days=days, scores=scores, made_on=made_on)


def _replay(job: tuple[int, datetime.date]) -> tuple:
    year, as_of = job
    days = _shared["days"]
    whole = month_end(as_of)  # the simulated years themselves are kept for month ends only
    sim = f.simulate(days, _shared["scores"], as_of, year, keep=whole)
    entry = past_forecast(days, sim, "replayed", _shared["made_on"])
    return year, entry, futures(days, sim) if whole else None, scenario(days, sim) if whole else None


def build(days: dict, scores: dict, current: dict, made_on: datetime.date, replay_from: int | None = None, workers: int = 1) -> dict:
    """The archive to publish with the forecast `current`, a simulation. Without `replay_from` only the last weeks are replayed.

    Until April that means all of the year: the site opens a year on 1 February, and January is worked out then."""
    from concurrent.futures import ProcessPoolExecutor

    year, last_day = current["year"], current["as_of"]
    eve = datetime.date(year - 1, 12, 31)
    since = datetime.date((replay_from or year) - 1, 12, 31) if replay_from else eve if last_day.month <= 3 else last_day - datetime.timedelta(days=35)
    jobs = [(y, d) for y in range(replay_from or year, year + 1)
            for d in replay_dates(y, last_day, y == year, since)]
    if workers > 1:
        with ProcessPoolExecutor(workers, initializer=_share, initargs=(days, scores, made_on)) as pool:
            done = list(pool.map(_replay, jobs))
    else:
        _share(days, scores, made_on)
        done = [_replay(j) for j in jobs]
    done.append((year, past_forecast(days, current, "published", made_on), futures(days, current), scenario(days, current)))

    names = {kind: {n["key"]: n for n in days[kind]["names"]} for kind in KINDS}
    years, packs = {}, []
    for y, entry, all_futures, by_artist in done:
        years.setdefault(y, {"year": y, "names": {k: {} for k in KINDS}, "forecasts": []})["forecasts"].append(entry)
        if all_futures:
            packs.append({"as_of": entry["as_of"], "futures": all_futures, "scenario": by_artist})
        for kind in KINDS:
            ids = {r["id"] for r in entry[kind]} | (({*all_futures["ids"], *by_artist["ids"]}) if kind == "artists" and all_futures else set())
            for i in ids:
                years[y]["names"][kind][i] = {"name": names[kind][i]["name"], "artist_name": names[kind][i]["artist"], "image_url": None}
    # The year before is measured once more until its last day has been heard
    measured = {*years, *([year - 1] if datetime.date(year - 1, 1, 1) >= f.start else [])}
    ended = []
    for y in sorted(measured):
        o = outcomes(days, y, last_day)
        o["names"] = {k: {i: {"name": names[k][i]["name"], "artist_name": names[k][i]["artist"], "image_url": None} for i, x in o[k].items() if x[0] <= PLACES} for k in KINDS}
        ended.append(o)
    return {"years": [years[y] for y in sorted(years)], "outcomes": ended, "packs": packs}
