# The Listening Archive — Visual Identity & Design Specification

**Status:** Approved. Do not reinterpret without discussion.
**Phase:** Reference only during backend development. Implement when frontend phase begins.

---

## Design Philosophy

The Listening Archive should feel like an independent music magazine, a curated record collection, and a personal listening journal. It should not resemble a conventional SaaS analytics dashboard.

The design should feel timeless, understated, intentional, and human-designed. Album artwork and artist photography provide most of the application's visual color.

---

## Color Palette

| Name | Hex | Usage |
|---|---|---|
| Ivory | `#F7F5EF` | Primary background |
| Ink | `#292923` | Primary text, strong editorial dividers |
| Stone | `#686860` | Secondary text, metadata, captions |
| Linen | `#D8D5CC` | Subtle section dividers |

Do not introduce a dominant brand accent color. Music artwork provides color.

---

## Typography

- **Editorial serif** (Libre Caslon Display or equivalent): major headings, feature titles, prominent statistics, issue titles
- **Restrained sans-serif** (Inter): navigation, metadata, captions, supporting information, body text
- **Small uppercase with letter-spacing**: edition numbers, dates, category labels, section identifiers (e.g., `MONTHLY EDITION`, `RECORD OF THE MONTH`, `01 — 03`)

Avoid excessively large headings, overly bold typography, and decorative text treatments.

---

## Layout Principles

- Flat editorial layouts, not grids of enclosed dashboard cards
- Thin horizontal rules (`#D8D5CC` subtle, `#292923` strong) separating major sections
- Generous, deliberate whitespace
- Square-edged album artwork
- Portrait-oriented artist photography
- Consistent alignment and baseline spacing
- Strong visual hierarchy without excessive decoration
- Restrained, monochromatic charts (bar charts using `#686860` / `#292923`)
- Responsive layouts that retain editorial character on mobile

---

## Primary Period Views (Yearly / Monthly / Weekly)

All three views share this layout structure:

1. **Publication masthead** — `THE LISTENING ARCHIVE` at top left, period identifier at top right
2. **Minimal period navigation** — previous/next arrows, period label (e.g., `MONTHLY EDITION`)
3. **Editorial heading** — selected year, month, or week as a large serif heading (e.g., `December 2026`)
4. **Overview statistics** — prominent numerical stats in a horizontal row with stone labels below
5. **"The artists."** — portrait photography with artist name, listen count, and rank
6. **"On repeat."** — ranked tracks with small square album art, track name, artist name, play count
7. **"The records."** — album artwork grid with title, artist, listen count
8. **"Listening habits."** — activity by day of week, activity by hour (restrained bar charts), most active day and peak hour
9. Discovery, rediscovery, diversity, and period-comparison features below

The yearly view adds to this structure: see The Annual Edition below.

---

## Signature Feature Layouts

### New in Rotation

Editorial gallery of recently discovered music. Square album artwork, song title, artist name, play count, first recorded listening date. On the weekly and monthly pages (`app/components/Rotation.tsx`), beside Back in Rotation, between the rankings and the Listening Calendar. Six songs before "Show all". Artists follow under a smaller heading as a row of upright portraits, three before "Show all"; without any, the heading is left out.

### Back in Rotation

Vertically arranged editorial list. Album artwork on the left; track information, inactivity duration, and renewed listening activity on the right. Artists follow as in New in Rotation, with the length of the break.

### Musical Eras

Chronological archive with a restrained, segmented timeline using muted earth tones. Each era: representative album artwork, editable era title, date range, dominant artists, listening statistics. Era names and descriptions are user-authored.

### The Monthly Issue

Magazine-cover-inspired composition:
- Publication masthead (`THE LISTENING ARCHIVE`)
- Volume and issue number (`VOL. 01 / NO. 01`)
- Large centered serif title (`The January Issue.`)
- Prominent record-of-the-month album cover (full-width or large centered)
- Listening statistics arranged typographically, not in cards
- Artist and song spotlights with photography
- Discovery and rediscovery summaries
- Optional personal editorial notes

Each issue should feel like a collectible edition of the same publication.

December 2026 is an introductory partial issue, not Issue 01. January 2027 is Vol. 01, Issue 01.

---

### The Homepage

The cover of the project, at `/`. No statistics, rankings or dashboard parts. Code: `app/home/`.

- **Order.** Logo and introduction, the records, The Data Behind the Music, one line of footer. The logo in the masthead of every page leads here.
- **The records.** Albums chosen by hand in `collection.ts`, never taken from the rankings. Each visit shuffles them: every record once before any repeats, and never the same artist twice running. One at a time, about three seconds each: the sleeve arrives, the record slides half out and turns, the title appears, the record goes back in as the next sleeve follows. The order of events is in `playback.ts`; the movement is CSS.
- The label and the page tint are picked from each cover. The tint stays close to the ivory. The soft light on the grooves is the one gradient on the site: it stays still while the record turns.
- Covers load up to three records ahead, straight from the source at 800 pixels, over a blurred 14-pixel copy. It stops off screen, waits for the next cover on a slow connection, and has previous, pause and next, and swiping. With reduced motion nothing moves by itself.
- **The flowchart.** The two routes into the archive differ in tint and line (Last.fm dashed). The notes in `stages.ts` summarise `docs/METHODOLOGY.md` and say what is observed, matched or estimated; change them when the method changes.

---

### The Annual Edition

The yearly page (`/yearly`, `/yearly/2027`) is one publication that fills up over its year. Code: `app/yearly/`, `analytics/site/annual/`.

- **Life.** Each edition opens on 1 February and is complete on 1 January of the next year, by the clock in the archive timezone; no deployment is needed. Until it opens, its page is a teaser; during January `/yearly` shows the previous edition. The first edition is 2027. December 2026 has only its weekly and monthly pages.
- **Opening.** The year in the largest type on the site, "A Year in Progress" (later "A Year in Listening"), and twelve segments for the months. Minutes stay the largest statistic.
- **Artist of the year.** A wide portrait between strong rules, with listening share, days heard, tracks explored and plays or minutes by month. Rankings run to 25, folded to 10 artists, 6 songs and 6 records.
- **Twelve Months in Music.** A grid of covers that fills up. A month to come is an ivory plate with its number, never a zero. A silent month, a partly tracked one and one no sync has reached each say so.
- **The Race to Number One** (from two finished months). Six lines at most: the top artists, with up to three places for past leaders. Colours are the Observatory's four, then ink and stone; more hues could not be told apart where lines cross. Months to come are muted and empty. No projection: that belongs in the Observatory.
- **A Few Memorable Moments.** Four to six, or the section is left out. An artist is "new to the archive", never a discovery.
- A section that is not ready is hidden, without a placeholder.
- **Preview** at `/yearly/preview`, linked from the teaser and the foot of the page: January, February, July and year-end of an invented 2027, computed by the real engine from an in-memory database. As in the Observatory, sample data appears only there, under a banner that stays on screen.

---

### Musical Eras

The history of a taste, at `/eras` and `/eras/2025-q3`. Code: `app/eras/`, `analytics/site/eras/`.

- **Order.** Opening with a montage, An Evolving Musical Identity, Explore the Timeline, then the selected chapter: portrait and title, The Defining Artists, The Soundtrack, The Records, What This Era Sounded Like, A Change in Direction.
- A chapter is a calendar quarter. Choosing one changes the address and the chapter below, without loading a page. Photographs are larger than elsewhere on the site.
- **Genre colours.** One per family, the same everywhere on the page (`app/eras/colors.ts`), in the order they are stacked; neighbours were checked for colour-blind separation. Names always go with them, and a table holds every figure. Unclassified time is stone grey and never hidden.
- **Honest gaps.** A quarter before tracking, one to come, a silent one, a partial one and the current one each say so. The chart breaks at a silent quarter.
- **Titles** come from the figures and say why under the chapter. When nothing stands out, the title is the dates.

---

### Lifetime

A permanent record, at `/lifetime`, right after Yearly. Earlier editions at `/lifetime/2026`. Code: `app/lifetime/`, `analytics/site/lifetime/`, `data/jobs/lifetime.ts`.

- **Order.** Masthead and headline figures, The Defining Artists, The Permanent Rotation, A Musical Fingerprint, The Annual Register. No minutes, calendars, forecasts or live figures.
- **Rankings** show 10, 25, 50 or 100; the search covers the whole archive and keeps each entry's lifetime rank. Artist and genre figures are labelled as attributed plays, songs as plays.
- **The treemap** uses the genre colours of Musical Eras. Unclassified plays stay in it. A tile too small for its name leaves it to the list below.
- **Movement** since the edition before is a small grey arrow, a dash or NEW. The first edition has none.
- **Editions.** One a year. A published final edition is never changed, also not to correct it.
- **Left out by choice.** `analytics/site/lifetime/hidden.ts` names artists who stay off the page while any of them is in the top 100. It acts when the page is read; the stored edition keeps the true ranking. Totals still count them, and the page says that some are left out.

---

### About

An introduction and the definitive hundred, at `/about`, reached by the small button beside the logo and not part of the main navigation. Code: `app/about/`, `data/hundred/`, `app/owner.ts`.

- **Introduction.** A photograph, the name and a short biography, all in `app/about/me.ts`. Without a biography only the name is shown.
- **The collection in numbers.** Six figures, songs by release decade and the artists by number of songs (five, and all on request; of those tied, the one with the higher song first), all worked out from the published list (`data/hundred/numbers.ts`); hidden while it is empty. Every song counts once, for its main artist. Olive `#A3A886`, and `#6E7550` for the leading decade. Ties are named, and songs without a known year are left out of the dates and said to be.
- **Release years** are of the first release, not of a remaster. They come from the stored albums; MusicBrainz is asked about the rest after a publication and by the daily job, and answers are kept in `years.json` in the same bucket. The editor can set a year by hand, which goes first.
- **The definitive hundred.** Songs ranked by hand, unrelated to the listening data: rank, cover, title, artist, album. No figures, charts or larger entries. A search by song or artist and a list of artists narrow it down (`Chart.tsx`, `data/hundred/find.ts`), one at a time; songs keep their rank. An arrow appears only when a song has a note. The date is that of the last publication.
- **The editor** at `/about/edit` works like a playlist. Nothing reaches visitors before Publish, which replaces the whole list at once. Unpublished work is kept in the browser. Everything that can be touched is 44 pixels high.
- **Storage.** Each publication is a new numbered file in the private bucket `hundred`, and none is ever overwritten. The highest number is on the page; the editor can load an earlier one.
- **Access.** One password, `OWNER_PASSWORD`, checked on the server for every editing request. Sessions last two weeks. Five wrong attempts per address in 15 minutes.

---

### The Observatory

A research publication in four studies. Same palette, type and rules as the period pages. Code: `app/observatory/`.

- **Pages.** An overview at `/observatory` and one page per study, in this order: `/observatory/forecast`, `/obsession`, `/universe`, `/states`. A second row of navigation, under the masthead, stays in view on all of them; the open page is underlined. On a phone its names are shortened to fit one line. Older links such as `/observatory#universe` lead to the new page.
- **Overview.** The Forecast comes first and larger: its projected total, its path, and the four favourites with their chance through the year (`forecast/Feature.tsx`). The other three stand side by side below. Each study has its field, one sentence and a small drawing of its published result (`Miniature.tsx`). Without a result the drawing is an empty frame and says so.
- **A study's page** shares only its frame with the others (`StudyPage.tsx`): title and research question, a button to the method, then the results, which are the study's own, in its folder under `(studies)/`.
- **Year-End Forecast** has five pages of its own, with a third row of navigation in the serif: Forecast, The Race, Simulator, Track Record, Methodology. Styles are in `forecast.module.css`. The four with the best chance of first at any time in the year have a colour (`contenders` in `theme.json`: `#8C3A22`, `#31699F`, `#CFA544`, `#738A3A`), the same on every page and all year; everyone else is faint grey. Ochre is light, so a name always stands beside it. A forecast is always called published or reconstructed. A scenario is headed “Hypothetical scenario” under a dashed line, with the official figure beside it. This year has the plain addresses. On 1 January the year before moves to `/observatory/forecast/2026`, with its own Race, Simulator and Track Record; the years stand at the right of the third row. The new year opens on 1 February, like the annual edition, and says so until then (`Waiting.tsx`); afterwards it is updated weekly. A year that is not over is only compared with what was projected for the same date. Late in the year the Simulator opens on the last date when the race was open, and says so.
- **Methodology and validation** has a page of its own per study, `/observatory/<study>/method`, reached only by the button under the title. It is neither in the navigation nor in search engines. No figure there is in standard deviations: what a model measures is shown in units anyone can read.
- **Sessions** are shown with their date and part of day only. Exact times never enter the files the site reads (`dayPart` in `analytics/site/observatory/behaviour.ts`).
- Each study is numbered and opens with a serif title and an italic question. Each has its own layout: large numeral and fan chart, portrait and timeline, network map, fingerprint and session explorer.
- Charts are ink on ivory. Two data colours are allowed: rust (`#99482F`) for a fitted curve over observed bars, and the four community colours of the network (`#99482F`, `#195C8D`, `#B99246`, `#BC79A6`), which were checked for colour-blind separation. Never more than four communities; the rest stay grey. Names always accompany the colours.
- **Listening States** has four colours of its own, for its archetypes, everywhere they appear: Selection `#87969B`, Rotation `#A17B68`, Discovery `#7C886D`, Immersion `#B2A17C` (`archetypes` in `theme.json`). They are muted and close to each other, so they always keep this order, are separated by a gap and stand beside their names; text is never set in them. A session is shown as a composition and never given a label.
- Observed figures are solid; projected ones are dashed or shown as a band, and labelled.
- A study without results shows empty axes, never an invented curve. Sample data appears only on `/observatory/preview`, under a banner that stays on screen.

---

### Methodology

How the figures are made, at `/methodology`. Code: `app/methodology/`, `app/research/`. Reached from the overview and the study pages of the Observatory and from "How it works" in Musical Eras; it is neither in the navigation nor on the homepage.

- Six research notes in one fixed order: question, model type, methodology, formulas, validation, results, limitations. The label over each title says whether the method is in use, in development or proposed.
- Formulas are typeset on the server with KaTeX. On a phone a long one scrolls sideways.
- A note without results says "Results forthcoming.", never an empty chart.
- **Research figures** share one theme, `app/research/theme.json`, on the web and in Python. The rules are in `CLAUDE.md`.

---

## Implementation Rules

- Implement one complete editorial page for approval before extending the design across the application
- Do not reinterpret this visual identity without prior discussion
- Do not use AI-generated illustrations or stock photography
- When no verified image exists, show the editorial fallback (artist initial in the serif, or the record glyph for releases on `#E8E5DF`), never a broken image

---

## Artwork Sources

Artwork is resolved automatically by the enrichment worker and stored centrally (`artists.photo_url`, `albums.artwork_url`, with every candidate in `artwork_sources`). No manual step is needed when new artists or records enter the rankings.

| Image | Provider, in priority order | Notes |
|---|---|---|
| Artist portraits | 1. Deezer (`cdn-images.dzcdn.net`), matched through the MusicBrainz URL relation (`verified`) or by exact name (`name-match`) · 2. Wikimedia Commons via Wikidata | Deezer occasionally supplies a graphic instead of a photograph; replace these in `/admin/artwork` |
| Album covers / track thumbnails | 1. Cover Art Archive (`coverartarchive.org`, redirects to `*.archive.org`) · 2. iTunes Search API (`*.mzstatic.com`) | Tracks use their release group's cover |
| Manual overrides | `/admin/artwork` (`photo_source` / `artwork_source` = `manual`) | Never overwritten by enrichment |

All providers are free and need no paid API keys. Image hosts are listed once in `data/artwork/hosts.ts`, which feeds `next.config.ts`; URLs are stored as `https`. Every image renders through `app/components/Artwork.tsx`: optimized image, then the original source, then the editorial fallback.

---

## Explicitly Avoid

- Purple or blue gradients
- Glassmorphism
- Excessive rounded corners
- Floating dashboard cards
- Unnecessary icons and badges
- Generic AI-generated illustrations
- Excessive animations or transitions
- Artificially conversational headings
- Unnecessary explanatory text
- Corporate dashboard aesthetics
- Any color outside the defined palette as a UI color (artwork color is acceptable)
