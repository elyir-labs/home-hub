// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the house heard, laid out the way the page reads it (design/listening/, Heard-Phone): today's
 * sentences, then yesterday's, newest first, each with what came of it and which screen or phone heard it.
 * The brain sends only spoken sentences from those two days; this file only words and groups them.
 */
import type { HeardRow } from './api'
import { t } from './words'

export type HeardLine = { said: string; ok: boolean; result: string; where: string; when: string }
export type HeardDay = { day: 'today' | 'yesterday'; name: string; lines: HeardLine[] }

const clock = (at: number) => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export function heardDays(rows: HeardRow[], now = new Date()): HeardDay[] {
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0)
  const days: HeardDay[] = [
    { day: 'today', name: t('house.heardToday'), lines: [] },
    { day: 'yesterday', name: t('house.heardYesterday'), lines: [] },
  ]
  for (const r of [...rows].sort((a, b) => b.at - a.at)) {
    const line: HeardLine = {
      said: r.said,
      ok: r.understood,
      /* the brain's own words for what happened, without the full stop it ends a sentence with */
      result: r.understood ? (r.text ?? t('house.heardDone')).replace(/\.$/, '') : t('house.heardMissed'),
      where: r.who ?? r.room ?? '',
      when: clock(r.at),
    }
    days[r.at * 1000 >= midnight.getTime() ? 0 : 1].lines.push(line)
  }
  return days.filter(d => d.lines.length)
}
