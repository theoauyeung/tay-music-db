"""
Musical eras: finds the weeks in which your taste changed.

WHAT IT DOES
    Cuts your listening history into eras: stretches of weeks in which you play a
    similar mix of artists. Nobody tells it how many eras there are or how long they last.

THE IDEA
    In plain words: line up all your weeks and look for places to cut, so that the weeks
    between two cuts resemble each other. Cutting always helps a little, even where nothing
    changed, so every cut has a price. The price comes from your own weeks in random order:
    a cut has to help more than it would by luck.
    In statistics: offline change-point detection. An exact search finds the segmentation
    with the lowest total Jensen-Shannon divergence inside the segments plus a penalty per
    boundary. The penalty is calibrated with a permutation test.

THE STEPS (each has its own section below)
    1. Count the plays of every artist in every week.
    2. Soften the counts, so one album on repeat does not look like a new taste.
    3. Measure how much the weeks of any possible stretch differ from each other.
    4. Set the price of a boundary by shuffling the weeks.
    5. Try every way to cut the history and keep the cheapest.
    6. Describe each era, log the result, and apply it once someone has approved it.

THE FORMULAS
    Softening:            x = sqrt(plays)
        x    an artist's softened count in one week

    Cost of a stretch:    cost = n * H(m) - sum over its weeks of  n_w * H(p_w)
        w    a week in the stretch
        p_w  the mix of week w: each artist's part of that week's softened counts
        n_w  the size of week w: its softened counts added up. Busy weeks count for more.
        n    the size of the whole stretch: all its n_w added up
        m    the common mix: the whole stretch thrown together as if it were one big week
        H    Shannon entropy, in bits: how varied a mix is. 0 when you play a single
             artist, higher when plays are spread over many.
        If all weeks have the same mix, throwing them together adds no variety and the cost
        is 0. If each week has its own artists, the common mix is far more varied than any
        single week and the cost is high. This is the Jensen-Shannon divergence of the
        weeks, weighted by their size and not divided by n.

    What is minimised:    (cost of every era, added up) + price * (number of boundaries)
        Without a price the cheapest answer would be to cut as often as allowed.

IS IT ANY GOOD?
    validate_eras.py checks that it finds almost nothing in shuffled weeks, finds changes
    planted on purpose, and gives nearly the same eras when some plays are left out.
    The results are in docs/musical-eras-explained.md.

LIMITS
    - A gradual change has no exact week, so its boundary can move as plays arrive.
    - The newest era is provisional: it is still going on.
    - It says when the mix changed, not why, and it gives the eras no names.

WHERE THE RESULT GOES
    The weekly job calls run(), which only logs what it found in era_detection_runs.
    apply_detection_run() copies a logged run to musical_eras; nothing does that by itself.
    The Musical Eras page (/eras) does not use this script: it compares fixed calendar
    quarters (analytics/site/eras/).
"""
from __future__ import annotations

import datetime
import uuid

import numpy as np
import pandas as pd

from lib.db import get_client
from lib.config import DEFAULT_TIMEZONE, archive_timezone
from lib.attribution import load_credits

MIN_WEEKS = 4        # no era is shorter: a two-week obsession is not an era
TOP_ARTISTS = 300    # the most played artists count one by one; all the others are added up as if they were one artist
SHUFFLES = 60        # how many times the weeks are put in random order to see what luck can do (permutations)
CHANCE = 0.95        # the price of a boundary is more than 95% of what luck achieved (the 95th percentile, so a 5% false alarm rate)


# ─── Step 1: plays per week ───────────────────────────────────────────────────
# Plain: make a table with a row for every week and a column for every artist. Each cell
#   says how often you played that artist that week.
# Technical: a week-by-artist matrix of fractional counts; a play by several artists is
#   divided between them by the attribution weights.


def load_artist_credits(timezone: str = DEFAULT_TIMEZONE) -> pd.DataFrame:
    """One row per credited artist per play; `weight` adds up to 1 for each play.

    A play with a guest gives two rows, one for each artist's part. Skips are already left out.
    `date` is the day the play ended on in the archive timezone, as on the site."""
    df = pd.DataFrame(load_credits())
    if df.empty:
        return df
    df["listened_at"] = pd.to_datetime(df["listened_at"], utc=True)
    df["date"] = df["listened_at"].dt.tz_convert(timezone).dt.date
    df["weight"] = df["share"]
    return df


def weekly_counts(df: pd.DataFrame, timezone: str = DEFAULT_TIMEZONE) -> pd.DataFrame:
    """Weighted plays per week and artist. Monday-start weeks in the archive timezone, the same as the weekly pages.

    A week without any plays has no row: the weeks around it become neighbours."""
    # The local clock decides the week: Sunday evening in Los Angeles is already Monday in UTC
    local = pd.to_datetime(df["listened_at"], utc=True).dt.tz_convert(timezone).dt.tz_localize(None)
    # "W-SUN" is a week that ends on Sunday; it is named after its Monday
    week = local.dt.to_period("W-SUN").apply(lambda r: r.start_time.date())
    # Add up the parts, then turn artists into columns; 0 where an artist was not played
    counts = df.groupby([week.rename("week"), "artist_key"])["weight"].sum().unstack(fill_value=0)
    return counts.loc[_first_steady_week(list(counts.index)):]


def _first_steady_week(weeks: list[datetime.date]) -> datetime.date:
    """Where listening becomes regular: the first week from which 3 of 4 weeks in a row have plays.
    A stray play years earlier starts no era."""
    for w in weeks:
        if sum(0 <= (x - w).days < 28 for x in weeks) >= 3:  # weeks with plays in the 28 days from w, w included
            return w
    return weeks[0]  # never regular: start at the first play


# ─── Step 2: soften the counts ────────────────────────────────────────────────
# Plain: playing an album 100 times in a week is a lot, but not 100 times as telling as
#   playing it once. Square roots shrink big numbers much more than small ones.
# Technical: a square-root transform, which steadies the variance of counts and limits the
#   pull of a single heavy artist.

def soften(counts: pd.DataFrame, top: int = TOP_ARTISTS) -> np.ndarray:
    """Square roots, so one album on repeat does not outweigh a changed week. Rare artists count together.

    Example: 100 plays become 10 and 4 plays become 2, so 25 times the plays weighs only 5 times as much."""
    order = counts.sum().sort_values(ascending=False).index
    # Everyone outside the top is added up into one last column
    rest = counts[order[top:]].sum(axis=1).to_numpy(dtype=float)[:, None]
    return np.sqrt(np.hstack([counts[order[:top]].to_numpy(dtype=float), rest]))


# ─── Step 3: how much the weeks of a stretch differ ───────────────────────────
# Plain: throw a stretch of weeks together and ask how much more varied the pile is than the
#   weeks were on their own. Similar weeks add nothing new to each other; different ones do.
# Technical: the size-weighted Jensen-Shannon divergence of the weeks, for every possible
#   stretch. Running totals (prefix sums) avoid adding up the same weeks again and again.

def _xlogx(x: np.ndarray) -> np.ndarray:
    """x * log2(x), the building block of entropy. It is 0 for an artist with no plays, where log2 does not exist."""
    return np.where(x > 0, x * np.log2(np.maximum(x, 1e-300)), 0.0)


def _pooled(rows: np.ndarray) -> np.ndarray:
    """For each row of counts: minus its size times its entropy, or -n * H in the formula at the top.

    Written with counts instead of shares, so nothing has to be divided first. It is 0 for a
    row with a single artist and further below 0 the more varied the row is."""
    return _xlogx(rows).sum(axis=1) - _xlogx(rows.sum(axis=1))


def segment_costs(counts: np.ndarray) -> np.ndarray:
    """cost[i, j]: how far the weeks i..j-1 are from their common mix (Jensen-Shannon, each week weighted by its size), in bits.

    Example: two weeks of size 10, one all artist A and one all artist B. Neither has any variety
    of its own (H = 0). Together they are half and half (H = 1 bit), so the cost is
    20 * 1 - 0 = 20. Had both weeks been all artist A, it would be 0."""
    n = len(counts)
    # Running totals: the sum over weeks i..j-1 is the total up to j minus the total up to i
    own = np.concatenate([[0], np.cumsum(_pooled(counts))])                  # each week's own variety
    cum = np.vstack([np.zeros(counts.shape[1]), np.cumsum(counts, axis=0)])  # each artist's counts
    cost = np.full((n + 1, n + 1), np.inf)  # infinite: a stretch cannot end before it starts
    for i in range(n):
        # All stretches that start in week i at once: (weeks on their own) - (weeks thrown together).
        # Both parts are negative entropies, so this is n * H(m) - sum of n_w * H(p_w).
        cost[i, i + 1:] = (own[i + 1:] - own[i]) - _pooled(cum[i + 1:] - cum[i])
    return cost


# ─── Step 4: the price of a boundary ──────────────────────────────────────────
# Plain: put your weeks in random order. Now there are no eras, only luck. Find the best cut
#   anyway and note how much it helped. Do that 60 times: a real boundary has to help more
#   than nearly all of those lucky ones.
# Technical: a permutation test. The null distribution is the largest gain from a single
#   split over all positions, and the penalty is its 95th percentile. Taking the largest
#   accounts for having looked at every position (a max-statistic correction).

def calibrated_penalty(x: np.ndarray, seed: int = 0, shuffles: int = SHUFFLES) -> float:
    """What the best single split gains on shuffled weeks: chance alone should rarely pay for a boundary.

    Each week stays whole; only the order changes. The fixed `seed` makes the shuffles the
    same every time, so the same plays always give the same eras."""
    rng = np.random.default_rng(seed)
    gains = []
    for _ in range(shuffles):
        cum = np.cumsum(x[rng.permutation(len(x))], axis=0)  # running totals of the shuffled weeks
        # Every place to cut that leaves at least MIN_WEEKS on both sides
        k = slice(MIN_WEEKS - 1, len(x) - MIN_WEEKS)
        # Gain = (cost of all weeks as one era) - (cost before the cut) - (cost after the cut).
        # Weeks' own terms cancel out: only the pooled mixes before and after the split matter
        gains.append(float((_pooled(cum[k]) + _pooled(cum[-1] - cum[k]) - _pooled(cum[-1:])).max()))
    return float(np.quantile(gains, CHANCE))


# ─── Step 5: the best way to cut ──────────────────────────────────────────────
# Plain: go through the history week by week and remember the cheapest way to cut everything
#   up to that point. Each answer builds on the earlier ones, so no combination is missed.
# Technical: optimal partitioning by dynamic programming. It gives the exact minimum, not an
#   approximation, in a number of steps that grows with the square of the number of weeks.

def best_split(cost: np.ndarray, penalty: float, min_weeks: int = MIN_WEEKS) -> list[int]:
    """Where to cut for the lowest total of costs and prices: the position of the first week of each new era.

    `penalty` is the price of one boundary. A few hundred weeks are few enough for an exact answer."""
    n = len(cost) - 1
    # best[j]: the lowest total for the first j weeks. back[j]: where the last era of that solution starts
    best, back = np.full(n + 1, np.inf), np.zeros(n + 1, dtype=int)
    best[0] = -penalty  # every era pays the price below, but the first one needs no boundary, so it gets it back
    for j in range(min_weeks, n + 1):
        # The last era could start at any week i that leaves it at least min_weeks long:
        #   (best total up to i) + (cost of weeks i..j-1 as one era) + (price of a boundary)
        options = best[:j - min_weeks + 1] + cost[:j - min_weeks + 1, j] + penalty
        back[j] = int(np.argmin(options))
        best[j] = options[back[j]]
    # Walk back from the last week: where its era starts, where the era before that starts, and so on
    out, j = [], n
    while back[j] > 0:
        out.append(int(back[j]))
        j = back[j]
    return out[::-1]


def find_boundaries(counts: pd.DataFrame) -> list[int]:
    """Steps 2 to 5 together. Positions of the first week of each new era; empty when it is all one era."""
    if len(counts) < 2 * MIN_WEEKS:  # too short to hold two eras
        return []
    x = soften(counts)
    return best_split(segment_costs(x), calibrated_penalty(x))


# ─── Step 6: describe, log and apply ──────────────────────────────────────────
# Plain: for each era, list the plays, the five biggest artists and how varied it was. A
#   detection is only written down; a person decides whether it is used.
# Technical: summary statistics per segment, with a logged run that is promoted by hand.

def compute_era_stats(listens_df: pd.DataFrame, start_date: datetime.date, end_date: datetime.date | None, db) -> dict:
    """Compute summary statistics for a single era, from `start_date` up to but not including `end_date` (None: still going on)."""
    mask = listens_df["date"] >= start_date
    if end_date:
        mask &= listens_df["date"] < end_date
    era_listens = listens_df[mask]

    if era_listens.empty:
        return {}

    # Each play counts once, however many artists it has
    total = int(era_listens["listen_id"].nunique())

    # Dominant artists: the five with the most plays, after sharing out collaborations
    top_artists = (
        era_listens.groupby(["artist_key", "artist_name"])
        .agg(count=("listen_id", "nunique"), weighted_streams=("weight", "sum"))
        .reset_index()
        .sort_values("weighted_streams", ascending=False)
        .head(5)
        .to_dict("records")
    )
    for a in top_artists:
        # count = actual plays; shares and order use weighted streams
        a["weighted_streams"] = round(a["weighted_streams"], 2)
        a["listen_share"] = round(a["weighted_streams"] / total, 3)

    # Shannon entropy (diversity), in bits: 0 for a single artist, 3 for eight artists played equally.
    # This uses the real counts, not the softened ones. The 1e-10 only avoids log2(0).
    counts = era_listens.groupby("artist_key")["weight"].sum().values
    probs = counts / counts.sum()
    entropy = float(-np.sum(probs * np.log2(probs + 1e-10)))

    return {
        "total_listens": total,
        "dominant_artists": top_artists,
        "diversity_score": round(entropy, 3),
    }


def run() -> dict:
    """Detect eras over the whole archive and log the run. Shows nothing on the site until it is applied."""
    timezone = archive_timezone()
    df = load_artist_credits(timezone)
    counts = weekly_counts(df, timezone) if not df.empty else pd.DataFrame()
    if len(counts) < 2 * MIN_WEEKS:
        print(f"Too few weeks ({len(counts)}) for era detection.")
        return {"status": "insufficient_weeks", "eras": 0}

    # From row numbers to dates: the Monday on which each new era starts
    boundary_dates = [counts.index[i] for i in find_boundaries(counts)]
    run_id = str(uuid.uuid4())
    # Keep the settings with the result, so an old run can still be understood after they change
    get_client().table("era_detection_runs").insert({
        "id": run_id,
        "algorithm": "JSD segmentation",
        "parameters": {"min_weeks": MIN_WEEKS, "top_n_artists": TOP_ARTISTS, "shuffles": SHUFFLES, "chance": CHANCE},
        "input_data_range": f"[{counts.index[0]},{df['date'].max()}]",
        "boundaries_detected": [str(d) for d in boundary_dates],
        "era_count": len(boundary_dates) + 1,  # one cut makes two eras
        "was_applied": False,
    }).execute()

    print(f"Detected {len(boundary_dates)} era boundaries: {boundary_dates}")
    print(f"Detection run logged as {run_id}")
    print("Review boundaries and call apply_detection_run(run_id) to promote to musical_eras.")

    return {
        "status": "detected",
        "run_id": run_id,
        "era_count": len(boundary_dates) + 1,
        "boundaries": [str(d) for d in boundary_dates],
    }


def apply_detection_run(run_id: str) -> int:
    """
    Promote detected era boundaries to musical_eras table.
    Preserves user-authored title/description on existing eras.
    Returns number of eras created/updated.
    """
    db = get_client()

    # Fetch the run
    res = db.table("era_detection_runs").select("*").eq("id", run_id).single().execute()
    if not res.data:
        raise ValueError(f"Detection run {run_id} not found")

    run = res.data
    boundaries = [datetime.date.fromisoformat(d) for d in (run["boundaries_detected"] or [])]

    # Fetch all listens for stats
    timezone = archive_timezone()
    df = load_artist_credits(timezone)
    first = weekly_counts(df, timezone).index[0]

    # Build era date ranges: each era ends where the next one starts
    all_dates = [first, *sorted(boundaries), None]  # None = ongoing
    eras_to_create = []

    for i in range(len(all_dates) - 1):
        start = all_dates[i]
        end = all_dates[i + 1]
        is_ongoing = end is None

        stats = compute_era_stats(df, start, end, db)

        eras_to_create.append({
            "start_date": start.isoformat(),
            "end_date": end.isoformat() if end else None,
            "is_ongoing": is_ongoing,
            "is_finalized": not is_ongoing,  # the newest era can still change
            "detection_run_id": run_id,
            **stats,
        })

    # Clear auto-generated eras (preserve manually-titled ones)
    existing = db.table("musical_eras").select("id,title,start_date").execute()
    auto_ids = [e["id"] for e in (existing.data or []) if not e.get("title")]
    if auto_ids:
        db.table("musical_eras").delete().in_("id", auto_ids).execute()

    if eras_to_create:
        db.table("musical_eras").insert(eras_to_create).execute()

    # Mark run as applied
    db.table("era_detection_runs").update({"was_applied": True}).eq("id", run_id).execute()

    print(f"Created {len(eras_to_create)} eras from run {run_id}")
    return len(eras_to_create)


if __name__ == "__main__":
    result = run()
    print(result)
