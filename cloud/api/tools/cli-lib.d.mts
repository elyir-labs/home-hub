// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
export const USAGE: string
export type Io = { all(sql: string, args: unknown[]): Promise<any[]>; run(sql: string, args: unknown[]): Promise<number>; now(): number; out(line: string): void }
export function run(argv: string[], io: Io): Promise<number>
export function inline(sql: string, args?: unknown[]): string
