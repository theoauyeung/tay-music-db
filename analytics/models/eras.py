"""
Musical Era detection using PELT change-point detection.

Reads weekly listening distributions from the listens table, runs PELT
with Jensen-Shannon divergence as the cost signal, and writes detected
era boundaries to musical_eras and era_detection_runs.
"""
from __future__ import annotations

import datetime
import json
import uuid

import numpy as np
import pandas as pd
import ruptures as rpt
from scipy.spatial.distance import jensenshannon

from lib.db import get_client
from lib.config import DEFAULT_TIMEZONE, archive_timezone, get_int, get_float
from lib.attribution import load_credits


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


def build_weekly_distributions(listens_df: pd.DataFrame, top_n_artists: int = 50,
                               timezone: str = DEFAULT_TIMEZONE) -> tuple[pd.DataFrame, list[str]]:
    """
    Convert raw listens to a weekly artist probability distribution matrix.

    Returns:
        distributions: DataFrame indexed by week start date, columns = artist IDs
        artist_ids: ordered list of artist column names
    """
    listens_df = listens_df.copy()
    if "weight" not in listens_df.columns:
        listens_df["weight"] = 1.0
    # Monday-start weeks in the archive timezone, the same weeks as the weekly pages
    local = pd.to_datetime(listens_df["listened_at"], utc=True).dt.tz_convert(timezone).dt.tz_localize(None)
    listens_df["week"] = local.dt.to_period("W-SUN").apply(lambda r: r.start_time.date())

    # Identify top N artists by weighted listens (limits dimensionality)
    top_artists = (
        listens_df.groupby("artist_key")["weight"]
        .sum()
        .sort_values(ascending=False)
        .head(top_n_artists)
        .index.tolist()
    )

    pivot = (
        listens_df[listens_df["artist_key"].isin(top_artists)]
        .groupby(["week", "artist_key"])["weight"]
        .sum()
        .unstack(fill_value=0)
        .reindex(columns=top_artists, fill_value=0)
    )

    # Laplace smoothing: add small constant to prevent zero-probability issues with JSD
    alpha = 0.1
    distributions = pivot.add(alpha)
    distributions = distributions.div(distributions.sum(axis=1), axis=0)  # row-normalize to probabilities

    return distributions, top_artists


def run_pelt(distributions: pd.DataFrame, penalty: float, min_segment: int) -> list[int]:
    """
    Run PELT change-point detection on the distribution matrix.
    Returns list of breakpoint indices (positions in distributions.index).
    """
    signal = distributions.values.astype(np.float64)

    # Use RBF cost (radial basis function) as a good general-purpose approximation;
    # exact JSD cost requires a custom model — see notebooks for experimentation
    algo = rpt.Pelt(model="rbf", min_size=min_segment, jump=1).fit(signal)
    breakpoints = algo.predict(pen=penalty)

    # ruptures returns [bp1, bp2, ..., n] — drop the last element (always n)
    return breakpoints[:-1]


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
    """Main entry point. Runs PELT and writes results to the database."""
    db = get_client()

    # Config
    penalty = get_float("era_detection.js_divergence_threshold", 0.1)
    window_days = get_int("era_detection.window_days", 30)
    min_segment_days = get_int("era_detection.min_segment_days", 14)
    min_weeks = max(1, min_segment_days // 7)

    # Weighted artist credits for every listen
    timezone = archive_timezone()
    df = load_artist_credits(timezone)
    if df.empty or df["listen_id"].nunique() < min_segment_days:
        print("Insufficient data for era detection.")
        return {"status": "insufficient_data", "eras": 0}

    input_start = df["date"].min()
    input_end = df["date"].max()

    distributions, artist_ids = build_weekly_distributions(df, timezone=timezone)

    if len(distributions) < (2 * min_weeks):
        print(f"Too few weeks ({len(distributions)}) for era detection.")
        return {"status": "insufficient_weeks", "eras": 0}

    # Run PELT
    breakpoint_indices = run_pelt(distributions, penalty=penalty, min_segment=min_weeks)
    week_dates = distributions.index.tolist()
    boundary_dates = [week_dates[i] for i in breakpoint_indices]

    # Log the detection run
    run_id = str(uuid.uuid4())
    run_params = {
        "penalty": penalty,
        "window_days": window_days,
        "min_segment_days": min_segment_days,
        "min_weeks": min_weeks,
        "top_n_artists": 50,
    }

    db.table("era_detection_runs").insert({
        "id": run_id,
        "algorithm": "PELT",
        "parameters": run_params,
        "input_data_range": f"[{input_start},{input_end}]",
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
    df = load_artist_credits(archive_timezone())

    # Build era date ranges
    all_dates = sorted([df["date"].min()] + boundaries + [None])  # None = ongoing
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
