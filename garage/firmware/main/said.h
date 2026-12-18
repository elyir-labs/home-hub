// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the garage door board says to the hub, and the three words it takes back.
//
// The board reaches the house the way the light strip does (strip/firmware/main/app_main.cpp): it
// joins the hub's broker, announces itself once, retained, and the house makes it a device. What it
// announces is a cover with the class `garage`, which is the one thing the panel needs to draw it as
// a door and not a blind (app/src/garage.ts).
//
// THE HOUSE HAS FEWER WORDS FOR A DOOR THAN THE BOARD DOES, and the gap is closed on the side of
// the door being open:
//
//   closed, opening, closing   as they are.
//   open, stopped, lost        all "open". A door that is not at its closed switch is a way into
//                              the house, wherever it stopped. And "stopped" is never sent as the
//                              house's own word: the house turns a stop while closing into
//                              "closed", which a door stopped half way is not. UNCONFIRMED against
//                              a running hub; it is how the house's cover is documented.
//   starting, fault            "None", which the house reads as not known.
//
// The board's own word, why it refused the last ask, and whether it is warning go beside the state
// as attributes. Nothing on the panel shows them yet.
//
// THREE WORDS COME BACK: OPEN, CLOSE, STOP, exactly. Anything else is not an ask. Whether an ask is
// carried out is contact.h's to say, never this file's.
//
// AND TWO MORE, WHILE A DOOR IS BEING SET UP, on a topic of their own: CLOSES, the tap that says the
// door was watched turning back by itself, and FORGET, which takes that away. CLOSES only asks:
// proof.h decides whether the board has seen enough to believe it.
//
// ONE BOARD CAN WORK TWO DOORS (the shop's two roller doors, side by side; garage-board.md). The
// first door's words are where they always were. The second's are its own, with a 2 after the leaf
// (`door2`, `door2/set`, `door2/said`, `setup2/set`), and it is a device of its own to the house
// (`garage_<chip>_2`), so each door is named and put in its room by itself.
//
// Free of ESP-IDF, so test_said_native.cpp holds it on the Mac.
#pragma once

#include <stddef.h>
#include <stdio.h>
#include <string.h>

#include "contact.h"
#include "proof.h"

namespace said {

constexpr const char *BASE = "garage";

static inline int topic(char *out, size_t n, const char *chip, const char *leaf) {
    return snprintf(out, n, "%s/%s/%s", BASE, chip, leaf);
}

constexpr int DOORS_MAX = 2;

// A leaf of door `door` (0 or 1): "door" and "door2", "setup" and "setup2", then the rest.
static inline int leaf(char *out, size_t n, const char *word, int door, const char *rest = "") {
    return snprintf(out, n, "%s%s%s%s", word, door ? "2" : "", *rest ? "/" : "", rest);
}

// The door's own name on the house: `<chip>`, or `<chip>_2` for the second.
static inline int who(char *out, size_t n, const char *chip, int door) {
    return snprintf(out, n, "%s%s", chip, door ? "_2" : "");
}

static inline int config_topic(char *out, size_t n, const char *chip, int door = 0) {
    char w[24];
    who(w, sizeof(w), chip, door);
    return snprintf(out, n, "homeassistant/cover/%s_%s/config", BASE, w);
}

static inline const char *state(contact::State s) {
    switch (s) {
        case contact::CLOSED: return "closed";
        case contact::OPENING: return "opening";
        case contact::CLOSING: return "closing";
        case contact::OPEN:
        case contact::STOPPED:
        case contact::LOST: return "open";
        case contact::STARTING:
        case contact::FAULT: return "None";
    }
    return "None";
}

static inline bool ask(const char *data, size_t len, contact::Ask &what) {
    if (len == 4 && !memcmp(data, "OPEN", 4)) { what = contact::ASK_OPEN; return true; }
    if (len == 5 && !memcmp(data, "CLOSE", 5)) { what = contact::ASK_CLOSE; return true; }
    if (len == 4 && !memcmp(data, "STOP", 4)) { what = contact::ASK_STOP; return true; }
    return false;
}

enum Setup : uint8_t { CLOSES, FORGET };

static inline bool setup(const char *data, size_t len, Setup &what) {
    if (len == 6 && !memcmp(data, "CLOSES", 6)) { what = CLOSES; return true; }
    if (len == 6 && !memcmp(data, "FORGET", 6)) { what = FORGET; return true; }
    return false;
}

// Returns what snprintf would: at least `n` means it did not fit and must not be sent.
//
// The door has no name of its own, only the device's: a door named at setup ("Left door") is the
// device being named, and a door with a name as well reads to the house as "Left door Garage door". A board that
// only watches (watch.cpp) announces a door with nowhere to send an ask, which is how the house
// knows it cannot be moved from here. UNCONFIRMED against a running hub.
static inline int announce(char *out, size_t n, const char *chip, const char *fw, bool moves = true, int door = 0) {
    char w[24], d[8], command[96] = "";
    who(w, sizeof(w), chip, door);
    leaf(d, sizeof(d), "door", door);
    if (moves) snprintf(command, sizeof(command), "\"command_topic\":\"%s/%s/%s/set\",", BASE, chip, d);
    return snprintf(out, n,
                    "{\"name\":null,\"unique_id\":\"%s_%s\",\"device_class\":\"garage\","
                    "%s\"state_topic\":\"%s/%s/%s\","
                    "\"json_attributes_topic\":\"%s/%s/%s/said\","
                    "\"availability_topic\":\"%s/%s/status\","
                    "\"payload_available\":\"online\",\"payload_not_available\":\"offline\","
                    "\"device\":{\"identifiers\":[\"%s_%s\"],\"name\":\"Garage door\","
                    "\"manufacturer\":\"Elyir\",\"model\":\"Garage door board\",\"sw_version\":\"%s\"}}",
                    BASE, w, command, BASE, chip, d, BASE, chip, d, BASE, chip, BASE, w, fw);
}

// Beside the state for a board that only watches: its own word, that it cannot move the door, which
// box it is (so the house knows where to send the switch for its light) and whether the light it is
// found by is on (light.h).
static inline int watching(char *out, size_t n, contact::State door, const char *chip, bool find) {
    return snprintf(out, n, "{\"door\":\"%s\",\"watches\":true,\"box\":\"%s\",\"find\":%s}", contact::word(door), chip,
                    find ? "true" : "false");
}

// `answer` is the last ask's, or null before there has been one. `beam` is whether the door may be
// closed from the house; `seen` is what setting it up is waiting for. `next` is which way a door the
// board stopped goes on the next press, the other way from the way it was going: the panel offers
// that and nothing else (design/garage-door-says/, A). Null for any door that is not stopped.
static inline const char *next_way(const contact::Door &door) {
    if (door.state != contact::STOPPED) return nullptr;
    return door.after == contact::CLOSING ? "open" : door.after == contact::OPENING ? "close" : nullptr;
}

static inline int detail(char *out, size_t n, const contact::Door &door, const proof::Seen &seen, const char *answer) {
    auto yes = [](bool b) { return b ? "true" : "false"; };
    const char *next = next_way(door);
    return snprintf(out, n,
                    "{\"door\":\"%s\",\"warning\":%s,\"stuck\":%s,\"beam\":%s,"
                    "\"seen\":{\"shut\":%s,\"open\":%s,\"again\":%s,\"stopped\":%s},\"answer\":%s%s%s,\"next\":%s%s%s}",
                    contact::word(door.state), yes(door.warn), yes(door.stuck), yes(door.cfg.beam), yes(seen.shut),
                    yes(seen.open), yes(seen.again), yes(seen.stopped), answer ? "\"" : "", answer ? answer : "null",
                    answer ? "\"" : "", next ? "\"" : "", next ? next : "null", next ? "\"" : "");
}

}  // namespace said
