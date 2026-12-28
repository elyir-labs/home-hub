// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it, beforeEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { readSource } from './source'
import type { Device } from '../src/api'
import { DOOR, MOVES, TWO, knockWords } from '../src/knock'
import { SHOUTS_FOR, SLOW_LINE, SWITCH_AT, SWITCH_STAGES, asThing, caughtFrom, doors, kindOf, sharedFirst, sharedRow, stagesOf, rejoinedFrom, stripSheetOpen, stripWaiting, waitingBand, tapTurns, FIRST_TRY, TAP, TAP_SAID, codeKind, BY_CODE } from '../src/adding'
import { TOLD } from '../src/told'
import { store } from '../src/store'

/* The vocabulary of adding, pinned. Five screens used to say the same thing five ways -- six words
   for leaving, four for starting -- and the whole redesign is that there is now one of each.
   A route that wants a word of its own is a route asking for a special case, and these fail it.
   design/adding/Words.dc.html. */

describe('the doors of beat one', () => {
  beforeEach(() => { store.status = { drivers: [] } as any; store.bridge = null })

  it('offers nothing about wires, only things a person can be holding', () => {
    expect(doors().map(d => d.title)).toEqual(['Something with its own app', 'Another screen, or a bridge'])
  })

  it('opens the wall door when the house can reach a switch at all: a bridge, or a radio of the hub’s own', () => {
    store.bridge = { state: 'none', bridges: 1 } as any
    expect(doors().map(d => d.id)).toContain('wall')
    store.bridge = null
    expect(doors().map(d => d.id)).not.toContain('wall')
    store.status = { drivers: [{ id: 'zwave', state: 'ready' }] } as any
    expect(doors()[0]).toMatchObject({ id: 'wall', title: 'A switch on the wall', proof: 'tap' })
    store.status = { drivers: [{ id: 'matter', state: 'ready' }] } as any      // a code is not a tap
    expect(doors().map(d => d.id)).not.toContain('wall')
  })

  it('opens the loose-things door for any radio, and never names one', () => {
    store.status = { drivers: [{ id: 'zwave', state: 'ready' }] } as any
    const thing = doors().find(d => d.id === 'thing')!
    expect(thing.title).toBe('A plug, bulb or sensor')
    expect(`${thing.title} ${thing.sub}`.toLowerCase()).not.toMatch(/zigbee|z.wave|matter|radio|mesh/)
  })
})

describe('shared from Google Home (design/nest/, B with C\'s row)', () => {
  beforeEach(() => { store.status = { drivers: [] } as any })
  it('sends a Nest to its code first, only when the hub can take one', () => {
    expect(sharedFirst('nest')).toBeNull()
    expect(sharedRow()).toBe(false)
    store.status = { drivers: [{ id: 'matter', state: 'ready' }] } as any
    expect(sharedFirst('nest')).toBe('nest')
    expect(sharedFirst('hue')).toBeNull()
    expect(sharedRow()).toBe(true)
  })
})

describe('what it turned out to be', () => {
  it('says it in objects, never in protocols', () => {
    expect(kindOf('dimmer')).toBe('a light that dims')
    expect(kindOf('plug')).toBe('a plug that switches')
  })
  it('admits it when the house does not know', () => {
    expect(kindOf('zwave_node')).toBe('something new')
    expect(kindOf(undefined)).toBe('something new')
  })
  it('turns the hub’s sentence back into a fragment', () => {
    expect(asThing('A light that dims, and a motion sensor.')).toBe('a light that dims, and a motion sensor')
    expect(asThing('One switch.')).toBe('one switch')
  })
  it('leaves a name alone', () => {
    expect(asThing('Sonos Roam')).toBe('Sonos Roam')
  })
  it('has nothing to say about nothing', () => {
    expect(asThing('')).toBeUndefined()
    expect(asThing(undefined)).toBeUndefined()
  })
})

describe('the word list', () => {
  const src = (p: string) => readSource(`src/${p}`)
  const pieces = readdirSync('src/prove').filter(f => f.endsWith('.vue'))
  /* The sheet a bridge knocks on is part of this vocabulary too. It is a different SURFACE -- an
     arrival opens itself, rather than being navigated to -- but an arrival that spoke its own
     language would put the whole exercise back where it started. */
  const everything = [src('Adding.vue'), src('BridgeSheet.vue'), ...pieces.map(f => src(`prove/${f}`))].join('\n')

  /* Every word that can end up on a button: the shell's own, and the ones the pieces ask for. */
  const ALLOWED = new Set([
    // the seven
    'Add', 'Set up', 'That’s the one', 'Try again', 'Done', 'Add another', 'Not now',
    // questions only one beat can ask, in the same voice
    'Try the next one', 'No, none of them', 'Look again', 'I can reach the code',
    'It came with a QR code', 'No code on it?', 'Continue', 'Add it',
    'Open their page', 'I’ve done that', 'Put them in rooms',
    // the undo on a row the house placed by its name, at the end of an add that brought several things (design/arrived/, C)
    'Change',
    'Copy',   // not a beat: it copies the address in the box beside it
    // Nest's key is a computer's job (design/nest/, A with B's button): go to the steps, or hand them over
    'Open the steps', 'Ask someone to do it', 'Share',
    // the bridge's own two answers, which are answers and not ways out
    'Not mine', 'Leave it on', 'No, dark', 'Leave it here',
  ])

  /* The verb is ADD, from the button that opens the sheet to the word that ends it (design/words-adding/, A). "Let in" was the flow's word for it, and the same word People took off phones;
     a screen that says both is a house speaking two languages. */
  it('says add, never let in, join or knock', () => {
    const strip = src('StripSheet.vue')
    const said = [everything, strip].join('\n').split('\n').filter(l => !/^\s*(\/\/|\/\*|\*)/.test(l))
      .flatMap(l => [...l.matchAll(/'([^']*)'|>([^<>{}]+)</g)].map(m => m[1] ?? m[2]))
    for (const w of said.filter(w => !/^[a-z_-]+$/.test(w))) expect(w, `"${w}"`).not.toMatch(/\blet (it )?in\b|\bwould not join\b|\bknocking\b|\bIt’s in\./i)
  })

  it('never offers a word outside the list', () => {
    const asked = [...everything.matchAll(/label: '([^']+)'/g)].map(m => m[1])
    const drawn = [...everything.matchAll(/>([A-Z][^<>{}]{1,24})<\/button>/g)].map(m => m[1].trim())
    for (const w of [...asked, ...drawn]) expect(ALLOWED, `"${w}" is not one of the words`).toContain(w)
  })

  it('never brings back one of the six ways of leaving', () => {
    const gone = ['Cancel', 'Back', 'Stop', 'Later', 'OK', 'Open the door', 'Yes, add it', 'Yes, that is it']
    for (const w of gone) expect(everything).not.toContain(`label: '${w}'`)
    for (const w of gone) expect(everything).not.toContain(`>${w}</button>`)
  })

  it('keeps the button row in one place, which is not the pieces', () => {
    /* A piece says what it needs offering and the shell draws it. No piece owns an action row, and
       no piece draws the way out -- which is why leaving is the same word in the same corner on all
       of them, and why no route can quietly grow a "Cancel". */
    for (const f of pieces) {
      expect(src(`prove/${f}`), f).not.toContain('flow-actions')
      expect(src(`prove/${f}`), f).not.toContain('Not now')
    }
    expect(src('Adding.vue')).toContain('flow-actions')
  })
})

/* A KNOCKING STRIP HAS A PLACE ON THIS PAGE, and only one. Its own sheet covers the screen the
   moment one knocks, so the page is visible with a strip waiting only when a bridge has outranked
   it -- and then the household should still be told the strip is there. design/strip/Both.dc.html
   and Knock.dc.html: a strip is never started, it is plugged in and it knocks, so it belongs under
   "Found nearby" and never as a door somebody opens. */
describe('a light strip waiting its turn', () => {
  it('counts only the beats where it is still asking', () => {
    expect(stripWaiting('knocking')).toBe(true)
    expect(stripWaiting('press')).toBe(true)
    expect(stripWaiting('rhythm')).toBe(true)
  })

  it('is not waiting once it is a job, or over, or nothing', () => {
    for (const s of ['working', 'order', 'length', 'room', 'ready', 'failed', 'none', undefined])
      expect(stripWaiting(s)).toBe(false)
  })

  it('is never offered as a door, because nobody starts a strip', () => {
    store.status = { drivers: [{ id: 'matter', state: 'ready' }] } as any
    for (const d of doors()) expect(`${d.title} ${d.sub}`.toLowerCase()).not.toContain('strip')
  })
})

/* OUR OWN DOOR, ON THE WALL, PINNED TO THE BOARD IT WAS DRAWN FROM.
   design/door/PressIt.dc.html was chosen on 21 September and design/strip/Press.dc.html is the
   spec for the strip. What these hold is the composition, which is the part a screenshot of a
   passing test cannot: one thing to look at, one line saying nothing is happening yet, and exactly
   one button -- and it is the way DOWN a rung, not the way on. The beat cannot be finished from the
   wall at all, because the thing to press is not on the wall.

   And the rhythm below it, which shipped for a few hours as what everybody got and is now reached
   one way only. design/strip/ReachRhythm.dc.html. */
describe('the press, and the rung below it', () => {
  const sheet = readSource('src/StripSheet.vue')
  const beat = (name: string) => {
    const at = sheet.indexOf(`b.state === '${name}'`)
    expect(at, `no ${name} beat in StripSheet.vue`).toBeGreaterThan(-1)
    return sheet.slice(at, sheet.indexOf('<template v-else', at + 20))
  }

  it('asks for the press with nothing to read, count or type', () => {
    const press = beat('press')
    expect(press).toContain('Waiting for the press')
    expect(press).toContain('words.press')          // the sentence is knock.ts's, one for each thing that knocks
    for (const kind of [undefined, 'garage', 'thermostat']) expect(knockWords(kind).press).toMatch(/nothing to read, count or type/)
    expect(press).not.toMatch(/rhythm-count|input|field/)
  })

  it('asks a garage door which door and where, then waits to see it open and shut', () => {
    const which = beat('door')
    const at = sheet.indexOf(`b.state === 'seen'">`), seen = sheet.slice(at, sheet.indexOf('<template v-else', at + 20))
    expect(which).toContain('b.names') ; expect(which).toContain('b.rooms'); expect(which).toContain('DOOR.other')
    expect(seen).toContain('b.seen?.open'); expect(seen).toContain('b.seen?.shut'); expect(seen).toContain('DOOR.later')
    expect([DOOR.title, DOOR.where, DOOR.seenTitle, DOOR.done('Left door')]).toEqual(['Which door is it for?', 'Where is that?', 'Use the door once.', 'Left door is in the home.'])
    for (const w of Object.values(DOOR)) if (typeof w === 'string') expect(w).not.toMatch(/strip|sensor|beam|broker|state/i)
  })

  it('never draws a light strip while a garage door opener\'s box or a thermostat is being set up', () => {
    expect(sheet).toMatch(/const notStrip = computed\(\(\) => garage\.value \|\| thermostat\.value\)/)
    for (const name of ['knocking', 'press', 'working', 'room'])
      expect(beat(name), `the ${name} beat`).toMatch(/<div class="stage" v-if="!notStrip">\s*<StripArt/)
  })

  it('shows a thermostat asking on its own screen, and waits for it rather than for a press', () => {
    const press = beat('press')
    expect(press).toContain('nest-face" v-if="thermostat"')
    expect(press).toMatch(/v-if="thermostat"><span class="pulse-dot"><\/span>\{\{ 'Waiting for the thermostat…' \}\}/)
    expect(knockWords('thermostat').press).toBe('Its screen is asking too. Press Yes on the thermostat, with nothing to read, count or type.')
  })

  it('ends a thermostat on the takeover, with Keep both, or asks which one it is instead of', () => {
    expect(sheet).toContain("b.state === 'ready' && b.took && tookSaid")
    expect(sheet).toContain('@click="bothStay"')
    expect(beat('replace')).toContain('instead(c.id)')
    expect(beat('replace')).toContain('@click="asWell"')
  })

  it('sees a door the house can move go there and back, turn back for a broom, and open once from here', () => {
    const sheet = beat('seen')
    expect(sheet).toContain("b.state === 'seen' && b.moves")
    expect(beat('stop')).toContain('MOVES.noBeam'); expect(beat('stop')).toContain('b.seen?.stopped')
    expect(beat('try')).toContain('openHere'); expect(beat('try')).toContain('DOOR.later')
    expect([MOVES.stopTitle, MOVES.tryButton, MOVES.done('Shop door')]).toEqual(['Start it closing. Slide a broom across the doorway.', 'Open it from here', 'Shop door is working.'])
    expect(MOVES.stopLede).toMatch(/never a hand or a foot/i)
    for (const w of Object.values(MOVES)) if (typeof w === 'string') expect(w).not.toMatch(/beam|contact|broker|state|lost/i)
  })

  it('sets up a box with two doors one door after the other, and says which', () => {
    expect(beat('door')).toContain('TWO.firstLede')
    expect([TWO.firstTitle, TWO.secondTitle, MOVES.bothDone(['Shop door', 'Shop right door'])])
      .toEqual(['Which door is Door 1?', 'And Door 2?', 'Shop door and Shop right door are working.'])
    for (const w of Object.values(TWO)) expect(w).not.toMatch(/contact|output|relay|OSC|terminal/i)
  })

  it('offers one button, and it is the way down a rung rather than the way on', () => {
    const press = beat('press')
    const buttons = press.match(/<button/g) ?? []
    expect(buttons).toHaveLength(1)
    expect(press).toContain('It has no button I can reach')
    expect(press).toContain('@click="reach"')
    // No primary. A beat that cannot be finished from the wall must not draw something that looks
    // as though it could be.
    expect(press).not.toMatch(/class="button"/)
  })

  it('never names a code, a number or a label on our own door', () => {
    expect(beat('press').toLowerCase()).not.toMatch(/code|serial|label|number/)
  })

  it('keeps the four counts, one rung down, reached only from the press', () => {
    const rhythm = beat('rhythm')
    expect(rhythm).toContain('rhythm-count')
    expect(rhythm).toContain('Count the flashes in each of the 4 groups')
    // The only door into it. If a second one ever appears, this is the line that says so.
    expect(sheet.match(/@click="reach"/g) ?? []).toHaveLength(1)
  })
})

/* THE TWO ROWS THAT COME BACK AFTERWARDS (design/strip/Later.dc.html). Both answers a strip gives at
   setup go stale -- it gets cut down, another is joined on, one is replaced by a different make -- and
   none of that should mean setting the thing up again. The board was drawn and chosen on 20 September
   and the row was never built, so a household whose strip measured wrong had no way to say so; that is
   exactly what came back from a real house on 21 September.

   What these hold is that it stays TWO rows and nothing more. The board's loudest argument is the one
   about what is absent: no effects, no segments, no zones. */
describe('asking a strip again, afterwards', () => {
  const pane = readSource('src/panes/LightPane.vue')
  /* The strip-shaped part of the pane: the one row, and the sheet behind it. It runs to the end of
     the template now rather than as far as the three levels -- the three come FIRST since 22
     September, and the strip's row sits under them (design/strip/OneDoor.dc.html). A boundary drawn
     from the old arrangement measured most of the file and said nothing. */
  const stripPart = () => pane.slice(pane.indexOf('v-if="strip && !tuning"'), pane.lastIndexOf('</template>'))
  /* Without its comments, for the checks about what is OFFERED: the comment above the sheet says in
     as many words that there are no effects, segments or zones in it, and a test that reads prose
     fails on the sentence promising the thing it is looking for. */
  const stripMarkup = () => stripPart().replace(/<!--[\s\S]*?-->/g, '')

  it('offers both of the questions a strip is asked at setup, and only those -- of each strip', () => {
    /* A controller's second strip is asked the same two, of itself (design/controller-panel/
       ChangeLaterC.dc.html), so each question appears for each strip and nothing else is asked. */
    const asked = new Set([...pane.matchAll(/askAgain\('([a-z]+)'/g)].map(m => m[1]))
    expect([...asked].sort()).toEqual(['colors', 'length'])
  })

  it('says the length in metres, because that is how strips are bought', () => {
    expect(pane).toMatch(/\/ 60/)
    expect(pane).toContain('About ')
  })

  it('puts both questions behind ONE row, because neither is used twice a year', () => {
    const rows = stripMarkup()
    expect(rows.match(/class="rig-card sd-door"/g) ?? []).toHaveLength(1)
    expect(rows).toContain('Its length and colors')
    // and what opens is the sheet, with the length walked in it and the colors handed to setup
    expect(rows).toContain('sd-sheet')
    expect(rows).toContain('Where it ends')
    expect(rows).toContain('The colors look wrong')
  })

  it('shows nothing at all on a light that is not a strip', () => {
    expect(pane).toContain('v-if="strip && !tuning"')
  })

  it('knows which strip it is by the house\'s own id and never by a model name', () => {
    expect(pane).toContain('r.device === props.device.hw')
    expect(pane.toLowerCase()).not.toContain('model ===')
  })

  it('adds no effects, segments or zones, which is the board\'s loudest argument', () => {
    // The strip-shaped part of the pane only: "effect" is ordinary English everywhere else in a file
    // about lighting, and a test that reads the whole file is a test about prose.
    const rows = stripMarkup()
    for (const no of ['effects', 'segment', 'zone', 'animation', 'preset'])
      expect(rows.toLowerCase()).not.toContain(no)
  })

  it('and offers nothing in those rows but the two questions they are about', () => {
    /* This used to count the buttons in the region and expect two, which was the same argument
       measured the easy way -- and it stopped being true the moment one of the two rows learned to
       open in place so the end can be moved (design/strip/Nudge.dc.html). Counting is not the
       point; WHAT IS OFFERED is. So: every handler this region can call, by name. A row that grows
       a third question, or anything at all that is not length or color, fails here. */
    const calls = new Set([...stripPart().matchAll(/@(?:click|pointerdown|pointerup|pointerleave|pointercancel)="([a-zA-Z]+)/g)].map(m => m[1]))
    /* ...and, since 1 October, the second strip's one act: a light of its own (which asks only a room)
       or part of the first (which asks nothing). design/controller-panel/ChangeLaterC.dc.html. */
    /* ...and, since 20 November, a strip behind the TV's switch to follow the picture and the way to mark where the TV
       is (design/tv-glow/, A with B): a row of its own, not a third question about the strip itself. */
    expect([...calls].sort()).toEqual(['askAgain', 'closeDoor', 'closeTune', 'flipFollow', 'join', 'marking', 'openFirst', 'openRow', 'split', 'splitting', 'startWalk', 'stopWalk'])
  })
})

/* WHEN AN ARRIVAL MAY TAKE A SCREEN. design/knock/, direction C with A, chosen 22 September.
   A household set several strips up in one evening and reported two things: the sheet takes the
   whole screen when a strip is powered on, which is not always a moment anybody asked to be
   interrupted in -- and it arrives up to a hundred and eight seconds late, which reads as the strip
   and the hub failing to talk to each other. They are one problem: an interruption nobody asked for
   has to be instant or it is a fault, and a passive advertiser cannot be heard instantly without
   scanning for ever. So it stopped being an interruption. */
describe('a knock does not take the screen', () => {
  it('leaves the house alone while a strip is only asking', () => {
    expect(stripSheetOpen('knocking', null)).toBe(false)
    expect(stripSheetOpen('press', null)).toBe(false)
    expect(stripSheetOpen('rhythm', null)).toBe(false)
  })

  it('opens when somebody taps the line in the band or the row on Add', () => {
    expect(stripSheetOpen('knocking', null, true)).toBe(true)
  })

  it('opens by itself where somebody is already asking, and only there', () => {
    expect(stripSheetOpen('knocking', 'add')).toBe(true)
    expect(stripSheetOpen('knocking', 'hub')).toBe(false)
    expect(stripSheetOpen('knocking', 'notes')).toBe(false)
  })

  it('lets it be put down again while still standing on Add', () => {
    /* Without this the page that opens the conversation opens it again the instant it is closed,
       and there is no way back to the list of everything else that is waiting. */
    expect(stripSheetOpen('knocking', 'add', false, true)).toBe(false)
  })

  it('and tapping the row asks again, which wins', () => {
    expect(stripSheetOpen('knocking', 'add', true, true)).toBe(true)
  })

  it('keeps the screen once it IS a conversation, wherever that began', () => {
    /* Past the asking the household is answering questions about a thing they are holding, and
       taking that away because they were not on Add would lose the conversation. */
    for (const beat of ['working', 'order', 'length', 'room', 'ready', 'failed'])
      expect(stripSheetOpen(beat, null), beat).toBe(true)
  })

  it('draws nothing at all when there is no strip', () => {
    expect(stripSheetOpen('none', 'add', true)).toBe(false)
    expect(stripSheetOpen(undefined, 'add', true)).toBe(false)
  })
})

/* AND WHAT THE BAND SAYS INSTEAD. A knock shouts for an hour and then folds in with whatever else
   is waiting, because a line that will not go away is the interruption again, slower -- and a strip
   knocks for forty-eight hours (docs/strip.md item 17). */
describe('the line in the band', () => {
  const now = 1_700_000_000_000
  const knock = (ago: number) => ({ state: 'knocking', since: (now - ago) / 1000 })
  const hue = { title: 'a Hue bridge' }

  it('says nothing when nothing is waiting', () => {
    expect(waitingBand([], null, now)).toEqual([])
    expect(waitingBand([], { state: 'ready' }, now)).toEqual([])
  })

  it('gives a fresh knock its own sentence, which opens the conversation', () => {
    expect(waitingBand([], knock(5 * 60 * 1000), now))
      .toEqual([{ id: 'knock', opens: 'strip', title: 'A light strip is here', sub: expect.any(String) }])
  })

  it('says what is knocking: a garage door\'s box is not a light strip', () => {
    expect(waitingBand([], { ...knock(5 * 60 * 1000), kind: 'garage' }, now))
      .toEqual([{ id: 'knock', opens: 'strip', title: 'A garage door opener’s box is here', sub: 'Tap to set it up. Its light is breathing white.' }])
    expect(knockWords('garage').press).toContain('by the opener')
    expect(knockWords(undefined).row).toBe('A light strip is here')
    for (const w of Object.values(knockWords('garage'))) expect(String(w)).not.toMatch(/strip|lit,|controller/i)
  })

  it('says a thermostat is knocking, and never in the words of a strip or a radio', () => {
    expect(waitingBand([], { ...knock(5 * 60 * 1000), kind: 'thermostat' }, now))
      .toEqual([{ id: 'knock', opens: 'strip', title: 'A thermostat is here', sub: 'Tap to add it. Its own screen will ask too.' }])
    for (const w of Object.values(knockWords('thermostat'))) expect(String(w)).not.toMatch(/strip|lit,|controller|MQTT|broker|Matter|Home Assistant/i)
  })

  it('does not take the other line away while it shouts', () => {
    /* The first version returned one line, so a house with something on the network lost the line
       about it the moment a strip was plugged in. Found by opening the panel and looking. */
    const w = waitingBand([hue], knock(5 * 60 * 1000), now)
    expect(w.map(l => l.id)).toEqual(['knock', 'waiting'])
    expect(w[1].title).toBe('Found a Hue bridge')
  })

  it('stops shouting after an hour, and still says it is there', () => {
    expect(waitingBand([], knock(SHOUTS_FOR + 1), now))
      .toEqual([{ id: 'waiting', opens: 'add', title: '1 thing waiting to be set up', sub: 'a light strip' }])
  })

  it('folds in with everything else rather than staying a second line', () => {
    const w = waitingBand([hue], knock(SHOUTS_FOR + 1), now)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ title: '2 things waiting to be set up', sub: 'a Hue bridge, a light strip' })
  })

  it('shouts for a hub too old to say when the knocking started', () => {
    /* An unknown age would otherwise fold the instant it appeared, which is the one case where
       being wrong loses the sentence entirely. */
    expect(waitingBand([], { state: 'knocking' }, now)[0].id).toBe('knock')
  })

  it('leaves a house with nothing knocking exactly as it was', () => {
    /* The words for one thing found on the network are the panel's own and predate all of this. */
    expect(waitingBand([{ title: 'a Sonos speaker' }], null, now))
      .toEqual([{ id: 'waiting', opens: 'add', title: 'Found a Sonos speaker', sub: 'Tap to add it to the home.' }])
    expect(waitingBand([hue, { title: 'a Sonos speaker' }], null, now)[0].title)
      .toBe('Found 2 new things nearby')
  })

  /* 3D PRINTERS ON THE WI-FI (design/printers/FoundLine): word for word the line a Hue bridge gets, and
     it says they are printers, because a name like Juno explains nothing to somebody who did not set it up. */
  const printers = [{ name: 'Atlas' }, { name: 'Juno' }, { name: 'Vega' }]
  it('says found printers are 3D printers, after their names, in the same line', () => {
    expect(waitingBand([], null, now, printers))
      .toEqual([{ id: 'waiting', opens: 'add', title: 'Found 3 new things nearby', sub: 'Atlas, Juno and Vega, 3D printers' }])
    expect(waitingBand([], null, now, [{ name: 'Atlas' }]))
      .toEqual([{ id: 'waiting', opens: 'add', title: 'Found Atlas', sub: 'A 3D printer. Tap to add it to the home.' }])
  })

  it('counts printers with everything else found, and folds them in with a knock like anything else', () => {
    expect(waitingBand([hue], null, now, [{ name: 'Atlas' }])[0])
      .toMatchObject({ title: 'Found 2 new things nearby', sub: 'a Hue bridge, Atlas, a 3D printer' })
    expect(waitingBand([], knock(SHOUTS_FOR + 1), now, [{ name: 'Atlas' }])[0])
      .toMatchObject({ title: '2 things waiting to be set up', sub: 'Atlas, a light strip' })
  })
})

/* design/arrived/, C, chosen 8 October: what one add brought, counted in things rather than entities. */
describe('what arrived', () => {
  const d = (id: string, capability: string, hw: string, hw_name: string): Device =>
    ({ id, name: `${hw_name} ${capability}`, room_id: 'unassigned', capability, state: 'on', attrs: {}, hw, hw_name })

  it('is one thing to place and name when its parts share one piece of hardware', () => {
    const c = caughtFrom([d('climate.eco', 'climate', 'eco', 'My ecobee'), d('sensor.eco_h', 'sensor.humidity', 'eco', 'My ecobee')], 'My ecobee')
    expect(c).toMatchObject({ device_id: 'climate.eco', name: 'My ecobee', what: 'a thermostat', unit: true })
    expect(c.many).toBeUndefined()
  })

  it('is several things, said as what they are, when a thermostat brings a sensor for another room', () => {
    const c = caughtFrom([d('climate.eco', 'climate', 'eco', 'My ecobee'),
                          d('sensor.bed_t', 'sensor.temperature', 'bed', 'Bedroom'), d('binary_sensor.bed_o', 'motion', 'bed', 'Bedroom')], 'My ecobee')
    expect(c).toMatchObject({ many: true, from: 'My ecobee', what: 'a thermostat, and a temperature sensor' })
    expect(c.ids).toEqual(['climate.eco', 'sensor.bed_t', 'binary_sensor.bed_o'])
  })

  it('is nothing to place when nothing has turned up yet', () => {
    expect(caughtFrom([], 'Kitchen lights')).toEqual({ many: true, from: 'Kitchen lights' })
  })

  /* Reported 18 December 2026: a plug reset and paired again while the house still had it skipped the
     room question and was left to be found in the list of everything. */
  it('is the thing the radio named when it joined again while the house still had it', () => {
    const house = [d('switch.plug', 'switch', 'hw-plug', 'Plug'), d('sensor.plug_w', 'sensor.power', 'hw-plug', 'Plug'), d('light.lamp', 'light', 'hw-lamp', 'Lamp')]
    expect(rejoinedFrom(house, 'hw-plug', new Set(['switch.plug', 'sensor.plug_w', 'light.lamp'])))
      .toMatchObject({ device_id: 'switch.plug', name: 'Plug', unit: true })
    expect(rejoinedFrom(house, 'hw-plug', new Set(['light.lamp'])), 'new to the house: it arrives the ordinary way').toBeNull()
    expect(rejoinedFrom(house, null, new Set(['switch.plug']))).toBeNull()
  })
})

/* The waiting screen, as design/adding-wait/StepsB.dc.html draws it (B, picked 30 November 2026). Reported
   from a real house: the screen sat on a bar stopped at half way for minutes, and a switch that had joined
   was said not to have been added. This fails on purpose if the parts or their words drift. */
describe('waiting while a switch is added', () => {
  it('names four parts, in the order the house does them', () => {
    expect(SWITCH_STAGES).toEqual(['Found your switch', 'It joined the home', 'Setting it up to work its light', 'Finding its light'])
    expect([SWITCH_AT.join, SWITCH_AT.setup, SWITCH_AT.find]).toEqual([1, 2, 3])
  })
  it('keeps what is done ticked, and has one part being worked on', () => {
    expect(stagesOf(SWITCH_STAGES, 2).map(s => s.state)).toEqual(['done', 'done', 'live', 'waiting'])
    expect(stagesOf(SWITCH_STAGES, 2).some(s => s.sub)).toBe(false)
  })
  it('says so on the part that runs long, and nowhere else', () => {
    expect(stagesOf(SWITCH_STAGES, 2, { slow: true }).map(s => s.sub)).toEqual([undefined, undefined, SLOW_LINE, undefined])
  })
  it('shows where it stopped and why, with the parts before it still done', () => {
    const s = stagesOf(SWITCH_STAGES, 2, { stopped: 'The switch stopped answering.' })
    expect(s.map(x => x.state)).toEqual(['done', 'done', 'stopped', 'waiting'])
    expect(s[2].sub).toBe('The switch stopped answering.')
  })
})


/* design/other-switch/, A on both pages. The boards are the spec: OneDoorA.dc.html for the first screen,
   ClearsA.dc.html for the two after it. */
describe('a switch on the wall, tapped', () => {
  const board = (f: string) => readFileSync(`../design/other-switch/${f}`, 'utf8').replace(/&rsquo;/g, '’').replace(/&hellip;/g, '…')

  it('listens on each radio in turn, and frees a switch only where a radio has something to free', () => {
    expect(tapTurns(['zwave'])).toEqual([{ radio: 'zwave' }, { free: true }])
    expect(tapTurns(['zigbee', 'zwave'])).toEqual([{ radio: 'zwave' }, { radio: 'zigbee' }, { free: true }])
    expect(tapTurns(['zigbee'])).toEqual([{ radio: 'zigbee' }])
    expect(tapTurns([])).toEqual([])        // a bridge alone: nothing to tap for, the blinking piece takes it
  })

  it('gives the first try half a minute', () => { expect(FIRST_TRY).toBe(30_000) })

  it('says what the boards say, word for word', () => {
    const one = board('OneDoorA.dc.html'), two = board('ClearsA.dc.html')
    for (const w of [TAP.first.head, TAP.first.desc, TAP.first.note, TAP_SAID, 'One switch is waiting', 'It blinks, so you can see which one']) expect(one).toContain(w)
    for (const w of [TAP.again.head, TAP.again.desc, TAP.freed.head, TAP.freed.desc]) expect(two).toContain(w)
    const piece = readSource('src/prove/Tap.vue')
    for (const w of ['One switch is waiting', 'It blinks, so you can see which one']) expect(piece).toContain(w)
  })

  it('never names a radio or the radio’s own words for any of it', () => {
    const said = JSON.stringify(TAP) + JSON.stringify(TOLD)
    for (const w of ['Z-Wave', 'Zigbee', 'exclu', 'inclu', 'pair', 'reset', 'node', 'network']) expect(said.toLowerCase()).not.toContain(w.toLowerCase())
  })

  it('removing one asks for the same taps, in the last board’s words', () => {
    const last = board('Leaving.dc.html')
    for (const w of [TOLD.ask, TOLD.why, TOLD.waiting, TOLD.gone, TOLD.goneWhy, TOLD.left, TOLD.untold]) expect(last).toContain(w)
  })
})


/* design/other-switch/CodeOnA.dc.html: the code on a switch, read by a camera, whatever kind it is. */
describe('the code on a switch', () => {
  const board = readFileSync('../design/other-switch/CodeOnA.dc.html', 'utf8').replace(/&rsquo;/g, '’').replace(/&hellip;/g, '…').replace(/&mdash;/g, '—')

  it('is sent where its kind goes, and nobody is asked which kind', () => {
    expect(codeKind('90' + '0123456789'.repeat(6))).toBe('itself')
    expect(codeKind('MT:Y.K9042C00KA0648G00')).toBe('wifi')
    expect(codeKind('0123456789abcdef0123456789abcdef')).toBe('bridge')
    expect(codeKind('anything else')).toBe('bridge')        // where a switch's code has always gone, which says if it cannot use it
    expect(codeKind('9012345')).toBe('bridge')              // too short to be the long run of digits
  })

  it('says what the board says', () => {
    for (const w of [BY_CODE.point, BY_CODE.wait, BY_CODE.later, 'I can reach the code', 'No code on it?']) expect(board).toContain(w)
    const piece = readSource('src/prove/Code.vue'), tap = readSource('src/prove/Tap.vue')
    expect(piece).toContain("'No code on it?'"); expect(tap).toContain("'I can reach the code'")
  })

  it('never names a radio', () => {
    for (const w of ['z-wave', 'zigbee', 'matter', 'smartstart', 'dsk', 'long range']) expect(JSON.stringify(BY_CODE).toLowerCase()).not.toContain(w)
  })
})
