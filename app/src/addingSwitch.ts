/*
  SPDX-FileCopyrightText: 2026 Temitope Adeyeri
  SPDX-License-Identifier: AGPL-3.0-or-later
*/

import { addingSwitch, type Letting } from './api'
import { SWITCH_AT, SWITCH_STAGES, type Stopped, type Working } from './adding'
import { t } from './words'

/* What the waiting screen is handed while a wall switch is added, and where it stopped when it did
   (design/adding-wait/, B). The hub says which part it is on; a hub too old to say leaves the list
   where it started. */
const watch = async () => { const at = await addingSwitch(); return at ? SWITCH_AT[at] ?? null : null }

export const switchWaiting = (at = 1): Working =>
  ({ text: t('switches.addingIt'), how_long: t('switches.addingHowLong'), stages: SWITCH_STAGES, at, watch })

export const switchStopped = (r: Letting): Stopped =>
  ({ joined: r.switch, stages: SWITCH_STAGES, at: SWITCH_AT[r.stopped ?? ''] ?? (r.switch ? 2 : 1) })
