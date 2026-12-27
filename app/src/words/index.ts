// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* Every word the panel puts on screen, by area. Add an area by adding its file here; docs/copy.md says how. */
import { makeWords, type KeysOf } from './make'
import common from './common.json'
import routines from './routines.json'
import devices from './devices.json'
import why from './why.json'
import weather from './weather.json'
import tiles from './tiles.json'
import garage from './garage.json'
import power from './power.json'
import music from './music.json'
import printers from './printers.json'
import rooms from './rooms.json'
import home from './home.json'
import strip from './strip.json'
import roofline from './roofline.json'
import switches from './switches.json'
import bridge from './bridge.json'
import adding from './adding.json'
import things from './things.json'
import house from './house.json'
import hub from './hub.json'
import developer from './developer.json'
import drive from './drive.json'
import passcode from './passcode.json'
import accounts from './accounts.json'
import leaving from './leaving.json'
import network from './network.json'
import location from './location.json'
import look from './look.json'
import screen from './screen.json'
import signals from './signals.json'
import notes from './notes.json'
import history from './history.json'
import photos from './photos.json'
import people from './people.json'
import setup from './setup.json'
import address from './address.json'
import join from './join.json'
import asks from './asks.json'
import away from './away.json'
import app from './app.json'
import band from './band.json'
import reach from './reach.json'
import command from './command.json'
import keyboard from './keyboard.json'
import tv from './tv.json'
import rest from './rest.json'
import scenes from './scenes.json'
import elyir from './elyir.json'
import cameras from './cameras.json'
import recordOn from './recordOn.json'
import nest from './nest.json'
import remote from './remote.json'

export const AREAS = {
  common,
  routines,
  devices,
  why,
  weather,
  tiles,
  garage,
  power,
  music,
  printers,
  rooms,
  home,
  strip,
  roofline,
  switches,
  bridge,
  adding,
  things,
  house,
  hub,
  developer,
  drive,
  passcode,
  accounts,
  leaving,
  network,
  location,
  look,
  screen,
  signals,
  notes,
  history,
  photos,
  people,
  setup,
  address,
  join,
  asks,
  away,
  app,
  band,
  reach,
  command,
  keyboard,
  tv,
  rest,
  scenes,
  elyir,
  cameras,
  recordOn,
  nest,
  remote,
}

export type WordKey = KeysOf<typeof AREAS>
export const { t, entry } = makeWords(AREAS)
