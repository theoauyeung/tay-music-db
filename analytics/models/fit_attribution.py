"""
Estimate Spotify's artist weights from observed Wrapped rankings. SKELETON.

Nothing here changes the dashboard. It prints a posterior for each weighting
family; adopting a result means editing `attribution.weights` by hand.
Design, data requirements and limits: docs/attribution-weights-research.md.

    python fit_attribution.py simulate
        Make up a listener with known weights, then try to recover them.
    python fit_attribution.py fit --history ../../data/my_spotify_data/raw/audio/*.json --wrapped ../../data/my_spotify_data/wrapped.json --credits ../../data/my_spotify_data/derived/credits.json
        Fit real data. Keep both inputs in data/my_spotify_data/, which git ignores: the repository is public.

wrapped.json, copied by hand from Wrapped / Listening Receipts:
    {"start": "2026-01-01", "end": "2026-11-15", "timezone": "UTC",
     "overall": ["Artist 1", "Artist 2", ...],
     "monthly": {"2026-01": ["Artist 1", ...], ...}}
"""
from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from itertools import product
from typing import Callable

import numpy as np

from lib.attribution import Catalogue, attribute_listens, norm_name, parse_config

# A play as the model sees it: (month, ((artist, role), ...)), lead artist first.
Play = tuple[str, tuple[tuple[str, str], ...]]

MIN_MS = 30_000        # Spotify: "more than 30 seconds"
TAU = 1.0              # streams; how fuzzy a near-tie is
SLIP = 0.02            # chance a pair is ordered by something we cannot see
GRID = np.round(np.linspace(0, 1, 21), 2)


# ─── Weighting families ───────────────────────────────────────────────────────
# Each returns one credit per artist for a track with roles `r` (lead first).

def _grouped(r, featured):
    """Our production scheme: primaries share 1 - f, guests share f."""
    p, f = r.count("primary"), r.count("featured")
    to_f = featured if f else 0.0
    return [(1 - to_f) / p if x == "primary" else to_f / f for x in r]


def _lead_split(r, others):
    """One credit: the first artist keeps 1 - o, everyone else shares o."""
    return [1.0] if len(r) == 1 else [1 - others] + [others / (len(r) - 1)] * (len(r) - 1)


def _lead_fixed(r, others):
    """Not normalised: the first artist earns 1, every other artist a fixed credit."""
    return [1.0] + [others] * (len(r) - 1)


def _by_role(r, co_primary, featured):
    """Not normalised: lead 1, co-primary and guest each with their own credit."""
    return [1.0] + [co_primary if x == "primary" else featured for x in r[1:]]


@dataclass(frozen=True)
class Family:
    name: str
    params: tuple[str, ...]
    weights: Callable


FAMILIES = [
    Family("grouped", ("featured",), _grouped),
    Family("lead_split", ("others",), _lead_split),
    Family("lead_fixed", ("others",), _lead_fixed),
    Family("by_role", ("co_primary", "featured"), _by_role),
]


# ─── Scores and likelihood ────────────────────────────────────────────────────

class Counts:
    """Plays collapsed to (month, artist, role pattern, position) so scoring is cheap."""

    def __init__(self, plays: list[Play]):
        self.months = sorted({m for m, _ in plays})
        self.artists = sorted({a for _, credits in plays for a, _ in credits})
        self.index = {a: i for i, a in enumerate(self.artists)}
        month_index = {m: i for i, m in enumerate(self.months)}
        self.patterns: dict[tuple[str, ...], np.ndarray] = {}
        for month, credits in plays:
            pattern = tuple(role for _, role in credits)
            n = self.patterns.setdefault(pattern, np.zeros((len(pattern), len(self.months), len(self.artists))))
            for pos, (artist, _) in enumerate(credits):
                n[pos, month_index[month], self.index[artist]] += 1

    def scores(self, family: Family, theta) -> dict[str, np.ndarray]:
        by_month = np.zeros((len(self.months), len(self.artists)))
        for pattern, n in self.patterns.items():
            by_month += np.tensordot(np.array(family.weights(list(pattern), *theta)), n, axes=1)
        return {"overall": by_month.sum(axis=0), **dict(zip(self.months, by_month))}


def margins(scores: np.ndarray, ranked: list[int]) -> np.ndarray:
    """Score gaps that a ranking says are >= 0: neighbours, then last place over the best unlisted artist."""
    s = scores[ranked]
    rest = np.delete(scores, ranked)
    return np.append(s[:-1] - s[1:], s[-1] - rest.max()) if len(rest) else s[:-1] - s[1:]


def log_likelihood(gaps: np.ndarray) -> float:
    p = 1 / (1 + np.exp(-np.clip(gaps / TAU, -50, 50)))
    return float(np.log(SLIP / 2 + (1 - SLIP) * p).sum())


@dataclass
class Fit:
    family: Family
    grid: list[tuple[float, ...]]
    posterior: np.ndarray
    log_evidence: float
    informative: int
    pairs: int
    heldout: float

    def summary(self) -> str:
        lines = [f"{self.family.name:<11} log evidence {self.log_evidence:8.1f}   held-out pairs correct {self.heldout:6.1%}   "
                 f"informative pairs {self.informative}/{self.pairs}"]
        for i, name in enumerate(self.family.params):
            lo, mid, hi = interval(np.array([g[i] for g in self.grid]), self.posterior)
            verdict = "identified" if hi - lo <= 0.15 else "weak" if hi - lo <= 0.4 else "NOT identified"
            lines.append(f"    {name:<11} {mid:.2f}  90% [{lo:.2f}, {hi:.2f}]  {verdict}")
        return "\n".join(lines)


def interval(values: np.ndarray, p: np.ndarray) -> tuple[float, float, float]:
    order = np.argsort(values, kind="stable")
    cdf = np.cumsum(p[order])
    return tuple(float(values[order][min(np.searchsorted(cdf, q), len(cdf) - 1)]) for q in (0.05, 0.5, 0.95))  # type: ignore[return-value]


def fit_family(counts: Counts, observed: dict[str, list[int]], family: Family) -> Fit:
    """Exact posterior on a grid, flat prior. `observed` maps 'overall' or a month to ranked artist indices."""
    grid = list(product(GRID, repeat=len(family.params)))
    keys = list(observed)
    gaps = []  # per grid point: {period: margins}
    for theta in grid:
        s = counts.scores(family, theta)
        gaps.append({k: margins(s[k], observed[k]) for k in keys})
    ll = np.array([[log_likelihood(g[k]) for k in keys] for g in gaps])  # grid × period

    total = ll.sum(axis=1)
    post = np.exp(total - total.max())
    flat = np.array([np.concatenate([g[k] for k in keys]) for g in gaps])

    # Leave one month out. "overall" contains every month, so it is left out of training too.
    months = [i for i, k in enumerate(keys) if k != "overall"]
    right = seen = 0
    for m in months if len(months) > 1 else []:
        best = int(np.argmax(ll[:, [i for i in months if i != m]].sum(axis=1)))
        g = gaps[best][keys[m]]
        right, seen = right + int((g >= 0).sum()), seen + len(g)

    return Fit(family, grid, post / post.sum(), float(total.max() + np.log(post.mean())),
               int(((flat < 0).any(axis=0) & (flat > 0).any(axis=0)).sum()), flat.shape[1], right / seen if seen else float("nan"))


def report(counts: Counts, observed: dict[str, list[int]]) -> list[Fit]:
    fits = sorted((fit_family(counts, observed, f) for f in FAMILIES), key=lambda f: -f.log_evidence)
    for f in fits:
        print(f.summary())
    if len(fits) > 1 and fits[0].log_evidence - fits[1].log_evidence < 3:
        print(f"\nThe data do not separate '{fits[0].family.name}' from '{fits[1].family.name}' (log evidence within 3).")
    return fits


# ─── Simulation: can the weights be recovered at all? ─────────────────────────

def simulate(family: Family, theta, seed=0, plays=12_000, artists=400, collab_rate=0.18, top=20, mismatch=0.0) -> tuple[Counts, dict[str, list[int]]]:
    """A made-up listener with drifting tastes, and the rankings Spotify would show under `theta`.

    `mismatch` is the share of plays Spotify ranks on that our history lacks, and
    vice versa (exclusions, filtering, wrong track credits).
    """
    rng = np.random.default_rng(seed)
    base = 1 / np.arange(1, artists + 1) ** 0.9
    months = [f"2026-{m:02d}" for m in range(1, 12)]
    # A small set of collaborations, each replayed, as in real libraries
    tracks = []
    for _ in range(300):
        size = 2 + int(rng.random() < 0.3)
        who = rng.choice(artists, size=size, replace=False, p=base / base.sum())
        roles = ["primary"] + ["primary" if rng.random() < 0.3 else "featured" for _ in range(size - 1)]
        tracks.append(tuple((f"a{w}", r) for w, r in zip(who, sorted(roles, reverse=True))))
    out: list[Play] = []
    for month in months:
        solo = base * rng.lognormal(0, 0.8, artists)
        track_p = rng.pareto(1.2, len(tracks)) + 0.01
        n = plays // len(months)
        k = rng.binomial(n, collab_rate)
        out += [(month, ((f"a{a}", "primary"),)) for a in rng.choice(artists, n - k, p=solo / solo.sum())]
        out += [(month, tracks[t]) for t in rng.choice(len(tracks), k, p=track_p / track_p.sum())]
    counts = Counts([p for p in out if rng.random() >= mismatch])
    spotify = Counts([p for p in out if rng.random() >= mismatch])
    ranked = {k: [spotify.artists[i] for i in np.argsort(-s, kind="stable")[:top]] for k, s in spotify.scores(family, theta).items()}
    return counts, {k: [counts.index[a] for a in v if a in counts.index] for k, v in ranked.items()}


def run_simulation(runs: int, mismatch: float) -> None:
    truth = {"grouped": (0.22,), "lead_split": (0.33,), "lead_fixed": (0.48,), "by_role": (0.78, 0.32)}
    designs = [("overall top 5", 5, False), ("overall top 20", 20, False), ("top 20 + monthly top 5", 5, True), ("top 20 + monthly top 20", 20, True)]
    print(f"{runs} simulated listeners per row, {mismatch:.0%} of plays mismatched; 'error' and 'width' are for the true family's parameters\n")
    print(f"{'true family':<12}{'observed':<26}{'mean error':>11}{'90% width':>11}{'90% covers':>12}{'family picked':>15}")
    for family in FAMILIES:
        for label, top, monthly in designs:
            errors, widths, covers, picked = [], [], [], 0
            for seed in range(runs):
                counts, full = simulate(family, truth[family.name], seed, mismatch=mismatch)
                obs = {k: v[:20 if monthly and k == "overall" else top] for k, v in full.items() if monthly or k == "overall"}
                fits = {f.name: fit_family(counts, obs, f) for f in FAMILIES}
                fit = fits[family.name]
                for i, t in enumerate(truth[family.name]):
                    lo, mid, hi = interval(np.array([g[i] for g in fit.grid]), fit.posterior)
                    errors.append(abs(mid - t))
                    widths.append(hi - lo)
                    covers.append(lo - 0.026 <= t <= hi + 0.026)  # truth sits between grid points
                picked += max(fits.values(), key=lambda f: f.log_evidence) is fit
            print(f"{family.name:<12}{label:<26}{np.mean(errors):>11.2f}{np.mean(widths):>11.2f}{np.mean(covers):>12.0%}{picked:>11}/{runs}")


# ─── Real data ────────────────────────────────────────────────────────────────

def load_history(paths: list[str], start: str, end: str, tz: str) -> list[dict]:
    """Extended streaming history → countable streams, deduplicated, inside the Wrapped window."""
    from zoneinfo import ZoneInfo
    import datetime as dt

    out, seen = [], set()
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for r in json.load(f):
                if not r.get("master_metadata_track_name") or r.get("ms_played", 0) <= MIN_MS or r.get("incognito_mode"):
                    continue
                key = (r["ts"], r.get("spotify_track_uri"))
                day = dt.datetime.fromisoformat(r["ts"].replace("Z", "+00:00")).astimezone(ZoneInfo(tz)).date().isoformat()
                if key in seen or not start <= day <= end:
                    continue
                seen.add(key)
                out.append({"id": len(out), "month": day[:7], "uri": r.get("spotify_track_uri"), "track_name": r["master_metadata_track_name"],
                            "artist_name": r["master_metadata_album_artist_name"], "artist_mbid": None, "recording_mbid": None})
    return out


def load_catalogue(streams: list[dict], credits_path: str | None) -> Catalogue:
    """Track credits the archive already holds, plus those looked up locally (data/jobs/history-credits.ts)."""
    from lib.attribution import LISTEN_COLUMNS
    from lib.db import fetch_all, get_client

    db = get_client()
    listens = fetch_all(lambda: db.table("listens").select(LISTEN_COLUMNS).order("listened_at").order("id"))
    listens = [l for l in listens if l["source"] != "spotify_history"]  # as in load_archive
    recordings = fetch_all(lambda: db.table("artist_credits").select("entity_mbid,artist_mbid,credited_name,join_phrase,position")
                           .eq("entity_type", "recording").order("entity_mbid").order("position").order("id"))
    if credits_path:
        with open(credits_path, encoding="utf-8") as f:
            local = json.load(f)
        known = {r["entity_mbid"] for r in recordings}
        for c in {c["recording"]: c for c in local.values() if c}.values():
            if c["recording"] not in known:
                recordings += [{"entity_mbid": c["recording"], "artist_mbid": a["mbid"], "credited_name": a["name"], "join_phrase": a["join"], "position": i}
                               for i, a in enumerate(c["credits"], 1)]
        for s in streams:
            s["recording_mbid"] = (local.get(s["uri"]) or {}).get("recording")
    return Catalogue(listens + streams, recordings)


def run_fit(history: list[str], wrapped_path: str, credits_path: str | None = None) -> None:
    with open(wrapped_path, encoding="utf-8") as f:
        wrapped = json.load(f)
    streams = load_history(history, wrapped["start"], wrapped["end"], wrapped.get("timezone", "UTC"))
    catalogue = load_catalogue(streams, credits_path)

    # The history names only the ALBUM artist. Guests come from the archive, which
    # looks them up after an import (data/jobs/match-history.ts, daily), or from
    # a local lookup (--credits).
    # Until that has covered nearly everything, refuse to fit.
    unknown = Counter()
    for s in streams:
        e = catalogue.evidence(s)
        if not e.spotify and not e.mb:
            unknown[(s["uri"], s["artist_name"], s["track_name"])] += 1
    covered = 1 - sum(unknown.values()) / max(len(streams), 1)
    print(f"{len(streams)} countable streams; track credits known for {covered:.1%}")
    if covered < 0.95:
        print("Too few track credits to fit (need 95%). Most-played tracks without credits:")
        for (uri, artist, track), n in unknown.most_common(20):
            print(f"  {n:4d}  {uri}  {artist} - {track}")
        raise SystemExit(1)

    month = {s["id"]: s["month"] for s in streams}
    credits, names = defaultdict(list), {}
    for r in attribute_listens(streams, catalogue, parse_config(None)):
        if r["role"] != "contributor":
            credits[r["listen_id"]].append((r["artist_key"], r["role"]))
            names.setdefault(norm_name(r["artist_name"]), r["artist_key"])
    counts = Counts([(month[i], tuple(c)) for i, c in credits.items()])

    observed = {}
    for key, ranked in {"overall": wrapped.get("overall", []), **wrapped.get("monthly", {})}.items():
        missing = [a for a in ranked if norm_name(a) not in names]
        if missing:
            raise SystemExit(f"{key}: not found in the history: {', '.join(missing)}. Check the spelling.")
        if ranked:
            observed[key] = [counts.index[names[norm_name(a)]] for a in ranked]
    report(counts, observed)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("simulate")
    s.add_argument("--runs", type=int, default=10)
    s.add_argument("--mismatch", type=float, default=0.03)
    f = sub.add_parser("fit")
    f.add_argument("--history", nargs="+", required=True)
    f.add_argument("--wrapped", required=True)
    f.add_argument("--credits", help="made by data/jobs/history-credits.ts")
    a = ap.parse_args()
    run_simulation(a.runs, a.mismatch) if a.cmd == "simulate" else run_fit(a.history, a.wrapped, a.credits)
