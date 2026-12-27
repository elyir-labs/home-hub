/* The mock house itself: eight lived-in rooms, the brain's answers to every route the panel calls, and the
   stream it pushes on. It runs anywhere JavaScript does -- mock/brain.mjs wraps it in a Node server for
   `npm run mock` and the e2e suite, and src/try.ts runs it inside the page as the pretend house on the hub's
   site (hub.elyir.com/try), with no server behind it. So nothing in here may reach for Node: what differs
   between the two is handed in.

   createHouse({ env, qr }) builds one house. `env` holds the knobs (brain.mjs passes process.env):
   WX=rainy (a condition), FOUND=0 (nothing new nearby), ENGINE=down (the engine-starting screen),
   LOCKED=1 (a code is set), FRESH=1 (a hub out of its box: see outOfTheBox below), ASK=1 (a phone is asking to join; needs LOCKED=1), ?join=1 (the join screen),
   UPDATE=ready (one waiting, with its sheet), UPDATE=running (one happening, walking the phases), UPDATE=away (the sheet a
   phone outside the house gets), ?printers= on the panel's address (a house with 3D printers: mock/printers.mjs), ?power=
   (a house with a Tesla gateway: mock/power.mjs), NAMES=plain (made-up names for show and brand, for public pictures),
   PRETEND=1 (the pretend house: every real show and brand swapped for a made-up one, and a tap changes the house and
   comes back on the stream, where the mock otherwise only says ok). `qr(text)` draws a real code when it can, or
   returns nothing and the house answers with a picture of one.

   house.handle({ method, url, headers, body }) answers one request with { status, headers, body }, or with
   { pass: true, headers } when the path is not the house's (the page's own files). house.listen(fn) hears every push
   on the stream, as the text the hub would send, and returns the way to stop.
   Nothing here talks to a real device. */
import { checkSwitches, findSwitchLinks, removeSwitches, restoreSwitches, switchReach } from './switch-reach.mjs'
import { printerNotes, printersAsked, printersRoute } from './printers.mjs'
import { powerRoute } from './power.mjs'
import { photosRoute } from './photos.mjs'
import { momentsRoute, recordRoute } from './moments.mjs'
import { roomBackgrounds } from './backgrounds.mjs'
import { developerRoute, developerStatus } from './developer.mjs'

export function createHouse({ env = {}, qr = null } = {}) {
  const now = Math.floor(Date.now() / 1000)

  const dev = (id, name, room_id, capability, state, attrs = {}, maker = null, more = {}) => ({ id, name, room_id, capability, state, attrs, maker, ...more })   // maker: what the registry knows, often nothing
  /* a feature of a machine: a switch the brain took for an appliance from the unit's name (docs/kinds.md), with the unit it belongs to */
  const feature = (id, name, room_id, state, hw, hw_name, maker = 'Samsung') => dev(id, name, room_id, 'switch', state, {}, maker, { guess: 'appliance', hw, hw_name })
  const ago = (h) => Date.now() / 1000 - h * 3600
  const heardHere = [
    { at: ago(30), said: 'play dinner in the kitchen', understood: true, text: 'Playing Dinner in the kitchen.', who: "Jordan's phone", room: 'Kitchen' },
    { at: ago(21), said: 'good night', understood: true, text: 'Good night. Everything is off.', who: 'Bedroom screen', room: null },
    { at: ago(1.2), said: 'movie in the living room', understood: true, text: 'Movie in the living room.', who: 'Kitchen screen', room: 'Living room' },
    { at: ago(0.7), said: 'is the front door locked', understood: true, text: 'Front door is locked.', who: "Alex's phone", room: null },
    { at: ago(0.5), said: 'dim the den land', understood: false, text: null, who: 'Kitchen screen', room: null },
  ]
  const rooms = [
    { id: 'living', name: 'Living room', intent: 'movie', set_by: 'rule:evening-lights', hold_until: null, devices: [
      /* A bulb that can do color, IN a color, because until one existed here nobody saw that the
         panel was reading rgb_color off the wire and throwing it away: every light in this house
         was a warm white, so a magenta lamp and a 2700K one were the same picture and no test or
         screenshot could tell. color_mode is what says which it is -- rgb_color is reported in
         color_temp mode too, as the white point. See art.ts/bulbColor. */
      dev('l1', 'Ceiling light', 'living', 'light', 'on', { brightness: 90, color_mode: 'hs', hs_color: [302, 66], rgb_color: [226, 72, 184],
          color_pinned: true, supported_color_modes: ['color_temp', 'hs'] }, 'Philips Hue'),
      dev('l2', 'Floor lamp', 'living', 'light', 'on', { brightness: 60, supported_color_modes: ['brightness'] }),
      dev('l3', 'Reading lamp', 'living', 'light', 'off', { supported_color_modes: ['onoff'] }),

      dev('m1', 'Living room TV', 'living', 'media', 'playing', { media_title: 'The Bear', media_artist: 'Season 3, Episode 4', app_name: 'Disney+', volume_level: 0.35, entity_picture: '/x.jpg', media_position: 1421, media_duration: 3740,
        // a TV with apps of its own, which the brain counts as a streaming box (hub/boxes.py, design/tv-box/)
        box: true, apps: ['Netflix', 'Disney+', 'YouTube', 'Prime Video', 'Max', 'Apple TV', 'Hulu', 'Peacock', 'Paramount+', 'Spotify', 'Twitch', 'Plex'],
        // the keys its remote takes, as the brain lists them for an Apple TV (hub/boxes.py KEYS): there is no mute
        keys: ['up', 'down', 'left', 'right', 'ok', 'back', 'home', 'play_pause', 'play', 'pause', 'next', 'previous', 'forward', 'rewind', 'louder', 'quieter'],
        used_apps: ['Disney+', 'Netflix'], last_on: { title: 'The Bear', app: 'Disney+', at: Math.floor(Date.now() / 1000) - 600 } }),
      dev('s1', 'Sonos', 'living', 'media', env.MUSIC === 'quiet' ? 'idle' : env.MUSIC === 'playing' ? 'playing' : 'paused', { ...(env.MUSIC === 'quiet' ? {} : { media_title: 'Blue in Green', media_artist: 'Miles Davis' }), ...(env.MUSIC === 'playing' ? { entity_picture: '/s1.jpg', media_position: 135, media_duration: 337, media_position_updated_at: new Date().toISOString() } : {}), volume_level: 0.2, music: true }),
      dev('c1', 'Blinds', 'living', 'cover', 'open', { current_position: 70 }, 'IKEA'),
      dev('t1', 'Thermostat', 'living', 'climate', 'cool', { current_temperature: 74, temperature: 71, hvac_action: 'cooling', hvac_modes: ['heat', 'cool', 'heat_cool', 'off'], fan_modes: ['on', 'auto'], fan_mode: 'auto', current_humidity: 48 }),
      dev('mo1', 'Motion', 'living', 'motion', 'on', {}),
      dev('te1', 'Temperature', 'living', 'sensor.temperature', '73.4', { unit_of_measurement: '°F' }),
    ] },
    { id: 'kitchen', name: 'Kitchen', intent: 'occupied', set_by: null, hold_until: now + 4700, devices: [
      dev('k1', 'Kitchen lights', 'kitchen', 'light', 'on', { brightness: 255, supported_color_modes: ['brightness'] }),
      /* THE HOUSE'S LIGHT STRIP, and it has been one in name only. `hw` is what makes it one: the hub
         knows the hardware behind it and /strip/list names that hardware, which is how a light pane
         knows the light it is drawing is a strip. Without this the strip's own row could not be looked
         at or tested at all -- and it is a row that took a wrong shape for a week. Colors, because a
         strip is RGB and its channel order is half of what that row asks about. */
      dev('k2', 'Under-cabinet strip', 'kitchen', 'light', 'off', { brightness: 0, supported_color_modes: ['hs'] }, null, { hw: 'hw-strip-1' }),
      dev('k3', 'Coffee maker', 'kitchen', 'switch', 'off', {}),
      feature('k7', 'Refrigerator Ice Maker', 'kitchen', 'on', 'hw-fridge', 'Refrigerator'),
      feature('k8', 'Refrigerator Ice Bites', 'kitchen', 'off', 'hw-fridge', 'Refrigerator'),
      feature('k9', 'Refrigerator Power Cool', 'kitchen', 'off', 'hw-fridge', 'Refrigerator'),
      feature('k10', 'Refrigerator Power Freeze', 'kitchen', 'on', 'hw-fridge', 'Refrigerator'),
      feature('k11', 'Dishwasher Sanitize', 'kitchen', 'off', 'hw-dw', 'Dishwasher'),
      feature('k12', 'Dishwasher Delay Start', 'kitchen', 'off', 'hw-dw', 'Dishwasher'),
      dev('k4', 'Kitchen speaker', 'kitchen', 'media', 'off', { music: true }),   // music: the hub can start music on it (hub/music.py)
      dev('k5', 'Back door', 'kitchen', 'contact', 'off', {}),
      dev('k6', 'Humidity', 'kitchen', 'sensor.humidity', '51', { unit_of_measurement: '%' }),
    ] },
    { id: 'bedroom', name: 'Bedroom', intent: 'asleep', set_by: null, hold_until: null, devices: [
      dev('b1', 'Bedroom lamp', 'bedroom', 'light', 'off', { supported_color_modes: ['brightness'] }),
      dev('b2', 'Bedroom TV', 'bedroom', 'media', 'off', {}),
      /* a fan with a light in it: one fixture, the fan leading unless the owner says the light (docs/units.md) */
      dev('b3', 'Bedroom Fan', 'bedroom', 'fan', 'on', { percentage: 40, light: 'b5', leads: 'fan' }, 'Hunter', { hw: 'hw-fan', hw_name: 'Bedroom Fan', named_by_unit: true }),
      dev('b5', 'Bedroom Fan Light', 'bedroom', 'light', 'on', { brightness: 180, supported_color_modes: ['brightness'], fan: 'b3', leads: 'fan' }, 'Hunter', { hw: 'hw-fan', hw_name: 'Bedroom Fan', named_by_unit: true }),
      dev('b4', 'Bedroom blinds', 'bedroom', 'cover', 'closed', { current_position: 0 }),
    ] },
    { id: 'office', name: 'Office', intent: 'occupied', set_by: null, hold_until: null, devices: [
      /* the other half of the color story: a bulb that CAN do color and has never been asked to, so it
         is on Automatic -- which is where every light in a house out of the box is. Changed in place
         rather than added: the wall boards were drawn at this house, and a device more or fewer moves
         every card in the row. */
      dev('o1', 'Desk lamp', 'office', 'light', 'on', { brightness: 180, color_mode: 'color_temp', color_temp_kelvin: 2700,
          supported_color_modes: ['color_temp', 'hs'] }, 'Philips Hue'),
      dev('o2', 'Monitor light', 'office', 'light', 'unavailable', { supported_color_modes: ['brightness'] }),
      // a heater in it, measured (design/plug-power/): working, and set to cut out above 1,800 W
      dev('o3', 'Office plug', 'office', 'switch', 'on', { metered: true, watts: 1240, working: true, working_since: Date.now() / 1000 - 480, today_kwh: 4.6, month_kwh: 61, cuts_out: 1800 }),
    ] },
    { id: 'front', name: 'Front door', intent: 'occupied', set_by: null, hold_until: null, devices: [
      dev('f1', 'Front door', 'front', 'lock', 'locked', {}),
      dev('f2', 'Doorbell', 'front', 'camera', 'streaming', { smaller: true }),   // a second, smaller stream (design/away-video/)
      dev('f3', 'Porch light', 'front', 'light', 'off', { supported_color_modes: ['onoff'] }),
    ] },
    { id: 'garage', name: 'Garage', intent: 'occupied', set_by: null, hold_until: null, devices: [
      dev('g1', 'Garage View', 'garage', 'camera', 'idle', {}),
      /* DOORS=3 is the house the garage door was drawn for (design/garage-door/): three on one garage, two of
         them open, so the room's Close every door line has something to say. `since` is when each entered its state. */
      /* WATCHED=1 makes all three doors ones the house can see and can't move (design/garage-door-watched/):
         one open, one closing, one not seen to move since the house started. */
      ...(env.DOORS === '3' && env.WATCHED ? [
        dev('g2', 'Left door', 'garage', 'cover', 'open', { device_class: 'garage', watches: true }, null, { since: Date.now() / 1000 - 40 * 60 }),
        dev('g3', 'Middle door', 'garage', 'cover', 'closing', { device_class: 'garage', watches: true }, null, { since: Date.now() / 1000 - 5 }),
        dev('g4', 'Right door', 'garage', 'cover', 'unknown', { device_class: 'garage', watches: true }),
      ] : env.DOORS === '3' ? [
        dev('g2', 'Left door', 'garage', 'cover', 'closed', { device_class: 'garage' }, null, { since: Date.now() / 1000 - 9 * 3600 }),
        dev('g3', 'Middle door', 'garage', 'cover', 'open', { device_class: 'garage' }, null, { since: Date.now() / 1000 - 25 * 60 }),
        dev('g4', 'Right door', 'garage', 'cover', env.CLOSING ? 'closing' : 'open', { device_class: 'garage' }, null, { since: Date.now() / 1000 - 3 * 60 }),
      ] : [dev('g2', 'Garage door', 'garage', 'cover', 'closed', { device_class: 'garage' }, null, { since: Date.now() / 1000 - 9 * 3600 })]),
      /* a car charger (design/charger/): one device made from a wall connector's readings. CHARGING=1 to see it charge */
      dev('g9', 'Car charger', 'garage', 'charger', env.CHARGING ? 'charging' : 'plugged', { power: env.CHARGING ? 7.2 : null }, 'Tesla', { kind: 'charger', hw: 'hw-twc', hw_name: 'Tesla Wall Connector', model: 'Wall Connector' }),
    ] },
    { id: 'backyard', name: 'Backyard', intent: 'occupied', set_by: null, hold_until: null, devices: [
      dev('y1', 'Backyard cam', 'backyard', 'camera', 'recording', { light: 'y1l' }),   // a floodlight cam: the viewer offers its lamp
      dev('y1l', 'Backyard cam Light', 'backyard', 'light', 'off', {}),
      /* a Ring camera (design/recording-on/): its video goes to Ring, so the offer says it can't be recorded. RING=1 */
      ...(env.RING === '1' ? [dev('y5', 'Side gate', 'backyard', 'camera', 'idle', {}, 'Ring')] : []),
      dev('y2', 'Robot mower', 'backyard', 'vacuum', 'docked', {}),
      dev('y3', 'Walkway Pathlight Light', 'backyard', 'light', 'on', { motion: 'y4' }, 'Ring', { hw: 'hw-ring-wp', hw_name: 'Walkway Pathlight', named_by_unit: true }),   // its motion sensor is on its tile, not the strip
      dev('y4', 'Walkway Pathlight Motion', 'backyard', 'motion', 'on', {}, 'Ring', { hw: 'hw-ring-wp', hw_name: 'Walkway Pathlight', named_by_unit: true }),
    ] },
    { id: 'bath', name: 'Bathroom', intent: 'occupied', set_by: null, hold_until: null, devices: [] },
    { id: 'unassigned', name: 'New devices', intent: 'occupied', set_by: null, hold_until: null, devices: [
      /* The names are the ones a driver really gives, and the maker, the model and the account that
         brought each one are what the row has to tell them apart with before a room is picked. */
      dev('u1', 'Hue color lamp 1', 'unassigned', 'light', 'off', { supported_color_modes: ['hs'] }, 'Signify Netherlands B.V.', { model: 'Hue color lamp', entry: 'e-hue' }),
      dev('u2', 'Smart plug', 'unassigned', 'switch', 'off', {}, 'TP-Link Corporation Limited', { model: 'HS100' }),
      /* a Ring pathlight: a light and its motion sensor on one piece of hardware, one row on New devices (docs/units.md) */
      dev('u3', 'Garage Left Light Light', 'unassigned', 'light', 'off', { motion: 'u4' }, 'Ring', { hw: 'hw-ring-gl', hw_name: 'Garage Left Light', named_by_unit: true, model: 'Smart Lighting Pathlight', entry: 'e-ring' }),
      dev('u4', 'Garage Left Light Motion', 'unassigned', 'motion', 'off', {}, 'Ring', { hw: 'hw-ring-gl', hw_name: 'Garage Left Light', named_by_unit: true, model: 'Smart Lighting Pathlight', entry: 'e-ring' }),
    ] },
  ]
  /* SWITCHES=11 fills New devices with a bridge's worth of look-alike wall switches -- the moment
     naming by touch exists for, and the one that cannot be judged with two rows in the list. Their
     names are the ones the bridge actually gives them, addresses and all, because that is the problem. */
  const MESH = ['0004', '0005', '0006', '0008', '000a', '000b', '000e', '0010', '0011', '0014', '0016']
  const unassigned = rooms.find(r => r.id === 'unassigned')
  for (let i = 0; i < Number(env.SWITCHES || 0) && i < MESH.length; i++)
    unassigned.devices.push(dev(`mesh${MESH[i]}`, `Brilliant switch ${MESH[i]}`, 'unassigned', 'light', 'off', { brightness: 0, has_motion: true }, 'Brilliant', { model: 'Brilliant Smart Dimmer Switch' }))

  /* A press, which is the whole mechanism: a switch announcing itself because a human touched it.
     POST /press or /press/<id> makes one happen; PRESS=1 rotates through them on its own so the
     screen can just be watched. Mock only -- on a hub this is the driver's own state event. */
  let pressedId = null, pressedAt = 0
  function pressEvent() {
    if (env.PRESS === '1' && !pressedId) { pressedId = unassigned.devices[0]?.id; pressedAt = Date.now() / 1000 }
    if (!pressedId || Date.now() / 1000 - pressedAt > 45) return []
    return [{ ts: pressedAt, kind: 'state', subject: pressedId, old: 'off', new: 'on', source: 'device', detail: null }]
  }

  /* A BIGGER HOUSE, on a knob. QUIET=n adds n rooms with one lamp off in each, which is what a real
     thirteen-room house looks like of an evening -- and the shape the Rooms tab's arrangement is
     hardest to get right at, since it is mostly index. design/rooms/Long.dc.html. */
  for (let i = 0; i < Number(env.QUIET || 0); i++)
    rooms.splice(rooms.length - 1, 0, { id: `q${i}`, name: ['Theater', 'Basement', 'Main Workshop', 'Frontyard', 'Robin\u2019s Room', 'Pod', 'Ace\u2019s Room', 'Loft', 'Porch', 'Attic', 'Landing', 'Utility'][i] ?? `Room ${i}`,
      intent: 'unknown', set_by: null, hold_until: null, devices: [dev(`qd${i}`, 'Lamp', `q${i}`, 'light', 'off')] })

  // the pretend house runs with nothing behind it to serve a cover from, so it shows none rather than a broken one
  if (env.PRETEND === '1') delete rooms[0].devices.find(d => d.id === 'm1').attrs.entity_picture
  const home = { name: "Jordan's house", temp_unit: '°F', rooms }

  /* The words on a row's way out, in the shape brain/hub/things.py writes them: the panel draws these
     and invents none of them, so the mock has to speak the same sentences or the page reads wrong here
     and right in a house. */
  const out = (t, act, tail) => ({ do: 'Remove', act, to: t.id,
    ask: `Remove ${t.name} from the home? ${tail}`, yes: `Yes, remove ${t.name}`, no: 'Keep it' })
  const status = { driver: env.ENGINE === 'down' ? 'down' : 'ready', reason: env.ENGINE === 'down' ? 'This takes a minute or two. Nothing needs doing.' : '',
    version: 'v0.3.0',   // the build this mock is: the panel reloads itself when a status answers with another (store.ts, newBuild)
    screens: 2, setup_done: env.FRESH !== '1', owner: 'Jordan', home: "Jordan's house", location: true, rooms: 8, devices: 30, locked: env.LOCKED === '1',
    drivers: [
      { id: 'mqtt', name: 'Device messages', state: 'ready', text: 'Working', port: 1883 },
      { id: 'zigbee', name: 'Zigbee radio', state: 'ready', text: 'Plugged in', port: 8080 },
      { id: 'zwave', name: 'Z-Wave radio', state: 'off', text: 'Not plugged in. Plug a Z-Wave stick in and it starts on its own.', port: 3000 },
      { id: 'matter', name: 'Matter', state: 'ready', text: 'Working', port: 5580 },
      { id: 'ring', name: 'Ring', state: 'sign-in', text: 'Sign in once to bring in the alarm, cameras and sensors.', port: 55123 },
    ], problems: [] }
  /* A hub out of its box (FRESH=1), and what Start over leaves: nobody named, no code, no rooms, and the engine waiting
     for its first account. Only the few things it found on the network by itself are here, waiting in New devices.
     Every first-run answer is kept (firstRun below), so one run walks Welcome to Home the way a hub does. With
     NET=screen it starts on the Wi-Fi question and the engine waits for a network; with DRIVE=stick, on the drive. */
  /* The engine coming up, said on the stream as the brain says it (api.py, _set), since a screen waiting on Welcome
     only hears about it there. */
  function engine(driver, reason = '') { Object.assign(status, { driver, reason }); push({ type: 'status', status }) }
  function outOfTheBox() {
    rooms.splice(0, rooms.length, ...rooms.filter(r => r.id === 'unassigned'))
    home.name = 'Home'
    ambient.location = null
    Object.assign(status, { setup_done: false, owner: null, home: null, location: false, locked: false, handed_over: false,
                            rooms: 0, devices: unassigned?.devices.length ?? 0 })
  }
  /* What changed, in a house's words (docs/updates.md piece 4). Off unless asked for, so the panel's
     ordinary previews and the e2e run see the hub page exactly as they did before: WHATSNEW=1 puts the
     morning-after card on Home and the What's new row under This hub. */
  const releaseNotes = [
    { version: '0.3.0', what: ['Speakers remember how loud you had them.', 'The kitchen comes up on the wall faster after the hub restarts.'], details: 'Longer, for whoever goes looking.' },
    { version: '0.2.2', what: ['Blinds stop where you let go of them.'], details: '' },
  ]
  /* An update waiting, and one happening. UPDATE=ready puts the nudge on Home and the sheet under
     This hub; UPDATE=running walks the phases so the wait can be looked at -- the several minutes where
     the house still works and the panel says what is being downloaded, and then the stretch where the
     brain is gone and the overlay counts down. docs/updates.md, piece 6. */
  const waiting = { version: 'v0.3.1', sha: 'b'.repeat(40), when: new Date().toISOString(), title: 'Quieter mornings',
                    what: ['Speakers remember how loud you had them.', 'The kitchen comes up on the wall faster.'] }
  if (env.UPDATE) {
    status.update = { version: 'v0.3.0', commit: 'abc123def456', channel: 'release', latest: waiting, whats_new: null,
                      held: false, reached_us: true, available: true, offer: true, rejected: null, auto: true,
                      verified: true, checked: Date.now() / 1000, requested: env.UPDATE === 'running',
                      state: env.UPDATE === 'running' ? { state: 'running', started: Date.now() / 1000 } : null,
                      error: null, progress: null, seconds: 260, dark_seconds: 45 }
  }
  /* The phases, a few seconds apart, so the panel can be watched moving through them rather than
     described. The last one is dark on purpose: that is where the countdown takes over. */
  if (env.UPDATE === 'running') {
    const walk = [['checking', 'Checking this update is really ours.', false, 1],
                  ['fetching', 'Fetching the new version.', false, 2],
                  ['downloading', 'Downloading it.', false, 3],
                  ['restarting', 'Restarting the hub.', true, 4]]
    let i = 0
    const step = () => {
      const [phase, says, dark, n] = walk[i]
      status.update.progress = { phase, says, at: Date.now() / 1000, since: 0, dark, step: n, steps: 5, detail: null,
                                 moving: phase === 'restarting' ? ['brain', 'homeassistant'] : null,
                                 notices: phase === 'restarting' ? ['For about a minute the wall switches still work but the app doesn\u2019t.'] : [] }
      push({ type: 'status', status })     // the real brain tells the panel the moment the phase changes
      if (++i < walk.length) setTimeout(step, 6000)
    }
    setTimeout(step, 2000)
  }
  if (env.WHATSNEW === '1') {
    status.version = 'v0.3.0'
    status.update = { version: 'v0.3.0', commit: 'abc123def456', channel: 'release', latest: null, whats_new: releaseNotes[0],
                      available: false, offer: false, rejected: null, auto: true, verified: true,
                      checked: Date.now() / 1000, requested: false, state: null, error: null }
  }
  // who the house knows and who is in, for the household strip; PEOPLE=0 is a house with nobody set up
  const presence = env.PEOPLE === '0' || env.FRESH === '1'
    ? { somebody: null, since: null, source: null, people: [], alarm: null }
    : { somebody: true, since: Date.now() - 3600e3, source: 'people', people: [{ name: 'Jordan', home: true }, { name: 'Sam', home: false }, { name: 'Alex', home: true }], alarm: null }
  /* What is coming, the way a real hub shapes it (brain/hub/forecast.py). Built from the hour the
     panel is actually running in, so ?at= previews land in the middle of it rather than behind it:
     the afternoon warms, it rains from four until six, and it clears. FORECAST=0 takes it away, which
     is the house this panel still has to work on -- plenty of weather integrations serve none. */
  const forecastHours = () => {
    /* A real hub carries twelve hours from now (brain/hub/forecast.py). This carries thirty-six from
       MIDNIGHT instead, which is the one difference worth having: ?at= previews an hour of the day on
       the panel and the mock cannot see that query, so a forecast that started at the real clock would
       leave a preview of the evening with two rows and a preview of the morning with none. Starting at
       midnight means every hour anybody previews has a full row of hours after it. */
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0)
    const hour = h => {
      const t = Math.round(69 + 11 * Math.sin(((h % 24) - 9) / 24 * Math.PI * 2))   // coldest around three, warmest around three
      const wet = (h % 24) >= 16 && (h % 24) < 18                                    // it rains from four until six
      const night = (h % 24) < 6 || (h % 24) >= 20
      return { at: new Date(midnight.getTime() + h * 3600e3).toISOString(),
               condition: wet ? 'rainy' : night ? 'clear-night' : (h % 24) % 5 === 0 ? 'cloudy' : 'partlycloudy',
               temperature: t, rain: wet ? 80 : 10 }
    }
    /* and the curve is anchored to the house's own reading, so the row for the hour it is now says
       what the big number on the pane says. A mock whose forecast disagrees with its own weather by
       twenty degrees is a mock that makes every screenshot look like a bug. */
    const rows = Array.from({ length: 36 }, (_, h) => hour(h))
    const nowRow = rows[new Date().getHours()]
    const shift = 78 - nowRow.temperature
    return rows.map(r => ({ ...r, temperature: r.temperature + shift }))
  }
  const forecastDays = () => {
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0)
    const shape = [[0, 84, 61, 'rainy'], [1, 88, 64, 'sunny'], [2, 77, 59, 'partlycloudy'], [3, 79, 60, 'cloudy'], [4, 81, 62, 'sunny']]
    return shape.map(([d, hi, lo, c]) => ({ at: new Date(midnight.getTime() + d * 86400e3).toISOString(), condition: c, high: hi, low: lo, rain: c === 'rainy' ? 70 : 10 }))
  }
  const PLACES = [{ name: 'Cedar Falls, IA', lat: 42.53, lon: -92.45, tz: 'America/Chicago' },
                  { name: 'Cedar Rapids, IA', lat: 41.98, lon: -91.67, tz: 'America/Chicago' },
                  { name: 'Maple Grove, MN', lat: 45.07, lon: -93.46, tz: 'America/Chicago' }]
  const ambient = { location: { name: 'Cedar Falls, IA', lat: 42.53, lon: -92.45 }, weather: { id: 'w', condition: env.WX || 'partlycloudy', temperature: 78, unit: '°F', humidity: 48, wind_speed: 6, wind_unit: 'mph' },
    forecast: env.FORECAST === '0' ? null : { hourly: forecastHours(), daily: forecastDays() },
    look: { style: env.STYLE || 'sky', night: env.NIGHT || 'dim', feel: env.FEEL || 'nightfall', tone: env.TONE || 'follow', face: env.FACE || 'glass', layout: env.LAYOUT || 'auto', nav: env.NAV || 'auto' } }   // the default a fresh house gets; STYLE=clay FEEL=calm LAYOUT=rail TONE=pastel NAV=top FACE=paper start it somewhere else
  const backgroundRoute = roomBackgrounds(ambient, rooms, push)
  if (env.FRESH === '1') {
    outOfTheBox()
    const offline = /^(setup|screen)/.test(env.NET ?? '')
    Object.assign(status, offline ? { driver: 'down', reason: 'This takes a minute or two. Nothing needs doing.' } : { driver: 'fresh', reason: '' })
  }
  const scenes = { movie: [['light', 'off', {}], ['media', 'on', {}]], guests: [['light', 'on', {}]], asleep: [['light', 'off', {}], ['media', 'off', {}], ['lock', 'lock', {}]], empty: [['light', 'off', {}], ['media', 'pause', {}]], away: [['light', 'off', {}], ['media', 'off', {}], ['switch', 'off', {}], ['lock', 'lock', {}]] }
  const events = [
    { ts: now - 40, kind: 'state', subject: 'mo1', old: 'off', new: 'on', source: 'ha', detail: null },
    { ts: now - 300, kind: 'state', subject: 'm1', old: 'paused', new: 'playing', source: 'ha', detail: JSON.stringify({ media_title: 'The Bear' }) },
    { ts: now - 900, kind: 'intent', subject: 'living', old: 'occupied', new: 'movie', source: 'rule:evening-lights', detail: null },
    { ts: now - 1500, kind: 'state', subject: 'f1', old: 'unlocked', new: 'locked', source: 'ha', detail: null },
    { ts: now - 2400, kind: 'state', subject: 'k5', old: 'on', new: 'off', source: 'ha', detail: null },
    { ts: now - 5400, kind: 'state', subject: 'o2', old: 'on', new: 'unavailable', source: 'ha', detail: null },
  ]
  /* A day per device, so an opened pane has a foot and a sensor has a shape. The hub answers
     /events?subject=<id> from the same log; this is that answer, made up for one house.
     `hrs` is hours ago, and a row is [hours, kind, old, new, source, detail]. */
  const day = (id, rows) => rows.map(([hrs, kind, old, nw, source = 'ha', detail = null]) =>
    ({ ts: now - Math.round(hrs * 3600), kind, subject: id, old, new: nw, source, detail: detail && JSON.stringify(detail) }))
  /* a thermometer's day: a reading each time it moved, which is what the pane draws a line through */
  const temps = [[13, 64.2], [11.5, 65.8], [10, 68.1], [8.5, 71.4], [7, 74.9], [5.5, 77.2], [4.5, 78.0], [3, 76.6], [2, 75.1], [1, 74.2], [0.3, 73.4]]
  const perDevice = [
    ...day('l1', [[1.6, 'action', null, 'on', 'user', { brightness_pct: 35 }], [2.5, 'state', 'off', 'on'],
                  [6.2, 'state', 'on', 'off'], [12, 'state', 'off', 'on']]),
    ...day('l2', [[2.4, 'state', 'off', 'on'], [9, 'state', 'on', 'off']]),
    ...day('m1', [[0.6, 'action', null, 'play', 'user'], [5.6, 'state', 'playing', 'off']]),
    ...day('t1', [[1.1, 'action', null, 'set', 'user', { temperature: 71 }], [1.05, 'state', 'off', 'cool'],
                  [6.5, 'state', 'cool', 'off'], [12.7, 'action', null, 'set', 'user', { temperature: 70 }]]),
    ...day('c1', [[12.5, 'action', null, 'set', 'user', { position: 70 }], [12.55, 'state', 'closed', 'open'], [21.3, 'state', 'open', 'closed']]),
    ...day('f1', [[1.9, 'state', 'locked', 'unlocked'], [2.4, 'action', null, 'unlock', 'user'], [6.6, 'state', 'unlocked', 'locked'], [11.3, 'state', 'locked', 'unlocked']]),
    ...day('y1', [[0.03, 'state', 'streaming', 'recording'], [1.6, 'state', 'idle', 'recording'], [2.9, 'state', 'recording', 'idle'], [8.3, 'state', 'idle', 'recording']]),
    ...day('y2', [[5.2, 'state', 'cleaning', 'docked'], [7.4, 'action', null, 'start', 'user'], [7.35, 'state', 'docked', 'cleaning']]),
    ...day('b3', [[22, 'action', null, 'set', 'user', { percentage: 40 }], [22.1, 'state', 'off', 'on']]),
    ...day('k3', [[12.4, 'state', 'on', 'off'], [12.9, 'action', null, 'on for 30 min', 'user', { minutes: 30 }]]),
    /* motion through the day, which is the strip a sensor's pane is read for */
    ...day('mo1', [[0.4, 'state', 'on', 'off'], [0.45, 'state', 'off', 'on'], [1.2, 'state', 'on', 'off'],
                   [1.25, 'state', 'off', 'on'], [3.1, 'state', 'on', 'off'], [3.2, 'state', 'off', 'on'], [6.8, 'state', 'on', 'off'],
                   [6.9, 'state', 'off', 'on'], [11.4, 'state', 'on', 'off'], [11.5, 'state', 'off', 'on']]),
    ...day('k5', [[3.6, 'state', 'on', 'off'], [3.7, 'state', 'off', 'on'], [7.2, 'state', 'on', 'off'], [7.3, 'state', 'off', 'on'],
                  [11.1, 'state', 'on', 'off'], [11.2, 'state', 'off', 'on']]),
    ...day('te1', temps.map(([h, v], i) => [h, 'state', i ? String(temps[i - 1][1]) : null, String(v)])),
    ...day('k6', [[0.5, 'state', '49', '51'], [4, 'state', '54', '49'], [8, 'state', '47', '54']]),
  ]
  const removedRooms = {}   // what Bring it back needs, per room taken away
  const rules = { rules: [
    { id: 'evening-lights', name: 'Living room lights on at dusk', room: 'living', when: { sun: 'set', offset: -1200 }, then: { intent: 'movie' }, enabled: true },
    { id: 'kitchen-motion', name: 'Kitchen lights when someone walks in', room: 'kitchen', when: { motion: true }, if: [['sun', 'below', 0]], then: { intent: 'occupied' }, enabled: true },
    { id: 'bed-off', name: 'Bedroom off after 20 minutes of nothing', room: 'bedroom', when: { idle: 1200 }, then: { intent: 'empty' }, enabled: false },
    { id: 'backyard-evening', name: 'Backyard light on when someone is out there after dark', room: 'backyard', when: { motion: true }, then: { light: 'on' }, enabled: true },
    /* a household's own signal, so "Your own" on What the lights tell you has a row */
    { id: 'garage-open', name: 'Garage left open', room: 'kitchen', when: { device: 'g2', state: 'open', for: 600 }, then: { signal: 'end', end: 'out', rgb: [30, 107, 255] }, enabled: true },
  ], drafts: [], valid: true, errors: [], bedtime: { at: '22:30', set: false } }
  const why = [
    { ts: now - 900, kind: 'intent', subject: 'living', old: 'occupied', new: 'movie', source: 'rule:evening-lights', detail: JSON.stringify({ rule: 'evening-lights', when: { sun: 'set', offset: -1200 }, if: [] }) },
    { ts: now - 7200, kind: 'intent', subject: 'living', old: 'empty', new: 'occupied', source: 'panel', detail: null },
    /* the kitchen's hand-hold kept a routine out, which is the one time the room says so (design/room-head/, C).
       KEPT=0 is a hold that has not stopped anything yet. */
    ...(env.KEPT === '0' ? [] : [{ ts: now - 1200, kind: 'held', subject: 'k1', old: null, new: 'off', source: 'rule', detail: JSON.stringify({ rule: 'kitchen-idle', until: now + 4700, set_by: null }) }]),
  ]
  /* The one pairing session a hub can have. It is a clock, not a machine: a few seconds after the door
     opens something joins, and a second later it is a device in the house with no room. */
  let pairing = null
  const nest = { at: { signin: 4, done: 6 }[env.NEST] ?? 0, open: env.NEST !== 'shut', helper: env.NEST === 'helper', helping: null, wrong: false, signedAt: 0 }
  const STAT = env.PAIR === 'thermostat' || env.PAIR === 'thermostat-both'
  let tookFrom = null
  function pairStatus() {
    if (!pairing) return { state: 'idle' }
    if (pairing.state !== 'listening') return { ...pairing, at: undefined, joined: undefined }
    const on = (Date.now() - pairing.at) / 1000
    if (env.PAIR === 'none') {
      if (on > 12) { pairing = { state: 'closed', text: 'Nothing was added. Put the device in pairing mode and try again.' }; return pairing }
      return { state: 'listening', text: 'Listening. Put the device in pairing mode.', seconds_left: Math.round(12 - on) }
    }
    if (env.PAIR === 'pin' && on > 4 && pairing.needs !== null) {
      pairing.needs = 'pin'
      return { state: 'pin', needs: 'pin', text: 'It is a secured device and wants the 5-digit code on its sticker.' }
    }
    if (pairing.joined === undefined && on > 5 && env.PAIR !== 'wait') pairing.joined = Date.now()
    if (pairing.joined === undefined) return { state: 'listening', text: 'Listening. Put the device in pairing mode.', seconds_left: Math.round(240 - on) }
    if (Date.now() - pairing.joined < 2500) return { state: 'found', text: 'A device is joining… (Smart plug)', device: { id: 'new-plug', name: 'Smart plug' } }
    /* it is in: the house gains it, once, with no room of its own */
    if (STAT && !unassigned.devices.some(d => d.id === 'radio-new')) {
      /* PAIR=thermostat: the living room's thermostat came off the wall a few minutes ago and stopped answering, and
         a new one joins by its code (design/matter-thermostat/, C). PAIR=thermostat-both: the old one still answers. */
      const old = deviceById('t1')
      if (old && env.PAIR === 'thermostat') { old.state = 'unavailable'; old.since = Date.now() / 1000 - 20 * 60; push({ type: 'device', device: old }) }
      const d = dev('radio-new', 'Smart Thermostat', 'unassigned', 'climate', 'heat', { current_temperature: 69, temperature: 70, hvac_action: 'heating', hvac_modes: ['heat', 'cool', 'off'] })
      unassigned.devices.push(d)
      push({ type: 'device', device: d })
    }
    if (!unassigned.devices.some(d => d.id === 'radio-new')) {
      const d = dev('radio-new', 'Smart plug', 'unassigned', 'plug', 'off', {})
      unassigned.devices.push(d)
      push({ type: 'device', device: d })
    }
    pairing = { state: 'done', text: 'A plug was added.', device: { id: 'new-plug', name: 'Smart plug' } }
    return pairing
  }

  const discovered = env.FOUND === '0' ? [] : [{ flow_id: 'f1', handler: 'sonos', kind: 'speaker', title: 'Sonos Roam', source: 'zeroconf' }, { flow_id: 'f2', handler: 'cast', kind: 'tv', title: 'Chromecast (Den)', source: 'zeroconf' }]
  // NEEDSLOOK=1 gives Home its quiet list. Every line is a job: it says what can be done about it in `acts`,
  // and a fault gathers what went quiet behind it in `with` -- one dead radio is one line and not seven.
  // The shape here is the shape a real house was showing: a radio down, and everything on it gone with it.
  const quietOnes = [
    { id: 'l4', name: 'Front door', where: 'Hall · a lock' },
    { id: 'l5', name: 'Dimmer', where: 'Living room · a light' },
    { id: 'l6', name: 'Home Theater Light', where: 'Den · a light' },
    { id: 'l7', name: 'Cedar Falls Alarm Siren', where: 'Hall · a plug' },
    { id: 'l8', name: 'Porch light', where: 'Porch · a light' },
    { id: 'l9', name: 'Garage sensor', where: 'Garage · a plug' },
  ]
  /* The brain's way of saying a problem (brain/hub/messages.py, design/words-band-messages/, B): the thing, its state,
     the sentence under them, and the whole as one line. */
  const said = (head, state, sub = '') => ({ head, state, sub, text: `${head}: ${state[0].toLowerCase()}${state.slice(1)}.${sub ? ' ' + sub : ''}` })
  const notes = env.NEEDSLOOK ? [
    { kind: 'driver', subject: 'nest', since: null, ...said('Google Nest (home-hub)', 'Needs you to sign in', 'Its devices don’t update until you do.'), with: [],
      acts: [{ do: 'Sign in again', act: 'flow', to: 'r1' }] },
    { kind: 'driver', subject: 'zwave', since: null, ...said('Z-Wave radio', 'Stopped', 'It couldn’t connect.'), with: quietOnes,
      acts: [{ do: 'Try again', act: 'part', to: 'zwave' }] },
    { kind: 'driver', subject: 'e-hue', since: null, ...said('Hue bridge', 'Couldn’t connect', 'It said: no route to host.'), with: [],
      acts: [{ do: 'Try again', act: 'entry', to: 'e-hue' }] },
    { kind: 'offline', subject: 'l1', name: 'Bedroom TV', where: 'Bedroom · a speaker', since: now - 86400 * 9,
      ...said('Bedroom TV', 'Not answering since Sep 6'),
      acts: [{ do: 'Check again', act: 'check', to: 'l1' },
             { do: "It's gone, remove it", act: 'forget', to: 'l1', yes: 'Yes, remove Bedroom TV',
               ask: 'Remove Bedroom TV from the home? It comes off the account that brought it.' }] },
    // A bridge that never came back (docs/network.md, piece 6). The recovery is a walk to a socket, so
    // it is in the sentence; the one button is the only thing the panel can actually perform.
    { kind: 'bridge', subject: 'c8ebba', name: 'The Hallway bridge', where: 'Hallway', since: now - 86400,
      ...said('The Hallway bridge', 'Not answering since the Wi‑Fi changed to Downstairs', 'Its switches still work, but the hub can’t see them. Plug it into the hub for a minute to fix it.'),
      acts: [{ do: 'It’s gone, remove it', act: 'bridge', to: 'c8ebba', yes: 'Yes, remove it', no: 'Keep it',
               ask: 'Remove the Hallway bridge? Its switches stop showing here, but they still work.' }] },
    { kind: 'storage', subject: null, since: null, acts: [], ...said('The hub', 'Storage nearly full', '35.5 GB left.') },
  ] : []
  // HEALED=1: the hub has had to start Messages itself for the third time this week (healed.py,
  // design/healed/ direction C). Once is a line on What happened and nothing here; this is the repeat.
  if (env.HEALED === '1') notes.push({ kind: 'healed', subject: null, since: now - 3600,
    ...said('The hub', 'Lost power 3 times this week', 'Each time, Messages didn’t start again by itself.'),
    more: "A power cut can wear out the hub's memory card. A backup now means nothing is lost if it goes.",
    acts: [{ do: 'Back up', act: 'backup', to: null }] })
  // NEEDSLOOK=many: a house where a lot has gone quiet with nothing in common, for the fold on the page.
  if (env.NEEDSLOOK === 'many') {
    for (const q of quietOnes.concat(quietOnes.map(q => ({ ...q, id: q.id + 'b', name: q.name + ' 2' })))) {
      notes.splice(-1, 0, { kind: 'offline', subject: q.id, name: q.name, where: q.where, since: now - 86400,
        ...said(q.name, 'Not answering since yesterday'),
        acts: [{ do: 'Check again', act: 'check', to: q.id },
               { do: "It's gone, remove it", act: 'forget', to: q.id, yes: `Yes, remove ${q.name}`,
                 ask: `Remove ${q.name} from the home? It comes off the account that brought it.` }] })
    }
  }
  // the sign-in conversation behind that first line: HA asks for the password again, nothing else
  const signIn = { type: 'form', flow_id: 'r1', handler: 'nest', kind: 'Google Nest', step_id: 'reauth_confirm',
    hint: 'Google signed this hub out. Signing in again brings the cameras, doorbell and thermostat back.',
    fields: [{ name: 'password', label: 'Password', kind: 'password', required: true }] }
  const catalog = [{ domain: 'hue', name: 'Philips Hue', brand: 'Philips', local: true }, { domain: 'nest', name: 'Google Nest', brand: 'Google', local: false }, { domain: 'ring', name: 'Ring', local: false }, { domain: 'tplink', name: 'TP-Link Kasa', local: true }]

  // A picture for cameras and album art: a soft gradient, so tiles look occupied.
  const pic = (a, b) => `<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='640' height='360' fill='url(#g)'/><ellipse cx='420' cy='300' rx='300' ry='90' fill='rgba(0,0,0,.25)'/></svg>`
  const PICS = { f2: pic('#3b4a5c', '#1b2230'), g1: pic('#2f2a26', '#14110f'), y1: pic('#2c4a2f', '#111a12'), m1: pic('#7a3b2a', '#2a1410'), s1: pic('#5b97c4', '#1b3550') }

  const started = Date.now()      // the mock's frames are as old as the mock, bar the one that is deliberately stale

  /* NAMES=plain: the same house with made-up names in place of a real show, its service and the brands on the cards,
     for pictures that go somewhere public (site/shots.mjs). A real house shows its own names; a page we publish must not
     show somebody else's. */
  const PRETEND = env.PRETEND === '1'
  const station = (id, name) => ({ uri: `radiobrowser://radio/${id}`, name, kind: 'radio', by: null, art: null })
  const MUSIC_SHELF = {
    again_by_room: { living: [{ uri: 'library://playlist/7', name: 'Dinner', kind: 'playlist', by: "Jordan's playlist", art: null }, station('jazz', 'Late-night jazz')],
                     kitchen: [station('jazz', 'Late-night jazz'), station('news', 'Morning news')] },
    again: [{ uri: 'library://playlist/7', name: 'Dinner', kind: 'playlist', by: "Jordan's playlist", art: null }, station('jazz', 'Late-night jazz')],
    radio: [station('jazz', 'Late-night jazz'), station('news', 'Morning news'), station('classical', 'Classical'), station('soul', 'Soul and funk')],
  }
  const PLAIN = env.NAMES === 'plain' || PRETEND ? [['The Bear', 'Harbor Lights'], ['Disney+', 'Streaming'], ['Philips Hue bridge', 'Light bridge'],
    ['Philips Hue', 'Brightway'], ['Sonos Roam', 'Kitchen speaker'], ['Sonos', 'Speaker'], ['Chromecast (Den)', 'Den TV'],
    ['Blue in Green', 'Late Light'], ['Miles Davis', 'The Quiet Hours']] : []
  /* PRETEND=1 goes further, because the pretend house is the panel itself in front of anybody: no maker, account or
     product of somebody else's is named on it at all (design/site/, THE PICTURES). */
  if (PRETEND) PLAIN.push(['Philips', 'Brightway'], ['Signify Netherlands B.V.', 'Brightway Lighting'], ['Hue color lamp', 'Color lamp'], ['Hue bridge', 'Light bridge'],
    ['Chromecast', 'Streamer'], ['Google Nest', 'Hearth'], ['Google', 'Hearth'], ['Nest', 'Hearth'], ['Ring', 'Bellwise'],
    ['TP-Link Kasa', 'Plugwell'], ['TP-Link Corporation Limited', 'Plugwell'], ['TP-Link', 'Plugwell'], ['HS100', 'P100'],
    ['Samsung', 'Kelvara'], ['Hunter', 'Breezely'], ['IKEA', 'Northwood'], ['Tesla Wall Connector', 'Wall charger'],
    ['Wall Connector', 'Wall charger'], ['Tesla', 'Voltline'], ['Brilliant', 'Switchwell'], ['Apple Home', 'Another app'])
  const plain = (text) => PLAIN.reduce((t, [from, to]) => t.replaceAll(from, to), text)
  const json = (res, body) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(plain(JSON.stringify(body))) }

  /* What this house shares, and who holds it. The door is open while nothing holds it yet (a bridge
     waiting to be scanned) or for five minutes after Add an app. */
  const share = {
    on: !!env.SHARED,
    kinds: ['light', 'switch', 'appliance'],
    locks: false,
    offer: ['light', 'switch', 'appliance'],
    holders: env.SHARED === 'held' ? [{ index: 1, name: 'Apple Home' }] : [],
    opened: 0,
    left_out: [],
    stopped: false,   // SHARED=stopped, or POST {stopped:true}: the bridge container is not there
  }
  /* Three of the house's own things for the map at the top of the Share page, with the ids the pane
     posts so that keeping one home takes it out of the picture here too. */
  const SAMPLE = [
    { id: 'k1', name: 'Kitchen lights', kind: 'light' },
    { id: 'l1', name: 'Ceiling light', kind: 'light' },
    { id: 'kettle', name: 'Kettle', kind: 'switch' },
  ]
  function shareState() {
    const left = share.opened ? Math.max(0, Math.round((share.opened + 300000 - Date.now()) / 1000)) : 0
    const waiting = share.on && !share.stopped && !share.holders.length
    return {
      ready: true, on: share.on, kinds: share.kinds, locks: share.locks, offer: share.offer,
      shared: share.on ? Math.max(0, share.kinds.length * 3 - share.left_out.length) : 0, candidates: share.kinds.length * 3,
      left_out: share.left_out, left_out_now: share.on ? share.left_out.length : 0, holders: share.holders,
      // Filtered by what is kept home, the way the brain's own preview is: it comes off candidates(),
      // so a lamp left out is absent from the picture for the same reason it is absent from the list.
      preview: SAMPLE.filter(d => !share.left_out.includes(d.id) && share.kinds.includes(d.kind))
        .slice(0, 3).map(({ name, kind }) => ({ name, kind })),
      open: share.on && !share.stopped && (waiting || left > 0),
      seconds_left: share.holders.length ? left : null,
      code: share.on && (waiting || left > 0) ? '0033-033-8072' : null,
      bridge: { running: share.on && !share.stopped, commissioned: !!share.holders.length, stale: !!share.stopped, error: null },
    }
  }
  /* Away from home (brain/hub/address.py; design/one-address/, B). Offered unless OUTSIDE=closed, by hand with
     OUTSIDE=hand; OUTSIDE=named starts the house with it on. Asked for on People, it is carried six seconds later,
     as if a phone had paid. The name is the hub's own, made up, and never on a screen. */
  const mockAddress = { house: null, claimedAt: 0, want: 'on' }
  const mockAwayOffer = () => env.OUTSIDE === 'closed' ? { open: false, price: null, pay: null } : env.OUTSIDE === 'hand' ? { open: true, price: null, pay: null, by_hand: true } : { open: true, price: '$3 a month', pay: 'https://pay.example/start' }
  const mockCarried = () => !!mockAddress.house && Date.now() - mockAddress.claimedAt > 6000
  function mockAway() {
    if (env.OUTSIDE === 'named' && !mockAddress.house) Object.assign(mockAddress, { house: 'h-7f3k2qmx', claimedAt: Date.now() - 60000 })
    const offer = mockAwayOffer()
    if (!mockAddress.house) return { offer, house: null }
    const carried = mockCarried()
    return { offer, house: mockAddress.house, address: `${mockAddress.house}.elyir.app`, want: mockAddress.want, on: carried, waiting: false, carried, held_until: null, entitled_until: carried ? Date.UTC(2027, 9, 1) / 1000 : null,
      paid: carried && offer.pay ? { payer: 't•••i@example.com', price: '$3 a month', paid_until: Date.UTC(2026, 10, 1) / 1000, cancels: false } : null }
  }
  const appAsk = { looks: 0, withdrawn: false }
  let mockTells = { urgent: true, look: true, kinds: { door_open: true, door_unlocked: true, garage_open: true, doorbell: false, smoke: true, water: true } }
  const phones = { phones: [
    { id: 'w', name: 'This wall', kind: 'wall', joined: now - 86400 * 30, expires: null, remote: false, last_seen: now, how: 'setup', me: true },
    { id: 'p1', name: "Jordan's iPhone", kind: 'phone', joined: now - 86400 * 20, expires: null, remote: false, last_seen: now - 3600, how: 'code', me: false, push: false },
    { id: 'p2', name: "Robin's Android phone", kind: 'phone', joined: now - 3600, expires: now + 86400 * 2, remote: false, last_seen: now - 600, how: 'wall', me: false, push: true },
  ], asks: env.ASK ? [{ id: 'a1', name: "Sam's iPhone", kind: 'phone', asked: now - 30 }] : [] }
  /* The house on an Elyir account (design/account-signin/, B). ELYIR=1 puts it on one, with a phone that came in
     with an account a few minutes ago; without it the house is on none, as every house is until somebody adds it. */
  const elyir = env.ELYIR ? { linked: true, checked: now, members: [
    { email: 'jordan@example.com', role: 'owner', place: 'anywhere', state: 'member' },
    { email: 'robin@example.com', role: 'change', place: 'home', state: 'member' },
    { email: 'sam@example.com', role: 'use', place: 'home', state: 'invited', invited_by: 'Jordan' },
  ] } : { linked: false, members: [] }
  if (env.ELYIR) phones.phones.push({ id: 'p3', name: "Sam's iPhone", kind: 'phone', joined: now - 240, expires: null, remote: false,
    last_seen: now - 60, how: 'account', me: false, push: false, account: { email: 'sam@example.com', role: 'use' } })

  /* ---------- a bridge being set up ----------
     The real brain watches a thing on a cable; this walks a clock, so the sheet can be seen moving.
     BRIDGE=cable starts at the knock and runs the whole way; the other values pin one moment. */
  const BRIDGE = env.BRIDGE || ''
  /* Bridges running older software than the house ships (docs/puck-updates.md). BEHIND=1 is one the hub
     can name by its room, BEHIND=2 two of them, BEHIND=anon one it cannot honestly place. */
  const BEHIND = {
    '1': [{ chip: 'c8ebba', room: 'Hallway', fw: '0.2.0', latest: '0.3.1', online: true }],
    '2': [{ chip: 'c8ebba', room: 'Hallway', fw: '0.2.0', latest: '0.3.1', online: true },
          { chip: 'f4a9f3', room: 'Landing', fw: '0.2.0', latest: '0.3.1', online: false }],
    anon: [{ chip: 'c8ebba', room: null, fw: '0.2.0', latest: '0.3.1', online: true }],
  }[env.BEHIND || ''] || []
  /* BRIDGES=1 is a house that already HAS a bridge and is not busy -- which is the normal case, and the
     one that puts the Wall switch door on the Add screen. WAITING=1 is a new switch sitting there
     unprovisioned, which is what that door then has something to say about. */
  /* The switches the pretend house lets in, by address: the first waiting one is 0020 and starts everything over;
     the next one let in while it is being set up (the other end of a pair) is 0021. */
  const SWITCHES = new Map(), joinedUuids = new Set()
  const freshSwitch = () => ({ light: null, dims: null, can_dim: null, partner: null, walkin: 'nothing' })
  const switchAt = addr => {
    if (!SWITCHES.has(addr)) SWITCHES.set(addr, { id: addr === '0020' ? 'mesh-new' : `mesh-new-${addr}`, st: freshSwitch() })
    return SWITCHES.get(addr)
  }
  const deviceOf = id => rooms.flatMap(r => r.devices).find(x => x.id === id)
  /* Two switches for one light are one light (design/switch-pair/, B), as hub/model.py does it: the end
     with no light leaves its room, and the light's own screen lists both with what each last saw. */
  const foldPairs = () => {
    for (const [, v] of SWITCHES) {
      if (v.st.light !== false || !v.st.partner) continue
      const from = rooms.find(r => r.devices.some(x => x.id === v.id))
      if (from) { from.devices.splice(from.devices.findIndex(x => x.id === v.id), 1); push({ type: 'home', home }) }
    }
  }
  const pairRows = addr => {
    const st = switchAt(addr).st
    if (!st.partner) return []
    return [addr, st.partner].sort((a, b) => (switchAt(a).st.light === false) - (switchAt(b).st.light === false)).map(a => {
      const light = switchAt(a).st.light !== false
      return { switch: a, light, name: switchAt(a).st.name ?? null, sees: light ? 'now' : 'before', since: light ? Date.now() / 1000 - 40 : Date.now() / 1000 - 38 * 60 }
    })
  }
  const HAVE = { bridges: Number(env.BRIDGES || (env.BRIDGE ? 1 : 0)), waiting: Number(env.WAITING || 0) }
  let bridgeAt = 0                      // when "yes, that's mine" was pressed; 0 = still knocking
  let bridgePinned = null               // set by dismiss/placed, or by a pinned BRIDGE value
  function bridgeNow() { return { ...HAVE, ...job() } }
  function job() {
    if (!BRIDGE) return { state: 'none' }
    if (bridgePinned) return bridgePinned === 'ready'
      ? { state: 'ready', how: 'cable', switches: 11, unplaced: 8 }
      : { state: 'none' }
    if (BRIDGE !== 'cable' && !bridgeAt) {   // a pinned moment, until something moves it on
      return {
        knocking: { state: 'knocking', how: 'air' },
        working: { state: 'working', how: 'cable', step: 'keys' },
        placing: { state: 'placing', how: 'cable', switches: 11, signal: 'strong' },
        ready: { state: 'ready', how: 'cable', switches: 11, unplaced: 8 },
        // The two shapes of the same question. BRIDGE=wifi is a hub on a cable, which has to be told
        // the whole thing; BRIDGE=wifi-known is a hub standing on the network, which knows the name and
        // wants only the password -- the common case, and the one that used to ask for both.
        wifi: { state: 'failed', how: 'cable', needs: 'wifi',
                text: 'The hub does not know your Wi\u2011Fi yet \u2014 it is on a cable itself. Tell it once, under This hub, and every bridge after this one just works.' },
        'wifi-known': { state: 'failed', how: 'cable', needs: 'wifi', ssid: 'Bluebell',
                        text: 'The hub is on Bluebell. It needs the password for it once \u2014 then this bridge, and every one after it, just works.' },
        failed: { state: 'failed', how: 'cable', text: 'The bridge stopped answering halfway through. Unplug it, plug it back into the hub, and it will pick up where it left off.' },
      }[BRIDGE] ?? { state: 'none' }
    }
    if (!bridgeAt) return { state: 'knocking', how: 'cable' }
    const t = (Date.now() - bridgeAt) / 1000
    if (t < 4) return { state: 'working', how: 'cable', step: 'software' }
    if (t < 8) return { state: 'working', how: 'cable', step: 'wifi' }
    if (t < 12) return { state: 'working', how: 'cable', step: 'keys' }
    /* the walk: nothing heard at first, then a switch or two, then the lot */
    const heard = t < 16 ? 0 : t < 20 ? 2 : 11
    if (t < 24) return { state: 'placing', how: 'cable', switches: heard, signal: heard ? (heard > 4 ? 'strong' : 'weak') : 'none' }
    return { state: 'ready', how: 'cable', switches: 11, unplaced: 8 }
  }

  /* the last resort when there is no brain venv to draw with: a code-shaped picture that decodes to
     nothing. It is honest about being a picture only in this name. */
  const FAKE_QR = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 29 29'><rect width='29' height='29' fill='#fff'/><path d='M2 2h7v7H2zM3 3v5h5V3zM4 4h3v3H4zM20 2h7v7h-7zM21 3v5h5V3zM22 4h3v3h-3zM2 20h7v7H2zM3 21v5h5v-5zM4 22h3v3H4zM11 2h2v2h-2zM14 3h2v2h-2zM11 6h3v2h-3zM16 7h2v2h-2zM2 11h2v2H2zM5 12h2v2H5zM8 11h2v3H8zM11 10h2v3h-2zM14 11h3v2h-3zM18 10h2v3h-2zM21 11h2v2h-2zM24 12h3v2h-3zM3 15h3v2H3zM7 16h2v2H7zM11 14h2v3h-2zM14 15h2v3h-2zM17 14h3v2h-3zM21 15h2v3h-2zM24 16h3v2h-3zM11 19h2v2h-2zM14 20h3v2h-3zM18 19h2v3h-2zM21 20h2v2h-2zM24 19h3v3h-3zM11 23h3v2h-3zM15 24h2v3h-2zM18 23h3v2h-3zM22 24h2v2h-2zM25 23h2v4h-2z'/></svg>`

  /* The strips this house has. `device` is the hub's own id for the hardware, which is how a light
     pane knows the light it is drawing IS one of these. OUT HERE, not inside the handler: a strip
     being walked has to remember where it got to between requests, and everything declared in there
     is built again for every one of them. */
  const strips = [{ id: 's-cabinet', online: true, count: 180, order: 'grb', device: 'hw-strip-1', was: null }]

  /* WHAT THE LIGHTS TELL YOU (brain/hub/signals.py, design/signal/). The house's four and the try that
     runs on one of them. Nothing here talks to a strip: "Show me now" answers after a beat as the brain
     does when every light says it started, and "Wait for the real thing" plays the chain out on a timer
     -- arriving passes, leaving breaks at the drive's motion sensor, which is the failure the Walked
     board draws, so both reports can be looked at without a house. */
  const sig = {
    on: { arriving: true, leaving: true, open: false, done: false },
    ends: {},
    trying: null,
  }
  const sigRows = () => [
    { id: 'arriving', name: 'Someone\u2019s arriving', kind: 'way', toward: 'house', rgb: [255, 138, 0], on: sig.on.arriving, available: true, lights: ['Under-cabinet strip'], hint: 'Under-cabinet strip shows the way in \u00b7 after dark' },
    { id: 'leaving', name: 'Someone\u2019s leaving', kind: 'way', toward: 'out', rgb: [30, 107, 255], on: sig.on.leaving, available: true, lights: ['Under-cabinet strip'], hint: 'Under-cabinet strip shows the way out \u00b7 after dark' },
    { id: 'open', name: 'A door\u2019s been left open', kind: 'call', rgb: [255, 42, 74], on: sig.on.open, available: true, lights: ['Under-cabinet strip'], hint: 'Lights in the room it opens off, until it is shut' },
    { id: 'done', name: 'Something\u2019s nearly done', kind: 'fill', rgb: [0, 208, 106], on: false, available: false, lights: [], hint: 'Nothing in this home says how far along it is yet' },
  ]
  const sigOwn = () => rules.rules.filter(r => [].concat(r.then).some(t => t && 'signal' in t)).map(r => {
    const t = [].concat(r.then).find(x => 'signal' in x)
    return { id: r.id, key: `rule:${r.id}`, name: r.name, kind: t.signal, toward: t.toward ?? null, rgb: t.rgb ?? [255, 138, 0], on: r.enabled !== false }
  })
  const sigPage = () => ({ meanings: sigRows(), own: sigOwn(), strips: strips.map(s => ({ id: s.id, online: s.online, house_end: sig.ends[s.id] ?? null, device: s.device })), trying: sig.trying })
  const sigNudge = () => push({ type: 'signals', trying: sig.trying && { of: sig.trying.of, name: sig.trying.name, state: sig.trying.state, ends: sig.trying.ends } })
  function sigStep(key, state, text, sub) {
    const w = sig.trying; if (!w) return
    const row = { key, state, text, ...(sub ? { sub } : {}), ...(state === 'ok' ? { at: Date.now() / 1000 } : {}) }
    const i = w.steps.findIndex(s => s.key === key); if (i >= 0) w.steps[i] = row; else w.steps.push(row)
  }
  function sigTry(of, how) {
    const row = [...sigRows(), ...sigOwn().map(o => ({ ...o, id: o.key }))].find(r => r.id === of)
    const now = Date.now() / 1000, id = Math.random().toString(16).slice(2, 10)
    sig.trying = { id, of, name: row?.name ?? of, how, state: how === 'now' ? 'running' : 'watching', started: now, ends: now + (how === 'now' ? 0 : 600), steps: [] }
    const light = of === 'leaving' ? 'Under-cabinet strip showed the way out' : of === 'arriving' ? 'Under-cabinet strip showed the way in' : 'Under-cabinet strip'
    const end = ok => { if (sig.trying?.id !== id) return; Object.assign(sig.trying, { state: ok ? 'passed' : 'failed', ended: Date.now() / 1000 }); sigNudge() }
    if (how === 'now') {
      sigStep('decide', 'ok', 'Shown now, whatever the time', '\u201cAfter dark\u201d and every other condition set aside while you try.')
      sigStep('light:k2', 'wait', light)
      setTimeout(() => { sigStep('light:k2', 'ok', light, 'Answered in 0.2 s'); end(true) }, 700)
      return sig.trying
    }
    sigStep('heard', 'wait', of === 'leaving' ? 'Somebody moves by a door where you come in, then it opens' : 'A door or gate where you come in opens, or a phone comes home')
    sigStep('decide', 'wait', of === 'leaving' ? 'Counted as leaving' : 'Counted as arriving')
    sigStep('light:k2', 'wait', 'Under-cabinet strip')
    setTimeout(() => {
      if (sig.trying?.id !== id) return
      sigStep('heard', 'ok', 'Back door opened'); sigNudge()
      setTimeout(() => {
        if (sig.trying?.id !== id) return
        if (of === 'leaving') {
          sigStep('decide', 'no', 'The hub decided: arriving', 'Because Back door opened with nobody moving by it first. Going out is motion by the door, then the door. Kitchen motion was last heard from 3 days ago. Its battery is the likely reason.')
          return end(false)
        }
        sigStep('decide', 'ok', `The hub decided: ${of === 'open' ? 'left open' : 'arriving'}`, 'Because Back door opened with nobody moving by it first.')
        sigStep('light:k2', 'ok', light, 'Answered in 0.2 s'); end(true)
      }, 1500)
    }, 5000)
    return sig.trying
  }

  function route(req, res) {
    const url = new URL(req.url, 'http://x')
    const p = url.pathname
    /* The Houses app's dev server (app/houses, on 5174) calls this mock across origins, the way the app calls a house
       across names: answered for that one origin, as across_names answers home.elyir.com. */
    if (req.headers.origin === 'http://localhost:5174') {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin')
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Hub-Code', 'Access-Control-Max-Age': '600' })
        return res.end()
      }
    }
    if (printersRoute(req, res, p, env)) return    // 3D printers, only for a page that asked for them: mock/printers.mjs
    if (powerRoute(req, res, p, env)) return       // a Tesla gateway, the same way: mock/power.mjs
    if (backgroundRoute(req, res, p)) return
    if (photosRoute(req, res, p, env)) return      // the photos a resting TV shows: mock/photos.mjs
    if (momentsRoute(req, res, p, url, env)) return   // what the cameras saw: mock/moments.mjs
    if (recordRoute(req, res, p, env)) return      // turning recording on: mock/moments.mjs
    if (developerRoute(req, res, p)) return        // For working on the hub, ?dev= on the page: mock/developer.mjs
    if (p === '/setup/status') return json(res, developerStatus(req, status))
    if (p === '/update/notes') return json(res, { notes: releaseNotes[0], history: releaseNotes })
    /* Install: on a hub the brain restarts and comes back as the next build, and the page follows it
       (store.ts, newBuild). The mock only takes the request; the e2e speaks the new version itself. */
    if (p === '/update' && req.method === 'POST') { if (status.update) status.update.requested = true; return json(res, status.update ?? {}) }
    if (p === '/update/check' && req.method === 'POST') { if (status.update) status.update.checked = Date.now() / 1000; return json(res, status.update ?? {}) }
    if (p === '/update/notes/seen' && req.method === 'POST') { if (status.update) status.update.whats_new = null; return json(res, status.update ?? {}) }
    /* Turning it off and on again. The sheet's every word is the brain's, so the mock has to speak them
       or This hub previews a blank question. RESTART=weary shows the rung that has stopped helping, and
       the POST answers and does nothing: the panel's overlay is the thing being looked at here. */
    /* What installing would cost, in this house. Half of it is the restart sheet's answer to the same
       question, and the mock says it the same way for the same reason: This hub would otherwise
       preview a blank question. */
    if (p === '/update/ask') {
      const secs = status.update?.seconds ?? 300, dark = status.update?.dark_seconds ?? 60
      return json(res, {
        version: waiting.version, title: `Install ${waiting.version}?`, yes: 'Install it', what: waiting.what,
        seconds: secs, how_long: `about ${Math.round(secs / 60)} minutes`,
        dark_seconds: dark, dark_how_long: `about ${Math.round(dark / 10) * 10} seconds`,
        keeps: 'Lights and switches keep working, and so does everything else while it downloads.',
        stops: ['Motion lights and schedules pause.'], flight: [], blocked: null,
        warn: env.UPDATE === 'away' ? 'Nobody is home if it doesn\u2019t come back. The hub puts the old version back by itself, but it can\u2019t be reached for a few minutes while it does.' : null,
        auto: true,
      })
    }
    if (p === '/restart' && req.method !== 'POST') {
      /* RESTART=again: somebody did a full restart ten minutes ago and is back at the door, so the door offers
         the machine with the full one beside it (design/restart/, A). OWED=update|change: the machine has a
         change waiting for it to start again, and the row says so. Either can also ride on the page's own address,
         ?restart=again or ?owed=update, read off the Referer the way mock/developer.mjs reads ?dev=. */
      let ref = new URLSearchParams()
      try { ref = new URL(req.headers?.referer || '').searchParams } catch { /* no page behind it */ }
      const knob = (k) => ref.get(k.toLowerCase()) || env[k]
      const again = knob('RESTART') === 'again'
      const rung = url.searchParams.get('rung') || (again ? 'machine' : 'hub')
      const secs = { hub: 30, everything: 120, machine: 180 }[rung] ?? 30
      const weary = knob('RESTART') === 'weary'
      const door = !url.searchParams.get('rung') && again
      const OWED = knob('OWED')
      const owed = OWED ? { why: OWED, text: OWED === 'change' ? 'The hub needs to restart to finish a change to how it\u2019s set up.' : 'The hub needs to restart to finish an update.',
        more: 'It powers off and on, which takes about 3 minutes. Switches on the wall keep working. If you leave it, it does this by itself tonight at 3:12 AM.' } : null
      return json(res, {
        again: door ? 'You did a full restart 10 minutes ago. If something\u2019s still stuck, powering it off and on starts it fresh, radios included.' : null,
        smaller: door ? { rung: 'everything', yes: 'Full restart again' } : null, owed,
        rung, title: { hub: 'Restart the hub?', everything: 'Full restart?', machine: 'Power the hub off and on?' }[rung],
        yes: { hub: 'Quick restart', everything: 'Full restart', machine: 'Power off and on' }[rung],
        keeps: rung === 'hub' ? 'Lights and switches keep working.' : 'Switches on the wall keep working.',
        stops: rung === 'hub' ? ['Motion lights and schedules pause.'] : ['Everything the hub talks to goes quiet until it\u2019s back \u2014 lights, sensors and the radios.'],
        flight: [], seconds: secs, how_long: secs < 90 ? `about ${secs} seconds` : `about ${Math.round(secs / 60)} minutes`,
        blocked: null, busy: false, lately: weary ? 3 : 0,
        harder: weary ? (rung === 'hub' ? 'everything' : 'machine') : null,
        weary: weary ? 'The hub has restarted 3 times in the past hour. Something is wrong that restarting isn\u2019t fixing.' : null,
        warn: null, may: true,
      })
    }
    if (p === '/restart' && req.method === 'POST') return json(res, { rung: 'hub', seconds: 30, how_long: 'about 30 seconds' })
    // the household's answer to whether two speakers are one pair (design/speaker-pair/, B), kept on both as the brain does
    if (p === '/speakers/pair' && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      const [x, y] = (b.speakers || []).map(id => home.rooms.flatMap(r => r.devices).find(d => d.id === id))
      if (!x || !y) return json(res, { detail: 'Those speakers are no longer here.' }, 404)
      for (const [d, o] of [[x, y], [y, x]]) { delete d.attrs.pair; delete d.attrs.apart; if (b.pair) d.attrs.pair = o.id; else d.attrs.apart = [o.id]; push({ type: 'device', device: d }) }
      return json(res, { pairs: [] })
    }) }
    if (p === '/home') return json(res, home)
    if (p === '/ambient') return json(res, ambient)
    if (p === '/geo/search') {
      const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').toLowerCase()
      return json(res, PLACES.filter(x => q && x.name.toLowerCase().includes(q)))
    }
    if (p === '/geo/auto') return json(res, PLACES[0])
    if (p === '/geo/reverse') return json(res, { ...PLACES[0], lat: Number(new URL(req.url, 'http://x').searchParams.get('lat')), lon: Number(new URL(req.url, 'http://x').searchParams.get('lon')) })
    if (p === '/presence') return json(res, presence)
    if (p === '/scenes') return json(res, scenes)
    /* the hub narrows its log by subject; a pane's foot is that query and nothing else */
    if (p.startsWith('/press') && req.method === 'POST') {
      pressedId = p.split('/')[2] || unassigned.devices[Math.floor(Math.random() * unassigned.devices.length)]?.id
      pressedAt = Date.now() / 1000
      const d = unassigned.devices.find(x => x.id === pressedId)
      if (d) { d.state = d.state === 'on' ? 'off' : 'on'; if (d.attrs) d.attrs.brightness = d.state === 'on' ? 180 : 0; push({ type: 'device', device: d }) }
      return json(res, { ok: true, id: pressedId, state: d?.state })
    }
    if (p === '/events') {
      const subject = url.searchParams.get('subject')
      const limit = Number(url.searchParams.get('limit')) || 100
      const all = [...pressEvent(), ...events, ...perDevice].sort((a, b) => b.ts - a.ts)
      return json(res, (subject ? all.filter(e => e.subject === subject) : all).slice(0, limit))
    }
    if (p === '/signals') return json(res, sigPage())
    if (p.startsWith('/signals/') && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      if (p === '/signals/try') { const w = sigTry(b.of, b.how === 'watch' ? 'watch' : 'now'); sigNudge(); return json(res, w) }
      if (p === '/signals/try/stop') { if (sig.trying?.state === 'watching') sig.trying.state = 'stopped'; sigNudge(); return json(res, { trying: sig.trying }) }
      if (p === '/signals/ends/show') return json(res, { ok: true })
      if (p === '/signals/ends') { sig.ends[b.strip] = b.house; sigNudge(); return json(res, sigPage()) }
      const m = p.match(/^\/signals\/([^/]+)\/on$/)
      if (m && m[1] in sig.on) { sig.on[m[1]] = !!b.on; sigNudge(); return json(res, sigPage()) }
      json(res, { detail: 'That isn’t one of the 4 signals.' }, 404)
    }) }
    if (p === '/rules') return json(res, rules)
    /* one routine at a time, as the card keeps, changes and takes it away (design/routines/) */
    const ruleAt = p.match(/^\/rules\/([^/]+)$/)
    if ((p === '/rules/new' || p === '/rules/bedtime') && req.method === 'POST' || ruleAt && (req.method === 'PUT' || req.method === 'DELETE')) { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let v = {}; try { v = JSON.parse(b || '{}') } catch {}
      if (p === '/rules/bedtime' || v.bedtime) rules.bedtime = { at: v.at || v.bedtime, set: true }
      if (p === '/rules/bedtime') return json(res, rules.bedtime)
      if (p === '/rules/new') {
        const base = (v.routine.name || 'routine').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'routine'
        let id = base, n = 2; while (rules.rules.some(r => r.id === id)) id = `${base}-${n++}`
        const r = { ...v.routine, id, enabled: true, created: Math.round(Date.now() / 1000) }
        rules.rules.push(r); return json(res, r)
      }
      const i = rules.rules.findIndex(r => r.id === decodeURIComponent(ruleAt[1]))
      if (i < 0) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"detail":"There is no routine by that name."}') }
      if (req.method === 'DELETE') { const [gone] = rules.rules.splice(i, 1); return json(res, { removed: gone }) }
      rules.rules[i] = { ...v.routine, id: rules.rules[i].id, created: rules.rules[i].created, enabled: rules.rules[i].enabled !== false }
      return json(res, rules.rules[i])
    }) }
    if (p === '/discovered') return json(res, printersAsked(req, env) ? [] : discovered)
  /* The bridges This hub lists, and what a household can change about one (docs/puck-light.md).
     BRIDGES=none empties the list, so the page can be seen without one. */
  const bridgeRows = env.BRIDGES === 'none' ? [] : [
    { chip: 'c8ebba', room: 'hall', where: 'Hallway', online: true, signal: 'strong', switches: 11,
      fw: '0.5.0', behind: false, shipped: '0.5.0', night: true, level: 110, lift: false },
    { chip: 'f4a9f3', room: 'landing', where: 'Landing', online: true, signal: 'weak', switches: 4,
      fw: '0.4.0', behind: true, shipped: '0.5.0', night: false, level: 110, lift: false },
    { chip: '9a01cc', room: null, where: 'A bridge', online: true, signal: 'none', switches: 0,
      fw: '0.3.1', behind: false, shipped: null, night: null, level: null, lift: false },
    { chip: 'd21e04', room: null, where: 'A bridge', online: false, signal: 'none', switches: 0,
      fw: '0.5.0', behind: false, shipped: '0.5.0', night: null, level: null, lift: false },
  ]
    /* THE STRIPS THE HOUSE HAS, and the end of one being walked (design/strip/Nudge.dc.html).
       `count` is lights, not metres -- the panel divides by sixty to say it in metres, because a
       household buys strip by the metre and has never counted a light. Nothing here talks to a real
       strip: tuning just moves the number the way the brain would. */
    /* the roofline (brain/hub/roofline.py): this house has none, which is what a hub that predates it says
       too; ?roofline= previews one on the panel side */
    if (p === '/roofline' && req.method === 'GET') return json(res, { exists: false })
    /* starting the coming occasion early, back to the dates, and colors by hand (design/roofline-early/): the
       panel's ?roofline= preview holds the pane still, so these only have to answer */
    if (['/roofline/early', '/roofline/dates', '/roofline/colors', '/roofline/look/forget'].includes(p) && req.method === 'POST') return json(res, { exists: false })
    if (p === '/strip/list') return json(res, { strips: strips.map(({ was: _was, ...row }) => row) })
    if (p.startsWith('/strip/tune') && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      const row = strips.find(x => x.id === b.id)
      if (!row) return json(res, { error: 'The hub does not know that strip.' }, 400)
      if (p === '/strip/tune') row.was = row.count
      if (p === '/strip/tune/by') row.count = Math.max(1, row.count + (Number(b.by) || 0))
      /* Walking away without keeping puts the strip back to what it was, as the brain does: nothing is
         written down until somebody says that is it. */
      if (p === '/strip/tune/done' && b.keep === false && row.was != null) row.count = row.was
      json(res, { id: row.id, count: row.count, tuning: p !== '/strip/tune/done' })
    }) }
    if (p === '/bridge/list') return json(res, { bridges: bridgeRows })
    if (p === '/bridge/light' && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      const row = bridgeRows.find(x => x.chip === b.chip)
      if (!row) return json(res, { error: 'The hub does not know that bridge.' }, 400)
      if (b.night !== undefined) row.night = !!b.night
      if (b.level !== undefined && row.night) row.level = b.level
      if (b.lift !== undefined) row.lift = !!b.lift
      json(res, { bridges: bridgeRows })
    }) }
    if (p === '/bridge/forget') return json(res, { forgotten: 'The Hallway bridge' })
    if (p === '/bridge/reach') return json(res, switchReach())
    if (p === '/bridge/reach/check') return json(res, checkSwitches())
    if (p === '/bridge/reach/links') return json(res, findSwitchLinks())
    if ((p === '/bridge/reach/remove' || p === '/bridge/reach/restore') && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      json(res, (p.endsWith('remove') ? removeSwitches : restoreSwitches)(b.switches || []))
    }) }
    if (p === '/health') return json(res, { notes: [...printerNotes(req, env), ...notes] })
    if (p === '/glance') return json(res, glanceOf(req))
    /* What happened, and who changed what. The brain measures these off the event log (happened.py);
       here they are fixed, so the page can be drawn and argued about without a house that has actually
       been left alone all day. The wording is the brain's in production and copied here verbatim --
       including the group headings, which is the whole point of them coming over the wire. */
    if (p === '/happened') return json(res, {
      lede: 'You were out from 9:04am until 6:12pm. Two things are still on that were on the whole time.',
      since: Date.now() / 1000 - 10 * 3600, hint: '2 things still on', empty: false,
      away: { from: Date.now() / 1000 - 9.2 * 3600, to: Date.now() / 1000 - 0.3 * 3600 },
      groups: [
        { id: 'still', label: 'Still on', items: [
          { kind: 'still', subject: 'l1', seconds: 36000, ts: Date.now() / 1000 - 10 * 3600, word: 'on', when: 'now',
            text: 'Ceiling light has been on for 10 hours, since 7:32am.', where: 'Living room · a light',
            acts: [{ do: 'Turn off', act: 'device', to: 'l1', arg: 'off' }] },
          { kind: 'still', subject: 'k1', seconds: 32400, ts: Date.now() / 1000 - 9 * 3600, word: 'on', when: 'now',
            text: 'Kitchen lights have been on for 9 hours, since 9:10am.', where: 'Kitchen · a light',
            acts: [{ do: 'Turn off', act: 'device', to: 'k1', arg: 'off' }] },
        ] },
        { id: 'over', label: 'While you were out', items: [
          ...(env.RECORDING !== '0' && env.PRETEND !== '1' ? [{ kind: 'cameras', subject: 'cameras', seconds: 0, ts: Date.now() / 1000 - 18 * 60,
            when: '', text: `8 clips from the cameras, the last at ${new Date(Date.now() - 18 * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()}.`,
            acts: [{ do: 'See them', act: 'cameras', to: 'today' }] }] : []),
          { kind: 'over', subject: 'f1', seconds: 27420, ts: Date.now() / 1000 - 12 * 3600, word: 'unlocked', when: 'last night',
            text: 'Front door was unlocked for 7 hours overnight, 11:03pm to 6:40am. It is locked now.',
            where: 'Front door · a lock', acts: [] },
          // The hub starting a part of itself again (healed.py): a span like any other, and no button.
          { kind: 'over', subject: 'healed:mosquitto', seconds: 600, ts: Date.now() / 1000 - 7 * 3600, word: 'hub', when: '11:29am – 11:39am',
            text: 'The hub lost power at 11:29am. When it came back, Messages did not, so Hallway switch and Landing light were cut off until the hub started it again itself.',
            acts: [] },
          { kind: 'over', subject: 'cover.garage', seconds: 7200, ts: Date.now() / 1000 - 5 * 3600, word: 'open', when: '1:12pm',
            text: 'Garage door was open for 2 hours, 1:12pm to 3:12pm. It is closed now.',
            where: 'Garage · a blind', acts: [] },
        ] },
        { id: 'people', label: 'People and phones', items: [
          { kind: 'phone', subject: 'p1', ts: Date.now() / 1000 - 3 * 86400, when: 'Tuesday',
            text: "Ada's iPad was added.", acts: [] },
          { kind: 'phone', subject: 'p2', ts: Date.now() / 1000 - 5 * 86400, when: 'Sunday',
            text: "Sam's phone's visit ended, as planned.", acts: [] },
        ] },
      ],
    })
    if (p.startsWith('/happened/changes')) return json(res, {
      coded_since: Date.now() / 1000 - 16 * 86400, coded_when: 'Sep 4', more: false,
      rows: [
        { who: "Jordan's iPhone", named: true, kind: 'home', subject: 'hallway', when: '4:02pm', ts: 0, text: 'renamed Hallway to Landing.' },
        { who: 'Someone', named: false, kind: 'draft', subject: 'r1', when: 'Wednesday', ts: 0, text: 'approved a suggested routine.' },
        { who: 'Someone', named: false, kind: 'phone', subject: 'p1', when: 'Tuesday', ts: 0, text: "added Ada's iPad, for good." },
        { who: "Ada's iPad", named: true, kind: 'phone', subject: 'p3', when: 'Tuesday', ts: 0, text: 'asked to be added to the home.' },
        { who: "Jordan's iPhone", named: true, kind: 'home', subject: 'e1', when: 'Tuesday', ts: 0, text: 'removed the Nest. Everything it brought went with it.' },
        { who: "Jordan's iPhone", named: true, kind: 'home', subject: 'l1', when: 'Tuesday', ts: 0, text: 'now treats Ceiling light as a light.' },
        { who: "Ada's iPad", named: true, kind: 'share', subject: 'device', when: 'Monday', ts: 0, text: 'shared Kitchen lights with other apps.' },
        { who: 'The hub', named: false, kind: 'bridge', subject: 'c8ebba', when: 'Monday', ts: 0, text: 'recognized the bridge c8ebba.' },
        { who: 'The hub', named: false, kind: 'home', subject: 'driver', when: 'Sep 13', ts: 0, text: 'signed in to Messages.' },
        { who: 'The hub', named: false, kind: 'home', subject: 'update', when: 'Sep 12', ts: 0, text: 'installed 0.8.1.' },
      ],
    })
    // What a speaker can play. The real brain generates the noises and lists the sounds folder; here it is
    // a fixed shelf, so the sounds sheet has something to draw without a hub or a speaker in the room.
    if (p === '/sounds') return json(res, {
      sounds: [
        { id: 'white', name: 'White noise', kind: 'made', ready: true },
        { id: 'pink', name: 'Pink noise', kind: 'made', ready: true },
        { id: 'brown', name: 'Brown noise', kind: 'made', ready: true },
        { id: 'rain', name: 'Rain', kind: 'file', ready: true },
        { id: 'waves', name: 'Waves', kind: 'file', ready: false },
      ],
      playing: {},
      folder: '/data/sounds',
    })
    /* Music in every room (hub/music.py, design/music/): a fixed shelf, the way /sounds is. Each room's last plays, a few
       stations, and none of the household's own -- the mock house has no drive of music. MUSIC=quiet puts the Sonos at
       rest, so the living room's card shows Play something; MUSIC=playing has it playing, for a resting TV's music (design/rest-tv/, B). */
    if (p === '/music' || p === '/music/find') {
      const shelf = MUSIC_SHELF, q = (url.searchParams.get('q') || '').toLowerCase()
      if (p === '/music/find') return json(res, { items: q.length < 2 ? [] : [...shelf.radio, ...shelf.again].filter(i => i.name.toLowerCase().includes(q)) })
      const here = url.searchParams.get('room')
      const able = rooms.filter(r => r.devices.some(d => d.attrs?.music))
      return json(res, { ready: true, again: here ? shelf.again_by_room[here] ?? [] : [], radio: shelf.radio, own: [],
                         rooms: able.map(r => ({ id: r.id, name: r.name, here: r.id === here, playing: null })), again_by_room: shelf.again_by_room })
    }
    if (PRETEND && p === '/music/play' && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      const ids = (b.everywhere ? rooms.map(r => r.id) : b.rooms || []).map(r => rooms.find(x => x.id === r)?.devices.find(d => d.attrs?.music)).filter(Boolean)
      for (const d of ids) {
        Object.assign(d, { state: 'playing' }); Object.assign(d.attrs, { media_title: b.item?.name, media_artist: b.item?.by ?? null, together: ids.filter(x => x !== d).map(x => x.id) })
        push({ type: 'device', device: d })
      }
      json(res, { ok: true, rooms: ids.map(d => d.room_id) })
    }) }
    /* Never on Home (design/home-keep/): the house's answer, carried on the thing as the brain carries it */
    if (p.startsWith('/devices/') && p.endsWith('/home') && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      const id = decodeURIComponent(p.split('/')[2])
      const d = rooms.flatMap(r => r.devices).find(x => x.id === id)
      if (!d) return json(res, { detail: 'unknown device' }, 404)
      if (b.show !== 'never' && b.show !== 'on') return json(res, { detail: 'on Home is never, or on' }, 400)
      if (b.show === 'never') d.attrs.off_home = true; else delete d.attrs.off_home
      push({ type: 'device', device: d })
      return json(res, { ok: true, show: b.show })
    }) }
    /* A plug that measures what it draws (design/plug-power/): its day hour by hour, and what it cuts out above */
    if (p.startsWith('/devices/') && p.endsWith('/day') && req.method === 'GET') {
      const now = new Date().getHours(), shape = { 7: 0.72, 8: 0.96, 9: 0.99, 10: 0.88 }
      const hours = Array.from({ length: 24 }, (_, h) => h > now ? null : h === now ? 0.14 : shape[h] ?? 0)
      const midnight = new Date(); midnight.setHours(0, 0, 0, 0)
      return json(res, { since: midnight.getTime() / 1000, hours })
    }
    if (p.startsWith('/devices/') && p.endsWith('/limit') && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      const d = rooms.flatMap(r => r.devices).find(x => x.id === decodeURIComponent(p.split('/')[2]))
      if (!d || typeof d.attrs.cuts_out !== 'number') return json(res, { detail: 'unknown device' }, 404)
      if (![0, 1200, 1800].includes(b.watts)) return json(res, { detail: 'a plug cuts out above 1,200 W, 1,800 W, or never' }, 400)
      d.attrs.cuts_out = b.watts
      push({ type: 'device', device: d })
      return json(res, { ok: true, watts: b.watts })
    }) }
    // the two ways out of a quiet thing, and the way back into a part that stopped
    if (p.startsWith('/devices/') && p.endsWith('/check') && req.method === 'POST') {
      const id = p.split('/')[2]
      const n = notes.find(x => x.subject === id)
      return json(res, { ok: true, answering: false, text: `${n?.name || 'It'} still is not answering.` })
    }
    /* Blinking a thing so the person in the room can see which row it is. The real brain drives the
       driver three times over (api.py, identify_device); here it flips the state so the panel's own
       tiles move, and answers with the same sentence the hub answers with. */
    if (p.startsWith('/devices/') && p.endsWith('/identify') && req.method === 'POST') {
      const id = decodeURIComponent(p.split('/')[2])
      const d = rooms.flatMap(r => r.devices).find(x => x.id === id)
      if (!d) return json(res, { detail: 'unknown device' }, 404)
      const was = d.state, bright = d.attrs?.brightness
      let n = 0
      const step = () => {
        d.state = n % 2 ? 'off' : 'on'
        if (d.attrs && bright !== undefined) d.attrs.brightness = d.state === 'on' ? 254 : 0
        push({ type: 'device', device: d })
        if (++n < 6) return setTimeout(step, n % 2 ? 450 : 600)
        d.state = was
        if (d.attrs && bright !== undefined) d.attrs.brightness = bright
        push({ type: 'device', device: d })
      }
      step()
      return setTimeout(() => json(res, { ok: true, text: 'Blinked 3 times. If you saw nothing, it’s in another room or can’t show it.' }), 3150)
    }
    if (p === '/drivers/zwave/retry' && req.method === 'POST') return json(res, { ok: true, drivers: status.drivers })
    if (p === '/flows/r1') {
      if (req.method !== 'POST') return json(res, signIn)
      const i = notes.findIndex(n => n.acts?.some(a => a.to === 'r1')); if (i >= 0) notes.splice(i, 1)   // answered: the line on Home goes
      return json(res, { type: 'create_entry', flow_id: 'r1', handler: 'nest', kind: 'Google Nest', entry_title: 'home-hub' })
    }
    if (p === '/catalog') return json(res, catalog)
    /* The network the house runs on (docs/network.md, design/network/).
         NET=cable    the hub is on ethernet and eleven bridges are on a Wi-Fi it was told about
         NET=wifi     the hub is on the Wi-Fi too, and a change takes it with them
         NET=moved    the hub has moved and the password it holds is for somewhere else
         NET=setup    the hub is on nothing, with its own Wi-Fi up; open ?wifi=1 (NET=setup-alone: a card that can't do both)
         NET=none     no host script at all ('unknown'): the row says so and offers two typed fields
         NET=off      a managed hub with a radio and nothing connected. Looks like 'none' and is the
                      opposite case: this one IS the hub that should be moved
       MOVE=moving|done|late pins a moment of the move instead of walking it. */
    if (p.startsWith('/network')) return network(p, req, res)
    if (p.startsWith('/drive')) return driveRoute(p, req, res)
    /* A bridge being set up. BRIDGE=cable walks the whole job the way a real one does -- software,
       Wi-Fi, keys, then the walk to find it a socket -- so the sheet can be watched rather than
       described. BRIDGE=knocking|working|placing|ready|failed pins one moment instead. */
    if (p === '/bridge') return json(res, { ...bridgeNow(), ...(netMove ? { moving: netMove } : {}) , ...(BEHIND.length ? { behind: BEHIND } : {}) })
    /* What the bridge can hear, and whose side each one is on. NEARBY=n sets how many are unclaimed;
       NEARBY=0 with SPOKEN=1 is the case the Waiting board draws -- nothing to let in, but something
       nearby that has to be started over first, which looks identical to an empty room to a scan. */
    if (p === '/bridge/nearby') {
      const free = Number(env.NEARBY ?? 2), spoken = Number(env.SPOKEN ?? 0)
      const one = (i, st) => ({ state: st, rssi: -45 - i * 12, addr: `AA:BB:${10 + i}`,
                                ...(st === 'unclaimed' ? { uuid: String(i).repeat(32).slice(0, 32) } : { net: 'ab'.repeat(8) }) })
      const waiting = Array.from({ length: free }, (_, i) => one(i, 'unclaimed')).filter(w => !joinedUuids.has(w.uuid))
      const other = Array.from({ length: spoken }, (_, i) => one(free + i, 'other'))
      const text = free === 1 ? 'One switch is waiting to be added.'
        : free > 1 ? `${free} switches are waiting to be added.`
        : other.length ? 'Nothing is waiting to be added, but there is a switch nearby that is on another network. That one has to be started over first.'
        : 'Nothing nearby is waiting to be added.'
      return json(res, { state: 'done', waiting, claimed_elsewhere: other, text })
    }
    /* Blinking one of them. BLINK=fail is a switch that cannot be reached, which matters because the
       blink IS the identity check when there is no code -- a failure means the next question cannot
       honestly be asked. */
    if (p === '/bridge/blink' && req.method === 'POST') {
      return env.BLINK === 'fail'
        ? json(res, { state: 'failed', text: 'The bridge could not reach that switch.' })
        : json(res, { state: 'done' })
    }
    /* Letting a new switch in: the phone sends whatever its camera read, whole, or a bare uuid when
       the code is behind the plate. */
    // the tests' way to start the pretend house's switches over, so each walk begins with the same two waiting
    if (p === '/bridge/switches/start-over' && req.method === 'POST') {
      for (const r of rooms) r.devices = r.devices.filter(x => !String(x.id).startsWith('mesh-new'))
      SWITCHES.clear(); joinedUuids.clear()
      return json(res, { ok: true })
    }
    if (p === '/bridge/adding') return json(res, { at: null, switch: null })   // the pretend house lets a switch in at once
    if (p === '/bridge/switches' && req.method === 'POST') {
      let raw = ''; req.on('data', c => (raw += c))
      return req.on('end', () => {
        let b = {}; try { b = JSON.parse(raw || '{}') } catch {}
        const uuid = String(b.uuid || b.code || '0').slice(0, 32), i = Number(uuid[0]) || 0
        if (i === 0) {   // the first switch again: everything the pretend house let in is started over
          for (const r of rooms) r.devices = r.devices.filter(x => !String(x.id).startsWith('mesh-new'))
          SWITCHES.clear(); joinedUuids.clear()
        }
        joinedUuids.add(uuid)
        HAVE.waiting = Math.max(0, HAVE.waiting - 1)
        const addr = (0x20 + i).toString(16).padStart(4, '0'), sw = switchAt(addr)
        const d = dev(sw.id, i === 0 ? 'Brilliant switch 0019' : `Brilliant switch ${addr}`, 'unassigned', 'light', 'off', { brightness: 0, has_motion: true })
        unassigned.devices.push(d)
        push({ type: 'device', device: d })
        json(res, { state: 'done', device_id: d.id, name: d.name, switch: addr, setup: true })
      })
    }
    /* Setting a switch up on its light (design/switch-setup/, C). LISTEN=none is nobody pressing the
       other switch; otherwise one is heard a moment after the house starts listening. */
    /* Renaming and taking a room away (design/room-edit/, A), as the brain's hub/rooms.py does it: things move
       first, a routine that lights only this room goes with it, and Bring it back undoes the lot. */
    const roomAct = p.match(/^\/rooms\/([^/]+)(?:\/(rename|removing|back))?$/)
    if (roomAct && !PRETEND && (req.method === 'DELETE' || roomAct[2])) {
      const id = decodeURIComponent(roomAct[1]), room = rooms.find(r => r.id === id && r !== unassigned)
      const refuse = (status, detail) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ detail })) }
      const named = n => rooms.find(r => r !== unassigned && r.name.trim().toLowerCase() === n.trim().toLowerCase())
      if (roomAct[2] === 'back' && req.method === 'POST') {
        const kept = removedRooms[id]
        if (!kept) return refuse(404, 'That room can’t be brought back now.')
        if (named(kept.room.name)) return refuse(409, `There’s already a ${named(kept.room.name).name}. Rename it first, then bring this one back.`)
        rooms.splice(Math.min(kept.at, rooms.indexOf(unassigned)), 0, kept.room)
        for (const d of kept.devices) { const from = rooms.find(r => r.devices.includes(d)); if (from) from.devices.splice(from.devices.indexOf(d), 1); kept.room.devices.push(d); d.room_id = kept.room.id }
        for (const g of kept.going) rules.rules.splice(Math.min(g.at, rules.rules.length), 0, g.rule)
        delete removedRooms[id]; push({ type: 'home', home })
        return json(res, { ok: true, id, name: kept.room.name })
      }
      if (!room) return refuse(404, 'unknown room')
      if (roomAct[2] === 'removing' && req.method === 'GET') {
        return json(res, { id, name: room.name, things: room.devices.length,
          screens: phones.phones.filter(x => x.kind === 'screen' && x.room === id).map(x => x.name),
          routines_going: rules.rules.filter(r => r.room === id).map(r => r.name),
          routines_trimmed: rules.rules.filter(r => Array.isArray(r.room) && r.room.includes(id) && r.room.length > 1).map(r => r.name) })
      }
      if (roomAct[2] === 'rename' && req.method === 'POST') {
        let raw = ''; req.on('data', c => (raw += c))
        return req.on('end', () => {
          let b = {}; try { b = JSON.parse(raw || '{}') } catch {}
          const name = String(b.name || '').trim()
          if (!name) return refuse(400, 'A room needs a name.')
          const other = named(name)
          if (other && other !== room) return refuse(409, `There’s already a ${other.name}.`)
          room.name = name; push({ type: 'home', home })
          json(res, { id, name })
        })
      }
      if (req.method === 'DELETE') {
        const toId = new URL(req.url, 'http://mock').searchParams.get('to'), to = toId ? rooms.find(r => r.id === toId && r !== room) : unassigned
        if (!to) return refuse(404, 'unknown room')
        const devices = [...room.devices], at = rooms.indexOf(room)
        for (const d of devices) { to.devices.push(d); d.room_id = to.id }
        room.devices = []
        const going = rules.rules.map((rule, i) => ({ rule, at: i })).filter(g => g.rule.room === id)
        rules.rules = rules.rules.filter(r => r.room !== id)
        rooms.splice(at, 1); removedRooms[id] = { room, devices, at, going }
        push({ type: 'home', home })
        return json(res, { ok: true, id, name: room.name, things: devices.length, to: toId || null, to_name: toId ? to.name : null, routines_going: going.map(g => g.rule.name) })
      }
    }
    // a room made from the switch's room step (design/switch-setup/, room A), there for the next screen to see
    if (p === '/rooms' && req.method === 'POST' && status.setup_done && !PRETEND) {
      let raw = ''; req.on('data', c => (raw += c))
      return req.on('end', () => {
        let b = {}; try { b = JSON.parse(raw || '{}') } catch {}
        const name = String(b.name || '').trim(), id = name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
        if (!name) return json(res, { detail: 'A room needs a name.' })
        let r = rooms.find(x => x.id === id)
        if (!r) { r = { id, name, intent: 'unknown', set_by: null, hold_until: null, devices: [] }; rooms.splice(rooms.indexOf(unassigned), 0, r); push({ type: 'home', home }) }
        json(res, { id: r.id, name: r.name })
      })
    }
    // the switch's light really moves and takes its name, so its own screen can be opened in its room afterward
    /* A thermostat in place of the old one (design/matter-thermostat/, C), as brain/hub/replaced.py answers it. */
    const swap = p.match(/^\/devices\/([^/]+)\/(take-over|keep-both)$/)
    if (swap && req.method === 'POST') { let raw = ''; req.on('data', c => (raw += c)); return req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw || '{}') } catch {}
      const neu = deviceById(decodeURIComponent(swap[1])), from = (id) => rooms.find(r => r.devices.some(x => x.id === id))
      if (swap[2] === 'keep-both') {
        if (!tookFrom || !neu) { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'The old one can’t be brought back now.' })) }
        const { old, room } = tookFrom; tookFrom = null
        room.devices.push(old); neu.name = 'Smart Thermostat'
        push({ type: 'home', home }); return json(res, { ok: true, name: old.name })
      }
      const old = deviceById(b.from || 't1')
      if (!neu || neu.capability !== 'climate' || !old) return json(res, {})
      if (!b.from && old.state !== 'unavailable') return json(res, { ask: [{ id: old.id, name: old.name, room: from(old.id)?.name ?? null, answering: true, quiet_since: null }] })
      const room = from(old.id), was = from(neu.id)
      room.devices.splice(room.devices.indexOf(old), 1)
      if (was && was !== room) { was.devices.splice(was.devices.indexOf(neu), 1); room.devices.push(neu); neu.room_id = room.id }
      neu.name = old.name; tookFrom = { old, room }
      push({ type: 'home', home })
      json(res, { took: { from: old.id, name: old.name, quiet_since: old.state === 'unavailable' ? old.since : null, room: room.name, room_id: room.id,
        routines: ['Bedtime', 'Leaving'], follows: 'Bedroom', missing: [{ routine: 'Leaving', id: 'leaving', what: 'eco' }] } })
    }) }
    const placing = p.match(/^\/devices\/(mesh-new[^/]*)\/(move|rename)$/)
    if (placing && req.method === 'POST' && !PRETEND) {
      let raw = ''; req.on('data', c => (raw += c))
      return req.on('end', () => {
        let b = {}; try { b = JSON.parse(raw || '{}') } catch {}
        const id = decodeURIComponent(placing[1])
        const from = rooms.find(r => r.devices.some(x => x.id === id)), d = from?.devices.find(x => x.id === id)
        if (d && placing[2] === 'rename' && b.name) d.name = String(b.name)
        const to = rooms.find(r => r.id === b.room_id)
        if (d && placing[2] === 'move' && to && to !== from) { from.devices.splice(from.devices.indexOf(d), 1); to.devices.push(d); d.room_id = to.id }
        if (d) push({ type: 'home', home })
        json(res, { ok: true })
      })
    }
    // the wall switch behind a light: only the ones the pretend house let in have one
    const behind = p.match(/^\/devices\/([^/]+)\/switch$/)
    if (behind && req.method === 'GET') {
      const id = decodeURIComponent(behind[1]), hit = [...SWITCHES.entries()].find(([, v]) => v.id === id && v.st.light != null)
      if (!hit) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'This light has no wall switch the hub set up.' })) }
      return json(res, { switch: hit[0], ...hit[1].st, finished: true, device_id: id, name: deviceOf(id)?.name ?? null, switches: pairRows(hit[0]) })
    }
    const sw = p.match(/^\/bridge\/switches\/([0-9a-f]{4})(?:\/([a-z]+))?$/)
    if (sw) {
      const one = switchAt(sw[1]), id = one.id, st = one.st
      const summary = () => ({ switch: sw[1], ...st, finished: true, device_id: id, name: deviceOf(id)?.name ?? null })
      if (req.method === 'GET') return json(res, summary())
      let raw = ''; req.on('data', c => (raw += c))
      return req.on('end', () => {
      let body = {}; try { body = JSON.parse(raw || '{}') } catch {}
      if (sw[2] === 'show') {
        if (body.what !== 'dim') return json(res, { state: 'showing', seconds: 8 })
        const way = [100, 75, 50, 30, 15, 6, 2, 6, 15, 30, 50, 75, 100], levels = [...way, ...way.slice(1)]
        return json(res, { state: 'showing', seconds: Math.round(levels.length * 0.7), every: 0.7, levels })
      }
      if (sw[2] === 'light') { st.light = !!body.light; foldPairs(); return json(res, summary()) }
      if (sw[2] === 'name') { st.name = String(body.name || '').trim().slice(0, 40) || null; return json(res, { state: 'done', switches: pairRows(sw[1]) }) }
      if (sw[2] === 'dims') {
        if (body.found !== undefined) st.can_dim = !!body.found
        if (body.dims && st.can_dim === false) return json(res, { state: 'failed', text: 'Its bulbs can’t dim, so it stays on and off.' })
        st.dims = !!body.dims; return json(res, { state: 'done', restart: true })
      }
      if (sw[2] === 'listen') {
        if (env.LISTEN === 'none') return setTimeout(() => json(res, { heard: null }), 1500)
        return setTimeout(() => json(res, { heard: { switch: '0021', device_id: null, name: 'the switch at the top of the stairs' } }), 1500)
      }
      if (sw[2] === 'pair') { const w = String(body.with); st.partner = w; switchAt(w).st.partner = sw[1]; foldPairs(); return json(res, { state: 'done' }) }
      if (sw[2] === 'unpair') { if (st.partner) switchAt(st.partner).st.partner = null; st.partner = null; return json(res, { state: 'done' }) }
      if (sw[2] === 'walkin') { st.walkin = body.mode; return json(res, summary()) }
      if (sw[2] === 'finish') return json(res, { state: 'done', switch: sw[1], device_id: id, setup: true })
      json(res, { state: 'failed', text: 'unknown step' })
      })
    }
    if (p.startsWith('/bridge/') && req.method === 'POST') {
      const what = p.split('/')[2]
      if (what === 'adopt') { bridgeAt = Date.now(); bridgePinned = null }       // yes, that one is mine: the job starts
      if (what === 'dismiss') { bridgePinned = 'none'; }
      if (what === 'placed') { bridgePinned = 'ready' }
      if (what === 'wifi') { bridgeAt = Date.now(); bridgePinned = null }        // told: the job carries on
      return json(res, bridgeNow())
    }
    /* PAIRING a radio thing, simulated so the screens that drive it can be seen. The panel opens a door,
       something joins a few seconds later, and the house gains a device with no room -- which is what
       beat four then asks about. PAIR=pin makes it ask for a lock's code first; PAIR=none lets the
       window run out with nothing joining; PAIR=fail refuses at the door; PAIR=wait listens until somebody switches
       one on (POST /pretend/switch-on), which is the pretend hub's bar standing in for a hand on a bulb. */
    if (p === '/pair' && req.method === 'POST') {
      if (env.PAIR === 'fail') { pairing = { state: 'failed', text: 'That radio is not answering.' }; return json(res, pairing) }
      pairing = { state: 'listening', at: Date.now(), text: 'Listening. Put the device in pairing mode.' }
      return json(res, pairStatus())
    }
    /* NEST on a computer (design/nest/ComputerA): the six steps, walked by hand. NEST=shut asks for the passcode
       first (or a link, ?h=...); NEST=helper opens as somebody the household asked; NEST=signin starts at the
       household's sign-in; NEST=done is finished. */
    if (p === '/nest/setup' || p.startsWith('/nest/setup/')) {
      const NEST = ['project', 'services', 'key', 'nest', 'signin', 'hear']
      const nestNow = () => {
        const at = nest.at < NEST.length ? NEST[nest.at] : null
        const flow = at === 'nest' ? { type: 'form', flow_id: 'n1', step_id: 'device_project', fields: [{ name: 'project_id', label: 'Device Access project ID', type: 'string' }], errors: nest.wrong ? { project_id: 'That ID was not found in Device Access.' } : undefined }
          : at === 'signin' ? { type: 'external', flow_id: 'n1', step_id: 'auth', url: nest.helper ? null : 'https://accounts.google.com/o/oauth2/v2/auth?pretend=1', ha_url: 'http://hub.local:8123' }
          : null
        return { steps: NEST.map((id, i) => ({ id, state: i < nest.at ? (i < 2 ? 'said' : 'seen') : i === nest.at ? 'now' : 'later' })),
          at, done: Math.min(nest.at, NEST.length), of: NEST.length, flow, heard: at === null ? 2 : 0, helper: nest.helper, helping: nest.helping }
      }
      if (p === '/nest/setup/open' && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
        let v = {}; try { v = JSON.parse(b || '{}') } catch {}
        if (v.link) { if (v.link !== 'good') { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'This link has been used. Ask for a new one.' })) } nest.helper = true }
        else if (v.code !== '1234') { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'code' })) }
        nest.open = true
        json(res, { helper: nest.helper, until: Date.now() / 1000 + 86400 })
      }) }
      if (p === '/nest/setup/helper' && req.method === 'POST') { nest.helping = { until: Date.now() / 1000 + 86400 }; return json(res, { url: 'http://hub.local/nest?h=good', until: nest.helping.until, anywhere: false }) }
      if (p === '/nest/setup/helper' && req.method === 'DELETE') { nest.helping = null; return json(res, { ok: true, text: 'The link no longer opens anything.' }) }
      if (!nest.open) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'Open these steps with the passcode first.' })) }
      if (req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
        let v = {}; try { v = JSON.parse(b || '{}') } catch {}
        nest.wrong = false
        if (p === '/nest/setup/said' && NEST[nest.at] === v.step && nest.at < 2) nest.at++
        if (p === '/nest/setup/key' && nest.at === 2 && v.client_id && v.client_secret) nest.at++
        if (p === '/nest/setup/answer' && nest.at === 3) { if (v.data?.project_id) nest.at++; else nest.wrong = true }
        json(res, nestNow())
      }) }
      if (nest.at >= 4 && nest.at < 6 && nest.signedAt && Date.now() - nest.signedAt > 1500) { nest.at++; nest.signedAt = Date.now() }
      if (nest.at === 4 && !nest.helper && !nest.signedAt) nest.signedAt = Date.now()
      return json(res, nestNow())
    }
    if (p === '/pretend/switch-on' && req.method === 'POST') {
      if (pairing?.state === 'listening' && pairing.joined === undefined) pairing.joined = Date.now()
      return json(res, pairStatus())
    }
    if (p === '/pair' && req.method === 'DELETE') { pairing = { state: 'closed', text: 'Stopped.' }; return json(res, pairing) }
    if (p === '/pair/pin' && req.method === 'POST') {
      if (!pairing || pairing.needs !== 'pin') { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'Nothing is asking for a code right now.' })) }
      pairing.needs = null; pairing.joined = Date.now()
      return json(res, pairStatus())
    }
    if (p === '/pair') return json(res, pairStatus())
    if (p === '/assistant') return json(res, { available: true, configured: false, source: null, model: 'claude-sonnet-5' })
    if (p === '/setup/drivers') return json(res, status)
    if (p === '/setup/advanced') return json(res, { url: 'http://hub.local:8123/', username: 'hub', password: 'secret' })
    if (firstRun(p, req, res)) return
    /* Moving out (design/leaving/, B): what it would take, and then the house as the next people find it. */
    if (p === '/handover' && req.method === 'GET') return json(res, { phones: 2, people: ['Jordan', 'Sam', 'Alex'], accounts: ['Thermostat account'], rooms: status.rooms, devices: status.devices, routines: 5 })
    if (p === '/handover' && req.method === 'POST') {
      if (!status.locked) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'Set a passcode first. Without one, anyone on your Wi\u2011Fi could hand the home over.' })) }
      setTimeout(() => Object.assign(status, { setup_done: false, locked: false, owner: null, home: null, handed_over: true }), 1500)
      return json(res, { ok: true })
    }
    /* Start over (design/leaving/, B): refused without a code, as the brain does; otherwise the house is gone a moment
       later and the panel, waiting on /setup/status, opens on Welcome. */
    if (p === '/reset' && req.method === 'POST') {
      if (!status.locked) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'Set a passcode first. Without one, anyone on your Wi\u2011Fi could erase the hub.' })) }
      setTimeout(() => { outOfTheBox(); engine('fresh') }, 1500)
      return json(res, { ok: true })
    }
    const whyOf = p.match(/^\/rooms\/([^/]+)\/why/)
    if (whyOf) { const ids = new Set(['home', whyOf[1], ...(rooms.find(r => r.id === whyOf[1])?.devices ?? []).map(d => d.id)]); return json(res, why.filter(e => ids.has(e.subject))) }
    if (p === '/suggestions') return json(res, { items: [
      { id: 'u3', name: 'Garage Left Light', room: 'backyard', why: 'the same unit as Walkway Pathlight Light', source: 'house' },
      { id: 'u1', name: 'Color lamp', room: 'living', why: 'the same unit as the floor lamp', source: 'assistant' },
      { id: 'u2', name: 'Plug', room: '', why: 'a plainer name', source: 'house' }], assistant: true })
    if (p === '/phone') return json(res, { ip: '192.168.1.40' })
    if (p === '/address' && req.method === 'GET') return json(res, mockAway())
    if (p === '/address' && req.method === 'DELETE') { Object.assign(mockAddress, { house: null, claimedAt: 0, want: 'on' }); return json(res, mockAway()) }
    if (p === '/address' && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let name = ''; try { name = JSON.parse(b).name || '' } catch {}
      Object.assign(mockAddress, { house: name || 'h-7f3k2qmx', claimedAt: Date.now(), want: 'on' })
      json(res, { ...mockAway(), pay: mockAwayOffer().pay ? 'https://pay.example/start?c=hc_mock' : null })
    }) }
    if (p === '/address/pay' && req.method === 'POST') return json(res, { pay: 'https://pay.example/start?c=hc_mock' })
    if ((p === '/address/on' || p === '/address/off') && req.method === 'POST') { mockAddress.want = p.endsWith('on') ? 'on' : 'off'; return json(res, { offer: { open: true, price: '$3 a month', pay: null }, house: mockAddress.house, address: `${mockAddress.house}.elyir.app`, want: mockAddress.want, carried: true, on: mockAddress.want === 'on', entitled_until: Date.UTC(2027, 9, 1) / 1000 }) }
    /* The house's own address and a phone that has not moved to it yet (design/away/, C). ADDRESS=1 gives the house
       one; the phone reading /phones/me is then Jordan's iPhone, so the band line and the Home only | Anywhere choice show. */
    if (p === '/phones/me') return json(res, env.ADDRESS
      ? { locked: !!env.LOCKED, paired: true, home: 'Maple Court', phone: { ...phones.phones[1], me: true, moved: !!env.MOVED }, away: false,
          lan: '192-168-1-53.maple-court.home.elyir.app', address: 'https://maple-court.elyir.app' }
      : { locked: !!env.LOCKED, paired: true, home: 'Maple Court', phone: null, address: mockCarried() ? `https://${mockAddress.house}.elyir.app` : null })
    /* Being told things (design/notify/, B): the Houses app hands its subscription and key to every house, or in the
       iOS app its APNs token and the key to seal to, and the phone the move handed over is Jordan's iPhone. Kept in
       memory, like everything here. */
    if (p === '/phones/me/push' && req.method === 'POST') { let b = ''; req.on('data', c => { b += c }); req.on('end', () => {
      let body = {}; try { body = JSON.parse(b) } catch {}
      const apns = body.apns && /^[0-9a-f]{64,200}$/i.test(body.apns.token ?? '') && ['sandbox', 'production'].includes(body.apns.env) && body.apns.p256dh && body.apns.auth
      if (!apns && (!body.subscription?.endpoint || !body.vapid?.publicKey || !body.vapid?.privateKey)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: "That isn't a way to reach this phone." })) }
      phones.phones[1].push = true
      json(res, { phone: { ...phones.phones[1], me: true } })
    }); return }
    if (p === '/phones/me/push' && req.method === 'DELETE') { phones.phones[1].push = false; return json(res, { phone: { ...phones.phones[1], me: true } }) }
    /* What this phone is told (design/urgent/, A with B's list): a house with doors, a lock, a garage and a doorbell. */
    if (p === '/phones/me/tells') {
      const said = { tells: mockTells, has: { door_open: true, door_unlocked: true, garage_open: true, doorbell: true, smoke: false, water: false } }
      if (req.method !== 'POST') return json(res, said)
      let b = ''; req.on('data', c => { b += c }); req.on('end', () => { mockTells = JSON.parse(b); json(res, { ...said, tells: mockTells }) })
      return
    }
    /* A wall screen saying which room it hangs in (design/companion/, C). The mock house has no passcode, so no record. */
    if (p === '/phones/me/room' && req.method === 'POST') { let b = ''; req.on('data', c => { b += c }); req.on('end', () => {
      let room = ''; try { room = JSON.parse(b).room } catch {}
      if (rooms.some(r => r.id === room)) return json(res, { room, phone: null })
      res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ detail: 'That room is no longer here.' }))
    }); return }
    /* Into the Houses app since 3 October (design/houses/, MoveToApp). K7Q4MPWR is the code that works; any other is
       the brain's 410, so the app's wrong-code line can be seen. */
    if (p === '/phones/move' && req.method === 'POST') return json(res, { code: 'K7Q4MPWR', url: 'https://home.elyir.com/add#h=maple-court&c=K7Q4MPWR', ttl: 600 })
    // A browser tab at the old address taking its houses to home.elyir.com (design/home-move/, A): the same code.
    if (p === '/phones/me/carry' && req.method === 'POST') return json(res, { code: 'K7Q4MPWR', ttl: 600 })
    if (p === '/phones/move/claim' && req.method === 'POST') { let b = ''; req.on('data', c => { b += c }); req.on('end', () => {
      const code = String(JSON.parse(b || '{}').code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (code !== 'K7Q4MPWR') { res.writeHead(410, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: "That code has run out or isn't right. Get a new one on a screen in the home." })) }
      json(res, { token: 'mocktoken', phone: { ...phones.phones[1], in_app: true }, lan: '192-168-1-53.maple-court.home.elyir.app', address: 'https://maple-court.elyir.app' })
    }); return }
    const remote = p.match(/^\/phones\/([^/]+)\/remote$/)
    if (remote && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      const ph = phones.phones.find(x => x.id === remote[1]); let on = false; try { on = !!JSON.parse(b).remote } catch {}
      if (ph) ph.remote = on
      json(res, ph ?? {})
    }) }
    if (p === '/elyir' && req.method === 'GET') return json(res, elyir)
    if (p.startsWith('/elyir/')) { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let o = {}; try { o = JSON.parse(b || '{}') } catch {}
      const gone = p.match(/^\/elyir\/members\/(.+)$/)
      if (p === '/elyir/invites' && req.method === 'POST') elyir.members.push({ email: o.email, role: o.role, place: o.place, state: 'invited', invited_by: 'This wall' })
      else if (p === '/elyir/members' && req.method === 'PATCH') Object.assign(elyir.members.find(x => x.email === o.email) ?? {}, o.role ? { role: o.role } : {}, o.place ? { place: o.place } : {})
      else if (gone && req.method === 'DELETE') {
        const email = decodeURIComponent(gone[1])
        elyir.members = elyir.members.filter(x => x.email !== email)
        phones.phones = phones.phones.filter(x => x.account?.email !== email)
      }
      json(res, elyir)
    }) }
    // the screen asking is seen as it asks, as on a hub, rather than when the mock started
    if (p === '/phones') return json(res, { ...phones, phones: phones.phones.map(x => x.me ? { ...x, last_seen: Math.floor(Date.now() / 1000) } : x) })
    /* What this home has: one door holding everything, grouped by what brought it. Derived from the
       mock house rather than written out, so the page cannot drift from the rooms beside it -- and so
       that SWITCHES=11 fills the bridge group the way a real bridge does. brain/hub/things.py is the
       real one and every word of the wording lives there; this is the same shapes. */
    if (p === '/things') {
      const title = { 'e-hue': 'Philips Hue bridge', 'e-ring': 'Ring', 'e-nest': 'Google Nest', 'e-tesla': 'Tesla' }
      const units = new Map()
      for (const r of rooms) for (const d of r.devices) {
        const key = d.hw || `@${d.id}`
        if (!units.has(key)) units.set(key, { lead: d, where: r.name, parts: [] })
        units.get(key).parts.push(d)
      }
      const row = (u) => {
        const name = u.lead.hw_name || u.lead.name
        // a part called exactly what the thing is called IS the thing; see _unit() in hub/things.py
        const sub = u.parts.length > 1
          ? u.parts.map(x => (x.name.startsWith(name) ? x.name.slice(name.length).trim() : x.name))
              .filter(Boolean).map(w => `its ${w.toLowerCase()}`).join(' · ') : ''
        return { id: u.lead.id, name, sub, where: u.where }
      }
      const accounts = {}, here = [], mesh = []
      for (const u of units.values()) {
        const t = row(u)
        if (u.lead.maker === 'Brilliant') { mesh.push({ ...t, out: out(t, 'forget', 'The wall switch itself keeps working; it stops being something this home can see or set.') }); continue }
        const e = u.lead.entry
        if (e && title[e]) (accounts[e] ??= []).push({ ...t, out: null, why: `Goes with ${title[e]}` })
        else here.push({ ...t, out: out(t, 'forget', 'Its schedules go with it. Plug it back in one day and the hub meets it as something new.') })
      }
      const groups = []
      for (const [e, things] of Object.entries(accounts).sort((a, b) => title[a[0]].localeCompare(title[b[0]])))
        groups.push({ id: e, kind: 'account', name: `${title[e]} · signed in`, things,
          act: { do: `Remove ${title[e]}, and ${things.length === 1 ? 'the one thing with it' : `all ${things.length} with it`}`, act: 'account', to: e,
                 ask: `Remove ${title[e]}? Everything it brought goes with it: ${things.map(t => t.name).join(' and ')}.`,
                 yes: `Yes, remove ${title[e]}`, no: 'Keep it' } })
      if (here.length) groups.push({ id: 'here', kind: 'here', name: 'Set up here', act: null, things: here.sort((a, b) => a.name.localeCompare(b.name)) })
      if (mesh.length) groups.push({ id: 'mesh', kind: 'bridge', name: 'On the bridge in the hallway', things: mesh,
        act: { do: `Remove the bridge, and all ${mesh.length} with it`, act: 'bridge', to: 'c8ebba',
               ask: 'Remove the hallway bridge? Its switches stop working from here until a bridge is set up again.',
               yes: 'Yes, remove it', no: 'Keep it' } })
      groups.push({ id: 'engine', kind: 'engine', name: "The hub's own parts", act: null,
        things: [{ id: 'engine', name: 'Messages, Z\u2011Wave radio and Matter', sub: '', where: 'In the hub', out: null, why: 'Part of the home' }] })
      return json(res, { groups, count: groups.filter(g => g.kind !== 'engine').reduce((n, g) => n + g.things.length, 0) })
    }
    /* the accounts page: one of each state, so the page can be read without a house behind it.
       ACCOUNTS=0 empties it (the nothing-signed-in-yet case). */
    if (p === '/accounts') return json(res, { accounts: env.ACCOUNTS === '0' ? [] : [
      { id: 'e-nest', kind: 'Google Nest', name: 'Google Nest', state: 'signin', why: '', flow: 'r1', things: 4 },   // r1 is the one flow the mock can actually walk, so Sign in again works here
      { id: 'e-ring', kind: 'Ring', name: 'Ring', state: 'stopped', why: 'the key it was given has been revoked', flow: null, things: 3 },
      { id: 'e-hue', kind: 'Philips Hue', name: 'Philips Hue bridge', state: 'on', why: '', flow: null, things: 11 },
      { id: 'e-tesla', kind: 'Tesla', name: 'Tesla', state: 'on', why: '', flow: null, things: 1 },
    ] })
    /* Sharing the house outward (docs/matter.md). Held in memory so the switches on This hub actually
       move, the door opens, and a code appears -- SHARED=on starts with it already shared, and
       SHARED=held with an app holding it, which is the state the screen is hardest to get right in. */
    if (p === '/share' && req.method === 'GET') return json(res, shareState())
    if (p === '/share' && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let body = {}; try { body = JSON.parse(b) } catch {}
      if (body.on != null) share.on = !!body.on
      if (body.kinds) share.kinds = body.kinds.filter(k => share.offer.includes(k))
      if (body.locks != null) share.locks = !!body.locks
      if (body.stopped != null) share.stopped = !!body.stopped
      if (body.left_out) share.left_out = body.left_out
      json(res, shareState())
    }) }
    if (/^\/devices\/[^/]+\/share$/.test(p) && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      const id = decodeURIComponent(p.split('/')[2])
      let wanted = false; try { wanted = !!JSON.parse(b).shared } catch {}
      share.left_out = wanted ? share.left_out.filter(x => x !== id) : [...new Set([...share.left_out, id])]
      json(res, shareState())
    }) }
    if (p === '/share/window' && req.method === 'POST') {
      if (share.stopped) { res.writeHead(409, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'The part of the hub that talks to other apps is not running, so there is nothing to open yet.' })) }
      share.opened = Date.now(); return json(res, shareState())
    }
    if (p === '/share/qr.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(FAKE_QR) }
    /* The Houses app asking with no code (design/houses-code/, B): it finds the house's name at home, asks, and the
       mock says yes on its second look, as somebody at the wall would. Stop asking takes it back. Told apart from the
       panel's own join screen by coming from the app's origin (the app's dev server, or houses.<zone>). */
    if (p === '/phones/here') return json(res, { lan: '192-168-1-53.maple-court.home.elyir.app' })
    const fromApp = /:5174$|^https:\/\/houses\./.test(String(req.headers.origin || ''))
    if (p === '/phones/ask' && req.method === 'POST' && fromApp) { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let name = 'A phone'; try { name = JSON.parse(b).name || name } catch {}
      appAsk.looks = 0; appAsk.withdrawn = false
      json(res, { id: 'fromapp', name, kind: 'phone', asked: now, via: 'app' })
    }) }
    if (p === '/phones/claim/fromapp' && req.method === 'DELETE') { appAsk.withdrawn = true; return json(res, { ok: true }) }
    if (p === '/phones/claim/fromapp') {
      if (appAsk.withdrawn) return json(res, { state: 'gone' })
      if (++appAsk.looks < 2) return json(res, { state: 'waiting' })
      return json(res, { state: 'allowed', token: 'mocktoken', lan: '192-168-1-53.maple-court.home.elyir.app', phone: { ...phones.phones[1], in_app: true } })
    }
    if (p === '/phones/ask' && req.method === 'POST') return json(res, { id: 'ask1', name: "Sam's iPhone", kind: 'phone', asked: now })
    if (p.startsWith('/phones/claim/')) return json(res, { state: 'waiting' })
    /* A real code where the server around the house can draw one (brain.mjs says why), and a picture of one where it cannot. */
    if (p === '/qr.svg') {
      const text = url.searchParams.get('text') || ''
      const svg = qr?.(text) ?? null
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' })
      return res.end(svg ?? FAKE_QR)
    }
    /* The wall keyboard's completions (design/keyboard/, C), the brain's way: the house's own sentences, typed words first. */
    const sentences = (here) => rooms.filter((r) => r.id !== 'unassigned').sort((a, b) => (b.id === here) - (a.id === here)).flatMap((r) => {
      const n = r.name.toLowerCase(), out = []
      if (r.devices.some((d) => d.capability === 'light')) out.push(`${n} lights off`, `${n} lights on`, `dim the ${n} lights`)
      if (r.devices.some((d) => d.capability === 'media' && /tv|roku|chromecast|apple tv/i.test(d.name))) out.push(`movie in the ${n}`, `${n} tv off`)
      return out
    }).concat('is anything on?')
    /* The brain's examples: one sentence per kind of thing, the room on screen first, the question last. */
    const examples = (here) => {
      const all = sentences(here)
      return [/ lights off$/, /^movie in the /].map((re) => all.find((s) => re.test(s))).filter(Boolean).concat('is anything on?')
    }
    if (p === '/say/examples') return json(res, { sentences: examples(url.searchParams.get('room')) })
    if (p === '/say/complete') {
      const typed = (url.searchParams.get('text') || '').toLowerCase().replace(/\s+/g, ' ').trim(), all = sentences(url.searchParams.get('room'))
      const hit = (s) => !typed ? 0 : s.startsWith(typed) ? 1 : new RegExp('\\b' + typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(s) ? 2 : -1
      return json(res, { sentences: all.map((s, i) => [hit(s), i, s]).filter(([h]) => h >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , s]) => s).slice(0, 6) })
    }
    /* What the hub heard (design/listening/): the spoken sentences of today and yesterday, newest first. A few are
       made up so the page has something on it; anything said to the mock out loud joins them. */
    if (p === '/say/heard') return json(res, { heard: [...heardHere].reverse() })
    if (p === '/say' && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => { let t = '', spoken = false, meant = null, answering = null; try { ({ text: t = '', spoken = false, meant = null, answering = null } = JSON.parse(b)) } catch {}
      /* "Did you mean ...?" (design/listening/, B): a word no name has asks; a tap, a yes or a name answers it, and a no asks once more */
      const lamp = { id: 'l2', name: 'Floor lamp', label: 'Floor lamp on' }, both = [lamp, { id: 'l1', name: 'Ceiling light', label: 'Ceiling light on' }]
      if (meant) return json(res, { kind: 'done', text: (meant === 'l1' ? 'Ceiling light' : 'Floor lamp') + ' on.', said: t })
      if (answering && /^(yes|yeah|yep)\b/i.test(t)) return answering.options.length > 1 ? json(res, { kind: 'again', text: 'Which one?', options: both, said: t, spoken: 'Which one?' }) : json(res, { kind: 'done', text: 'Floor lamp on.', said: answering.said })
      if (answering && /^(no|nope|nah)\W*$/i.test(t)) return json(res, { kind: 'again', text: 'OK, what did you mean?', options: [], said: t, spoken: 'OK, what did you mean?' })
      if (answering && /ceiling/i.test(t)) return json(res, { kind: 'done', text: 'Ceiling light on.', said: answering.said })
      if (/disco/i.test(t)) return json(res, { kind: 'ask', text: 'Did you mean Floor lamp?', options: [lamp], said: t, spoken: 'Did you mean Floor lamp?' })
      if (/sparkly/i.test(t)) return json(res, { kind: 'ask', text: 'Did you mean Floor lamp or Ceiling light?', options: both, said: t, spoken: 'Did you mean Floor lamp or Ceiling light?' })
      if (spoken) heardHere.push({ at: Date.now() / 1000, said: t, understood: t.length >= 4, text: t.length >= 4 ? 'Kitchen lights off.' : null, who: 'Kitchen screen', room: 'Kitchen' })
      if (/^(is|are|what|who|how)\b/i.test(t)) return json(res, { kind: 'answer', text: 'Front door is locked.', said: t })
      /* C's sentences (design/roofline-early/): start the coming occasion, end it, or back to the dates */
      if (/^(start (the )?christmas|christmas (now|early))$/i.test(t.trim())) return json(res, { kind: 'done', text: 'Christmas has started on the roofline, until Jan 6.', said: t })
      if (/^no more christmas$/i.test(t.trim())) return json(res, { kind: 'done', text: 'No more Christmas on the roofline. Say “back to the dates” to bring it back.', said: t })
      if (/^back to the dates$/i.test(t.trim())) return json(res, { kind: 'done', text: 'The roofline is going by the dates again.', said: t })
      /* a look for the roofline, said (design/roofline/SaidC.dc.html): the brain's grammar is fixed, and this
         answers the shape it gives back so the draft card can be looked at */
      const lk = t.match(/(still|drifting|flickering|chasing|twinkling)( slowly| quickly)?/i)
      if (lk) { const ms = { still: 'still', drifting: 'drift', flickering: 'flicker', chasing: 'chase', twinkling: 'twinkle' }; const cols = (t.match(/red|green|white|blue|orange|purple|pink|gold/gi) || ['red', 'green']).map(c => c.toLowerCase())
        const pace = (lk[2] || (lk[1] === 'still' ? '' : ' slowly')).trim(); const occ = /halloween/i.test(t) ? ['halloween', 'Halloween'] : ['christmas', 'Christmas']
        const words = [...new Set(cols)]; const said = (words.length < 2 ? words[0] : words.slice(0, -1).join(', ') + ' and ' + words.at(-1)) + ', ' + lk[1].toLowerCase() + (pace ? ' ' + pace : '')
        return json(res, { kind: 'look', occasion: occ[0], occasion_name: occ[1], colors: cols, motion: ms[lk[1].toLowerCase()], pace, words: said[0].toUpperCase() + said.slice(1), text: said, said: t }) }
      /* a sentence with a time in it comes back as a routine to keep, never done now (design/routines/). The brain reads
         many more shapes (brain/hub/when.py); this answers the coffee maker's so the card can be looked at */
      const tm = t.match(/coffee maker on at (\d{1,2})(?::(\d\d))?\s*(am|pm)?(.*)/i)
      if (tm) { let h = Number(tm[1]) % 12; if ((tm[3] || '').toLowerCase() === 'pm' || (!tm[3] && h < 7)) h += 12
        const routine = { id: 'coffee-maker', name: 'Coffee maker', room: 'kitchen', when: { time: `${String(h).padStart(2, '0')}:${tm[2] || '00'}` }, if: /weekday/i.test(tm[4]) ? [['weekday', 'in', ['mon', 'tue', 'wed', 'thu', 'fri']]] : [],
          then: [{ device: 'k3', action: 'on' }], enabled: true, by: 'said', said: t,
          ...(/bedtime/i.test(tm[4]) ? { until: { bedtime: true }, after: [{ device: 'k3', action: 'off' }] } : /for an hour/i.test(tm[4]) ? { until: { for: 3600 }, after: [{ device: 'k3', action: 'off' }] } : {}) }
        return json(res, { kind: 'routine', routine, bedtime: rules.bedtime, text: 'Here it is. Keep it, or change a word first.', said: t }) }
      if (/cosy|cozy|nice/i.test(t)) return json(res, { kind: 'action', device: 'l2', device_name: 'Floor lamp', action: 'on', data: { brightness_pct: 30 }, name: 'Floor lamp on, low', said: t })
      if (/when|every|whenever/i.test(t)) return json(res, { kind: 'rule', id: 'x', name: t, room: 'living', when: { time: '21:00' }, then: { intent: 'movie' }, said: t })
      if (t.length < 4) { res.writeHead(422, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: 'Didn\'t catch that. Try ' + examples().map((s) => `"${s}"`).join(', ').replace(/, ([^,]*)$/, ' or $1') + '. Connect the assistant under Routines to ask in your own words.' })) }
      return json(res, { kind: 'done', text: 'Kitchen lights off.', said: t, count: 2 }) }) }
    if (/^\/devices\/[^/]+\/stream/.test(p)) { res.writeHead(502); return res.end() }   // no video here: the viewer settles for stills
    const img = p.match(/^\/devices\/([^/]+)\/image/)
    if (img) {
      // Dated the way the brain dates a frame: the same picture keeps the time it first appeared, so the
      // panel can be watched telling the truth about a camera that never sends a new one. g1 is that
      // camera -- the still it answers with is an hour old and stays an hour old.
      const body = PICS[img[1]] ?? pic('#333', '#111')
      const tag = `"${new TextEncoder().encode(body).length.toString(16)}${img[1]}"`
      const age = img[1] === 'g1' ? 3600 : Math.round((Date.now() - started) / 1000)
      const headers = { 'Cache-Control': 'no-store', ETag: tag, 'X-Frame-Age': String(age) }
      if ((req.headers['if-none-match'] || '').includes(tag)) { res.writeHead(304, headers); return res.end() }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', ...headers }); return res.end(body)
    }
    if (p === '/look' && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let v = {}; try { v = JSON.parse(b) } catch {}
      for (const k of ['style', 'night', 'feel', 'tone', 'layout', 'nav', 'face']) if (v[k]) ambient.look[k] = v[k]   // unknown keys dropped, as the brain does
      json(res, ambient.look)
    }) }
    /* Show this as: the same rule the brain computes, so the pane can be read without a house behind it.
       Kinds that share their controls may stand in for each other and no others -- a plug may be a lamp,
       and may not be a blind. docs/kinds.md. */
    const kindOf = d => (d.kind || d.guess || d.capability).split('.')[0]
    const CONTROLS = { light: 'onoff', switch: 'onoff', fan: 'onoff', alarm: 'onoff', appliance: 'onoff', media: 'onoff+playing', climate: 'temperature', vacuum: 'errand', camera: 'picture' }
    const WORD = { light: 'Light', switch: 'Plug', fan: 'Fan', alarm: 'Alarm', appliance: 'Appliance', media: 'Speaker', climate: 'Thermostat', vacuum: 'Vacuum', camera: 'Camera' }
    const offerFor = d => {
      const wants = CONTROLS[d.capability.split('.')[0]]
      const offer = wants ? Object.keys(CONTROLS).filter(k => CONTROLS[k] === wants) : []
      return offer.length > 1 ? offer : []
    }
    const kinds = p.match(/^\/devices\/([^/]+)\/kinds$/)
    if (kinds) {
      const d = home.rooms.flatMap(r => r.devices).find(x => x.id === kinds[1])
      if (!d) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"detail":"unknown device"}') }
      const offer = offerFor(d)
      return json(res, { capability: d.capability, kind: kindOf(d), offer, words: Object.fromEntries(offer.map(k => [k, WORD[k]])),
                         why: offer.length ? 'This can be switched on and off, so it can be shown as anything that switches on and off. A plug goes off with Everything off; an appliance is part of a machine and is left alone. An alarm is the one that asks before it sounds.' : '' })
    }
    /* a color somebody matched against this room's own lamps, kept so it is one tap next time */
    const keepColor = p.match(/^\/rooms\/([^/]+)\/colors$/)
    if (keepColor && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      const room = home.rooms.find(r => r.id === keepColor[1])
      if (!room) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"detail":"unknown room"}') }
      let h = 0, a = 0; try { const j = JSON.parse(b); h = Math.round(j.hue) % 360; a = Math.max(0, Math.min(100, Math.round(j.amount))) } catch {}
      const near = (c) => Math.min(Math.abs(c[0] - h), 360 - Math.abs(c[0] - h)) <= 8 && Math.abs(c[1] - a) <= 8
      room.colors = [[h, a], ...(room.colors || []).filter(c => !near(c))].slice(0, 6)
      push({ type: 'home', home })
      json(res, { colors: room.colors })
    }) }
    const setLead = p.match(/^\/devices\/([^/]+)\/lead$/)
    if (setLead && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      let k = 'fan'; try { k = JSON.parse(b).lead || 'fan' } catch {}
      const d = home.rooms.flatMap(r => r.devices).find(x => x.id === setLead[1])
      for (const x of home.rooms.flatMap(r => r.devices)) if (d && x.hw && x.hw === d.hw) x.attrs.leads = k
      json(res, { ok: true, leads: k })
    }) }
    const setKind = p.match(/^\/devices\/([^/]+)\/kind$/)
    if (setKind && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); return req.on('end', () => {
      const d = home.rooms.flatMap(r => r.devices).find(x => x.id === setKind[1])
      let k = null; try { k = JSON.parse(b).kind || null } catch {}
      if (d) d.kind = k && k !== (d.guess || d.capability) ? k : null   // the way back is what it would be shown as anyway
      json(res, { ok: true, kind: d ? kindOf(d) : k })
    }) }
    if (PRETEND && req.method === 'POST' && pretendRoute(p, req, res)) return
    if (req.method === 'POST' || req.method === 'DELETE') return json(res, { ok: true })   // forgetting a thing, or a phone leaving, answer like every other change
    res.pass()
  }

  /* How the house is, for a phone's home screen, in brain/hub/glance.py's words: read off the rooms as they are now,
     so in the pretend house a tap shows up here too. */
  function glanceOf(req) {
    const ACTIVE = ['on', 'playing', 'open', 'unlocked', 'cleaning', 'streaming', 'recording'], PASSIVE = ['sensor', 'motion', 'contact', 'camera', 'charger', 'appliance']
    const on = rooms.filter(r => r.devices.some(d => ACTIVE.includes(d.state) && !PASSIVE.includes((d.kind || d.guess || d.capability).split('.')[0]) && !d.attrs?.off_home))
    const said = [!on.length ? 'Everything is off' : on.length === 1 ? `On in the ${on[0].name}` : `On in ${on.length} rooms`]
    const known = presence.people.filter(x => x.home !== null), here = known.filter(x => x.home).length
    if (known.length) said.push(presence.somebody === false || !here ? 'Nobody home' : here === 1 ? '1 person home' : `${here} people home`)
    const all = [...printerNotes(req, env), ...notes], w = ambient.weather
    return { name: home.name, temp: typeof w?.temperature === 'number' ? `${Math.round(w.temperature)}°` : null, sky: w?.condition || null,
             said, needs: all[0]?.text ?? null, count: all.length, at: Math.floor(Date.now() / 1000) }
  }

  /* ---- the pretend house: a tap is kept ----------------------------------------------------------
     The mock answers a tap with ok and changes nothing, which is right for the e2e suite -- one house serves every
     test at once -- and wrong for somebody trying the panel, who would see the light they turned on go off again
     the next time the page asked. So in the pretend house a tap lands in the house and comes back on the stream,
     the way a hub confirms one; a scene does what its intent says to every thing in the room. */
  const deviceById = id => rooms.flatMap(r => r.devices).find(x => x.id === id)
  function act(d, action, data = {}) {
    const a = d.attrs ??= {}
    const set = { on: d.capability === 'media' ? 'idle' : 'on', off: 'off', lock: 'locked', unlock: 'unlocked', open: 'open', close: 'closed',
                  play: 'playing', pause: 'paused', stop: 'idle', start: 'cleaning', return: 'returning', sound: 'playing', sound_off: 'idle' }
    if (action === 'toggle') d.state = d.state === 'on' ? 'off' : 'on'
    else if (action === 'mode' && data.hvac_mode) d.state = data.hvac_mode
    else if (action in set) d.state = set[action]
    if (action === 'on' && data.brightness_pct != null) a.brightness = Math.round(data.brightness_pct * 2.55)
    if (action === 'on' && d.capability === 'light' && !a.brightness && a.supported_color_modes?.some(m => m !== 'onoff')) a.brightness = 255
    if (action === 'off' && 'brightness' in a) a.brightness = 0
    for (const k of ['hs_color', 'rgb_color', 'color_temp_kelvin', 'temperature', 'target_temp_low', 'target_temp_high', 'percentage', 'volume_level', 'sound'])
      if (data[k] != null) a[k] = data[k]
    if (data.hs_color) a.color_mode = 'hs'
    if (data.color_temp_kelvin) a.color_mode = 'color_temp'
    if (action === 'sound_off') { a.sound = null; a.sound_until = null }
    if ((action === 'open' || action === 'close') && a.device_class !== 'garage') a.current_position = action === 'open' ? 100 : 0
    if (a.device_class === 'garage') { if (action === 'stop') d.state = 'open'; d.since = Date.now() / 1000 }   // a door that was stopped is open, part way
    if (action === 'set' && data.position != null) { a.current_position = data.position; d.state = data.position > 0 ? 'open' : 'closed' }
    if (action === 'app' && a.apps?.includes(data.source)) {
      Object.assign(a, { app_name: data.source, media_title: null, media_artist: null, used_apps: [data.source, ...(a.used_apps ?? []).filter(x => x !== data.source)] })
      d.state = 'on'
    }
    push({ type: 'device', device: d })
  }
  function intend(room, intent) {
    Object.assign(room, { intent, set_by: 'panel', hold_until: null })
    for (const [cap, action, data] of scenes[intent] ?? [])
      for (const d of room.devices) if (d.capability === cap && d.state !== 'unavailable') act(d, action, data)
    push({ type: 'intent', room: room.id, intent, set_by: room.set_by, hold_until: null })
  }
  function pretendRoute(p, req, res) {
    const device = p.match(/^\/devices\/([^/]+)\/([a-z_]+)$/), roomIntent = p.match(/^\/rooms\/([^/]+)\/intent\/([^/]+)$/), homeIntent = p.match(/^\/home\/intent\/([^/]+)$/)
    if (!device && !roomIntent && !homeIntent) return false
    let raw = ''
    req.on('data', c => (raw += c))
    req.on('end', () => {
      let b = {}; try { b = JSON.parse(raw) } catch {}
      if (device) {
        const d = deviceById(decodeURIComponent(device[1]))
        if (!d) return json(res, { detail: 'unknown device' })
        if (device[2] === 'rename' && b.name) { d.name = String(b.name); push({ type: 'device', device: d }) }
        else if (device[2] === 'move') {
          const to = rooms.find(r => r.id === (b.room_id ?? 'unassigned')), from = rooms.find(r => r.devices.includes(d))
          if (to && from && to !== from) { from.devices.splice(from.devices.indexOf(d), 1); to.devices.push(d); d.room_id = to.id; push({ type: 'home', home }) }
        } else act(d, device[2], b)
      }
      if (roomIntent) { const r = rooms.find(x => x.id === decodeURIComponent(roomIntent[1])); if (r) intend(r, roomIntent[2]) }
      if (homeIntent) for (const r of rooms) if (r.devices.length) intend(r, homeIntent[1])
      json(res, { ok: true })
    })
    return true
  }

  /* ---- first run, kept --------------------------------------------------------------------------------------
     Each answer changes the house as the brain's does, so the next screen sees it: the names, the engine's first
     account (a moment of Setting up the house), the code, where home is, the rooms, and the end of first run. */
  function firstRun(p, req, res) {
    const answers = ['/setup/owner', '/setup/login', '/setup/pin', '/setup/done', '/location', '/rooms']
    /* Only while first run is on: the lived-in house the rest of the suite shares answers these with ok, as before. */
    if (req.method !== 'POST' || !answers.includes(p) || status.setup_done) return false
    let raw = ''
    req.on('data', c => (raw += c))
    req.on('end', () => {
      let b = {}
      try { b = JSON.parse(raw) } catch {}
      if (p === '/setup/owner') {
        Object.assign(status, { owner: b.name, home: b.home })
        home.name = b.home || home.name
        if (status.driver === 'fresh') {
          engine('connecting')
          setTimeout(() => engine('ready'), 1500)
        }
        return json(res, status)
      }
      if (p === '/setup/login') { engine('ready'); return json(res, status) }
      if (p === '/setup/pin') { status.locked = true; return json(res, status) }
      if (p === '/setup/done') { status.setup_done = true; return json(res, status) }
      if (p === '/location') {
        status.location = true
        ambient.location = { name: b.name, lat: b.lat, lon: b.lon }
        return json(res, { ok: true, weather: ambient.weather.condition })
      }
      const name = String(b.name || '').trim()
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `room_${rooms.length}`
      if (!rooms.some(r => r.id === id)) rooms.splice(Math.max(0, rooms.findIndex(r => r.id === 'unassigned')), 0,
        { id, name, intent: null, set_by: null, hold_until: null, devices: [] })
      status.rooms = rooms.filter(r => r.id !== 'unassigned').length
      json(res, { id, name })
    })
    return true
  }

  /* ---- the drive beside a hub on its USB stick (design/move-to-drive/) ----------------------------
     DRIVE=stick   running from the stick beside a drive with Ubuntu on it: first run asks, or This hub's row
     DRIVE=kept    the same, already answered Keep, so only the row shows
     DRIVE=moved   just moved onto the drive: first run says so once */
  const DRIVE = env.DRIVE ?? ''
  const UBUNTU = { name: 'nvme0n1', serial: 'S6P7NS0T', model: 'Samsung SSD 980 500GB', bytes: 500107862016, empty: false,
                   system: 'Ubuntu 24.04', used: 61e9, last: Math.floor(Date.now() / 1000) - 90000 }
  let driveKept = DRIVE === 'kept', driveSeenMoved = false
  function driveState() {
    if (DRIVE === 'moved') return { from: 'drive', drives: [], drive: null, ask: false, kept: false, moved: !driveSeenMoved, moving: false }
    if (DRIVE === 'stick' || DRIVE === 'kept') return { from: 'stick', drives: [UBUNTU], drive: UBUNTU, ask: !driveKept, kept: driveKept, moved: false, moving: false }
    return { from: 'drive', drives: [], drive: null, ask: false, kept: false, moved: false, moving: false }
  }
  function driveRoute(p, req, res) {
    if (p === '/drive/keep') driveKept = true
    if (p === '/drive/seen') driveSeenMoved = true
    if (p === '/drive/move') return json(res, { ...driveState(), moving: true })
    return json(res, driveState())
  }

  /* ---- the network, and eleven bridges following it ---------------------------------------- */
  const NET = env.NET ?? 'cable'
  const ROOMS = ['Kitchen', 'Living room', 'Landing', 'Hallway', 'Back bedroom', 'Study',
                 'Bathroom', 'Porch', 'Garage', 'Dining room', 'Spare room']
  let netMove = env.MOVE ? seedMove(env.MOVE) : null
  let netSsid = 'Upstairs'

  function seedMove(which) {
    if (which === 'moving') return { state: 'moving', ssid: 'Downstairs', total: 11, followed: ROOMS.slice(0, 3), waiting: ROOMS.slice(3) }
    if (which === 'late') return { state: 'done', ssid: 'Downstairs', total: 11, followed: ROOMS.slice(0, 9), late: ['The hallway', 'The back bedroom'] }
    return { state: 'done', ssid: 'Downstairs', total: 11, followed: ROOMS }
  }

  /* NET=setup is a hub on nothing with its own Wi-Fi up (design/setup-network/, A); NET=setup-alone is the
     same on a card that can't do both. Joining takes three seconds; the password "wrong" is refused.
     NET=screen is that hub seen from the screen plugged into it (design/screen-wifi/, C), which alone is told the
     password; PHONES=1 puts a phone on the hub's Wi-Fi. */
  const SCREEN = NET.startsWith('screen')
  let setupTry = null
  function setupState() {
    const setup = { ssid: 'Elyir Hub 4F2A', both: !NET.endsWith('-alone'), phones: Number(env.PHONES || 0), ...(SCREEN ? { password: 'kite-maple-41' } : {}) }
    const s = { how: 'none', ip: '10.42.0.1', name: 'hub', can_change: true, managed: true,
                bridges: { ssid: '', checked: false, known: false, count: 0 }, setup }
    if (setupTry && Date.now() > setupTry.at) {
      if (setupTry.ok && SCREEN) return { how: 'wifi', ssid: setupTry.ssid, signal: 'strong', ip: '192.168.1.20', name: 'hub', can_change: true, managed: true, bridges: s.bridges, joined: setupTry.ssid }
      if (setupTry.ok) return { ...s, ip: '192.168.1.20', joined: setupTry.ssid }
      return { ...s, reverted: setupTry.ssid, reverted_why: 'password' }
    }
    return s
  }

  function netState() {
    if (NET.startsWith('setup') || SCREEN) return setupState()
    // Mirrors bridge.wifi_for_pucks(): a hub on Wi-Fi hands out the network it is ON, and when that is
    // not the one it holds a password for, `known` goes false and the name is the hub's, not the old one.
    const moved = NET === 'moved'
    const bridges = { ssid: moved ? 'Downstairs' : netSsid, checked: NET === 'wifi' || moved, known: !moved, count: 11 }
    if (NET === 'wifi') return { how: 'wifi', ssid: netSsid, signal: 'strong', band: '5', ip: '192.168.1.30', name: 'hub', can_change: true, managed: true, bridges, bridges_moving: netMove }
    if (NET === 'moved') return { how: 'wifi', ssid: 'Downstairs', signal: 'ok', ip: '192.168.1.30', name: 'hub', can_change: true, managed: true, bridges, bridges_moving: netMove }
    if (NET === 'off') return { how: 'none', ip: '127.0.0.1', name: 'hub', can_change: true, managed: true, bridges, bridges_moving: netMove }
    if (NET === 'none') return { how: 'unknown', ip: '192.168.1.9', name: 'hub', can_change: false, managed: false, bridges, bridges_moving: netMove }
    return { how: 'cable', ip: '192.168.1.9', name: 'hub', can_change: true, spare: null, managed: true, bridges, bridges_moving: netMove }
  }

  function network(p, req, res) {
    if (p === '/network') return json(res, netState())
    if (p === '/network/setup.svg') {
      if (!SCREEN || setupTry?.ok) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ detail: "the hub's own Wi-Fi is not up" })) }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' })
      return res.end(qr?.('WIFI:T:WPA;S:Elyir Hub 4F2A;P:kite-maple-41;;') ?? FAKE_QR)
    }
    if (p === '/network/scan' && (NET.startsWith('setup') || SCREEN)) return json(res, { can_change: true, networks: [
      { ssid: 'Elyir Hub 4F2A', signal: 'strong', band: '2.4', secure: true },
      { ssid: 'Bluebell', signal: 'strong', band: '5', secure: true },
      { ssid: 'Bluebell Guest', signal: 'ok', band: '2.4', secure: true },
      { ssid: 'Cedar Falls Library', signal: 'faint', band: '2.4', secure: true },
      { ssid: 'NETGEAR-72', signal: 'faint', band: '2.4', secure: true },
    ] })
    if (p === '/network/scan') return json(res, { can_change: NET !== 'none', networks: [
      { ssid: 'Downstairs', signal: 'strong', band: '5', secure: true },
      { ssid: 'BT-HUB-9QK2', signal: 'faint', band: '2.4', secure: true },
      { ssid: 'Flat 3 guest', signal: 'faint', band: '2.4', secure: false },
    ] })
    if (p === '/network/done') { netMove = null; return json(res, bridgeNow()) }
    // Moving them over, one every second and a half, so the sheet can be watched rather than described.
    let raw = ''
    req.on('data', c => (raw += c))
    return req.on('end', () => {
      let b = {}
      try { b = JSON.parse(raw) } catch {}
      if ((NET.startsWith('setup') || SCREEN) && p === '/network/hub') {
        setupTry = { ssid: b.ssid, ok: b.password !== 'wrong', at: Date.now() + 3000 }
        /* Online, the rest of the hub downloads and its engine starts: on a hub, minutes; here, a few seconds. */
        if (setupTry.ok && status.driver === 'down') setTimeout(() => engine('fresh'), 7000)
        return json(res, { ...setupState(), moving: { ssid: b.ssid, since: Date.now() / 1000 } })
      }
      netSsid = b.ssid || 'Downstairs'
      netMove = { state: 'moving', ssid: netSsid, total: 11, followed: [], waiting: [...ROOMS] }
      const late = env.MOVE === 'late'
      const tick = setInterval(() => {
        if (!netMove || netMove.state === 'done') return clearInterval(tick)
        const left = late ? 2 : 0
        if (netMove.waiting.length > left) netMove.followed.push(netMove.waiting.shift())
        else {
          netMove = { state: 'done', ssid: netSsid, total: 11, followed: netMove.followed,
                      ...(left ? { late: ['The hallway', 'The back bedroom'] } : {}) }
          clearInterval(tick)
        }
      }, 1500)
      json(res, netMove)
    })
  }
  const listeners = new Set()
  function push(msg) { const s = plain(JSON.stringify(msg)); for (const fn of listeners) fn(s) }

  function handle({ method = 'GET', url = '/', headers = {}, body = '' }) {
    return new Promise((resolve) => {
      const req = {
        method, url, headers, bytes: body instanceof Uint8Array ? body : null,
        on(event, fn) {
          if (event === 'data' && body) queueMicrotask(() => fn(body))
          if (event === 'end') queueMicrotask(fn)
          return req
        },
      }
      const out = { status: 200, headers: {} }
      const res = {
        setHeader(k, v) { out.headers[k] = v },
        writeHead(status, h = {}) { out.status = status; Object.assign(out.headers, h); return res },
        end(b = '') { resolve({ ...out, body: b }) },
        pass() { resolve({ pass: true, headers: out.headers }) },
      }
      route(req, res)
    })
  }

  return { handle, listen(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
}
