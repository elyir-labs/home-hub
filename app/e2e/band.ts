// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* One reminder, in one place (band.ts, foldBand): a line that is news, or setup on a wall, can be behind the
   band's one chip. A test about that line opens the chip, as a person would, until the line is there --
   the band can fill in after it first draws, and a chip can appear only once the line it folds arrives. */
import { expect, type Page } from '@playwright/test'

export async function openBand(page: Page, line: string | RegExp) {
  const wanted = page.locator('.nudges .nudge', { hasText: line })
  const more = page.locator('.nudges .band-more')
  await expect(async () => {
    if (await more.count()) await more.click()
    await expect(wanted.first()).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 10000 })
}
