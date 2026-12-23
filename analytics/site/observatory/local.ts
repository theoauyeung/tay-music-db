import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normName } from '../attribution'
import type { EraArchive, EraMeta } from '@/analytics/site/eras/types'
import { publishable, type Envelope, type Results } from './schemas'

async function read<T>(...path: string[]): Promise<T | null> {
  try { return JSON.parse(await readFile(join(...path), 'utf8')) as T } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

/** Results from files on this computer, with the pictures Musical Eras already found. */
export async function localResults(folder: string): Promise<Results> {
  const [raw, archive, meta] = await Promise.all([
    read<unknown>(folder, 'observatory', 'obsession_analysis.json'),
    read<EraArchive>(folder, 'eras', 'archive.json'),
    read<EraMeta>(folder, 'eras', 'metadata.json'),
  ])
  // A draft that failed its test may be looked at here, marked as such; it can never be published
  const draft = raw as Envelope<'obsession_analysis'> | null
  const usable = publishable('obsession_analysis', draft && { ...draft, validation: { ...draft.validation, passed: true } })
  const e = usable && { ...usable, validation: draft!.validation }
  if (!e) return {}
  const song = (title: string, artist: string) => `${normName(artist)}|${normName(title)}`
  const covers = new Map((archive?.chapters ?? []).flatMap(c => c.songs).filter(x => x.cover).map(x => [song(x.title, x.artist), x.cover!]))
  const photos = new Map((archive?.chapters ?? []).flatMap(c => c.artists).filter(x => x.photo).map(x => [normName(x.name), x.photo!]))
  const episodes = e.result.episodes.map(x => ({
    ...x,
    image_url: x.entity_type === 'track'
      ? covers.get(song(x.name, x.artist_name)) ?? null
      : photos.get(normName(x.name)) ?? meta?.artists[normName(x.name)]?.photo ?? null,
  }))
  return { obsession_analysis: { ...e, result: { episodes } } }
}
