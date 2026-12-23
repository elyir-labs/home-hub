// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
declare module '*.sql?raw' {
  const text: string
  export default text
}

declare namespace Cloudflare {
  interface Env {
    DB: D1Database
    DOORS: DurableObjectNamespace<import('../src/door').Door>
    ZONE: string
    NEARBY_ORIGINS: string
  }
}
