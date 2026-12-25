"""Role-aware artist attribution for rotation and era detection.

MIRROR of analytics/site/attribution.ts: see that file for the rules and why.
Both are tested against analytics/tests/fixtures/attribution-cases.json. Change them together.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

DEFAULT_CONFIG = {
    "scheme": "normalized",
    "featuredShare": 0.1,
    "independent": {"primary": 1.0, "coPrimary": 1.0, "featured": 0.25},
}
CONFIG_KEY = "attribution.weights"


def _unit(v, fallback: float) -> float:
    ok = isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= 1
    return float(v) if ok else fallback


def parse_config(raw) -> dict:
    """Validate the stored config value; anything missing or invalid falls back."""
    r = raw if isinstance(raw, dict) else {}
    ind = r.get("independent") if isinstance(r.get("independent"), dict) else {}
    d = DEFAULT_CONFIG
    return {
        "scheme": r.get("scheme") if r.get("scheme") in ("normalized", "independent") else d["scheme"],
        "featuredShare": _unit(r.get("featuredShare"), d["featuredShare"]),
        "independent": {k: _unit(ind.get(k), v) for k, v in d["independent"].items()},
    }


@dataclass
class Role:
    name: str
    role: str
    mbid: str | None = None
    spotify_id: str | None = None


@dataclass
class Evidence:
    title: str
    artist_name: str
    artist_mbid: str | None = None
    mb: list[tuple[str | None, str, str | None]] = field(default_factory=list)  # (mbid, name, join phrase)
    spotify: list[tuple[str | None, str]] | None = None                          # (spotify id, name)
    release: list[str] = field(default_factory=list)


# ─── Names ────────────────────────────────────────────────────────────────────

def _fold(s: str) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFKD", s) if unicodedata.category(ch)[0] != "M").lower()


def _alnum(ch: str) -> bool:
    return unicodedata.category(ch)[0] in "LN"


def norm_name(s: str) -> str:
    f = _fold(s)
    return "".join(ch for ch in f if _alnum(ch)) or f.strip()


def _words(s: str) -> set[str]:
    return set("".join(ch if _alnum(ch) else " " for ch in _fold(s)).split())


def _same_exact(a: str, b: str) -> bool:
    return norm_name(a) == norm_name(b)


def _same_by_words(a: str, b: str) -> bool:
    x, y = _words(a), _words(b)
    return bool(x and y) and (x <= y or y <= x)


_FEATURE = re.compile(r"(?:^|[\W_])(?:feat|ft|featuring)(?:[\W_]|$)", re.I)
_TITLE_FEATURE = re.compile(r"[(\[]\s*(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]|\s(?:feat\.?|ft\.?|featuring)\s+(.+)$", re.I)
_TITLE_SOURCE = re.compile(r"(?:[-–—(]\s*)(?:music\s+)?from\s+(.+)$", re.I)
_ARTIST_FEATURE = re.compile(r"\s+(?:feat\.?|ft\.?|featuring)\s+", re.I)


def _title_feature(title: str) -> str | None:
    m = _TITLE_FEATURE.search(title)
    return (m.group(1) or m.group(2)).strip() if m else None


def _feature_parts(text: str | None) -> list[str]:
    return [p for p in re.split(r"\s*(?:,|&|\band\b)\s*", text or "", flags=re.I) if p]


def _named_in_feature(text: str | None, name: str) -> bool:
    if not text:
        return False
    n = norm_name(name)
    if any(norm_name(p) == n or _same_by_words(p, name) for p in _feature_parts(text)):
        return True
    return len(n) >= 6 and n in norm_name(text)


def _is_title_source(title: str, name: str) -> bool:
    m = _TITLE_SOURCE.search(title)
    return bool(m) and norm_name(m.group(1)).startswith(norm_name(name))


# ─── Roles and weights ────────────────────────────────────────────────────────

def resolve_roles(e: Evidence) -> list[Role]:
    feature = _title_feature(e.title)
    sp = [a for a in (e.spotify or []) if a[1]]

    def spotify_role(i: int, name: str) -> str:
        if i == 0:
            return "primary"
        if _is_title_source(e.title, name):
            return "contributor"
        if _named_in_feature(feature, name):
            return "featured"
        release = {norm_name(r) for r in e.release}
        return "featured" if norm_name(sp[0][1]) in release and norm_name(name) not in release else "primary"

    if e.mb:
        after = False
        out: list[Role] = []
        for i, (mbid, name, join) in enumerate(e.mb):
            out.append(Role(name, "featured" if i > 0 and (after or _named_in_feature(feature, name)) else "primary", mbid))
            after = after or bool(join and _FEATURE.search(join))
        if not sp:
            # The title's guest list is Spotify's own; used only when every guest in it was found.
            guests = _feature_parts(feature)
            if guests and all(any(_same_exact(p, c.name) or _same_by_words(p, c.name) for c in out[1:]) for p in guests):
                for c in out:
                    if c.role == "featured" and not _named_in_feature(feature, c.name):
                        c.role = "contributor"
            return out
        matched: dict[int, int] = {}
        used: set[int] = set()
        for same in (_same_exact, _same_by_words):
            for si, (_, sname) in enumerate(sp):
                if si in matched:
                    continue
                mi = next((i for i, c in enumerate(out) if i not in used and same(sname, c.name)), None)
                if mi is not None:
                    matched[si] = mi
                    used.add(mi)
        for si, mi in matched.items():
            out[mi].spotify_id, out[mi].name = sp[si]
        sp_left = [i for i in range(len(sp)) if i not in matched]
        mb_left = [i for i in range(len(out)) if i not in used]
        if matched and not sp_left:
            for i in mb_left:
                if i > 0 and not _named_in_feature(feature, out[i].name):
                    out[i].role = "contributor"
        elif matched and not mb_left:
            for i in sp_left:
                out.append(Role(sp[i][1], spotify_role(i, sp[i][1]), None, sp[i][0]))
        return out

    if sp:
        return [Role(n, spotify_role(i, n), e.artist_mbid if i == 0 else None, sid) for i, (sid, n) in enumerate(sp)]

    parts = _ARTIST_FEATURE.split(e.artist_name)
    out = [Role(parts[0] or e.artist_name, "primary", e.artist_mbid)]
    guest = parts[1] if len(parts) > 1 else (feature if feature and not re.search(r",|&|\band\b", feature, re.I) else None)
    if guest and norm_name(guest) != norm_name(out[0].name):
        out.append(Role(guest, "featured"))
    return out


def credit_weights(roles: list[str], cfg: dict) -> list[float]:
    p, f = roles.count("primary"), roles.count("featured")
    if cfg["scheme"] == "independent":
        w = cfg["independent"]
        lead = w["coPrimary"] if p > 1 else w["primary"] if f else 1.0
        return [lead if r == "primary" else w["featured"] if r == "featured" else 0.0 for r in roles]
    to_f = 0.0 if f == 0 else 1.0 if p == 0 else cfg["featuredShare"]
    return [(1 - to_f) / p if r == "primary" else to_f / f if r == "featured" else 0.0 for r in roles]


# ─── Catalogue ────────────────────────────────────────────────────────────────

def _sid(v) -> str | None:
    return (re.split(r"[/:]", v)[-1].split("?")[0] or None) if v else None


def _own_spotify(l: dict):
    names = l.get("sp_names") or []
    if not names:
        return None
    ids = l.get("sp_ids") or []
    ids = ids if len(ids) == len(names) else [None] * len(names)
    return [(_sid(i), n) for i, n in zip(ids, names)], l.get("sp_release") or []


def _title_key(title: str, artist: str) -> str:
    return f"{norm_name(title)}|{norm_name(artist)}"


class Catalogue:
    """Evidence shared between plays of the same track. `listens` must be in a stable order."""

    def __init__(self, listens: list[dict], recording_credits: list[dict]):
        self.mb: dict[str, list] = {}
        self.sp_by_rec: dict[str, tuple] = {}
        self.sp_by_title: dict[str, tuple] = {}
        self.rec_by_title: dict[str, str] = {}
        self.mbid_by_sid: dict[str, str] = {}
        self.sid_by_mbid: dict[str, str] = {}
        self.mbid_by_name: dict[str, str] = {}
        self.name_by_sid: dict[str, str] = {}

        for r in sorted(recording_credits, key=lambda r: r["position"]):
            self.mb.setdefault(r["entity_mbid"], []).append((r["artist_mbid"], r["credited_name"], r["join_phrase"]))
        for l in listens:
            sp = _own_spotify(l)
            keys = [_title_key(l["track_name"], l["artist_name"])]
            if sp:
                keys.append(_title_key(l["track_name"], sp[0][0][1]))
                if l.get("recording_mbid"):
                    self.sp_by_rec.setdefault(l["recording_mbid"], sp)
            for k in keys:
                if sp:
                    self.sp_by_title.setdefault(k, sp)
                if l.get("recording_mbid"):
                    self.rec_by_title.setdefault(k, l["recording_mbid"])

        pairs: dict[str, dict[str, int]] = {}
        names: dict[str, set[str]] = {}
        for l in listens:
            for r in resolve_roles(self.evidence(l)):
                if r.spotify_id:
                    self.name_by_sid.setdefault(r.spotify_id, r.name)
                if not r.mbid:
                    continue
                names.setdefault(norm_name(r.name), set()).add(r.mbid)
                if r.spotify_id:
                    m = pairs.setdefault(r.spotify_id, {})
                    m[r.mbid] = m.get(r.mbid, 0) + 1
        for sid, m in pairs.items():
            self.mbid_by_sid[sid] = min(m, key=lambda k: (-m[k], k))
            for mbid in m:
                self.sid_by_mbid.setdefault(mbid, sid)
        for name, ids in names.items():
            canonical = {self.canonical(i) for i in ids}
            if len(canonical) == 1:
                self.mbid_by_name[name] = canonical.pop()

    def canonical(self, mbid: str) -> str:
        sid = self.sid_by_mbid.get(mbid)
        return (self.mbid_by_sid.get(sid) if sid else None) or mbid

    def evidence(self, l: dict) -> Evidence:
        key = _title_key(l["track_name"], l["artist_name"])
        rec = l.get("recording_mbid") or self.rec_by_title.get(key)
        sp = _own_spotify(l) or (self.sp_by_rec.get(rec) if rec else None) or self.sp_by_title.get(key)
        return Evidence(l["track_name"], l["artist_name"], l.get("artist_mbid"), self.mb.get(rec, []) if rec else [],
                        sp[0] if sp else None, sp[1] if sp else [])


_ORDER = {"primary": 0, "featured": 1, "contributor": 2}


def attribute_listens(listens: list[dict], cat: Catalogue, cfg: dict) -> list[dict]:
    """One row per artist per play: artist_key, artist_name, role, credit, share."""
    out: list[dict] = []
    for l in listens:
        rows: dict[str, dict] = {}
        for r in resolve_roles(cat.evidence(l)):
            mbid = cat.canonical(r.mbid) if r.mbid else (
                (cat.mbid_by_sid.get(r.spotify_id) if r.spotify_id else None) or cat.mbid_by_name.get(norm_name(r.name)))
            key = mbid or f"name:{norm_name(r.name)}"
            if key in rows:
                if _ORDER[r.role] < _ORDER[rows[key]["role"]]:
                    rows[key]["role"] = r.role
                continue
            sid = r.spotify_id or (cat.sid_by_mbid.get(mbid) if mbid else None)
            rows[key] = {"listen_id": l["id"], "listened_at": l.get("listened_at"), "artist_key": key, "artist_mbid": mbid,
                         "artist_name": cat.name_by_sid.get(sid) or r.name, "role": r.role}
        items = list(rows.values())
        weights = credit_weights([r["role"] for r in items], cfg)
        total = sum(weights)
        for r, w in zip(items, weights):
            out.append({**r, "credit": w, "share": w / total if total else 0.0})
    return out


_INFO = "raw_data->track_metadata->additional_info"
LISTEN_COLUMNS = (
    "id,listened_at,track_name,artist_name,album_name,artist_mbid,recording_mbid,release_group_mbid,source,duration_ms,"
    f"client:{_INFO}->>submission_client,measured_ts:raw_data->spotify_history->>ts,measured_ms:raw_data->spotify_history->ms,"
    f"sp_names:{_INFO}->artist_names,sp_ids:{_INFO}->spotify_artist_ids,sp_release:{_INFO}->release_artist_names"
)


def load_credits() -> list[dict]:
    """Every credited artist (no contributors) on every play in the archive."""
    return load_archive()[1]


def load_archive() -> tuple[list[dict], list[dict]]:
    """Every listen (skips left out), and every credited artist (no contributors) on it."""
    from lib.config import get, get_int
    from lib.db import fetch_all, get_client
    from lib.listening_time import MIN_LISTEN_KEY, MIN_LISTEN_MS, estimate_ms

    db = get_client()
    listens = fetch_all(lambda: db.table("listens").select(LISTEN_COLUMNS).order("listened_at").order("id"))
    recordings = fetch_all(lambda: db.table("artist_credits")
        .select("entity_mbid,artist_mbid,credited_name,join_phrase,position")
        .eq("entity_type", "recording").order("entity_mbid").order("position").order("id"))
    # Spotify history rows have no track-level credits to learn from (as in attribution-data.ts).
    catalogue = Catalogue([l for l in listens if l["source"] != "spotify_history"], recordings)
    tracks = fetch_all(lambda: db.table("tracks").select("recording_mbid,duration_ms").order("recording_mbid"))
    ms = estimate_ms(listens, {t["recording_mbid"]: t["duration_ms"] for t in tracks})
    minimum = get_int(MIN_LISTEN_KEY, MIN_LISTEN_MS)
    listens = [{**l, "ms": ms[l["id"]]} for l in listens if ms[l["id"]] >= minimum]
    rows = attribute_listens(listens, catalogue, parse_config(get(CONFIG_KEY)))
    return listens, [r for r in rows if r["role"] != "contributor"]
