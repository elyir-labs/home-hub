// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The wall unit's keys: what each door's key light shows, and when a press counts as answered.
//
// The unit is a key per door, quiet, with a light to find it by (hardware garage/unit/QuietA,
// chosen 9 December 2026). It never shows where the door is: whoever presses the key is looking at
// it. Each door key's one light says only what the door cannot:
//
//   FIND   low and warm, always, so the key is found in a dark garage. The house can turn it off.
//   SENT   bright for a moment: the press went out on the wire.
//   LOST   red for a few seconds: the press went out and the opener said nothing back, or it could
//          not be said at all. Without it a press that went nowhere is pressed again, and on these
//          openers a second press stops the door.
//
// While the unit is being set up or has lost the hub, its keys speak the garage board's colors
// instead of FIND (light.h), but a press always shows SENT or LOST over them: that answers a hand
// that is on the key now. The hold that forgets the house outranks everything.
//
// AN ANSWER IS ANYTHING THE OPENER SAYS ABOUT ITS DOOR within `answer_within` of a door press
// (heard::opener). Not only the four states heard.h knows: a press that stops a moving door may
// be answered with a word nobody has decoded yet, and that is still an answer. The light key's
// answer is not known on the wire, so a light press shows SENT and is never judged.
//
// The lock key stays lit while the remotes are locked out. What the opener says about its lock is
// not known on the wire yet either, so for now the unit lights it only on its own word (`locked`).
//
// Free of ESP-IDF, so test_keys_native.cpp holds it on the Mac.
#pragma once

#include <stdint.h>

#include "light.h"

namespace keys {

enum Shown : uint8_t { DARK, FIND, SENT, LOST };

struct Config {
    uint32_t sent_for = 700;          // bright after a press
    uint32_t answer_within = 3000;    // a door press the opener has not answered by then went nowhere
    uint32_t lost_for = 5000;         // red for this long
    uint32_t again_after = 700;       // a key is not taken again sooner: a bounce, or a finger resting
};

// One door's key: its light, and whether its last press was answered.
struct Door {
    Config cfg;

    // A door press may be said now: not one already this soon after the last.
    bool may_press(uint32_t now) const { return !ever || now - pressed_at >= cfg.again_after; }

    // A press went out on the wire. `judged`: the opener is expected to answer it (the door key).
    void sent(uint32_t now, bool judged) {
        ever = true;
        pressed_at = now;
        waiting = judged;
        lost = false;
    }
    // A press could not be said at all: nothing went out.
    void failed(uint32_t now) {
        ever = true;
        pressed_at = now;
        waiting = false;
        lost = true;
        lost_at = now;
    }
    // The opener said something about its door.
    void answered() { waiting = false; }

    Shown shown(bool find, uint32_t now) {
        if (waiting && now - pressed_at >= cfg.answer_within) {
            waiting = false;
            lost = true;
            lost_at = now;
        }
        if (lost) {
            if (now - lost_at < cfg.lost_for) return LOST;
            lost = false;
        }
        if (ever && now - pressed_at < cfg.sent_for) return SENT;
        return find ? FIND : DARK;
    }

    bool waiting_for_answer() const { return waiting; }

  private:
    bool ever = false, waiting = false, lost = false;
    uint32_t pressed_at = 0, lost_at = 0;
};

// A door key's color. `setup` is what the unit as a whole is saying (light.h); its working light is
// FIND or DARK, and only then does the key show its own.
static inline light::Rgb color(Shown key, light::What setup, uint32_t now, const light::Config &cfg = light::Config()) {
    if (setup == light::HOLD) return light::color(light::HOLD, now, cfg);
    switch (key) {
        case LOST: return light::color(light::HOLD, now, cfg);   // the same red
        case SENT: return {(uint8_t)(cfg.level * 3 > 255 ? 255 : cfg.level * 3), (uint8_t)(cfg.level * 2), (uint8_t)(cfg.level / 2)};
        default: break;
    }
    if (setup != light::FIND && setup != light::DARK) return light::color(setup, now, cfg);
    return key == FIND && setup == light::FIND ? light::color(light::FIND, now, cfg) : light::Rgb{0, 0, 0};
}

// The lock key: amber at the light-to-find-it-by's level while locked, dark otherwise.
static inline light::Rgb lock_color(bool locked, const light::Config &cfg = light::Config()) {
    if (!locked) return {0, 0, 0};
    const uint32_t l = cfg.find_level * 2;
    return {(uint8_t)(255 * l / 255), (uint8_t)(144 * l / 255), 0};
}

static inline const char *word(Shown s) {
    switch (s) {
        case DARK: return "dark";
        case FIND: return "to find it by";
        case SENT: return "sent";
        case LOST: return "no answer";
    }
    return "?";
}

}  // namespace keys
