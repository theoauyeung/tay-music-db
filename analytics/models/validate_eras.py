"""
Does era detection work? Checks a detector on a local Spotify export.

    python validate_eras.py --history ../../data/my_spotify_data/raw/audio/*.json [--method new|old]

Reads the export; writes nothing. Pass marks were set before the first run
(22 December 2026):
  no false alarms  weeks in random order: <= 1 boundary on average
  finds changes    stretches of real weeks joined together: >= 80% of the joins
                   found within a week, <= 1 extra boundary per run
  readable         4 to 15 eras over about three years
  stable           without 20% of plays, or the last 8 weeks: >= 80% of
                   boundaries stay within two weeks
  distinct         >= 80% of neighbours share at most 3 of their top 5 artists
"""
from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

from eras import MIN_WEEKS, find_boundaries, weekly_counts
from lib.attribution import Catalogue, attribute_listens, parse_config
from validate_rotation import load, verdict

# ─── Detectors: weekly counts → indices of the first week of each new era ─────

def old(counts: pd.DataFrame) -> list[int]:
    """What eras.py ran until 22 December 2026, kept for comparison: PELT, RBF cost, penalty 0.1. Needs `pip install ruptures`."""
    import ruptures
    top = counts.sum().sort_values(ascending=False).head(50).index
    p = counts[top] + 0.1
    signal = p.div(p.sum(axis=1), axis=0).to_numpy()
    return ruptures.Pelt(model="rbf", min_size=2, jump=1).fit(signal).predict(pen=0.1)[:-1]


DETECTORS = {"new": find_boundaries, "old": old}


# ─── Checks ───────────────────────────────────────────────────────────────────

def kept(before: list, after: list, slack: int) -> float:
    return sum(any(abs(a - b) <= slack for a in after) for b in before) / len(before) if before else 1.0


def validate(df: pd.DataFrame, detect, runs: int = 12) -> list[int]:
    counts = weekly_counts(df)
    n, rng = len(counts), np.random.default_rng(22)
    found = detect(counts)
    weeks = list(counts.index)
    print(f"{n} weeks, {counts.shape[1]} artists")

    false = [len(detect(counts.iloc[rng.permutation(n)])) for _ in range(runs)]
    print(f"  no false alarms  {verdict(np.mean(false) <= 1)}  {np.mean(false):.1f} boundaries on shuffled weeks")

    recall, extra = [], []
    for _ in range(runs):
        size, blocks = 10, 4
        gap = (n - size * blocks) // blocks   # sources lie apart in time
        starts = [i * (size + gap) + int(rng.integers(0, gap + 1)) for i in range(blocks)]
        order = np.concatenate([rng.choice(np.arange(s, s + size), 16) for s in rng.permutation(starts)])
        joins = [16, 32, 48]
        got = detect(counts.iloc[order])
        recall.append(kept(joins, got, 1))
        extra.append(sum(all(abs(g - j) > 1 for j in joins) for g in got))
    print(f"  finds changes    {verdict(np.mean(recall) >= .8 and np.mean(extra) <= 1)}  {np.mean(recall):.0%} of planted changes found, {np.mean(extra):.1f} extra per run")

    print(f"  readable         {verdict(4 <= len(found) + 1 <= 15)}  {len(found) + 1} eras")

    ids = df["listen_id"].unique()
    thin = []
    for _ in range(runs):
        c = weekly_counts(df[df["listen_id"].isin(rng.choice(ids, int(len(ids) * .8), replace=False))])
        thin.append(kept([weeks[i].toordinal() for i in found], [c.index[i].toordinal() for i in detect(c)], 14))
    early = [b for b in found if b <= n - 8 - MIN_WEEKS]
    shorter = kept(early, detect(counts.iloc[:-8]), 2)
    print(f"  stable           {verdict(np.mean(thin) >= .8 and shorter >= .8)}  {np.mean(thin):.0%} kept without 20% of plays, {shorter:.0%} without the last 8 weeks")

    edges = [0, *found, n]
    tops = [set(counts.iloc[a:b].sum().nlargest(5).index) for a, b in zip(edges, edges[1:])]
    distinct = np.mean([len(a & b) <= 3 for a, b in zip(tops, tops[1:])]) if found else 0
    print(f"  distinct         {verdict(distinct >= .8)}  {distinct:.0%} of neighbours differ")

    names = df.drop_duplicates("artist_key").set_index("artist_key")["artist_name"]
    for a, b in list(zip(edges, edges[1:]))[:25]:
        c = counts.iloc[a:b].sum().nlargest(5)
        share = c / counts.iloc[a:b].sum().sum()
        print(f"    {weeks[a]}  {b - a:3d} weeks  " + ", ".join(f"{names[k]} {s:.0%}" for k, s in share.items()))
    return found


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--history", nargs="+", required=True)
    ap.add_argument("--method", choices=DETECTORS, default="new")
    a = ap.parse_args()
    credits = [c for c in attribute_listens(load(a.history), Catalogue([], []), parse_config(None)) if c["role"] != "contributor"]
    df = pd.DataFrame(credits)
    df["listened_at"], df["weight"] = pd.to_datetime(df["listened_at"], utc=True), df["share"]
    print(f"== {a.method}: ", end="")
    validate(df, DETECTORS[a.method])
