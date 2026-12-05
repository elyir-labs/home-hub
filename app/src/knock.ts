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
 * The words for the garage door are design/garage-door-setup/'s. Which door it is for, and seeing
 * the door move, are the door's own setup and are not here yet: until they are, the last screen
 * says where the door has turned up and what to do with it.
 */
export type Knocks = {
  row: string; rowSub: string; bandSub: string
  title: string; lede: string
  press: string
  ready: string | null
}

/** A garage door's beats after the press, in design/garage-door-setup/'s words. */
export const DOOR = {
  title: 'Which door is it for?',
  lede: 'The house names it after the door, so nobody has to.',
  other: 'Something else',
  where: 'Where is that?',
  seenTitle: 'Use the door once.',
  seenLede: 'Open it, then shut it, with its own remote. The house is listening to the opener.',
  open: 'Seen open', shut: 'Seen shut',
  waitOpen: 'Waiting to see it open', waitShut: 'Waiting to see it shut',
  later: 'Finish later',
  done: (name: string) => `${name} is in the house.`,
  doneLede: "Seen open and shut. The house can see this door and can't move it: it opens and closes from its remote, or the button by the door.",
}

/** A box that works two doors (the shop's pair): each door is set up in turn, wired to its own screws. */
export const TWO = {
  firstTitle: 'Which door is Door 1?',
  firstLede: 'This box works two doors. Door 1 is the one wired to its screws marked 1.',
  secondTitle: 'And Door 2?',
  secondLede: 'The one wired to the screws marked 2.',
}

/** The further beats for a door the house can move (design/garage-door-setup/, B ending on one tap). */
export const MOVES = {
  seenTitle: 'Open it, then shut it, with its own remote.',
  seenLede: 'The house is watching the two switches on the door’s track.',
  shut: 'Seen shut', waitShut: 'Waiting to see it shut',
  open: 'Seen open', waitOpen: 'Waiting to see it open',
  again: 'Seen there and back', waitAgain: 'Waiting to see it go back again',
  stopTitle: 'Start it closing. Slide a broom across the doorway.',
  stopLede: 'A broom or a bin, near the floor. Never a hand or a foot.',
  stopNote: 'Leave the remote alone for this one.',
  stopped: 'Seen to stop for something in the way', waitStopped: 'Waiting to see it go back up',
  noBeam: 'Nothing across the doorway to stop it? This door has no safety sensors',
  tryTitle: 'Now open it from here.',
  tryLede: 'Stand where you can see the whole doorway, and keep it clear.',
  tryNote: 'The door moves when you tap.',
  tryButton: 'Open it from here', trying: 'Opening…',
  done: (name: string) => `${name} is working.`,
  bothDone: (names: string[]) => `${names.join(' and ')} are working.`,
  bothLede: 'Each was seen shut and open, and opened from the house.',
  doneLede: 'Seen shut, open, and stopped by its safety sensors, and opened from the house.',
  doneWarn: 'Before the house closes it, the box beeps and flashes in the garage for five seconds.',
  doneNoBeam: 'Seen shut and open, and opened from the house. It has no safety sensors, so the house opens and stops it and never closes it.',
}

const STRIP: Knocks = {
  row: 'A light strip is here', rowSub: 'It’s lit, so you can see which one',
  bandSub: 'Tap to set it up. It is lit, so you can see which one.',
  title: 'A light strip is here.',
  lede: 'Something was plugged in nearby a moment ago. If it is a light strip of yours, it is the one that just came on.',
  press: 'The button is on its controller — the small box the strip plugs into. A short press, and it is yours — there is nothing to read, count or type.',
  ready: null,
}

const GARAGE: Knocks = {
  row: 'A garage door opener’s box is here', rowSub: 'New, and not added yet',
  bandSub: 'Tap to set it up. Its light is breathing white.',
  title: 'A garage door opener’s box is here.',
  lede: 'A box of ours by a garage door opener has power and is not in a house yet. If it is yours, its light is breathing white.',
  press: 'The button is on the box, by the opener. A short press, and it is yours — there is nothing to read, count or type.',
  ready: 'It is added, under New devices as Garage door. Give it its door’s name and its room there. The house learns where the door is the next time it moves.',
}

export const isGarageKnock = (kind?: string | null) => kind === 'garage'
export const knockWords = (kind?: string | null): Knocks => isGarageKnock(kind) ? GARAGE : STRIP
