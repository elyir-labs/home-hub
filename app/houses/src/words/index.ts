// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Every word the Elyir Home app puts on screen, by area. The lookup is the panel's; docs/copy.md says how to write them. */
import { makeWords, type KeysOf } from '../../../src/words/make'
import houses from './houses.json'
import notifications from './notifications.json'
import adding from './adding.json'
import account from './account.json'
import setup from './setup.json'

export const AREAS = {
  houses,
  notifications,
  adding,
  account,
  setup,
}

export type WordKey = KeysOf<typeof AREAS>
export const { t, entry } = makeWords(AREAS)
