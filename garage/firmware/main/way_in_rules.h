// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The rules of being let into a house, apart from the radio that carries them (way_in.cpp).
//
// A board in no house can be found by anything in radio range, and anything may open a session
// with it: the password is fixed and public. What it will not do is take a Wi-Fi until somebody
// standing at it has pressed its button, and that is the Gate here. The rest is what the hub and
// the board have to agree on to the letter, kept where a test can hold it: the name the board is
// found by, where each characteristic lives, and the lines the hub says where it is in.
//
// The hub's half is brain/hub/strip_door.py, written for the light strip, and this matches it.
//
// Free of ESP-IDF, so test_way_in_native.cpp holds it on the Mac.
#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace way_in {

// Two minutes: the walk from the board to the wall and back. It is also how long anybody else in
// radio range would have.
constexpr uint64_t OPEN_FOR_MS = 120000;

struct Gate {
    // A press counts only while the board is asking to be let in. Returns whether it did.
    bool press(bool door_open, uint64_t now) {
        if (!door_open) return false;
        pressed = true;
        at = now;
        return true;
    }
    bool open(uint64_t now) {
        if (!pressed) return false;
        if (now - at >= OPEN_FOR_MS) { pressed = false; return false; }
        return true;
    }

  private:
    bool pressed = false;
    uint64_t at = 0;
};

// What the `press` endpoint answers. The hub asks "?" until it hears "pressed". "rhythm" is the
// light strip's way in for a strip nobody can reach, by counting flashes; this board has no such
// way and its button is always in reach, so it says "ok" as a strip would and changes nothing.
static inline const char *press_answer(const char *asked, size_t len, bool gate_open) {
    if (len == 6 && !memcmp(asked, "rhythm", 6)) return "ok";
    return gate_open ? "pressed" : "waiting";
}

// Where the hub is, as it says it on the `hub` endpoint: lines of key=value. Four keys are kept
// and any other is refused out loud, so the two halves disagreeing shows up at setup and not as
// a board that never speaks.
struct Details {
    enum : uint8_t { MHOST = 1, MUSER = 2, MPASS = 4, BASE = 8 };
    char mhost[64] = "", muser[64] = "", mpass[128] = "", base[32] = "";
    uint8_t got = 0;
    int taken = 0, refused = 0;

    const char *answer() const { return refused ? "partial" : taken ? "ok" : "empty"; }
};

static inline Details details(const char *body, size_t len) {
    Details d;
    size_t at = 0;
    while (at < len) {
        const char *line = body + at;
        const char *nl = (const char *)memchr(line, '\n', len - at);
        const size_t n = nl ? (size_t)(nl - line) : len - at;
        at += n + 1;
        const char *eq = (const char *)memchr(line, '=', n);
        if (!eq || eq == line) continue;   // not a line of ours at all, as the strip reads it
        const size_t k = (size_t)(eq - line), v = n - k - 1;
        char *to = nullptr;
        size_t room = 0;
        uint8_t bit = 0;
        auto is = [&](const char *key) { return k == strlen(key) && !memcmp(line, key, k); };
        if (is("mhost")) { to = d.mhost; room = sizeof(d.mhost); bit = Details::MHOST; }
        else if (is("muser")) { to = d.muser; room = sizeof(d.muser); bit = Details::MUSER; }
        else if (is("mpass")) { to = d.mpass; room = sizeof(d.mpass); bit = Details::MPASS; }
        else if (is("base")) { to = d.base; room = sizeof(d.base); bit = Details::BASE; }
        // Too long is refused and never cut short: half a password is a board that cannot join.
        if (!to || v >= room || memchr(eq + 1, 0, v)) { d.refused++; continue; }
        memcpy(to, eq + 1, v);
        to[v] = 0;
        d.got |= bit;
        d.taken++;
    }
    return d;
}

// The hub tells a garage door board from a light strip by this, and finds both by "PROV_".
constexpr const char *NAME_PREFIX = "PROV_GD_";

// `mac` is the six bytes of the board's own Wi-Fi address; `out` wants 15 bytes.
static inline int name(char *out, size_t n, const uint8_t *mac) {
    return snprintf(out, n, "%s%02x%02x%02x", NAME_PREFIX, mac[3], mac[4], mac[5]);
}

// 1775244d-6b43-439b-877c-060f2d9bed07, the way the radio carries it: last byte first.
constexpr uint8_t SERVICE[16] = {0x07, 0xed, 0x9b, 0x2d, 0x0f, 0x06, 0x7c, 0x87,
                                 0x9b, 0x43, 0x43, 0x6b, 0x4d, 0x24, 0x75, 0x17};

// One characteristic for each thing the hub can ask, with the name it is asked by.
struct Endpoint {
    uint16_t id;
    const char *name;
};
constexpr Endpoint ENDPOINTS[] = {{0xFF4F, "prov-ctrl"}, {0xFF50, "prov-scan"}, {0xFF51, "prov-session"},
                                  {0xFF52, "prov-config"}, {0xFF53, "proto-ver"}, {0xFF54, "hub"},
                                  {0xFF55, "press"}};
constexpr int ENDPOINT_COUNT = sizeof(ENDPOINTS) / sizeof(ENDPOINTS[0]);
constexpr uint16_t PRESS_ID = 0xFF55;

// A characteristic is the service with its own number in place of "244d": 1775ff52-6b43-...
static inline void characteristic(uint8_t out[16], uint16_t id) {
    memcpy(out, SERVICE, 16);
    out[12] = (uint8_t)(id & 0xff);
    out[13] = (uint8_t)(id >> 8);
}

static inline const char *endpoint_name(uint16_t id) {
    for (const Endpoint &e : ENDPOINTS)
        if (e.id == id) return e.name;
    return nullptr;
}

}  // namespace way_in
