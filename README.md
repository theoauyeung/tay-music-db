<a href="https://tay-music-db.vercel.app"><img src="docs/readme/banner.png" alt="Tay Music DB. A personal archive of a life in music." width="100%"></a>

Every song I play, collected daily from Spotify through ListenBrainz and Last.fm, cleaned of duplicates, and published as a small music magazine: weekly and monthly editions, a yearly one, chapters of a changing taste, and four statistical studies.

**[Read the archive](https://tay-music-db.vercel.app)** &nbsp;/&nbsp; [This month](https://tay-music-db.vercel.app/monthly) &nbsp;/&nbsp; [Musical Eras](https://tay-music-db.vercel.app/eras) &nbsp;/&nbsp; [The Observatory](https://tay-music-db.vercel.app/observatory) &nbsp;/&nbsp; [Methodology](https://tay-music-db.vercel.app/methodology)

## In this issue

| | | |
|---:|:---|:---|
| **01** | [The Editions](#01--the-editions) | A week, a month, a year |
| **02** | [Musical Eras](#02--musical-eras) | How a taste changes, quarter by quarter |
| **03** | [The Observatory](#03--the-observatory) | Four studies of one listener |
| **04** | [From song to page](#04--from-song-to-page) | Where the numbers come from |
| **05** | [Run your own](#05--run-your-own) | Setup, models and settings |

> [!NOTE]
> The pictures below come from the site's design previews. **Every artist, song and number in them is invented.** You can open the same previews yourself: [the Annual Edition](https://tay-music-db.vercel.app/yearly/preview) and [the Observatory](https://tay-music-db.vercel.app/observatory/preview).

---

## 01 / The Editions

The [weekly](https://tay-music-db.vercel.app/weekly) and [monthly](https://tay-music-db.vercel.app/monthly) pages rank artists, songs and records, show what is new or back in rotation, and lay the days out in a listening calendar. The Annual Edition fills up as its year goes by. The first one, 2027, opens on 1 February 2027.

[Lifetime](https://tay-music-db.vercel.app/lifetime) ranks every artist, song and genre since the archive began. It changes once a year, on 1 January, and earlier editions stay as they were published.

<img src="docs/readme/annual-artists.png" alt="The artist of the year: a large portrait beside plays, minutes, days heard and plays by month." width="100%">

<table>
<tr>
<td width="50%" valign="top"><img src="docs/readme/annual-months.png" alt="Twelve Months in Music: a cover for each finished month and an empty numbered plate for each month to come."></td>
<td width="50%" valign="top"><img src="docs/readme/annual-race.png" alt="The Race to Number One: six lines of plays adding up over the year, with the months to come left empty."></td>
</tr>
<tr>
<td valign="top"><b>Twelve Months in Music.</b> A month to come is an empty plate, never a zero.</td>
<td valign="top"><b>The Race to Number One.</b> Who led, and for how long.</td>
</tr>
</table>

## 02 / Musical Eras

[Musical Eras](https://tay-music-db.vercel.app/eras) treats each quarter as a chapter with its own defining artists, soundtrack, records and mix of genres. A shift score from 0 to 100 says how far each one moved from the chapter before.

## 03 / The Observatory

Four studies, fitted again every week. A result is published only after its model passes its own tests; the [methodology page](https://tay-music-db.vercel.app/methodology) explains how each one works and where it falls short.

<img src="docs/readme/obsession.png" alt="Anatomy of an Obsession: weekly plays of one song rising to a peak, with a fitted curve through the decline and a later return." width="100%">

<sub>STUDY 1, ANATOMY OF AN OBSESSION. How fast a favourite fades, and whether it comes back.</sub>

<br>

<img src="docs/readme/universe.gif" alt="Recording of the Musical Universe: pointing at artists in a network map, then switching between artists played together, recorded together and alike in sound." width="100%">

<sub>STUDY 2, MUSICAL UNIVERSE. Which artists belong together, by how they are actually heard.</sub>

<br>

<table>
<tr>
<td width="50%" valign="top"><img src="docs/readme/forecast.png" alt="Year-End Forecast: a projected total for the year, and a line of minutes that continues as a dashed forecast with a widening range."></td>
<td width="50%" valign="top"><img src="docs/readme/states.png" alt="Listening States: a timeline showing which of four kinds of listening each week belonged to."></td>
</tr>
<tr>
<td valign="top"><b>Study 3, Year-End Forecast.</b> The year's total and rankings before the year is over, always with a range.</td>
<td valign="top"><b>Study 4, Listening States.</b> The few modes that listening keeps returning to, and what tends to follow.</td>
</tr>
</table>

---

## 04 / From song to page

<img src="docs/readme/pipeline.png" alt="Flowchart: Spotify reports plays by a direct link and through Last.fm to ListenBrainz; raw reports become one record per play, are stored in Supabase with details from MusicBrainz, and end up on the site." width="100%">

- **Two routes, one play.** The direct link and Last.fm each miss some plays, so both run. Reports of the same playback are joined into one.
- **Minutes are estimates.** The live routes do not say how long a song ran, so its length is cut short by the plays around it. Under 30 seconds is a skip.
- **Credit is shared.** Main artists split most of a play and guests a smaller part.
- **Private by design.** The listening history itself is never kept in this repository, and [a check](.github/privacy-check.sh) runs on every push.

**Further reading:** [How minutes are estimated](docs/METHODOLOGY.md) · [The era detector explained](docs/musical-eras-explained.md) · [Dividing credit between artists](docs/attribution-weights-research.md) · [The Observatory's roadmap](docs/observatory-roadmap.md) · [The design](docs/DESIGN.md)

| Built with | |
|:---|:---|
| Site | Next.js 16, React 19 and TypeScript, on Vercel |
| Database | Supabase (PostgreSQL) |
| Models | Python with NumPy, pandas and igraph |
| Research figures | R notebooks with ggplot2, in [`report/`](report) |
| Listening data | ListenBrainz, Last.fm, Spotify's history export |
| Details and pictures | MusicBrainz, Cover Art Archive, iTunes, Deezer, Wikimedia Commons |
| Schedule | GitHub Actions: data and rotation daily, eras and studies weekly |

---

## 05 / Run your own

You need Node.js, Python, a [Supabase](https://supabase.com) project and a [ListenBrainz](https://listenbrainz.org) account connected to Spotify.

<details>
<summary><b>Set up the site</b></summary>

**1. Clone and install**

```bash
git clone https://github.com/theoauyeung/tay-music-db.git
cd tay-music-db
npm install
```

**2. Create the database**

Go to [supabase.com](https://supabase.com) → New project. Then run the migrations:

```bash
# Install Supabase CLI, then:
mkdir -p supabase && ln -s ../data/database/migrations supabase/migrations   # the CLI looks here; not committed
supabase link --project-ref <your-project-ref>
supabase db push --remote --yes
```

**3. Fill in the environment**

Copy `docs/.env.example` to `.env.local` in the project root:

```
LISTENBRAINZ_USERNAME=your_username
LISTENBRAINZ_TOKEN=your_token
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
ADMIN_SECRET=a_long_password_of_your_own
OWNER_PASSWORD=another_password_of_at_least_12_characters
```

Your ListenBrainz token is at [listenbrainz.org/profile](https://listenbrainz.org/profile/). Routes that change data ask for `ADMIN_SECRET` in an `x-admin-secret` header. `OWNER_PASSWORD` opens the editor of the hundred favourite songs at `/about/edit`.

**4. Start it**

```bash
npm run dev
```

</details>

<details>
<summary><b>Collect your listening</b></summary>

**Every day.** The [Daily Data Pipeline](.github/workflows) reads new plays from ListenBrainz, reads the past week again for late arrivals, and looks up missing details. Add `LISTENBRAINZ_USERNAME`, `LISTENBRAINZ_TOKEN`, `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the repository's Actions secrets. To sync by hand:

```bash
curl -X POST https://<your-domain>/api/sync/run -H "x-admin-secret: $ADMIN_SECRET"
```

**Your past.** In Spotify, go to Account → Privacy → Download your data and tick "Extended streaming history". The files arrive by email within about 30 days. Unzip them into `data/my_spotify_data/raw/`, which git ignores, and upload the ones named `Streaming_History_Audio_*.json`:

```bash
curl -X POST https://<your-domain>/api/sync/spotify-import \
  -H "x-admin-secret: $ADMIN_SECRET" \
  -F "files=@Streaming_History_Audio_2024.json"
```

With at least 3 months of history, rotation and eras work at once instead of after a waiting period.

Spotify's files name only the main artist. The [History Lookup](.github/workflows/history.yml) finds the guests in MusicBrainz, a song at a time: daily until nothing is left, or at once when started by hand under Actions.

</details>

<details>
<summary><b>Run the models</b></summary>

```bash
cd analytics/models
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

python rotation.py   # new and back in rotation
python eras.py       # change points in the weekly mix
```

**Rotation** (`analytics/models/rotation.py`)

Runs daily via GitHub Actions. For each entity type (track / artist / album):

- **New in Rotation** — first ever listen within the past 30 days, then ≥ 5 listens (artists: 10) across ≥ 3 distinct days
- **Back in Rotation** — returned within the past 30 days after a break of ≥ 90 days, with ≥ 3 listens across ≥ 2 days since the return

Both read the plays themselves, imported Spotify history included. The features appear after 45 and 60 days of tracking, or at once with 3 months of Spotify history.

Rotation thresholds live in the `analytics_config` table, not hardcoded.

**Era detection** (`analytics/models/eras.py`). This looks for change points and is separate from the Musical Eras page, which uses calendar quarters.

Runs weekly via GitHub Actions. Pipeline:

1. Count weighted plays per artist and week
2. Split the weeks where that lowers the Jensen-Shannon divergence within each stretch by more than it does for the same weeks in random order; no era is shorter than 4 weeks
3. Log the run in `era_detection_runs`. Nothing is published until `apply_detection_run(run_id)` is called

`validate_eras.py` checks the detector against pass marks on a Spotify export.

**The Observatory** (`analytics/models/observatory/`) has one folder per study, with its scripts and notebooks; `contracts.py` and `readiness.json` are shared. `evaluate.py` measures the results shown on the methodology page.

</details>

<details>
<summary><b>Run the tests</b></summary>

```bash
# TypeScript tests
npm run test:run

# Python tests
cd analytics/models && pytest ../tests/ -v
```

</details>

<details>
<summary><b>Change the settings</b></summary>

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

</details>

<details>
<summary><b>Find your way around the code</b></summary>

```
app/                    The UI
  page.tsx, home/       The homepage; choose its records in home/collection.ts
  [period]/page.tsx     Dashboard (monthly/weekly)
  yearly/               The Annual Edition; preview/ shows its design with invented data
  lifetime/             All-time rankings, one fixed edition a year
  observatory/          The Observatory: (studies)/ has the overview and one page per study; preview/ shows the design with invented data
  admin/                Artwork admin page
  components/           Shared page components
  api/                  API routes: stats, rotation, eras, issues, sync, config
  about/                Introduction and the hundred favourite songs; edit/ is the private editor
  auth.ts               Admin password check for write routes
  owner.ts              Login and session for the editor
  tests/

data/                   Collection and storage
  listenbrainz/         API client, ingestion, duplicate handling, bulk export
  spotify/              Extended Streaming History import
  musicbrainz/          Artist, album and guest-artist lookups
  artwork/              Deezer and iTunes images, allowed image hosts
  hundred/              The favourite songs: rules, search, import, published versions
  jobs/                 Daily pipeline (orchestrate.ts); tools/ has one-off scripts
  database/             Supabase connection, settings, types, migrations/
  tests/

analytics/              The numbers
  site/                 TypeScript: stats engine, rankings, calendar, artist credits
  models/               Python: rotation, eras, artist-weight estimator; observatory/ (the four studies); evaluate.py (results on /methodology)
  tests/                Both languages, with shared test cases

report/                 R notebooks with the research figures, for a paper

docs/                   Methodology, research, design, brand/ (logo drafts), readme/ (pictures on this page)
.github/                Workflows (daily pipeline, analytics, privacy check)
```

</details>

---

<sub>A personal project by Theo Au-Yeung. Est. December 2026. Album covers belong to their owners.</sub>
