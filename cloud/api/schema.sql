-- SPDX-FileCopyrightText: 2026 Temitope Adeyeri
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- The registration service's tables (relay/service/registry.py), as they were in its SQLite file, so its rows copy
-- across unchanged, and three of the Worker's own: tries, tally and keep.
CREATE TABLE IF NOT EXISTS houses (
  name TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  claimed REAL NOT NULL,
  held_until REAL,
  entitled_until REAL,
  note TEXT NOT NULL DEFAULT '',
  last_ip TEXT,
  seen_at REAL,
  vouched_by TEXT
);
CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY,
  hint TEXT NOT NULL,
  made REAL NOT NULL,
  use_by REAL NOT NULL,
  until REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  used_by TEXT,
  used_at REAL
);
-- what the service counted in memory per process: claims per address, wrong codes and keys per house, pushes per house
CREATE TABLE IF NOT EXISTS tries (kind TEXT NOT NULL, who TEXT NOT NULL, at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS tries_by ON tries (kind, who, at);
CREATE TABLE IF NOT EXISTS tally (name TEXT PRIMARY KEY, n INTEGER NOT NULL);
-- Apple's token for the sender, shared by every copy of the Worker: Apple refuses one made more often than every 20 minutes
CREATE TABLE IF NOT EXISTS keep (name TEXT PRIMARY KEY, value TEXT NOT NULL, at REAL NOT NULL);
