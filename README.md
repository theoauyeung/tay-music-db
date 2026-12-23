# The Listening Archive

A personal music analytics system built on ListenBrainz listening history (connected to Spotify). Tracks every play since December 14, 2026, runs ML models to detect listening patterns over time, and surfaces insights through a minimal web dashboard.

## What it does

- **Continuous ingestion** — nightly sync from ListenBrainz API; one-time bulk import of Spotify Extended Streaming History
- **Metadata enrichment** — artist photos (Wikimedia Commons via Wikidata), album artwork (Cover Art Archive), track durations (MusicBrainz) — all async, non-blocking
- **Rotation detection** — classifies tracks/artists/albums as *New in Rotation* (recently discovered) or *Back in Rotation* (returning after a gap)
- **Era detection** — finds the weeks where the mix of artists changed more than chance would explain (computed; no page shows eras yet)
- **Calendar stats** — yearly / monthly / weekly breakdowns with period navigation, timezone-aware boundaries
- **The Observatory** — four statistical studies. Obsessions and the artist networks are built, the year-end forecast is tested but not shown yet, and listening states are still a design. See `docs/observatory-roadmap.md`
- **Monthly Issue** — a versioned snapshot of each month's listening: top artists/tracks/albums, rotation highlights, personal records

## Stack

| Layer | Tech |
|---|---|
| Frontend + API | Next.js 15, TypeScript, Vercel |
| Database | Supabase (PostgreSQL) |
| Data sources | ListenBrainz API, MusicBrainz, Cover Art Archive, Wikimedia Commons |
| Analytics models | Python — numpy, pandas |
| Scheduling | Vercel Cron (nightly ingest) + GitHub Actions (daily rotation, weekly eras) |

---

## Project structure

```
app/                    The UI
  page.tsx, home/       The homepage; choose its records in home/collection.ts
  [period]/page.tsx     Dashboard (monthly/weekly)
  yearly/               The Annual Edition; preview/ shows its design with invented data
  observatory/          The Observatory; preview/ shows its design with invented data
  admin/                Artwork admin page
  components/           Shared page components
  api/                  API routes: stats, rotation, eras, issues, sync, config
  auth.ts               Admin password check for write routes
  tests/

data/                   Collection and storage
  listenbrainz/         API client, ingestion, duplicate handling, bulk export
  spotify/              Extended Streaming History import
  musicbrainz/          Artist, album and guest-artist lookups
  artwork/              Deezer and iTunes images, allowed image hosts
  jobs/                 Daily pipeline (orchestrate.ts); tools/ has one-off scripts
  database/             Supabase connection, settings, types, migrations/
  tests/

analytics/              The numbers
  site/                 TypeScript: stats engine, rankings, calendar, artist credits
  models/               Python: rotation, eras, artist-weight estimator; observatory/ (obsessions, artist networks, forecast); evaluate.py (results on /methodology)
  tests/                Both languages, with shared test cases

docs/                   Methodology, research, design, brand/ (logo drafts)
.github/                Workflows (daily pipeline, analytics, privacy check)
```

---

## Data pipeline

### ListenBrainz sync (automated)

Runs nightly via Vercel Cron at 08:00 UTC. Each run:
1. Reads the last synced timestamp from `sync_log`
2. Paginates `/listens` API for new plays
3. Upserts to `listens` table (dedup by `listenbrainz_id`)
4. Queues MusicBrainz enrichment for any new recording MBIDs

Trigger manually: `POST /api/sync/run`

### Spotify Extended Streaming History import

1. Request your data at Spotify → Account → Privacy → Download your data (check "Extended streaming history") — Spotify emails a link within ~30 days
2. Unzip into `data/my_spotify_data/raw/` (ignored by git; never commit it) and locate files named `Streaming_History_Audio_*.json`
3. Upload via dashboard or API:

```bash
curl -X POST https://<your-domain>/api/sync/spotify-import \
  -F "files=@Streaming_History_Audio_2024.json"
```

Spotify history spanning ≥ 3 months immediately unlocks rotation and era features (bypasses the cold-start waiting period).

---

## Analytics models

### Rotation classification (`analytics/models/rotation.py`)

Runs daily via GitHub Actions. For each entity type (track / artist / album):

- **New in Rotation** — first ever listen within the past 30 days, then ≥ 5 listens (artists: 10) across ≥ 3 distinct days
- **Back in Rotation** — returned within the past 30 days after a break of ≥ 90 days, with ≥ 3 listens across ≥ 2 days since the return

Both read the plays themselves, imported Spotify history included. The features appear after 45 and 60 days of tracking, or at once with 3 months of Spotify history.

Rotation thresholds live in the `analytics_config` table, not hardcoded.

### Era detection (`analytics/models/eras.py`)

Runs weekly via GitHub Actions. Pipeline:

1. Count weighted plays per artist and week
2. Split the weeks where that lowers the Jensen-Shannon divergence within each stretch by more than it does for the same weeks in random order; no era is shorter than 4 weeks
3. Log the run in `era_detection_runs`. Nothing is published until `apply_detection_run(run_id)` is called

`validate_eras.py` checks the detector against pass marks on a Spotify export.

See `docs/musical-eras-explained.md` for a detailed walkthrough of the algorithm.

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/theoauyeung/tay-music-db.git
cd tay-music-db
npm install
```

### 2. Create a Supabase project

Go to [supabase.com](https://supabase.com) → New project. Then run the migrations:

```bash
# Install Supabase CLI, then:
mkdir -p supabase && ln -s ../data/database/migrations supabase/migrations   # the CLI looks here; not committed
supabase link --project-ref <your-project-ref>
supabase db push --remote --yes
```

### 3. Environment variables

Copy `docs/.env.example` to `.env.local` in the project root:

```
LISTENBRAINZ_USERNAME=your_username
LISTENBRAINZ_TOKEN=your_token
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

Your ListenBrainz token is at listenbrainz.org/profile/.

### 4. Python analytics environment

```bash
cd analytics/models
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 5. GitHub Actions secrets

Add these to your repo secrets (Settings → Secrets → Actions):

- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

### 6. Run locally

```bash
npm run dev
```

---

## Running the models

```bash
cd analytics/models && source .venv/bin/activate

# Rotation classification
python rotation.py

# Era detection
python eras.py
```

---

## Tests

```bash
# TypeScript tests
npm run test:run

# Python tests
cd analytics/models && pytest ../tests/ -v
```

---

## Configuration

All analytics thresholds are stored in `analytics_config` and editable at runtime via `PUT /api/config`:

```json
{ "type": "config", "key": "cold_start.new_in_rotation_days", "value": 45 }
```

Key thresholds:

| Key | Default | Meaning |
|---|---|---|
| `cold_start.new_in_rotation_days` | 45 | Days of LB history before New in Rotation unlocks |
| `cold_start.back_in_rotation_days` | 60 | Days before Back in Rotation unlocks |
| `cold_start.musical_eras_days` | 90 | Days before era detection unlocks |
| `cold_start.spotify_history_min_months` | 3 | Spotify history span that bypasses all cold-start thresholds |
| `monthly_issue.top_n` | 10 | Artists/tracks/albums shown in Monthly Issue |
