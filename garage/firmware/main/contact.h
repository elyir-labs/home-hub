// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A door whose opener only has a button: when the board may press it, and what it knows meanwhile.
//
// Some openers do not talk. The shop's roller doors (Automatic Technology GDO-6V4) take a contact
// across two terminals and that is all: one press moves the door, the next stops it, the next sends
// it back the other way (measured 30 November 2026). Nothing comes back from the opener, so the
// board has two magnet switches, one made when the door is fully closed and one when fully open,
// and has to work out the rest. A press is blind: the same press opens, stops or closes depending
// on what the door was doing, and a remote in somebody's car presses the same button unseen.
//
// So the whole of this file is one question, asked before every press: does the board know what
// this press will do? The rules, each held by test_contact_native.cpp:
//
//   NOTHING IS PRESSED THAT WAS NOT ASKED FOR, and nothing asked before a restart survives it. The
//   contact is open when this starts and stays open until an ask is accepted.
//   A PRESS IS ONLY MADE FROM A PLACE THE SWITCHES VOUCH FOR: fully closed, fully open, moving away
//   from an end the board watched it leave, or stopped by the board's own press. A door found
//   between the two with no history is LOST and is not pressed at all; somebody moves it to an end
//   with the opener's own button and the board knows again.
//   STOP NEVER STARTS A DOOR. It presses only while the door is moving, and anywhere else it is
//   refused, because the same press on a still door would move it.
//   CLOSING IS WARNED FIRST, for `warn_for`, and the warning goes on while a door the board sent
//   is closing. Any ask during the warning calls it off, and so does the door being moved by
//   somebody else. A door stopped half way is warned before either direction, because if a remote
//   has been pressed since, the board's idea of which way it will go is wrong.
//   NO BEAM, NO CLOSE. A door whose opener has no working safety beam (told at setup, `beam`) is
//   never closed from here.
//   BOTH SWITCHES MADE AT ONCE IS A FAULT, not a door, and nothing is pressed.
//
// WHAT THIS CANNOT KNOW, and so where the switches go. A stop pressed just as the door reaches an
// end lands on a door that has already stopped, and starts it again. The board cannot see that
// moment; the installation closes it: each switch is set to make a little before the door's own
// limit, so the board counts the door as arrived, and refuses the stop, before the opener does.
//
// Free of ESP-IDF, so the test holds it on the Mac. Times are milliseconds and may wrap.
#pragma once

#include <stdint.h>

namespace contact {

struct Config {
    uint32_t press_for = 1000;     // about a second moved the GDO-6V4; a shorter press is untried
    uint32_t press_gap = 1000;     // the contact rests this long before it may close again
    uint32_t settle = 150;         // a switch reading counts once it has held this long
    uint32_t start_within = 4000;  // a pressed door has left its end by now, or the press did nothing
    uint32_t travel_max = 60000;   // a door moving longer than this has stopped somewhere unseen
    uint32_t warn_for = 5000;      // UNVERIFIED: to be read from UL 325 before a door is closed unwatched
    bool beam = false;
};

enum State : uint8_t { STARTING, CLOSED, OPEN, OPENING, CLOSING, STOPPED, LOST, FAULT };
enum Ask : uint8_t { ASK_OPEN, ASK_CLOSE, ASK_STOP };
enum Answer : uint8_t {
    DOING,       // pressed
    WARNING,     // accepted: it warns, then presses
    ALREADY,     // the door is there, going there, or about to
    CANCELED,    // the warning was called off and nothing was pressed
    NOT_YET,     // the switches have not been read since the board started
    BUSY,        // the contact is closed or resting
    MOVING,      // only stop is taken while the door moves
    NOT_MOVING,  // stop was asked of a still door
    WRONG_WAY,   // the door is stopped and its next press goes the other way
    CANT_TELL,   // the door is between the switches and the board did not see how it got there
    SENSORS,     // both switches are made
    NO_BEAM,     // closing was asked of a door with no safety beam
};

static inline const char *word(State s) {
    switch (s) {
        case STARTING: return "starting";
        case CLOSED: return "closed";
        case OPEN: return "open";
        case OPENING: return "opening";
        case CLOSING: return "closing";
        case STOPPED: return "stopped";
        case LOST: return "lost";
        case FAULT: return "fault";
    }
    return "?";
}

static inline const char *word(Answer a) {
    switch (a) {
        case DOING: return "doing";
        case WARNING: return "warning";
        case ALREADY: return "already";
        case CANCELED: return "canceled";
        case NOT_YET: return "not yet";
        case BUSY: return "busy";
        case MOVING: return "moving";
        case NOT_MOVING: return "not moving";
        case WRONG_WAY: return "wrong way";
        case CANT_TELL: return "cannot tell";
        case SENSORS: return "sensors";
        case NO_BEAM: return "no beam";
    }
    return "?";
}

struct Door {
    Config cfg;

    State state = STARTING;
    State after = STARTING;  // while STOPPED: which way it was going when the board stopped it
    bool contact = false;    // the output: true closes the relay across the opener's button
    bool warn = false;       // the output: beeper and light
    bool stuck = false;      // the last press from an end moved nothing

    void tick(bool closed_made, bool open_made, uint32_t now) {
        const uint8_t raw = (closed_made ? 1 : 0) | (open_made ? 2 : 0);
        if (raw != seen) { seen = raw; seen_at = now; }
        if (seen != read && now - seen_at >= cfg.settle) read = seen;
        if (contact && now - press_at >= cfg.press_for) contact = false;
        if (read == UNREAD) return;

        const State was = state;
        if (read == 3) state = FAULT;
        else if (read == 1) state = CLOSED;
        else if (read == 2) state = OPEN;
        else if (was == CLOSED) { state = OPENING; moved_at = now; }
        else if (was == OPEN) { state = CLOSING; moved_at = now; ours = ours || pressed_lately(now); }
        else if (was == STARTING || was == FAULT) state = LOST;
        else if ((was == OPENING || was == CLOSING) && now - moved_at >= cfg.travel_max) state = LOST;

        if (state != was) stuck = false;

        if (watching) {
            if (state != watched) watching = false;
            else if (now - press_at >= cfg.press_for + cfg.start_within) { watching = false; stuck = true; }
        }
        // A close the board sent is its own from the press until the door is shut, the open switch's
        // last moment included.
        if (state != CLOSING && !(state == OPEN && watching)) ours = false;

        if (pending != STARTING) {
            if (state != pending_from) pending = STARTING;
            else if (now - pending_at >= cfg.warn_for) {
                const State want = pending;
                pending = STARTING;
                press(now);
                if (state == STOPPED) { state = want; moved_at = now; }
                ours = want == CLOSING;
            }
        }
        warn = pending != STARTING || ours;
    }

    Answer ask(Ask what, uint32_t now) {
        if (state == STARTING) return NOT_YET;
        if (state == FAULT) return SENSORS;
        if (pending != STARTING) {
            const bool same = (what == ASK_OPEN && pending == OPENING) || (what == ASK_CLOSE && pending == CLOSING);
            if (same) return ALREADY;
            pending = STARTING;
            warn = false;
            return CANCELED;
        }
        if (what == ASK_STOP) {
            if (state != OPENING && state != CLOSING) return NOT_MOVING;
            if (busy(now)) return BUSY;
            after = state;
            press(now);
            state = STOPPED;
            ours = false;
            warn = false;
            return DOING;
        }
        const State to = what == ASK_OPEN ? OPENING : CLOSING;
        const State there = what == ASK_OPEN ? OPEN : CLOSED;
        const State from = what == ASK_OPEN ? CLOSED : OPEN;
        if (state == there || state == to) return ALREADY;
        if (state == OPENING || state == CLOSING) return MOVING;
        if (state == LOST) return CANT_TELL;
        // A stopped door's next press undoes the way it was going.
        if (state == STOPPED && after == to) return WRONG_WAY;
        if (what == ASK_CLOSE && !cfg.beam) return NO_BEAM;
        if (busy(now)) return BUSY;
        stuck = false;
        if (state == from && what == ASK_OPEN) {
            press(now);
            return DOING;
        }
        pending = to;
        pending_from = state;
        pending_at = now;
        warn = true;
        return WARNING;
    }

    bool busy(uint32_t now) const {
        return contact || (pressed && now - press_at < cfg.press_for + cfg.press_gap);
    }

  private:
    static constexpr uint8_t UNREAD = 0xff;
    uint8_t seen = UNREAD, read = UNREAD;
    uint32_t seen_at = 0, press_at = 0, moved_at = 0, pending_at = 0;
    bool pressed = false, ours = false, watching = false;
    State pending = STARTING, pending_from = STARTING, watched = STARTING;

    bool pressed_lately(uint32_t now) const {
        return pressed && now - press_at < cfg.press_for + cfg.start_within;
    }

    void press(uint32_t now) {
        contact = true;
        pressed = true;
        press_at = now;
        watching = state == CLOSED || state == OPEN;
        watched = state;
    }
};

}  // namespace contact
