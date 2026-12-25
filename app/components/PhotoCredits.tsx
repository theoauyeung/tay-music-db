/** Photos kept with the site under a licence that asks for a credit. The others come from the services named in the footer. */
const PHOTOS = [
  {
    artist: 'Cameron Winter', by: 'Lygonstreet', changes: 'cropped',
    source: 'https://commons.wikimedia.org/wiki/File:Cameron_Winter_with_Geese,_Boston_2024_(cropped2).jpg',
    licence: 'CC BY-SA 4.0', terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
]

export function PhotoCredits() {
  return (
    <span>
      Photo credits:{' '}
      {PHOTOS.map((p, i) => (
        <span key={p.artist}>
          {i > 0 && '; '}
          <a href={p.source} style={{ textDecoration: 'underline' }}>{p.artist}</a> by {p.by}, <a href={p.terms} style={{ textDecoration: 'underline' }}>{p.licence}</a>, {p.changes}
        </span>
      ))}
    </span>
  )
}
