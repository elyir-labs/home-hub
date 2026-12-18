// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What an opener says about its own door, picked out of everything else on its wall-button wire.
//
// A LiftMaster opener announces its door on the wire whenever the door starts or finishes moving,
// whoever moved it: the wall button, a remote, a car. So a board that only listens knows the door
// without a switch on it and without being able to move it. This file is that reading and no more.
//
// IT IS ONE DOOR'S (2 December 2026, README.md), read by what changed when the door did:
//
//   which messages are the opener's   the ones whose first and third data bytes are 60 (or 20)
//                                     and 81. The wall button's own messages are 00 or 01 there,
//                                     and one of them ends in the same digit as "shut", so this
//                                     test is what keeps a light switch from closing the door on
//                                     the panel.
//   what the door is doing            the last digit: 1 open, 2 shut, 4 opening, 5 closing.
//
// The bits around those were heard to vary and are not understood. Anything that is not exactly
// one of the four is not a door's state, and the door stays as it was last heard.
//
// THE OPENER ONLY SPEAKS WHEN THE DOOR MOVES. A board that has just started has heard nothing, and
// says so (STARTING, which the house reads as not known) until the door next moves. It is never
// remembered across a restart: a door moved while the board was off would be reported wrongly.
//
// Free of ESP-IDF, so test_heard_native.cpp holds it on the Mac.
#pragma once

#include "contact.h"
#include "secplus2.h"

namespace heard {

// True when the message is the opener's own word about its door, whatever the word: what a wall
// unit takes as the answer to a press (keys.h).
static inline bool opener(const secplus2::Message &m) {
    const uint8_t first = m.data >> 24, third = (m.data >> 8) & 0xff;
    return (first & 0xbf) == 0x20 && third == 0x81;
}

// True when the message is the opener saying where its door is, with `door` set to it.
static inline bool door(const secplus2::Message &m, contact::State &door) {
    if (!opener(m)) return false;
    switch (m.data & 0x0f) {
        case 1: door = contact::OPEN; return true;
        case 2: door = contact::CLOSED; return true;
        case 4: door = contact::OPENING; return true;
        case 5: door = contact::CLOSING; return true;
    }
    return false;
}

}  // namespace heard
