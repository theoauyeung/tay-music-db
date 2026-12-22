/**
 * What each step of the homepage flowchart says. Plain-language summaries of
 * docs/METHODOLOGY.md: when a rule changes there or in the code, change it here.
 */
export type StageId = 'spotify' | 'direct' | 'lastfm' | 'raw' | 'plays' | 'metadata' | 'storage' | 'pages'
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
    name: 'ListenBrainz', note: 'Connected directly', basis: 'observed',
    points: [
      { title: 'The detailed route', text: 'ListenBrainz, an open listening diary, is linked to Spotify. It notes each play with the track’s length and Spotify’s own list of artists.' },
      { title: 'Why it is not enough', text: 'It misses some plays, so a second route runs beside it.' },
    ],
  },
  lastfm: {
    name: 'Last.fm', note: 'Then on to ListenBrainz', basis: 'observed',
    points: [
      { title: 'The safety net', text: 'Spotify also reports to Last.fm, and ListenBrainz copies those plays across, often hours later.' },
      { title: 'Why there are two', text: 'This route carries less detail but catches plays the direct one misses. Each has recorded plays the other did not.' },
    ],
  },
  raw: {
    name: 'Raw reports', note: 'Everything, as it arrived', basis: 'observed',
    points: [
      { title: 'Collected daily', text: 'Once a day the archive gathers what both routes recorded and keeps every report untouched, duplicates included.' },
      { title: 'Late arrivals', text: 'Each run also reads the past week again, so a play that turns up late still lands on the day it was heard.' },
    ],
  },
  plays: {
    name: 'One play, one record', note: 'Duplicates reconciled', basis: 'matched',
    points: [
      { title: 'Same play or a repeat?', text: 'Two reports of the same title ending within two seconds of each other are one play, and the fuller report stands for it. Further apart, they are separate plays.' },
      { title: 'Nothing missing', text: 'A daily check compares the archive with ListenBrainz and fetches any play that was missed.' },
    ],
  },
  metadata: {
    name: 'MusicBrainz and artwork', note: 'Details added', basis: 'matched',
    points: [
      { title: 'Who and what', text: 'Songs, artists and albums are matched to MusicBrainz, an open music encyclopedia, which also supplies credits and missing track lengths. A play is filed under the album it was played from where that can be traced.' },
      { title: 'Pictures', text: 'Covers come from the Cover Art Archive, then iTunes; portraits from Deezer, then Wikimedia Commons.' },
    ],
  },
  storage: {
    name: 'The database', note: 'Stored in Supabase', basis: 'matched',
    points: [
      { title: 'One home', text: 'Plays, the original reports and the details about each song, artist and album are kept together.' },
      { title: 'Gaps are allowed', text: 'A play is never dropped because its details are missing. When a match is found later, the stored play is updated, not added again.' },
    ],
  },
  pages: {
    name: 'The archive', note: 'Statistics and pages', basis: 'estimated',
    points: [
      { title: 'Minutes', text: 'An estimate: the track’s length, cut to the time since the previous play ended. Plays under 30 seconds are treated as skips and left out.' },
      { title: 'Collaborations', text: 'Main artists share most of the credit and guests a smaller part. The exact split is provisional. It shapes artist rankings and shares, never the number of plays.' },
      { title: 'Updates', text: 'Every figure is worked out from the individual plays, which are topped up once a day.' },
    ],
  },
}
