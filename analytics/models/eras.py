"""
Musical eras: stretches of weeks in which the mix of artists stays alike.

Splits the weeks where that lowers the Jensen-Shannon divergence inside the
stretches by more than chance would: the bar is set by splitting the same weeks
in random order. How it works: docs/musical-eras-explained.md. Whether it works:
validate_eras.py. Writes to era_detection_runs; apply_detection_run() promotes a
run to musical_eras.
"""
from __future__ import annotations

import datetime
import uuid

import numpy as np
import pandas as pd

from lib.db import get_client
from lib.config import DEFAULT_TIMEZONE, archive_timezone
from lib.attribution import load_credits

MIN_WEEKS = 4        # no era is shorter
TOP_ARTISTS = 300    # the rest count together
SHUFFLES = 60
CHANCE = 0.95        # a boundary must beat this share of shuffled histories


def load_artist_credits(timezone: str = DEFAULT_TIMEZONE) -> pd.DataFrame:
    """One row per credited artist per play; `weight` adds up to 1 for each play.
    `date` is the day the play ended on in the archive timezone, as on the site."""
    df = pd.DataFrame(load_credits())
    if df.empty:
        return df
    df["listened_at"] = pd.to_datetime(df["listened_at"], utc=True)
    df["date"] = df["listened_at"].dt.tz_convert(timezone).dt.date
    df["weight"] = df["share"]
    return df


def weekly_counts(df: pd.DataFrame, timezone: str = DEFAULT_TIMEZONE) -> pd.DataFrame:
    """Weighted plays per week and artist. Monday-start weeks in the archive timezone, the same as the weekly pages."""
    local = pd.to_datetime(df["listened_at"], utc=True).dt.tz_convert(timezone).dt.tz_localize(None)
    week = local.dt.to_period("W-SUN").apply(lambda r: r.start_time.date())
    counts = df.groupby([week.rename("week"), "artist_key"])["weight"].sum().unstack(fill_value=0)
    return counts.loc[_first_steady_week(list(counts.index)):]


def _first_steady_week(weeks: list[datetime.date]) -> datetime.date:
    """Where listening becomes regular: 3 of 4 weeks in a row. A stray play years earlier starts no era."""
    for w in weeks:
        if sum(0 <= (x - w).days < 28 for x in weeks) >= 3:
            return w
    return weeks[0]


def _xlogx(x: np.ndarray) -> np.ndarray:
    return np.where(x > 0, x * np.log2(np.maximum(x, 1e-300)), 0.0)


def _pooled(rows: np.ndarray) -> np.ndarray:
    return _xlogx(rows).sum(axis=1) - _xlogx(rows.sum(axis=1))


def segment_costs(counts: np.ndarray) -> np.ndarray:
    """cost[i, j]: how far the weeks i..j-1 are from their common mix (Jensen-Shannon, each week weighted by its plays), in bits."""
    n = len(counts)
    own = np.concatenate([[0], np.cumsum(_pooled(counts))])
    cum = np.vstack([np.zeros(counts.shape[1]), np.cumsum(counts, axis=0)])
    cost = np.full((n + 1, n + 1), np.inf)
    for i in range(n):
        cost[i, i + 1:] = (own[i + 1:] - own[i]) - _pooled(cum[i + 1:] - cum[i])
    return cost


def best_split(cost: np.ndarray, penalty: float, min_weeks: int = MIN_WEEKS) -> list[int]:
    """The exact cheapest segmentation ; a few hundred weeks are few enough to try them all."""
    n = len(cost) - 1
    best, back = np.full(n + 1, np.inf), np.zeros(n + 1, dtype=int)
    best[0] = -penalty
    for j in range(min_weeks, n + 1):
        options = best[:j - min_weeks + 1] + cost[:j - min_weeks + 1, j] + penalty
        back[j] = int(np.argmin(options))
        best[j] = options[back[j]]
    out, j = [], n
    while back[j] > 0:
        out.append(int(back[j]))
        j = back[j]
    return out[::-1]


def soften(counts: pd.DataFrame, top: int = TOP_ARTISTS) -> np.ndarray:
    """Square roots, so one album on repeat does not outweigh a changed week. Rare artists count together."""
    order = counts.sum().sort_values(ascending=False).index
    rest = counts[order[top:]].sum(axis=1).to_numpy(dtype=float)[:, None]
    return np.sqrt(np.hstack([counts[order[:top]].to_numpy(dtype=float), rest]))


def calibrated_penalty(x: np.ndarray, seed: int = 0, shuffles: int = SHUFFLES) -> float:
    """What the best single split gains on shuffled weeks: chance alone should rarely pay for a boundary."""
    rng = np.random.default_rng(seed)
    gains = []
    for _ in range(shuffles):
        cum = np.cumsum(x[rng.permutation(len(x))], axis=0)
        k = slice(MIN_WEEKS - 1, len(x) - MIN_WEEKS)
        # Weeks' own terms cancel out: only the pooled mixes before and after the split matter
        gains.append(float((_pooled(cum[k]) + _pooled(cum[-1] - cum[k]) - _pooled(cum[-1:])).max()))
    return float(np.quantile(gains, CHANCE))


def find_boundaries(counts: pd.DataFrame) -> list[int]:
    """Positions of the first week of each new era."""
    if len(counts) < 2 * MIN_WEEKS:
        return []
    x = soften(counts)
    return best_split(segment_costs(x), calibrated_penalty(x))


def compute_era_stats(listens_df: pd.DataFrame, start_date: datetime.date, end_date: datetime.date | None, db) -> dict:
    """Compute summary statistics for a single era."""
    mask = listens_df["date"] >= start_date
    if end_date:
        mask &= listens_df["date"] < end_date
    era_listens = listens_df[mask]

    if era_listens.empty:
        return {}

    total = int(era_listens["listen_id"].nunique())

    # Dominant artists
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

    # Shannon entropy (diversity)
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

    boundary_dates = [counts.index[i] for i in find_boundaries(counts)]
    run_id = str(uuid.uuid4())
    get_client().table("era_detection_runs").insert({
        "id": run_id,
        "algorithm": "JSD segmentation",
        "parameters": {"min_weeks": MIN_WEEKS, "top_n_artists": TOP_ARTISTS, "shuffles": SHUFFLES, "chance": CHANCE},
        "input_data_range": f"[{counts.index[0]},{df['date'].max()}]",
        "boundaries_detected": [str(d) for d in boundary_dates],
        "era_count": len(boundary_dates) + 1,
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

    # Build era date ranges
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
            "is_finalized": not is_ongoing,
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
