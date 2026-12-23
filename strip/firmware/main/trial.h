// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Whether this image is on trial, and who takes it back if it fails.
//
// Every strip we flash by cable has a bootloader that does this itself: it starts a new image marked
// "pending", and if the image restarts before confirming itself, starts the one before (fwupdate.h).
// An SP803E never gets our bootloader. It keeps the ESP-IDF 3.3 one WLED put there, because rewriting a
// bootloader over the air is the one step a power cut never forgives (strip/mover/README.md), and
// whether that bootloader was built to take images back is BTF's choice, not ours.
//
// What every ESP-IDF bootloader since 3.3 agrees on is enough to do it ourselves. One that does not take
// images back never touches the state our update wrote, so a new image finds itself still "new" rather
// than "pending" -- which is how it knows. And all of them refuse an entry marked invalid and start the
// other slot instead, so marking ourselves invalid still goes back. What that cannot catch is a crash
// before app_main, which a bootloader with rollback would; so starts are counted, and a crash anywhere
// after fwupdate::begin is a start that counts.
//
// THE FIRST START AFTER THE MOVER is a trial of its own. strip/mover writes our first image as neither
// new nor valid but "undefined", which every bootloader leaves alone, and stays in the other slot. An
// SP803E has no serial console anybody can reach, so an image that cannot start there -- out of memory
// on an ESP32 with no PSRAM is the likely way -- would otherwise be a unit nobody can fix without
// opening it. Instead it goes back to the mover, whose page says so and takes another image. It has no
// hub to reach yet (it has not been set up), so it proves itself by staying up rather than by the hub.
//
// Free of ESP-IDF, so test_trial_native.cpp can hold it to that. The states are ESP-IDF's
// esp_ota_img_states_t, the same numbers in 3.3 and 6.0; fwupdate.cpp asserts they still are.
#pragma once

#include <stdint.h>

namespace trial {

constexpr uint32_t NEW = 0x0;             // ESP_OTA_IMG_NEW: written by an update, not yet started
constexpr uint32_t PENDING_VERIFY = 0x1;  // ESP_OTA_IMG_PENDING_VERIFY: started by a bootloader that can take it back
constexpr uint32_t UNDEFINED = 0xFFFFFFFF;  // ESP_OTA_IMG_UNDEFINED: written by something without rollback, the mover

// How many times an image on a trial of our own may start before it is given up on. A power cut
// during the trial is one; a crash loop gets here within a minute.
constexpr uint8_t BOOTS = 3;

// How long the first image after the mover has to stay up to have proved itself, when nothing has
// set it up yet. Long enough to cover being set up straight after it is put on, which is when Matter,
// Bluetooth and the Wi-Fi all want memory at once.
constexpr int64_t FIRST_SETTLES_MS = 10 * 60 * 1000;

enum class Kind { none, bootloader, ours, first };

// `state` is the running slot's; `tried` whether this is the version we restarted into; `after_mover`
// whether the other slot holds strip/mover.
inline Kind of(uint32_t state, bool tried, bool after_mover) {
    if (state == PENDING_VERIFY) return Kind::bootloader;
    if (state == NEW && tried) return Kind::ours;
    if (state == UNDEFINED && after_mover) return Kind::first;
    return Kind::none;
}

// After counting this start: whether to go back now rather than try again.
inline bool give_up(uint8_t boots) { return boots >= BOOTS; }

}  // namespace trial
