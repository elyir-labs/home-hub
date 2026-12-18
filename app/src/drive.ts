// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* A hub running from its USB stick, beside a drive with something on it (design/move-to-drive/, A with B's
   sheet, decided 20 October 2026). First run asks once; somebody who kept the drive can change their mind
   from This hub. These are the words and the rules; the screens are Setup.vue's and DriveSheet.vue's. */
import type { Drive, DriveState } from './api'
import { t } from './words'

/* Which screen first run opens on, if this is any of its business. */
export function firstPage(s: DriveState | null): 'drive' | 'moved' | null {
  if (s?.moved) return 'moved'
  if (s?.ask && s.drive) return 'drive'
  return null
}

/* Sizes the way a drive is sold, in thousands, and never twice: a model that already says 500GB keeps its
   name and the size is said once, after it. */
export function size(bytes: number): string {
  if (bytes >= 1e12) return `${(bytes / 1e12).toFixed(1).replace(/\.0$/, '')} TB`
  return `${Math.round(bytes / 1e9)} GB`
}
export function title(d: Drive): string {
  const model = d.model.replace(/\s*\d+(\.\d+)?\s*[GT]B$/i, '').trim() || t('drive.aDrive')
  return `${model} · ${size(d.bytes)}`
}

function ago(at: number, now: number): string {
  const days = Math.floor((now - at) / 86400)
  if (days < 1) return t('drive.usedToday')
  if (days < 2) return t('drive.usedYesterday')
  if (days < 30) return t('drive.usedDaysAgo', { n: days })
  return t('drive.usedIn', { month: new Date(at * 1000).toLocaleString('en-US', { month: 'long', year: new Date(now * 1000).getFullYear() === new Date(at * 1000).getFullYear() ? undefined : 'numeric' }) })
}

/* What is on it, as chips: the system by its own name, how much is stored, when it was last written. */
export function chips(d: Drive, now = Date.now() / 1000): string[] {
  const out = [d.system ?? t('drive.unreadable')]
  if (d.used) out.push(t('drive.files', { size: size(d.used) }))
  if (d.last) out.push(ago(d.last, now))
  return out
}

/* The sentence that names what erasing loses. Never "all data": the thing itself, by name. */
export function lost(d: Drive): string {
  const files = d.used ? t('drive.files', { size: size(d.used) }) : ''
  if (d.system && files) return t('drive.lostBoth', { system: d.system, files })
  return d.system || files || t('drive.lostAll')
}

/* The word that wakes the erase button. Slow on purpose. */
export const confirmed = (typed: string) => typed.trim().toLowerCase() === 'erase'

/* This hub's row, while it runs from the stick. */
export function rowLine(d: Drive): string {
  return t('drive.rowLine', { system: d.system ?? t('drive.something') })
}
