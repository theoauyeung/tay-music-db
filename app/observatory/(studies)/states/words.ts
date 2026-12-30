import type { ArchetypesResult, Period } from '@/analytics/site/observatory/schemas'
import { day, pct } from '@/app/observatory/parts'

/** Everything the page says about the results is worked out here from the results, so that no sentence can outlive its number. */

export const points = (v: number) => { const n = Math.round(Math.abs(v) * 100); return `${n} ${n === 1 ? 'point' : 'points'}` }
export const signed = (v: number, digits = 0) => { const t = Math.abs(v).toFixed(digits); return `${Number(t) === 0 ? '' : v < 0 ? '−' : '+'}${t}` }
export const list = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`)
export const monthName = (m: string, month: 'long' | 'short' = 'long') => day(`${m}-01`, month === 'long' ? { month, year: 'numeric' } : { month })
export const nameOf = (p: Period) => (p.id === 'all' ? 'all years' : p.id)
export const span = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`)
export const covers = (p: Period) => `${day(p.start, { day: 'numeric', month: 'long', year: 'numeric' })} to ${day(p.end, { day: 'numeric', month: 'long', year: 'numeric' })}`

/** What a feature measures, for a session. `asks` and `show` put it in the units of `typical`. */
export const FEATURE_TEXT: Record<string, { asks: string; show: (v: number) => string; more: string; less: string }> = {
  'New songs': { asks: 'Songs I had never played before', show: pct, more: 'more songs never played before', less: 'fewer songs never played before' },
  'New artists': { asks: 'Artists I had never played before', show: pct, more: 'more artists never played before', less: 'fewer artists never played before' },
  'Known songs': { asks: 'Times I had played the typical song in the last 3 months', show: count, more: 'songs played more in the last 90 days', less: 'songs played less in the last 90 days' },
  'Known artists': { asks: 'Times I had played the typical artist in the last 3 months', show: count, more: 'artists played more in the last 90 days', less: 'artists played less in the last 90 days' },
  'Heavy rotation': { asks: 'Songs I had already played that week', show: pct, more: 'songs played more in the last 7 days', less: 'songs played less in the last 7 days' },
  'Artist variety': { asks: 'Different artists in any five songs', show: v => v.toFixed(1), more: 'more different artists', less: 'fewer different artists' },
  'Album in order': { asks: 'Songs followed by the next from the same album', show: pct, more: 'more of an album in a row', less: 'less of an album in a row' },
}
function count(v: number) { return `${Math.round(v)}×` }

/** What sets a profile apart from the average session. */
export function standsOut(profile: Array<{ feature: string; z: number }>, least = 1, most = 3): string[] {
  return profile.filter(p => Math.abs(p.z) >= least).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, most)
    .map(p => (p.z > 0 ? FEATURE_TEXT[p.feature]?.more : FEATURE_TEXT[p.feature]?.less) ?? p.feature.toLowerCase())
}

/** A month with fewer sessions says little. */
export const FEW = 15

export function observations(r: ArchetypesResult, p: Period): string[] {
  const label = (j: number) => r.archetypes[j].label, values = p.shares.map(x => x.share)
  const top = values.indexOf(Math.max(...values)), low = values.indexOf(Math.min(...values))
  const out = [`${label(top)} carries the most weight, ${pct(values[top])} of the average session. ${label(low)} carries the least, ${pct(values[low])}.`]
  const change = r.changes.find(c => c.after === p.id)
  if (change) {
    const clear = change.shares.map((x, j) => ({ ...x, j })).filter(x => x.low > 0 || x.high < 0).sort((a, b) => Math.abs(b.share) - Math.abs(a.share)).slice(0, 2)
    out.push(clear.length ? `Compared with ${change.before}, ${list(clear.map(x => `${label(x.j)} is ${x.share > 0 ? 'up' : 'down'} ${points(x.share)}`))}.` : `No weight differs clearly from ${change.before}.`)
  }
  const mine = r.months.filter(m => (p.id === 'all' || m.month.startsWith(p.id)) && m.sessions >= FEW)
  if (mine.length > 2) {
    // The archetype whose monthly weight varies most, relative to its usual size
    const swing = values.map((v, j) => ({ j, best: mine.reduce((a, b) => (b.shares[j] > a.shares[j] ? b : a)), v })).sort((a, b) => b.best.shares[b.j] / b.v - a.best.shares[a.j] / a.v)[0]
    out.push(`${label(swing.j)} varies most from month to month. It peaked in ${monthName(swing.best.month)}, at ${pct(swing.best.shares[swing.j])}.`)
  }
  out.push(`In ${pct(p.mixed)} of sessions no archetype has more than half of the weight.`)
  return out
}

export function driftNote(r: ArchetypesResult): string {
  const d = r.definition, after = r.quarters.filter(q => q.quarter > d.learned_until), alarms = after.filter(q => q.alarm).length
  if (!after.length) return `Every quarter shown helped to fit the reference model, so a calm chart is expected. It is not evidence that the model holds for listening it has not seen. That test begins with ${d.provisional ? 'the first sessions after the model is frozen' : `the first sessions after ${day(d.learned_until, { day: 'numeric', month: 'long', year: 'numeric' })}`}.`
  return `Quarters up to ${day(d.learned_until, { day: 'numeric', month: 'long', year: 'numeric' })} helped to fit the reference model and are expected to be calm. Only the ${after.length === 1 ? 'one' : after.length} after it ${after.length === 1 ? 'tests' : 'test'} it, and ${alarms ? `${alarms} set off the alarm` : 'none set off the alarm'}.`
}
