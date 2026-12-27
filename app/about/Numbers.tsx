import type { Entry } from '@/data/hundred/collection'
import { numbers } from '@/data/hundred/numbers'
import s from './numbers.module.css'

const plural = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`

/** A short description of the hundred, worked out from the published list alone. */
export function Numbers({ entries, years }: { entries: Entry[]; years: Record<string, number | null> }) {
  if (!entries.length) return null
  const n = numbers(entries, years)
  const most = Math.max(1, ...n.decades.map(d => d.songs))
  const decade = n.topDecades.length === 0 ? ['–', 'not known yet'] : n.topDecades.length === 1 ? [`${n.topDecades[0]}s`, plural(most, 'song', 'songs')]
    : n.topDecades.length === 2 ? [n.topDecades.map(d => `${d}s`).join(', '), `tied at ${plural(most, 'song', 'songs')}`] : ['A tie', `between ${n.topDecades.length} decades`]
  const top = n.leading[0].songs
  const artist = n.topArtists.length === 1 ? [n.topArtists[0], plural(top, 'song', 'songs')]
    : n.topArtists.length === 2 ? [n.topArtists.join(', '), `tied at ${plural(top, 'song', 'songs')}`] : ['A tie', `between ${n.topArtists.length} artists`]
  const years_ = n.span ? n.span.to - n.span.from : 0
  const facts: Array<{ label: string; value: string; more?: string; words?: boolean }> = [
    { label: 'SONGS', value: String(n.songs) },
    { label: 'ARTISTS', value: String(n.artists) },
    { label: 'ALBUMS', value: String(n.albums) },
    { label: 'RELEASE SPAN', value: n.span ? plural(years_, 'year', 'years') : '–', more: !n.span ? 'not known yet' : years_ ? `${n.span.from} to ${n.span.to}` : `all from ${n.span.from}` },
    { label: 'TOP DECADE', value: decade[0], more: decade[1], words: n.topDecades.length === 2 },
    { label: 'TOP ARTIST', value: artist[0], more: artist[1], words: true },
  ]
  return (
    <section className={s.numbers} aria-labelledby="numbers">
      <h2 id="numbers">The collection in numbers.</h2>
      <dl className={s.facts}>
        {facts.map(f => <div key={f.label}><dt>{f.label}</dt><dd className={f.words ? s.words : undefined}>{f.value}</dd>{f.more && <dd className={s.more}>{f.more}</dd>}</div>)}
      </dl>
      <div className={s.charts}>
        <div>
          <h3>Songs by release decade</h3>
          {n.decades.length > 0 && (
            <ul className={s.bars}>
              {n.decades.map(d => (
                <li key={d.decade} data-most={n.topDecades.includes(d.decade)}>
                  <span>{d.decade}s</span>
                  <span className={s.track} aria-hidden><i style={{ width: `${(d.songs / most) * 100}%` }} /></span>
                  <b>{d.songs}<span className={s.hidden}> {d.songs === 1 ? 'song' : 'songs'}</span></b>
                </li>
              ))}
            </ul>
          )}
          {n.undated > 0 && <p>{n.decades.length ? `${plural(n.undated, 'song', 'songs')} without a known release date ${n.undated === 1 ? 'is' : 'are'} left out.` : 'The release dates are still being looked up.'}</p>}
        </div>
        <div>
          <h3>Most represented artists</h3>
          {top > 1 ? <>
            <ol className={s.artists}>{n.leading.map(a => <li key={a.name}><i>{a.rank}</i><span>{a.name}</span><b>{a.songs}<span className={s.hidden}> {a.songs === 1 ? 'song' : 'songs'}</span></b></li>)}</ol>
            {n.tiedBelow > 0 && <p>{plural(n.tiedBelow, 'more artist has', 'more artists have')} {plural(n.leading[n.leading.length - 1].songs, 'song', 'songs')} as well.</p>}
          </> : <p>{n.artists === 1 ? `Only ${n.topArtists[0]} so far.` : 'No artist appears more than once so far.'}</p>}
        </div>
      </div>
    </section>
  )
}
