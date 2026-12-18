// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// How a board in no house is let into one: found over Bluetooth, and told the Wi-Fi after a press.
//
// It is the light strip's way in (strip/firmware/main/prov.h), so the hub lets a garage door board
// in with the code it already has. The strip shares its radio with Matter and works around it at
// every step; this board has the radio to itself, so way_in.cpp is only the door.
//
// THE PROOF IS A PRESS. Anything in radio range can talk to a board that is asking to be let in.
// None of it is handed the household's Wi-Fi until somebody has pressed the button on the board,
// and the board is what refuses, not the hub (way_in_rules.h).
#pragma once

#include "way_in_rules.h"

namespace way_in {

// Both are called from tasks that are not the caller's, with little stack: note it and return.
struct Got {
    void (*hub)(const Details &);   // the hub said where it is, in whole or in part
    void (*wifi)();                 // the house's Wi-Fi took what the board was handed: it is in
};

// Asks to be let in, and goes on asking until it is. Wants Wi-Fi and the event loop already made
// (link.cpp). Returns at once; the asking starts a moment later.
void start(Got got);
// The button was pressed. True if anybody could have been waiting for it.
bool press();
// True while the board is asking to be let in.
bool open();

}  // namespace way_in
