"""What each Observatory model hands to the site.

MIRROR of analytics/site/observatory/schemas.ts: see that file for what the
fields mean. Both are checked against analytics/tests/fixtures/observatory-sample.json.
Change them together.
"""
from __future__ import annotations

import json
import types
from pathlib import Path
from typing import Any, Literal, TypedDict, Union, get_args, get_origin, get_type_hints, is_typeddict

SCHEMA_VERSION = 1
VERSIONS = {"listening_states": 2}   # features whose result changed shape; the others are at SCHEMA_VERSION
Feature = Literal["obsession_analysis", "musical_universe", "wrapped_forecast", "listening_states"]


class Interval(TypedDict):
    estimate: float
    low: float
    high: float
    level: float


# ─── 1. Anatomy of an Obsession ──────────────────────────────────────────────

class EpisodeWeek(TypedDict):
    week: str
    plays: int
    fitted: float | None


class Episode(TypedDict):
    id: str
    entity_type: Literal["track", "artist"]
    entity_id: str
    name: str
    artist_name: str
    image_url: str | None
    discovered_on: str
    peak_week: str
    ended_on: str | None
    peak_plays: int
    total_plays: int
    duration_days: int
    half_life_days: Interval | None
    resurgences: list[str]
    weekly: list[EpisodeWeek]


class ObsessionResult(TypedDict):
    episodes: list[Episode]


# ─── 2. Musical Universe ─────────────────────────────────────────────────────

class UniverseArtist(TypedDict):
    artist_id: str
    name: str
    image_url: str | None
    minutes: float
    plays: int
    first_heard: str


class NetworkNode(TypedDict):
    artist_id: str
    x: float
    y: float
    community_id: str | None
    centrality: float


class NetworkEdge(TypedDict):
    source: str
    target: str
    weight: float


class Community(TypedDict):
    community_id: str
    label: str | None
    defining_artists: list[str]
    share_of_minutes: float


class Network(TypedDict):
    kind: Literal["collaboration", "session", "similarity"]
    nodes: list[NetworkNode]
    edges: list[NetworkEdge]
    communities: list[Community]


class UniverseResult(TypedDict):
    artists: list[UniverseArtist]
    networks: list[Network]


# ─── 3. Wrapped Forecast ─────────────────────────────────────────────────────

class Projection(TypedDict):
    estimate: float
    low50: float
    high50: float
    low90: float
    high90: float


class TrajectoryPoint(TypedDict):
    date: str
    observed: float | None
    projected: Projection | None


class NumberOne(TypedDict):
    artist_id: str
    name: str
    image_url: str | None
    probability: float


class RankedForecast(TypedDict):
    rank: int
    name: str
    artist_name: str | None
    image_url: str | None
    projected_minutes: Interval
    observed_rank: int | None


class RankedSong(TypedDict):
    """Songs are ranked by plays, never by minutes."""
    rank: int
    name: str
    artist_name: str | None
    image_url: str | None
    projected_plays: Interval
    observed_rank: int | None


class Rankings(TypedDict):
    artists: list[RankedForecast]
    songs: list[RankedSong]
    albums: list[RankedForecast]


class ForecastSnapshot(TypedDict):
    as_of: str
    projected_minutes: Interval
    leader: str
    leader_probability: float


class ForecastResult(TypedDict):
    year: int
    as_of: str
    observed_minutes: float
    projected_minutes: Interval
    trajectory: list[TrajectoryPoint]
    number_one: list[NumberOne]
    rankings: Rankings
    snapshots: list[ForecastSnapshot]


# ─── 4. Listening States ─────────────────────────────────────────────────────

class Definition(TypedDict):
    version: int
    provisional: bool
    learned_from: str
    learned_until: str
    sessions: int
    features: list[str]
    middle: list[float]
    spread: list[float]
    archetypes: list[list[float]]
    limit: float


class ProfileValue(TypedDict):
    feature: str
    z: float


class Archetype(TypedDict):
    archetype_id: str
    label: str
    description: str
    profile: list[ProfileValue]


class AssociatedArtist(TypedDict):
    name: str
    image_url: str | None
    share: float
    usual: float
    times: float
    sessions: int


class AssociatedAlbum(AssociatedArtist):
    artist_name: str


class Music(TypedDict):
    artists: list[AssociatedArtist]
    albums: list[AssociatedAlbum]


class ShareRange(TypedDict):
    share: float
    low: float
    high: float


class Period(TypedDict):
    id: str
    start: str
    end: str
    partial: bool
    sessions: int
    minutes: float
    mixed: float
    shares: list[ShareRange]
    album_plays: float
    album_sessions: int
    repeated_plays: float
    music: list[Music]


class BehaviourMonth(TypedDict):
    month: str
    sessions: int
    shares: list[float]


class BehaviourQuarter(TypedDict):
    quarter: str
    sessions: int
    shares: list[float]
    unfit: float
    limit: float
    alarm: bool


class YearChange(TypedDict):
    before: str
    after: str
    shares: list[ShareRange]


class PeriodGenres(TypedDict):
    id: str
    classified: float
    usual: dict[str, float]
    archetypes: list[dict[str, float]]


class TypicalArchetype(TypedDict):
    sessions: int
    values: list[float] | None


class Typical(TypedDict):
    average: list[float]
    archetypes: list[TypicalArchetype]


class ArchetypesResult(TypedDict):
    definition: Definition
    archetypes: list[Archetype]
    typical: Typical
    covered: float
    periods: list[Period]
    months: list[BehaviourMonth]
    quarters: list[BehaviourQuarter]
    changes: list[YearChange]
    genres: list[PeriodGenres]


# ─── Envelope ────────────────────────────────────────────────────────────────

class Model(TypedDict):
    name: str
    version: str


class Check(TypedDict):
    name: str
    value: float
    required: float
    passed: bool


class Validation(TypedDict):
    passed: bool
    checks: list[Check]


class Envelope(TypedDict):
    schema_version: int
    feature: Feature
    simulated: bool
    generated_at: str
    data_start: str
    data_end: str
    model: Model
    validation: Validation
    result: dict


RESULTS: dict[str, type] = {
    "obsession_analysis": ObsessionResult,
    "musical_universe": UniverseResult,
    "wrapped_forecast": ForecastResult,
    "listening_states": ArchetypesResult,
}


def problems(value: Any, expected: Any, at: str = "result") -> list[str]:
    """Where `value` differs from the declared shape; empty when it matches."""
    origin, args = get_origin(expected), get_args(expected)
    if is_typeddict(expected):
        if not isinstance(value, dict):
            return [f"{at}: expected an object"]
        hints = get_type_hints(expected)
        out = [f"{at}.{k}: missing" for k in hints.keys() - value.keys()]
        out += [f"{at}.{k}: not in the schema" for k in value.keys() - hints.keys()]
        for k in hints.keys() & value.keys():
            out += problems(value[k], hints[k], f"{at}.{k}")
        return out
    if origin is list:
        if not isinstance(value, list):
            return [f"{at}: expected a list"]
        return [p for i, v in enumerate(value) for p in problems(v, args[0], f"{at}[{i}]")]
    if origin is Literal:
        return [] if value in args else [f"{at}: {value!r} is not one of {args}"]
    if origin is dict:
        if not isinstance(value, dict):
            return [f"{at}: expected an object"]
        return [p for k, v in value.items() for p in problems(v, args[1], f"{at}.{k}")]
    if origin in (Union, types.UnionType):
        return [] if any(not problems(value, a, at) for a in args) else [f"{at}: matches none of the allowed types"]
    number = isinstance(value, (int, float)) and not isinstance(value, bool)
    ok = number if expected is float else number and isinstance(value, int) if expected is int else isinstance(value, expected)
    return [] if ok else [f"{at}: expected {expected.__name__}"]


def check_envelope(envelope: dict) -> list[str]:
    """Every problem with a result about to be stored. Call this before saving."""
    out = problems(envelope, Envelope, "envelope")
    if not out and envelope["schema_version"] != VERSIONS.get(envelope["feature"], SCHEMA_VERSION):
        out = [f"envelope.schema_version: {envelope['schema_version']} is not the current one"]
    return out or problems(envelope["result"], RESULTS[envelope["feature"]])


def minimums(feature: str) -> dict[str, int]:
    """The provisional data minimums shown on the site."""
    rules = json.loads((Path(__file__).parent / "readiness.json").read_text())
    return rules["features"][feature]["minimums"]
