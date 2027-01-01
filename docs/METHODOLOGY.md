# How listening minutes are estimated

Tay Music DB reports **estimated listening time**, not measured playback.
Spotify sends each play to ListenBrainz with the moment it was logged, but not
how long the track actually ran. Every minute figure on the dashboard (the
headline, the rankings, the Listening Calendar) comes from the same per-play
estimate in `analytics/site/listening-time.ts`.

## The per-play estimate

1. **Track length.** Each play starts from its track length, taken in this order:
   the length ListenBrainz sent with the play; the length of the recording in our
   catalogue (`tracks.duration_ms`, from MusicBrainz); the average known length of
   the archive's other plays (marked *imputed*); 3½ minutes if nothing is known.
2. **Cut short by the plays around it.** What a play's time means depends on what
   reported it. Spotify's own connection logs a play when it *ends*, so it cannot
   have run longer than the time since the previous play ended. Last.fm logs it
   when it *starts*, so it ran at most until the next play began. A track skipped
   after 20 seconds counts 20 seconds, not its full length.
3. **Measured where Spotify says so.** Spotify's own history export records when
   each play ended and how long it really ran. Once imported, that time is used as
   it is, also for plays ListenBrainz had already logged.
4. **Doubles count once.** Many plays arrive through both connections. A Last.fm
   start and a Spotify end of the same song that fit one playback are paired one to
   one, so a replay stays a play of its own. A song paused halfway and finished
   later is one play too: a start and a later end of the same song, each without a
   partner, are paired up to 3 hours apart, also with other songs in between. A real
   second play would have left a start and an end of its own. A song logged as started
   again before it could have finished belongs to the same play. Spotify's end usually arrives 8 to 10 seconds
   after the next song has started, so an end up to 15 seconds after a start
   belongs to the song before it. If Spotify reports two ends after one start, too
   close together for two full plays, only the last one counts. The second copy is
   left out of every figure; nothing is deleted.
5. **No other adjustment.** Nothing reports a pause itself (a paused-then-finished
   play counts at most its track length). The first play after a break is never cut,
   because there is no recent play to measure it against: a track skipped as the
   first of a session counts in full. Idle time between plays is never counted.
6. **The uncertain amount.** A play that started more than an hour after the
   previous one ended (the first after a break, or the first of all) is
   *unmeasured*: nothing shows whether it played through. Its minutes are shown
   as "up to N min after breaks may not have played", the most the estimate
   could be too high if every such play had been skipped at once; most first
   plays of a session are played through. Shorter pauses are not in the figure
   and are not detected. (21 Dec: 16 plays, 78 of 723 minutes; counting every
   pause over 2 minutes it would be 50 plays, 212 minutes.)

The methodology panel on the dashboard shows, for the period: the share of plays
with a known track length, the share of minutes that came from imputed lengths,
how many plays were cut short, how many skips were left out, and the uncertain
minutes.

### Checked against Spotify

On 22 December 2026 the estimate was compared with Spotify's export. Over
three years of plays, the end-of-play rule comes out 4 to 7% above the time Spotify
measured. Reading a Last.fm start as an end was the larger error: it cut
real plays short or dropped them as skips. A few plays reported by Last.fm or
ListenBrainz are missing from the export; they are kept, as they fall where Spotify
shows nothing else playing.

On 23 December 2026 three years of history were replayed as the two connections
would have reported them. Spotify's connection sends the songs that finished and
hardly any that were skipped partway; Last.fm sends most songs heard for half their
length or 4 minutes. Songs paused and finished later counted twice, which put the
total 4.6% too high. With starts and ends paired across a pause it is under 1%, and
a single month is off by about 1.5% on average. A play stopped between 30 seconds and
half its length reaches us through neither connection; an export adds it later.

On 1 January 2027 the late ends were found to hide most pauses: the end of the song
before looked like another play in between, so a paused song counted twice. Allowing
for them removed 18 double plays since 14 December and restored one that had been
dropped. Spotify's export covers four of the 18 and shows a single full play each time.
Pairing late ends with other songs in between removed 13 more. Spotify's export cannot
settle all of these; the listener confirmed five of the songs as one play each.

Wrapped's own total was compared too. Plays of 30 seconds or more, private sessions
included, come within 10 minutes of the 2026 figure if counting stopped on 15
November, and reach the 2025 figure on 10 November. Spotify does not publish the date.

## What counts as a play

A play counts only if it ran **at least 30 seconds** by the estimate above, the
rule Spotify Wrapped uses. Shorter plays are skips: they are left out of play
counts, minutes, rankings, the Listening Calendar, New and Back in Rotation and
era detection. They stay in the database, and each still marks when the next
play began, so the play after a skip is measured correctly. The minimum is the
`listens.min_ms_played` key in `analytics_config` (30,000 when the row is absent).

Most skips come from the direct Spotify connector, which reports a play even
after a few seconds (often in runs 8 seconds apart, skipping through a
playlist); the Last.fm route rarely does. The first play after a break cannot be
measured, so a skip there still counts. Skips are decided over the whole archive
(`estimateListenDurations` in `analytics/site/listening-time.ts`, mirrored in
`analytics/models/lib/listening_time.py`), so a play is a skip on every page or
on none.

## Which album a play belongs to

ListenBrainz maps a play to *a* release of its recording, which is often a
compilation or another edition. When the play came from Spotify we know the
album it was played from, and MusicBrainz usually links that Spotify album to
its release. A play is filed under, in order:

1. an album set by hand on `/admin/artwork` ("Albums to check"), by Spotify
   album or, for plays without one, by artist and album name;
2. the release group MusicBrainz links the Spotify album to (looked up once per
   album and kept in `spotify_album_links`; an album with no link is asked
   again after 30 days);
3. ListenBrainz's own mapping.

The same rule runs at ingest and in the daily album pass of the enrich job, so
a re-fetched play keeps its album and a hand-set album reaches plays already
stored. An album's name is the spelling most of its Spotify plays carry.
Plays that arrived only through Last.fm have no Spotify album; when one looks
misfiled (for example a live recording mapped to the studio album) it is listed
on the admin page to set by hand.

## Attribution

- **Songs always rank by plays**, on every page and in the forecast; minutes break ties
  and are shown beside them. Artists and albums can be ranked by either.
- **Artists rank by weighted credit.** A solo track counts in full. Main artists on
  a joint track split it equally. With featured guests, the main artists share 90%
  and the guests share 10%. Minutes are divided the same way. Spotify ranks Wrapped
  artists on the same principle but does not publish its weights, so 90/10 is
  provisional. It was chosen to agree with one Wrapped top five: see [the research design](attribution-weights-research.md).
- **Play counts are actual plays.** The weighted score only decides the order and is
  never shown as a play count. A frequent guest can therefore rank below an artist
  with fewer plays.
- **Who counts as what.** Spotify's artist list for the track decides who is credited;
  MusicBrainz's join phrases ("feat.", "&"), the title and the release artists
  decide the role. People MusicBrainz names but Spotify does not (backing vocals,
  session players) get no listening credit, and neither do soundtrack titles that
  Spotify lists as artists. Album-level credits never add an artist.
- **One song, one entry.** Plays are grouped by lead artist and title, because
  ListenBrainz matches only some plays of a song to a recording and sources spell
  the artists differently. Live versions and remasters stay separate.
- **Imported Spotify history** adds only plays that are not already here: a play
  matches when the track is the same and it was logged within 10 seconds of the
  stream's end or start, or up to 2 minutes before the start. Streams under 30 seconds, podcasts and private sessions are
  left out. If most known plays are missing from the file for the same dates, the
  import stops. Guests are looked up in MusicBrainz afterwards, over several days.
- **Imported history is background.** Plays from before 14 December 2026 are never
  counted in a week, month or year. They tell New in Rotation, Back in Rotation,
  first listens and the Observatory what was heard before.
- **Back in Rotation** measures the break between two plays: the last one before the
  return and the return itself. Only plays since the return count. The break must be
  at least 90 days (30 until 22 December 2026: replayed over three years, that
  listed 26 songs on a typical day). `analytics/models/validate_rotation.py` holds the
  checks and their pass marks. A return needs 4 plays on 2 days (3 until 22 December 2026).
- **Rotation lists.** The weekly and monthly pages list a song only if all of it happened
  in that week or month: its first play, or its return, and enough plays to meet the rule.
  The monthly page asks for 5 plays on 3 days (4 on 2 for a return); a week is too short for
  that, so the weekly page asks for 3 plays on 2 days.
  A song found on Saturday and played on into the next week is on the month's list, not on
  either week's. A finished week keeps its list.
- **Musical Eras** (`analytics/site/eras/build.ts`) never names the artists in `HIDE`, nor
  their songs and records; the next in line takes the place. Totals, genres and shift
  scores still count them.
- **Obsessions** (`analytics/models/observatory/obsession/obsession_analysis.py`) are weeks in
  which a song reached at least 8 plays, or an artist 25, and four times its own
  weekly average; one ends after four weeks under 15% of its peak. At most five plays
  of a song count per day, so a song left on repeat overnight is not one. The half-life
  comes from a power-law fade fitted to the 12 weeks from the peak. Shown three weeks,
  it must predict the next four with at least 10% less error than their average and
  than the last week repeated, and with less error than half of the last week. That
  last mark was also 10% until 22 December 2026, when the daily limit brought the lead
  down to 8.6%; the page says the lead is small. Artists in `HIDE` are tested on but
  never shown.
- **Musical Universe** (`analytics/models/observatory/musical_universe/musical_universe.py`) links artists
  heard in the same stretch of 20 plays more often than a bipartite configuration model
  expects. The cut-off keeps links made by chance under 15%. Groups come from the Leiden
  algorithm. It is published only when all five of its checks pass.
- **Listening States** (`analytics/models/observatory/listening_states/listening_states.py`) describes every
  session of five plays or more by seven measurements that Spotify's export and
  ListenBrainz share, and as a mixture of four archetypes. It replaced a hidden Markov
  model of weeks on 29 December 2026. The archetypes are provisional until
  `LEARN_UNTIL` has passed and frozen afterwards; to make new ones, raise `VERSION` and
  `LEARN_UNTIL`. They are kept with the result in `listening_sessions.json`. Published only
  when all five checks pass. `data/jobs/observatory.ts` then adds genres and one file of sessions per year and month for the explorer.
- **Year-End Forecast** (`analytics/models/observatory/forecast/wrapped_forecast.py`) is remade every
  week. Every forecast is kept as first stored, in `forecast/<year>.json`: see
  `forecast_archive.py`. Those before 28 December 2026 are reconstructions: made later, from
  plays up to their date only, with today's recipe and an archive completed by Spotify's
  export. The site says which is which. The simulated years are kept for month ends and for
  the newest forecast. The Scenario Room changes them in the browser and ranks them again;
  nothing it does is stored. A new year opens on 1 February. In January the job only stores
  how the year before ended; February's first run then reconstructs January, week by week. To rebuild the past once: `--replay-from=2025`.
- **Days and weeks** are counted in the archive timezone (America/Los_Angeles by
  default) everywhere: on the site, in New and Back in Rotation, and in era
  detection. A play belongs to the day it ended on. Tracking began at midnight
  on Monday 14 December 2026 in that timezone.
- **The artist count** is artists heard as a main artist. Those met only as guests are
  counted separately.
- **Stored data is untouched.** Roles and weights are worked out when statistics are
  computed (`analytics/site/attribution.ts`, mirrored for rotation and eras in
  `analytics/models/lib/attribution.py`).
- **The Listening Calendar** assigns each play to the local calendar day it was
  logged on (in the archive timezone, America/Los_Angeles by default), and rounds
  each week's or day's minutes so the buckets add up exactly to the headline.

A shorter account for visitors, with formulas, is on `/methodology` (`app/methodology/notes.ts`).
Keep the two in agreement.

## The annual edition

The yearly page uses the same estimate, skips, attribution and rankings as the
other pages, computed from one load of the year's plays. While the year is going,
it ends with the last finished month: a month joins the edition on the 1st, and
the days in between change nothing. Nothing is stored, so late plays and corrected
albums still change the months it covers (within an hour, the time a page is cached).

- **Artists, tracks and albums** are counted once over the year. They are not the
  sum of the monthly counts.
- **Months add up** exactly to the year's plays and minutes. Each play is
  measured once, over the whole archive, so a month agrees with its own page.
- **Averages** use the days of the finished months, not 365. Months are compared by the day.
- **The race** plots actual plays, or weighted minutes, at the end of each day. The
  rank beside them uses weighted credit, as in the rankings. An artist who led for
  at least three days can keep a line after dropping out of the top.
- **Tracking.** A month counts as silent only if a sync has covered it. Before that
  it has no data; if tracking or the last sync covers part of it, it is partial.
- **Moments.** A comeback needs a break of 30 days or more between two plays of the
  same year, then 5 plays within 30 days. An artist is new to the archive if no
  earlier play is stored, they have 5 plays, and they first appeared at least 45
  days after tracking began; it does not mean they had never been heard before.

## Musical Eras

`/eras` covers the whole archive, imported Spotify history included, in calendar
quarters (Pacific time). The other pages still start on 14 December 2026.
`data/jobs/eras.ts` works everything out once a day and saves one file in a
private storage bucket; it reads the listening tables and never changes them.
The history lookups (genres, portraits, covers) are kept in a second file there.

- **Start.** The first day of regular listening: plays in three of the next four
  weeks. A stray play years earlier does not open the archive.
- **Plays and time.** A play counts from 30 seconds. Imported plays use the time
  Spotify measured, later ones the estimate above. Plays that were both imported
  and tracked are stored once. A play's time is divided among its artists by the
  attribution shares, so artists add up to the total.
- **Records and songs.** Remasters and guest notes are the same song; deluxe and
  remastered editions are the same record. The defining record needs four songs.
- **Genres** belong to artists, not to recordings: a jazz song by a rapper counts as
  the rapper's genres. Tags come from MusicBrainz, matched by exact name, then by
  alias; without usable tags, the genre of the artist's most played album on
  Deezer. Of several artists with one name the most tagged is taken. Up to
  eight tags are weighted by their votes to add up to one; a broad tag ("rock")
  beside a narrower one ("britpop") counts half. Each tag has one family, by the
  rules in `taxonomy.ts` ("alternative rock" is Indie & Alternative). What cannot be
  placed is shown as unclassified, never guessed.
- **Changes in genre** compare shares of classified time, so a gap in the metadata
  does not look like a change of taste.
- **Shift score.** The Jensen-Shannon divergence between two quarters' artist shares,
  times 100. It needs five hours in both quarters; the genre version also needs 60%
  of the time classified in both. A silent quarter is not compared.
- **New** means no earlier play in the archive; **returning** means at least 90 days
  away and three plays since.
- **Titles** need 20 hours and 60% classified. A subgenre, family or artist has to
  stand well above its average across the archive; the clearest cases choose first,
  and a theme names one chapter, plus at most one revival. Next come the two leading
  artists, if they hold 10% of the time together; otherwise the title is the dates.

The quarters are fixed. The change-point detector in `analytics/models/eras.py` is
separate and does not feed this page.

## When a week or month ends

A week ends on Sunday and a month on its last day, at 11:59:59 pm in the archive
timezone (Pacific time). The next one opens at midnight. What counts is when a
play ended, not when it reached the archive: a play from Sunday evening that
arrives with Monday's sync still belongs to the week that has just closed.

One calendar week is cut in two at the new year: 28–31 December 2026 and 1–3 January
2027 are weeks of their own, so 2027 opens on its first day. The date is in
`analytics/week-starts.json`. Eras, Observatory studies and forecasts keep whole
Monday-to-Sunday weeks, because they compare weeks of equal length.

## When figures are worked out again

The current week is worked out from the plays, at most once an hour. The current
month ends with its last finished week: a week joins it on the day after, and a
month is whole from the 1st of the next.
A finished week, month or year is saved and reused until something it is made of
changes: a late or removed play, an album or credit, a track length, a picture, a
setting, or earlier history. It is then worked out again on the next visit, and in
any case after 30 days or when the site is updated (`analytics/site/saved.ts`).

## Why December's estimate changed from 588 to 398 minutes

The earlier figure (≈ 588 minutes, shown as 9.8 estimated hours) added up the
**full length of every play**. Two things changed:

| Step | Plays | Minutes |
| --- | ---: | ---: |
| Earlier estimate: full track length of every stored play, duplicates included | 134 | ≈ 588 |
| Duplicate submissions removed (same playback stored twice) | 128 | 555 |
| Each play capped at the time until the next play (skips) | 128 | 396 |

- **Duplicates (≈ 33 min).** Six playbacks had been stored twice, either
  because a play was re-ingested after its MusicBrainz match arrived, or because
  both Spotify and the Last.fm importer submitted it. Each was merged into one
  listen; the raw ListenBrainz submissions are kept.
- **Skips (159 min).** 78 of December's 128 plays ended sooner than their track
  length: 28 within 40 seconds (clear skips) and 36 at 80% or more of the track
  (near-complete plays), with the rest in between. Counting those at full length
  overstated time by about 40%.

The dashboard showed 398 minutes after the cap but before the last four
duplicate merges. The merged rows had been capped almost to nothing (each ended
in the same second as its twin), so removing them took off only 2 minutes. The
current figure for December is in the dashboard's methodology panel.

## Lifetime editions

`data/jobs/lifetime.ts` works out each edition of `/lifetime` from every stored play up to
midnight at the end of 31 December in the archive timezone. It is not added up from earlier
editions.

- **Songs** rank by plays. Remasters, radio and extended edits, bonus tracks and spellings of one
  recording are joined by lead artist and title (`analytics/site/lifetime/song.ts`). Live
  takes, remixes, demos and re-recordings stay apart. Musical Eras joins some named mixes
  with the original, so a song can have a slightly different count there.
- **Artists** rank by attributed plays, with the same split as everywhere. Plays that name an
  artist without a MusicBrainz ID are joined to the one ID known under that name.
- **Genres** divide an artist's attributed plays by the genre weights of Musical Eras.
- **Percentages** are of all plays. Before publishing, the job checks that songs, artists and
  genres each add up to that total and that every stored row was read.
- **Publishing.** `lifetime.yml` runs on the morning of 1 January and for six days after, in
  case of a failure; the daily pipeline is a second safety net. Nothing is published
  before a sync has finished after 06:00 on 1 January. The first edition, 2026, is preliminary until then.
- **Storage.** The private `lifetime` bucket, two files per edition. A final file is uploaded
  without permission to replace it.
