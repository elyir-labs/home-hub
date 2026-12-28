// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * A new thermostat in place of the old one (design/matter-thermostat/, C).
 *
 * The brain decides whether the thermostat just added took over from one that came off the wall
 * (brain/hub/replaced.py). This is what the screen says about it: one sentence on Added., a tick for
 * each thing that moved, a line for a routine step the new one can't do, and the line the room keeps,
 * with Keep both, until nobody is looking.
 */
import { reactive } from 'vue'
import { locale } from './lang'
import { done, keepDone } from './store'
import { t } from './words'

export type TookOver = {
  from: string; name: string; quiet_since: number | null; room: string | null; room_id: string | null
  routines: string[]; follows: string | null; missing: { routine: string; id: string; what: string }[]
}
export type Candidate = { id: string; name: string; room: string | null; answering: boolean; quiet_since: number | null }
export type Tick = { text: string; missing?: boolean }

const clock = (at: number) => new Date(at * 1000).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })

export function tookSentence(k: TookOver): { key: 'adding.tookOverQuiet' | 'adding.tookOver'; time?: string } {
  return k.quiet_since ? { key: 'adding.tookOverQuiet', time: clock(k.quiet_since) } : { key: 'adding.tookOver' }
}

export function routinesLine(names: string[]): string {
  if (names.length === 1) return t('adding.tookRoutine', { routine: names[0] })
  if (names.length === 2) return t('adding.tookTwoRoutines', { a: names[0], b: names[1] })
  return t('adding.tookRoutines', { first: names[0], n: names.length - 1 })
}

/** What moved, in the order the board draws it, then any step the new one can't do. */
export function ticks(k: TookOver): Tick[] {
  const out: Tick[] = [{ text: k.room ? t('adding.tookNameRoom') : t('adding.tookName') }]
  if (k.routines.length) out.push({ text: routinesLine(k.routines) })
  if (k.follows) out.push({ text: t('adding.tookFollows', { room: k.follows }) })
  for (const m of k.missing) out.push({ text: t('adding.tookMissing', { routine: m.routine, what: m.what }), missing: true })
  return out
}

export function candidateSub(c: Candidate): string {
  const where = c.room ?? ''
  const state = c.answering ? t('adding.askAnswering') : c.quiet_since ? t('adding.askQuietSince', { time: clock(c.quiet_since) }) : t('adding.askQuiet')
  return where ? `${where} · ${state}` : state
}

/* The room keeps a line saying its thermostat was replaced, with Keep both, through the same `done` map a
   card somebody just quieted stays in: it goes when the panel looks away (store.ts). */
export const replacedHere = reactive<Record<string, { name: string; room_id: string | null; kept: boolean }>>({})
export function noteReplaced(newId: string, k: TookOver) {
  replacedHere[newId] = { name: k.name, room_id: k.room_id, kept: false }
  keepDone(`replaced:${newId}`, 'replaced')
}
export function noteKept(newId: string) {
  const r = replacedHere[newId]; if (r) r.kept = true
}
export const linesFor = (roomId: string) =>
  Object.entries(replacedHere).filter(([id, r]) => r.room_id === roomId && done[`replaced:${id}`]).map(([id, r]) => ({ id, ...r }))
