// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * Example sentences for the command box, from the hub: each one this house runs now, the room on screen first,
 * so an example never names a room or a thing the house does not have.
 */
import { ref, watch, type Ref } from 'vue'
import { examples as fetchExamples } from './api'
import { store } from './store'
import { t } from './words'

const ALWAYS = 'is anything on?'

export function useExamples(room: () => string | null | undefined): Ref<string[]> {
  const out = ref<string[]>([ALWAYS])
  const house = () => store.rooms.map(r => `${r.id}:${r.name}:${r.devices.map(d => d.name).join('|')}`).join('/')
  watch(() => [room(), house()], async () => {
    const s = await fetchExamples(room()).catch(() => [])
    if (s.length) out.value = s
  }, { immediate: true })
  return out
}

export function tryLine(s: string[]): string {
  const [a, b, c] = s
  return c ? t('command.try3', { a, b, c }) : b ? t('command.try2', { a, b }) : t('command.try1', { a: a ?? ALWAYS })
}
