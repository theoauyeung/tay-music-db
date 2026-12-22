/**
 * What each step of the homepage flowchart says. Plain-language summaries of
 * docs/METHODOLOGY.md: when a rule changes there or in the code, change it here.
 */
export type StageId = 'spotify' | 'direct' | 'lastfm' | 'listenbrainz' | 'raw' | 'plays' | 'metadata' | 'storage' | 'pages'
export type Basis = 'observed' | 'matched' | 'estimated'

export const BASIS: Record<Basis, { name: string; meaning: string }> = {
  observed: { name: 'Observed', meaning: 'recorded as it happened' },
  matched: { name: 'Matched', meaning: 'found by comparing records' },
  estimated: { name: 'Estimated', meaning: 'worked out from assumptions' },
}

export interface Stage {
  name: string
  note: string
  basis: Basis
  points: { title: string; text: string }[]
}

export const STAGES: Record<StageId, Stage> = {
  spotify: {
    name: 'Spotify', note: 'Listening activity', basis: 'observed',
    points: [
      { title: 'What is known', text: 'Which track played, and when it ended.' },
      { title: 'What is not', text: 'How long it really played for. Nothing reports pauses or an early skip, so listening time has to be estimated later on.' },
    ],
  },
  direct: {
    name: 'Direct link', note: 'The main route', basis: 'observed',
    points: [
      { title: 'The detailed route', text: 'Spotify is linked to ListenBrainz, which notes each play with the track’s length and Spotify’s own list of artists.' },
      { title: 'Why it is not enough', text: 'It misses some plays, so a second route runs beside it.' },
    ],
  },
  lastfm: {
    name: 'Last.fm', note: 'The second route', basis: 'observed',
    points: [
      { title: 'The safety net', text: 'Spotify also reports to Last.fm, and ListenBrainz copies those plays across, often hours later.' },
      { title: 'Why there are two', text: 'This route carries less detail but catches plays the direct one misses. Each has recorded plays the other did not.' },
    ],
  },
  listenbrainz: {
    name: 'ListenBrainz', note: 'Where both routes meet', basis: 'observed',
    points: [
      { title: 'An open listening diary', text: 'Both routes end here, so a song heard once is often written down twice. It is the only place the archive collects plays from.' },
      { title: 'A first match', text: 'ListenBrainz also tries to recognise each song in MusicBrainz, an open music encyclopedia. It manages most of them, not all.' },
    ],
  },
  raw: {
    name: 'Raw reports', note: 'Everything collected', basis: 'observed',
    points: [
      { title: 'Collected daily', text: 'About once a day the archive reads ListenBrainz and keeps every report from both routes, duplicates included.' },
      { title: 'Late arrivals', text: 'Each run also reads the past week again, so a play that turns up late still lands on the day it was heard.' },
    ],
  },
  plays: {
    name: 'One play, one record', note: 'Duplicates reconciled', basis: 'matched',
    points: [
      { title: 'Same play or a repeat?', text: 'Two reports of the same title ending within two seconds of each other are one play, and the more detailed report stands for it. Further apart, they are separate plays.' },
      { title: 'Nothing missing', text: 'A check compares the archive with ListenBrainz, the past week every day and everything on Sundays, and fetches any play that was missed.' },
    ],
  },
  metadata: {
    name: 'MusicBrainz and artwork', note: 'Details added', basis: 'matched',
    points: [
      { title: 'Who and what', text: 'MusicBrainz supplies credits, album details and missing track lengths. Who is credited follows Spotify’s artist list where there is one.' },
      { title: 'Which album', text: 'The one the song was played from, where MusicBrainz knows it; otherwise ListenBrainz’s match. Mistakes can be corrected by hand.' },
      { title: 'Pictures', text: 'Covers come from the Cover Art Archive, then iTunes; portraits from Deezer, then Wikimedia Commons.' },
    ],
  },
  storage: {
    name: 'The database', note: 'Stored in Supabase', basis: 'matched',
    points: [
      { title: 'One home', text: 'The raw reports, the plays and the details about each song, artist and album are kept together.' },
      { title: 'Gaps are allowed', text: 'A play is never dropped because its details are missing. When a match is found later, the stored play is updated, not added again.' },
    ],
  },
  pages: {
    name: 'The archive', note: 'Statistics and pages', basis: 'estimated',
    points: [
      { title: 'Minutes', text: 'An estimate: the track’s length (or an average one, if unknown), cut to the time since the previous play ended. Under 30 seconds is a skip and is left out. The first play after a break cannot be checked, so it counts in full.' },
      { title: 'Collaborations', text: 'Main artists share most of the credit and guests a smaller part. The exact split is provisional. It shapes artist rankings, minutes and shares, never the number of plays.' },
      { title: 'Updates', text: 'Statistics are worked out from the individual plays, so late plays and corrections change past weeks and months too.' },
    ],
  },
}
