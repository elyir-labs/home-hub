// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/*
 * What the panel says about a thing of ours that has power, is nearby, and is not in the house yet.
 *
 * Everything we make is let in the same way, by one press on the thing itself, and through the same
 * door on the hub (brain/hub/strip.py). For a long time the only such thing was a light strip, so
 * the words were a strip's wherever they were written. A garage door board knocks at the same door
 * and is nothing like a strip to look at: it is a small box by an opener, and what shows it is new
 * is its own light breathing white (design/garage-board-light/), not two meters of lit strip.
 *
 * A Nest running our own software knocks at the same door over the home network, already on the Wi-Fi, and its
 * press is a Yes on its own screen (design/thermostat-joins/, B).
 *
 * The words for the garage door are design/garage-door-setup/'s. Which door it is for, and seeing
 * the door move, are the door's own setup and are not here yet: until they are, the last screen
 * says where the door has turned up and what to do with it.
 */
import { t } from './words'

export type Knocks = {
  row: string; rowSub: string; bandSub: string
  title: string; lede: string
  press: string
  folded: string
  ready: string | null
}

/** A garage door's beats after the press, in design/garage-door-setup/'s words. */
export const DOOR = {
  title: t('adding.doorTitle'),
  lede: t('adding.doorLede'),
  other: t('adding.doorOther'),
  where: t('adding.doorWhere'),
  seenTitle: t('adding.doorSeenTitle'),
  seenLede: t('adding.doorSeenLede'),
  open: t('adding.doorOpen'), shut: t('adding.doorShut'),
  waitOpen: t('adding.doorWaitOpen'), waitShut: t('adding.doorWaitShut'),
  later: t('adding.doorLater'),
  done: (name: string) => t('adding.doorDone', { name }),
  doneLede: t('adding.doorDoneLede'),
}

/** A box that works two doors (the shop's pair): each door is set up in turn, wired to its own screws. */
export const TWO = {
  firstTitle: t('adding.twoFirstTitle'),
  firstLede: t('adding.twoFirstLede'),
  secondTitle: t('adding.twoSecondTitle'),
  secondLede: t('adding.twoSecondLede'),
}

/** The further beats for a door the house can move (design/garage-door-setup/, B ending on one tap). */
export const MOVES = {
  seenTitle: t('adding.moveSeenTitle'),
  seenLede: t('adding.moveSeenLede'),
  shut: t('adding.moveShut'), waitShut: t('adding.moveWaitShut'),
  open: t('adding.moveOpen'), waitOpen: t('adding.moveWaitOpen'),
  again: t('adding.moveAgain'), waitAgain: t('adding.moveWaitAgain'),
  stopTitle: t('adding.moveStopTitle'),
  stopLede: t('adding.moveStopLede'),
  stopNote: t('adding.moveStopNote'),
  stopped: t('adding.moveStopped'), waitStopped: t('adding.moveWaitStopped'),
  noBeam: t('adding.moveNoBeam'),
  tryTitle: t('adding.moveTryTitle'),
  tryLede: t('adding.moveTryLede'),
  tryNote: t('adding.moveTryNote'),
  tryButton: t('adding.moveTryButton'), trying: t('adding.moveTrying'),
  done: (name: string) => t('adding.moveDone', { name }),
  bothDone: (names: string[]) => t('adding.moveBothDone', { names: names.join(t('adding.andJoin')) }),
  bothLede: t('adding.moveBothLede'),
  doneLede: t('adding.moveDoneLede'),
  doneWarn: t('adding.moveDoneWarn'),
  doneNoBeam: t('adding.moveDoneNoBeam'),
}

const STRIP: Knocks = {
  row: t('adding.stripRow'), rowSub: t('adding.stripRowSub'),
  bandSub: t('adding.stripBandSub'),
  title: t('adding.stripTitle'),
  lede: t('adding.stripLede'),
  press: t('adding.stripPress'),
  folded: t('adding.foldedStrip'),
  ready: null,
}

const GARAGE: Knocks = {
  row: t('adding.garageRow'), rowSub: t('adding.garageRowSub'),
  bandSub: t('adding.garageBandSub'),
  title: t('adding.garageTitle'),
  lede: t('adding.garageLede'),
  press: t('adding.garagePress'),
  folded: t('adding.foldedGarage'),
  ready: t('adding.garageReady'),
}

const THERMOSTAT: Knocks = {
  row: t('adding.thermostatKnockRow'), rowSub: t('adding.thermostatKnockRowSub'),
  bandSub: t('adding.thermostatKnockBandSub'),
  title: t('adding.thermostatKnockTitle'),
  lede: t('adding.thermostatKnockLede'),
  press: t('adding.thermostatKnockPress'),
  folded: t('adding.foldedThermostat'),
  ready: null,
}

const KNOCKS: Record<string, Knocks> = { garage: GARAGE, thermostat: THERMOSTAT }

export const isGarageKnock = (kind?: string | null) => kind === 'garage'
export const isThermostatKnock = (kind?: string | null) => kind === 'thermostat'
export const knockWords = (kind?: string | null): Knocks => (kind && KNOCKS[kind]) || STRIP
