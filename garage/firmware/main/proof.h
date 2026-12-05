// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the board has seen a door do, which is what setting it up waits for.
//
// A garage door of ours is not finished being set up until the house has seen it shut, open, and
// stopped by its safety sensors (design/garage-door-setup/, B, 2 December 2026). The household
// works the door with its own remote and this keeps the ticks:
//
//   shut, open   each end's switch has been seen made.
//   again        the door has been watched from one end to the other and back, so both switches
//                have been seen to let go as well as to make. A switch stuck made never gets here.
//   stopped      the door left its open switch, closing, and came back to it without ever reaching
//                shut. That is what a door does when its safety sensors see something in the way.
//
// WHAT `stopped` CANNOT KNOW. Somebody stopping the door with its remote and sending it back up
// looks the same to two switches. So this is half of a permission and never the whole: the board may
// be told the door closes (`may_close`) only once all four are seen, and the telling is a person's
// tap on the setup page, made after they watched the door turn back by itself. The board's own
// press during a close spoils that run, since then the board knows what turned the door.
//
// Free of ESP-IDF, so test_proof_native.cpp holds it on the Mac. It is fed after every
// contact::Door::tick, and remembers nothing across a restart: the permission is kept, the ticks
// are not.
#pragma once

#include <stdint.h>

#include "contact.h"

namespace proof {

struct Seen {
    bool shut = false, open = false, again = false, stopped = false;

    // `pressing` is the board's own contact, closed.
    void feed(contact::State s, bool pressing) {
        if (s == contact::CLOSED || s == contact::OPEN) {
            const bool at_shut = s == contact::CLOSED;
            (at_shut ? shut : open) = true;
            if (first == contact::STARTING) first = s;
            else if (s != first) far = true;
            else if (far) again = true;
        }
        // A closing run starts when an open door is seen closing, and is clean until the board
        // presses or the door is lost sight of.
        if (s == contact::CLOSING && last == contact::OPEN) { run = true; clean = true; }
        if (run && pressing && s != contact::OPEN) clean = false;
        if (run && s != contact::CLOSING && s != contact::OPEN) run = false;
        if (run && s == contact::OPEN && last == contact::CLOSING) {
            if (clean) stopped = true;
            run = false;
        }
        last = s;
    }

    bool may_close() const { return shut && open && again && stopped; }

    void forget() { *this = Seen(); }

  private:
    contact::State first = contact::STARTING, last = contact::STARTING;
    bool far = false, run = false, clean = false;
};

}  // namespace proof
