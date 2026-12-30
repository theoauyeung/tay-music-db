"""
Musical Universe. Version 1: three networks of artists, with Leiden communities.

THE QUESTION
    Which artists belong together in the way they are actually heard?

THREE NETWORKS
    session        heard close together more often than chance explains: in the same
                   sitting, which a 30-minute silence ends, and within the same
                   stretch of 20 plays of it.
    collaboration  credited together on a recording in the archive.
    similarity     the most alike by their MusicBrainz tags.

WHAT "CHANCE" MEANS
    Favourites are everywhere, so two artists can meet often without belonging
    together. The expected number of meetings keeps both the number of artists in
    every stretch and how often each artist was heard in that half-year (a bipartite
    configuration model). A pair is linked only when it
    met clearly more often than that. How clearly is learned: random listening is
    simulated from the same model, and the cut-off is the loosest one that keeps
    links made by chance under FALSE_LINKS.

    STRETCH and PERIOD were compared on this archive (whole sittings, 40, 20, 10 and 6
    plays; 6, 13 and 26 weeks). These found the pairs that went on to meet most often
    beyond chance in later sittings.

VALIDATION
    - Leave out a fifth of the weeks: the same communities must reappear.
    - Few of the links may be explained by chance.
    - Communities must be tighter than in random networks with as many links per artist.
    - Links from the older listening must predict who meets in the later part.
    - Linked artists must share genres more than random pairs, though genres are
      never used for the session network.

NOT DONE YET
    Embeddings learned from the order of plays. Community labels stay null until
    they are written by hand.

Plan: docs/observatory-roadmap.md. Run from analytics/models:
    python -m observatory.musical_universe.musical_universe [result.json]
"""
from __future__ import annotations

import datetime
import json
import math
import random
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from zoneinfo import ZoneInfo

import igraph
import numpy as np

from ..contracts import UniverseResult, check_envelope

FEATURE = "musical_universe"

SILENCE = 30 * 60        # seconds without music that end a sitting
STRETCH = 20             # plays, about an hour: further apart in a long sitting is not together
REGULAR = 30             # sittings an artist needs before they are placed
MEETINGS = 5             # stretches two artists need in common before they are linked
PERIOD = 26              # weeks over which chance is worked out, because favourites change
CUTOFFS = (0.01, 0.003, 0.001, 0.0003, 0.0001)
FALSE_LINKS = 0.15       # at most this part of the links may be made by chance
NEIGHBOURS = 3           # most alike artists each one is linked to
SHOWN = 4                # more colours cannot be told apart, so other communities stay ungrouped
SMALLEST = 4             # artists that make a community
WIDTH, HEIGHT = 1000, 620  # of the drawing in UniverseView.tsx

SOUND = re.compile(r"rock|pop\b|hip[- ]?hop|\brap\b|folk|country|americana|bluegrass|r ?& ?b|soul|funk|disco|gospel|house|techno|trance|dubstep|drum and bass"
                   r"|garage|electro|edm|bass|beat|ambient|idm|downtempo|indie|alternative|shoegaze|emo\b|lo-?fi|jazz|classical|metal|punk|blues|wave|grime|drill|trap|reggae|latin|swing|singer")


# ─── Step 1: what was heard together ────────────────────────────────────────────────────────

def seconds(moment: str) -> float:
    return datetime.datetime.fromisoformat(moment.replace("Z", "+00:00")).timestamp()


def find_stretches(listens: list[dict], credits: list[dict]) -> list[dict]:
    """Up to STRETCH plays without a long silence: when each began, its sitting, and the main artists heard."""
    leads = defaultdict(set)
    for c in credits:
        if c["role"] == "primary":
            leads[c["listen_id"]].add(c["artist_key"])
    stretches, last, sitting, plays = [], -math.inf, 0, 0
    for l in sorted(listens, key=lambda l: l["listened_at"]):
        end = seconds(l["listened_at"])
        silent = end - l["ms"] / 1000 - last > SILENCE
        if silent or plays == STRETCH:
            sitting, plays = sitting + silent, 0
            stretches.append({"start": end, "sitting": sitting, "artists": set()})
        stretches[-1]["artists"] |= leads[l["id"]]
        last, plays = end, plays + 1
    return stretches


def presence(stretches: list[dict], keys: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """Who was heard in which stretch (rows: stretches, columns: artists), and the week of each."""
    column = {k: i for i, k in enumerate(keys)}
    heard = np.zeros((len(stretches), len(keys)))
    for row, s in enumerate(stretches):
        for k in s["artists"]:
            if k in column:
                heard[row, column[k]] = 1
    weeks = np.array([int(s["start"] // (7 * 86_400)) for s in stretches])
    return heard, weeks


# ─── Step 2: links that chance does not explain ──────────────────────────────

def chances(heard: np.ndarray, rounds: int = 60) -> np.ndarray:
    """The chance of each artist in each stretch, given only how full it was and how often they were heard."""
    out = np.zeros_like(heard)
    rows, columns = heard.sum(axis=1) > 0, heard.sum(axis=0) > 0
    if not rows.any():
        return out
    some = heard[np.ix_(rows, columns)]
    size, plays = some.sum(axis=1), some.sum(axis=0)
    y, x = size / math.sqrt(size.sum()), plays / math.sqrt(size.sum())
    for _ in range(rounds):  # until rows and columns add up to what was observed
        x = np.minimum(plays / (y[:, None] / (1 + np.outer(y, x))).sum(axis=0), 1e6)
        y = np.minimum(size / (x[None] / (1 + np.outer(y, x))).sum(axis=1), 1e6)
    odds = np.outer(y, x)
    out[np.ix_(rows, columns)] = odds / (1 + odds)
    return out


def chances_by_period(heard: np.ndarray, weeks: np.ndarray) -> np.ndarray:
    out = np.zeros_like(heard)
    for period in np.unique(weeks // PERIOD):
        rows = weeks // PERIOD == period
        out[rows] = chances(heard[rows])
    return out


def meetings(heard: np.ndarray) -> np.ndarray:
    together = heard.T @ heard
    np.fill_diagonal(together, 0)
    return together


def surprise(together: np.ndarray, expected: np.ndarray) -> np.ndarray:
    """The chance of meeting at least this often by accident (Poisson tail)."""
    below, term = np.zeros_like(expected), np.exp(-expected)
    for k in range(int(together.max())):
        below += np.where(k < together, term, 0)
        term = term * expected / (k + 1)
    return np.clip(1 - below, 0, 1)


def linked(together: np.ndarray, expected: np.ndarray, cutoff: float) -> np.ndarray:
    return (together >= MEETINGS) & (together > expected) & (surprise(together, expected) < cutoff)


def choose_cutoff(heard: np.ndarray, chance: np.ndarray, draws: int = 8) -> tuple[float, float]:
    """The loosest cut-off that keeps links made by chance rare, and how rare they are."""
    expected, rng = meetings(chance), np.random.default_rng(1)
    random_listening = [meetings((rng.random(chance.shape) < chance).astype(float)) for _ in range(draws)]
    for cutoff in CUTOFFS:
        found = linked(meetings(heard), expected, cutoff).sum()
        by_chance = np.mean([linked(r, expected, cutoff).sum() for r in random_listening])
        false = by_chance / found if found else 1.0
        if false <= FALSE_LINKS:
            break
    return cutoff, float(false)


def session_weights(heard: np.ndarray, weeks: np.ndarray, cutoff: float) -> np.ndarray:
    """How many times more often than chance two artists meet, as a power of 2. 0 where they are not linked."""
    together, expected = meetings(heard), meetings(chances_by_period(heard, weeks))
    # Adding 1 to both keeps rare pairs from looking stronger than they are
    return np.where(linked(together, expected, cutoff), np.log2((together + 1) / (expected + 1)), 0)


# ─── Step 3: the other two networks ──────────────────────────────────────────

def collaboration_weights(listens: list[dict], credits: list[dict]) -> tuple[list[str], np.ndarray]:
    """Artists credited together, weighted by how many different songs they share."""
    song = {l["id"]: (l["artist_name"].lower(), l["track_name"].lower()) for l in listens}
    credited = defaultdict(set)
    for c in credits:
        credited[c["listen_id"]].add(c["artist_key"])
    songs = defaultdict(set)
    for listen, artists in credited.items():
        for a in artists:
            for b in artists:
                if a < b:
                    songs[a, b].add(song[listen])
    keys = sorted({k for pair in songs for k in pair})
    column = {k: i for i, k in enumerate(keys)}
    weights = np.zeros((len(keys), len(keys)))
    for (a, b), shared in songs.items():
        weights[column[a], column[b]] = weights[column[b], column[a]] = math.log2(1 + len(shared))
    return keys, weights


def alikeness(names: list[str], tags: dict[str, list[dict]]) -> np.ndarray:
    """How alike two artists' genre tags are, 0 to 1. Rare tags count for more; places and decades are left out."""
    mine = [{t["name"].lower().replace("hip-hop", "hip hop"): t["count"] for t in tags.get(n, []) if t["count"] > 0 and SOUND.search(t["name"].lower())} for n in names]
    known = Counter(t for m in mine for t in m)
    vocabulary = {t: i for i, t in enumerate(sorted(known))}
    vectors = np.zeros((len(names), max(1, len(vocabulary))))
    for row, m in enumerate(mine):
        for t, votes in m.items():
            vectors[row, vocabulary[t]] = math.sqrt(votes) * math.log(1 + len(names) / known[t])
    length = np.linalg.norm(vectors, axis=1, keepdims=True)
    vectors = np.divide(vectors, length, out=np.zeros_like(vectors), where=length > 0)
    alike = np.clip(vectors @ vectors.T, 0, 1)
    np.fill_diagonal(alike, 0)
    return alike


def similarity_weights(alike: np.ndarray) -> np.ndarray:
    """Keep each artist's closest few."""
    keep = np.zeros(alike.shape, dtype=bool)
    for row in range(len(alike)):
        keep[row, np.argsort(-alike[row])[:NEIGHBOURS]] = True
    return np.where((keep | keep.T) & (alike > 0.2), alike, 0)


# ─── Step 4: communities ─────────────────────────────────────────────────────

def to_graph(weights: np.ndarray) -> igraph.Graph:
    a, b = np.nonzero(np.triu(weights))
    graph = igraph.Graph(n=len(weights), edges=list(zip(a.tolist(), b.tolist())))
    graph.es["weight"] = weights[a, b].tolist()
    return graph


def modularity(graph: igraph.Graph, groups) -> float:
    return graph.modularity(groups, weights="weight") if graph.ecount() else 0.0


def find_communities(graph: igraph.Graph, tries: int = 20) -> np.ndarray:
    """The best of several Leiden runs, as a group number per artist."""
    random.seed(1)  # igraph draws from Python's generator
    runs = [graph.community_leiden("modularity", weights="weight", n_iterations=-1).membership for _ in range(tries)]
    return np.array(max(runs, key=lambda g: modularity(graph, g)))


def agreement(a, b) -> float:
    """Adjusted Rand index: 1 for the same groups, about 0 for unrelated ones."""
    return igraph.compare_communities(list(map(int, a)), list(map(int, b)), method="adjusted_rand")


# ─── Step 5: a map ───────────────────────────────────────────────────────────

def lay_out(weights: np.ndarray, groups: np.ndarray, minutes: np.ndarray, previous: list | None = None) -> np.ndarray:
    """Positions from 0 to 1. Links pull, circles push, and everything starts where it was last time."""
    n, rng = len(weights), np.random.default_rng(1)
    radius = 7 + 28 * np.sqrt(minutes / max(minutes.max(), 1e-9))  # as drawn by the page
    size = np.array([WIDTH, HEIGHT])
    order = {g: i for i, (g, _) in enumerate(Counter(groups.tolist()).most_common())}
    angle = np.array([order[g] for g in groups.tolist()]) * 2.4
    at = size / 2 + np.stack([np.cos(angle) * 300, np.sin(angle) * 180], axis=1) + rng.normal(0, 40, (n, 2))
    known = [i for i, p in enumerate(previous or []) if p]
    for i in known:
        at[i] = np.array(previous[i]) * size
    pull = weights / max(weights.max(), 1e-9)
    same = groups[:, None] == groups[None]
    steps = 400
    for step in range(steps):
        gap = at[:, None] - at[None]
        distance = np.maximum(np.linalg.norm(gap, axis=2), 1)
        room = radius[:, None] + radius[None] + 16
        force = 2600 / distance**2 * np.where(same, 0.6, 1.4) - pull * (distance - room) * 0.05
        np.fill_diagonal(force, 0)
        move = (gap / distance[..., None] * force[..., None]).sum(axis=1) + (size / 2 - at) * np.array([0.012, 0.024])
        at += np.clip(move, -20, 20) * (1 - step / steps)
    margin = radius[:, None] + np.array([26, 22])
    low, high = margin, size - margin
    for _ in range(300):  # no circle may cover another
        gap = at[:, None] - at[None]
        distance = np.maximum(np.linalg.norm(gap, axis=2), 0.1)
        overlap = np.maximum(radius[:, None] + radius[None] + 7 - distance, 0)
        np.fill_diagonal(overlap, 0)
        at = np.clip(at + (gap / distance[..., None] * overlap[..., None]).sum(axis=1) * 0.4, low, high)
    return at / size


# ─── Step 6: does it hold? ───────────────────────────────────────────────────

def check(name: str, value: float, required: float) -> dict:
    return {"name": name, "value": round(float(value), 3), "required": required, "passed": bool(value >= required)}


def validate(heard: np.ndarray, weeks: np.ndarray, starts: np.ndarray, alike: np.ndarray, cutoff: float, false: float, repeats: int = 16) -> dict:
    weights = session_weights(heard, weeks, cutoff)
    graph, joined = to_graph(weights), weights.sum(axis=0) > 0
    groups, rng = find_communities(graph), np.random.default_rng(1)

    alikes, every = [], np.unique(weeks)
    for _ in range(repeats):
        kept = np.isin(weeks, rng.choice(every, int(0.8 * len(every)), replace=False))
        other = session_weights(heard[kept], weeks[kept], cutoff)
        both = joined & (other.sum(axis=0) > 0)
        alikes.append(agreement(groups[both], find_communities(to_graph(other), tries=5)[both]))

    shuffled = []
    for _ in range(repeats):
        fake = graph.copy()
        fake.rewire(n=20 * graph.ecount())  # the same number of links per artist, but to anyone
        fake.es["weight"] = rng.permutation(graph.es["weight"]).tolist()
        shuffled.append(modularity(fake, find_communities(fake, tries=5)))

    pair = np.triu_indices(len(weights), 1)
    early = starts < np.quantile(starts, 0.6)
    old = session_weights(heard[early], weeks[early], cutoff)[pair] > 0
    later, expected = meetings(heard[~early])[pair], meetings(chances_by_period(heard[~early], weeks[~early]))[pair]
    more = [later[x].sum() / max(expected[x].sum(), 1e-9) for x in (old, ~old)]

    known = alike.sum(axis=0) > 0
    both = known[pair[0]] & known[pair[1]]
    link = weights[pair] > 0
    checks = [
        check("Communities reappear without a fifth of the weeks", np.mean(alikes), 0.6),
        check("Links not explained by chance", 1 - false, 1 - FALSE_LINKS),
        check("Modularity above random networks", modularity(graph, groups) - max(shuffled), 0.05),
        check("Old links predict later meetings (times as often)", more[0] / more[1], 1.2),
        check("Linked artists share genres (times as much)", alike[pair][link & both].mean() / alike[pair][both].mean(), 1.2),
    ]
    return {"passed": all(c["passed"] for c in checks), "checks": checks}


# ─── Step 7: put it together ─────────────────────────────────────────────────

def to_network(kind: str, keys: list[str], weights: np.ndarray, minutes: dict[str, float], total: float, previous: dict | None) -> dict:
    """One network in the shape the site expects. Artists without a link are left out."""
    joined = np.nonzero(weights.sum(axis=0) > 0)[0]
    keys, weights = [keys[i] for i in joined], weights[np.ix_(joined, joined)]
    graph = to_graph(weights)
    groups = find_communities(graph)
    mine = np.array([minutes[k] for k in keys])
    rank = np.array(graph.pagerank(weights="weight"))
    heard = {g: mine[groups == g].sum() for g in set(groups.tolist()) if (groups == g).sum() >= SMALLEST}
    shown = {g: f"{kind}-{i + 1}" for i, g in enumerate(sorted(heard, key=lambda g: -heard[g])[:SHOWN])}

    def leaders(group):
        inside = np.nonzero(groups == group)[0]
        strength = weights[np.ix_(inside, inside)].sum(axis=1) * mine[inside]  # well connected, and really played
        three = inside[np.argsort(-strength)[:3]]
        return [keys[i] for i in sorted(three, key=lambda i: -mine[i])]  # the best known first

    old = {n["artist_id"]: (n["x"], n["y"]) for n in (previous or {}).get("nodes", [])}
    at = lay_out(weights, groups, mine, [old.get(k) for k in keys])
    heaviest = weights.max()
    return {
        "kind": kind,
        "nodes": [{"artist_id": k, "x": round(float(at[i, 0]), 4), "y": round(float(at[i, 1]), 4), "community_id": shown.get(int(groups[i])), "centrality": round(float(rank[i] / rank.max()), 3)} for i, k in enumerate(keys)],
        "edges": [{"source": keys[e.source], "target": keys[e.target], "weight": round(e["weight"] / heaviest, 3)} for e in graph.es],
        "communities": [{"community_id": c, "label": None, "defining_artists": leaders(g), "share_of_minutes": round(float(heard[g] / total), 4)} for g, c in shown.items()],
    }


def build(listens: list[dict], credits: list[dict], tags: dict[str, list[dict]], timezone: str, previous: dict | None = None) -> tuple[UniverseResult, dict]:
    """The three networks and the checks. `tags`: genre tags by lower-case letters-and-digits name; `previous`: the last result."""
    from lib.attribution import norm_name

    stretches = find_stretches(listens, credits)
    counts = Counter(k for _, k in {(s["sitting"], k) for s in stretches for k in s["artists"]})  # sittings per artist
    regular = sorted(k for k, n in counts.items() if n >= REGULAR)
    if len(regular) < 10:
        raise ValueError("Too few artists are heard often enough to draw a network")
    length = {l["id"]: l["ms"] / 60_000 for l in listens}
    minutes, plays, first, names = Counter(), Counter(), {}, {}
    for c in sorted(credits, key=lambda c: c["listened_at"]):
        k = c["artist_key"]
        minutes[k] += length[c["listen_id"]] * c["share"]
        plays[k] += 1
        first.setdefault(k, c["listened_at"])
        names[k] = c["artist_name"]

    heard, weeks = presence(stretches, regular)
    cutoff, false = choose_cutoff(heard, chances_by_period(heard, weeks))
    alike = alikeness([norm_name(names[k]) for k in regular], tags)
    validation = validate(heard, weeks, np.array([s["start"] for s in stretches]), alike, cutoff, false)

    before = {n["kind"]: n for n in (previous or {}).get("networks", [])}
    favourites = sorted(range(len(regular)), key=lambda i: -minutes[regular[i]])[:100]
    made = {
        "session": (regular, session_weights(heard, weeks, cutoff)),
        "collaboration": connected(*collaboration_weights(listens, credits), counts),
        "similarity": ([regular[i] for i in favourites], similarity_weights(alike[np.ix_(favourites, favourites)])),
    }
    networks = [to_network(kind, keys, weights, minutes, sum(minutes.values()), before.get(kind)) for kind, (keys, weights) in made.items() if weights.any()]
    drawn = {n["artist_id"] for net in networks for n in net["nodes"]}
    zone = ZoneInfo(timezone)
    artists = [{
        "artist_id": k, "name": names[k], "image_url": None, "minutes": round(minutes[k], 1), "plays": plays[k],
        "first_heard": datetime.datetime.fromisoformat(first[k].replace("Z", "+00:00")).astimezone(zone).date().isoformat(),
    } for k in sorted(drawn, key=lambda k: -minutes[k])]
    return {"artists": artists, "networks": networks}, validation


def connected(keys: list[str], weights: np.ndarray, counts: Counter) -> tuple[list[str], np.ndarray]:
    """Collaborations around artists you hear regularly: groups of three or more, so pairs do not fill the map."""
    worth = np.array([counts[k] >= MEETINGS for k in keys], dtype=bool)
    weights = np.where(worth[:, None] & worth[None], weights, 0) if len(keys) else weights
    parts = to_graph(weights).connected_components().membership if len(keys) else []
    sizes = Counter(parts)
    keep = [i for i, p in enumerate(parts) if sizes[p] >= 3]
    return [keys[i] for i in keep], weights[np.ix_(keep, keep)]


def saved(bucket: str, name: str) -> dict | None:
    """A file from private storage, or None when it is not there yet."""
    from lib.db import get_client

    store = get_client().storage.from_(bucket)
    return json.loads(store.download(name)) if any(f["name"] == name for f in store.list()) else None


def run() -> dict:
    """Build everything on the archive. Saves nothing."""
    from lib.attribution import load_archive
    from lib.config import archive_timezone

    timezone, now = archive_timezone(), datetime.datetime.now(datetime.timezone.utc)
    listens, credits = load_archive()
    genres = (saved("eras", "metadata.json") or {"artists": {}})["artists"]
    result, validation = build(listens, credits, {k: a.get("tags") or [] for k, a in genres.items()}, timezone, (saved("observatory", f"{FEATURE}.json") or {}).get("result"))
    envelope = {
        "schema_version": 1, "feature": FEATURE, "simulated": False, "generated_at": now.isoformat(),
        "data_start": min(l["listened_at"] for l in listens)[:10], "data_end": now.astimezone(ZoneInfo(timezone)).date().isoformat(),
        "model": {"name": "links beyond chance with Leiden communities", "version": "1"},
        "validation": validation, "result": result,
    }
    if found := check_envelope(envelope):
        raise ValueError(f"The result does not fit the schema: {found[:5]}")
    return envelope


if __name__ == "__main__":
    out = run()
    for c in out["validation"]["checks"]:
        print("PASS" if c["passed"] else "FAIL", c["name"], c["value"], "(needs", c["required"], ")")
    names = {a["artist_id"]: a["name"] for a in out["result"]["artists"]}
    for net in out["result"]["networks"]:
        print(f"\n{net['kind']}: {len(net['nodes'])} artists, {len(net['edges'])} links")
        for c in net["communities"]:
            members = [names[n["artist_id"]] for n in net["nodes"] if n["community_id"] == c["community_id"]]
            print(f"  {c['share_of_minutes']:.0%} of the time, around {', '.join(names[k] for k in c['defining_artists'])} ({len(members)} artists)")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(out))
