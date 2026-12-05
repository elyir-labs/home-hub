// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board's way to the hub: the house's Wi-Fi, then the hub's broker (link.cpp).
#pragma once

#include "contact.h"
#include "said.h"

namespace hub {

// `button` is that this program reads a button somebody can press, which is what lets a board in
// no house ask to be let into one. Without one, and in no house, this does nothing and the board
// is worked from the keyboard alone.
void start(bool button = false);
// True once after each arrival at the broker: everything retained is to be said again.
bool arrived();
void say(const char *leaf, const char *payload);
// An ask the hub sent, handed to the loop that owns the doors, with which door it is for (0, or 1
// for a board that works two). Never carried out from here.
bool asked(int &door, contact::Ask &what);
// The same, for the two words the setup page sends (said.h).
bool told(int &door, said::Setup &what);
// This board's own name on the broker, twelve letters.
const char *chip_id();
// True while the board is at the hub's broker.
bool at_hub();
// True for a board that belongs to a house: one let in by a press, or built with a Wi-Fi.
bool let_in();
// The button was pressed, for whoever is waiting to let this board in. True if anybody could be.
bool pressed();
// True for a board whose house can be forgotten: never one built with its Wi-Fi.
bool forgets();
// Forgets the house, its Wi-Fi and its hub, and starts the board again as new. Does not return.
void forget();
// The house's switch for the light the board is found by (light.h), when the house has just set it.
// Said back with shown(), which is also how the house learns what a board started with.
bool find(bool &on);
void shown(bool on);
// Every pass of the loop that owns the board. `whole` is that the board is doing its job, which is
// what lets a new image keep its place: one that never gets there goes back to the one before.
void tick(bool whole);

}  // namespace hub
