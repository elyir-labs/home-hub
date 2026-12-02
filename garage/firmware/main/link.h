// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board's way to the hub: the house's Wi-Fi, then the hub's broker (link.cpp).
#pragma once

#include "contact.h"
#include "said.h"

namespace hub {

// Does nothing in a build given no Wi-Fi, which is then worked from the keyboard alone.
void start();
// True once after each arrival at the broker: everything retained is to be said again.
bool arrived();
void say(const char *leaf, const char *payload);
// An ask the hub sent, handed to the loop that owns the door. Never carried out from here.
bool asked(contact::Ask &what);
// The same, for the two words the setup page sends (said.h).
bool told(said::Setup &what);
// Every pass of the loop that owns the board. `whole` is that the board is doing its job, which is
// what lets a new image keep its place: one that never gets there goes back to the one before.
void tick(bool whole);

}  // namespace hub
