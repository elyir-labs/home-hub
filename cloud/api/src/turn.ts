// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Logins for Cloudflare's TURN, the video relay that replaces coturn: what a phone and a hub use when they can't reach
   each other directly. Minted per request from the TURN key cloud/terraform/api.tf makes, good for six hours, in the
   {iceServers, until} shape the box answered with, so the hub hands them on as it did. */
export const TURN_FOR = 6 * 3600

export type TurnEnv = { TURN_KEY_ID?: string; TURN_KEY_TOKEN?: string }
export type Ice = { iceServers: unknown[]; until: number }

export async function mint(env: TurnEnv, now: number, f: typeof fetch): Promise<Ice | null> {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return null
  const r = await f(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TURN_FOR }),
  })
  if (!r.ok) return null
  const got = await r.json<{ iceServers?: unknown }>()
  const servers = Array.isArray(got.iceServers) ? got.iceServers : got.iceServers ? [got.iceServers] : []
  return servers.length ? { iceServers: servers, until: now + TURN_FOR } : null
}
