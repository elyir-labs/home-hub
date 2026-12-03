// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The one light on a garage door board: what it says, and when.
//
// It speaks the bridge's colors while somebody is setting the board up or something is wrong, and
// then keeps a low warm light so the box and its button can be found in a dark garage
// (design/garage-board-light/, A with a light to find it by, 2 December 2026):
//
//   NEW       breathing white   not let into a house yet: this is when the house can find it
//   JOINING   blinking amber    it has a Wi-Fi and has not reached the hub since it started
//   GOOD      green             the minute after it reaches the hub, and the minute after a press
//   FIND      low and warm      working. The house can turn this off, and then working is DARK
//   TROUBLE   slow amber        five minutes without the Wi-Fi or the hub, for as long as it lasts
//   HOLD      red               the button is being held: this press forgets the house
//
// TROUBLE ALWAYS WINS over the light to find it by, and the house turning that off never turns off
// anything else. A board that loses the hub for a moment keeps the light it had: amber after a
// blip of seconds would be a fault report nobody should have to read. The light is never about the
// door.
//
// THESE ARE AN EMITTER'S COLORS, not a screen's: the channels a color does not need are at or near
// zero, or the eye reads it as white. And the caller writes the light only when `color` changes: it
// latches, and rewriting a steady color is how one misread frame becomes many.
//
// Free of ESP-IDF, so test_light_native.cpp holds it on the Mac.
#pragma once

#include <stdint.h>

namespace light {

enum What : uint8_t { DARK, NEW, JOINING, GOOD, FIND, TROUBLE, HOLD };

struct Rgb {
    uint8_t r, g, b;
    bool operator==(const Rgb &o) const { return r == o.r && g == o.g && b == o.b; }
    bool operator!=(const Rgb &o) const { return !(*this == o); }
};

struct Config {
    uint32_t good_for = 60000;         // green after arriving, and after a press
    uint32_t trouble_after = 300000;   // without the hub this long is trouble
    uint8_t level = 64;                // how bright the colors are, of 255
    uint8_t find_level = 10;           // and the light to find it by
};

struct Lamp {
    Config cfg;
    bool find = true;   // the house's switch for the light to find it by

    // `let_in`: the board belongs to a house. `up`: it is at the hub now. `held`: the button's hold has armed.
    What what(bool let_in, bool up, bool held, uint32_t now) {
        if (held) return HOLD;
        if (!let_in) return NEW;
        if (up && !was_up) { arrived = now; ever = true; }
        if (!up && was_up) lost = now;
        was_up = up;
        if (!up) {
            if (!ever) return JOINING;
            if (now - lost >= cfg.trouble_after) return TROUBLE;
        } else if (now - arrived < cfg.good_for) return GOOD;
        if (pressed && now - pressed_at < cfg.good_for) return up ? GOOD : JOINING;
        return find ? FIND : DARK;
    }

    // A short press: the board says how it is for a minute, whatever the house's switch says.
    void press(uint32_t now) { pressed = true; pressed_at = now; }

  private:
    bool was_up = false, ever = false, pressed = false;
    uint32_t arrived = 0, lost = 0, pressed_at = 0;
};

// What the light is at this instant. Blinks are whole steps and the breath moves in sixteen, so
// the color changes a few times a second at most and is steady in between.
static inline Rgb color(What what, uint32_t now, const Config &cfg = Config()) {
    auto at = [](uint8_t r, uint8_t g, uint8_t b, uint32_t level) {
        return Rgb{(uint8_t)(r * level / 255), (uint8_t)(g * level / 255), (uint8_t)(b * level / 255)};
    };
    switch (what) {
        case DARK: return {0, 0, 0};
        case NEW: {   // four seconds a breath, never quite out
            const uint32_t step = (now % 4000) / 125, up = step < 16 ? step : 31 - step;
            return at(255, 255, 255, cfg.level * (2 + up) / 18);
        }
        case JOINING: return (now / 250) % 2 ? Rgb{0, 0, 0} : at(255, 144, 0, cfg.level);
        case GOOD: return at(0, 224, 96, cfg.level);
        case FIND: return at(255, 122, 16, cfg.find_level);
        case TROUBLE: return (now / 1500) % 2 ? Rgb{0, 0, 0} : at(255, 144, 0, cfg.level);
        case HOLD: return at(255, 20, 0, cfg.level);
    }
    return {0, 0, 0};
}

static inline const char *word(What w) {
    switch (w) {
        case DARK: return "dark";
        case NEW: return "new";
        case JOINING: return "joining";
        case GOOD: return "good";
        case FIND: return "to find it by";
        case TROUBLE: return "trouble";
        case HOLD: return "hold";
    }
    return "?";
}

}  // namespace light
