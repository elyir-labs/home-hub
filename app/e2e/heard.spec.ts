// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* What the house heard (design/listening/, Heard-Phone): each sentence said to a screen as the hub heard it,
   with what came of it, and the misheard ones plain to see. */
import { expect, test } from '@playwright/test'

test('the page lists what was said, as heard, with what came of it', async ({ page }) => {
  await page.goto('/?sheet=heard', { waitUntil: 'networkidle' })
  const list = page.locator('.heard-list li')
  await expect(list.first()).toBeVisible()
  const misheard = list.filter({ hasText: 'dim the den land' })
  await expect(misheard.locator('.heard-result')).toContainText("Didn't understand")
  await expect(misheard.locator('.heard-dot')).toHaveClass(/miss/)
  const locked = list.filter({ hasText: 'is the front door locked' })
  await expect(locked.locator('.heard-result')).toContainText('Front door is locked')
  await expect(locked.locator('.heard-result')).toContainText("Alex's phone")
})

test('a sentence said to the bar is on the page afterwards', async ({ page }) => {
  await page.goto('/?face=glass&layout=wall&nav=top&at=19:40&listen=1', { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  await page.evaluate(() => document.querySelector('.say-box')!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  await page.waitForTimeout(400)
  await page.evaluate(() => (window as any).__hear('kitchen lights off'))
  await expect(page.locator('.say-heard')).toBeVisible()
  await page.goto('/?sheet=heard', { waitUntil: 'networkidle' })
  await expect(page.locator('.heard-list li').first().locator('.heard-said')).toHaveText('“kitchen lights off”')
})
