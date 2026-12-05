// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// main/said.h on the Mac: what the board tells the hub, and what it takes for an ask.
//
//     c++ -std=c++17 -O1 -o /tmp/said test_said_native.cpp && /tmp/said
//
// The one that matters is the first: a door that is anywhere but shut must never reach the house as
// closed. What this cannot hold is that a running hub reads these words as written here.
#include "main/said.h"

#include <stdio.h>
#include <string>

static int failures = 0;

#define CHECK(cond, ...)                                    \
    do {                                                    \
        if (!(cond)) {                                      \
            printf("  FAIL: ");                             \
            printf(__VA_ARGS__);                            \
            printf("   (%s:%d)\n", __FILE__, __LINE__);     \
            failures++;                                     \
        }                                                   \
    } while (0)

using namespace contact;

// Every brace and bracket closed in order and every string ended: enough to catch a format string
// with a quote out of place, which is the mistake a hand-written message makes.
static bool balanced(const std::string &s) {
    std::string open;
    bool in = false;
    for (char c : s) {
        if (in) { if (c == '"') in = false; continue; }
        if (c == '"') in = true;
        else if (c == '{' || c == '[') open += c;
        else if (c == '}' || c == ']') {
            if (open.empty() || open.back() != (c == '}' ? '{' : '[')) return false;
            open.pop_back();
        }
    }
    return !in && open.empty();
}

static void only_a_shut_door_is_closed() {
    printf("only a door at its closed switch is said to be closed\n");
    for (int s = STARTING; s <= FAULT; s++) {
        const std::string w = said::state((State)s);
        CHECK((w == "closed") == (s == CLOSED), "%s is said as %s", word((State)s), w.c_str());
        CHECK(w != "stopped", "%s is said as stopped, which the house may turn into closed", word((State)s));
    }
    CHECK(std::string(said::state(STOPPED)) == "open" && std::string(said::state(LOST)) == "open", "a door half way is not open");
    CHECK(std::string(said::state(OPENING)) == "opening" && std::string(said::state(CLOSING)) == "closing", "moving");
    CHECK(std::string(said::state(FAULT)) == "None" && std::string(said::state(STARTING)) == "None", "not known");
}

static void three_words_are_asks() {
    printf("OPEN, CLOSE and STOP are asks, exactly, and nothing else is\n");
    Ask what;
    CHECK(said::ask("OPEN", 4, what) && what == ASK_OPEN, "OPEN");
    CHECK(said::ask("CLOSE", 5, what) && what == ASK_CLOSE, "CLOSE");
    CHECK(said::ask("STOP", 4, what) && what == ASK_STOP, "STOP");
    for (const char *not_one : {"", "open", "OPEN ", " OPEN", "OPENED", "OPE", "CLOSED", "TOGGLE", "ON", "1", "STOP\n"})
        CHECK(!said::ask(not_one, strlen(not_one), what), "'%s' was taken for an ask", not_one);
    // The broker hands over bytes and a length, with no ending.
    CHECK(said::ask("OPENCLOSE", 4, what) && what == ASK_OPEN, "the length was not kept to");
}

static void it_announces_a_garage_door() {
    printf("the announcement is a garage door, on this board's own topics\n");
    char topic[96], body[768];
    said::config_topic(topic, sizeof(topic), "a1b2c3d4e5f6");
    CHECK(std::string(topic) == "homeassistant/cover/garage_a1b2c3d4e5f6/config", "%s", topic);
    const int n = said::announce(body, sizeof(body), "a1b2c3d4e5f6", "0.1.0");
    CHECK(n > 0 && n < (int)sizeof(body), "it does not fit: %d", n);
    const std::string b = body;
    CHECK(balanced(b), "not well formed: %s", body);
    for (const char *has : {"\"device_class\":\"garage\"", "\"command_topic\":\"garage/a1b2c3d4e5f6/door/set\"",
                            "\"state_topic\":\"garage/a1b2c3d4e5f6/door\"", "\"availability_topic\":\"garage/a1b2c3d4e5f6/status\"",
                            "\"json_attributes_topic\":\"garage/a1b2c3d4e5f6/door/said\"", "\"unique_id\":\"garage_a1b2c3d4e5f6\"",
                            "\"sw_version\":\"0.1.0\"", "{\"name\":null,"})
        CHECK(b.find(has) != std::string::npos, "missing %s", has);
    char small[64];
    CHECK(said::announce(small, sizeof(small), "a1b2c3d4e5f6", "0.1.0") >= (int)sizeof(small), "a cut-off message was called whole");
    // A board that only watches gives the house nowhere to send an ask, and is otherwise the same door.
    const int w = said::announce(body, sizeof(body), "a1b2c3d4e5f6", "0.1.0", false);
    const std::string watcher = body;
    CHECK(w > 0 && w < (int)sizeof(body) && balanced(watcher), "not well formed: %s", body);
    CHECK(watcher.find("command_topic") == std::string::npos && watcher.find("door/set") == std::string::npos, "a watching board takes asks");
    CHECK(watcher.find("\"device_class\":\"garage\"") != std::string::npos && watcher.find("\"state_topic\":\"garage/a1b2c3d4e5f6/door\"") != std::string::npos, "a watching board is not a garage door");
    char small_detail[64];
    CHECK(said::watching(small_detail, sizeof(small_detail), CLOSED, "a1b2c3d4e5f6", true) >= (int)sizeof(small_detail), "a cut-off detail was called whole");
    char watch_detail[128];
    CHECK(said::watching(watch_detail, sizeof(watch_detail), CLOSED, "a1b2c3d4e5f6", false) < (int)sizeof(watch_detail) &&
          std::string(watch_detail) == "{\"door\":\"closed\",\"watches\":true,\"box\":\"a1b2c3d4e5f6\",\"find\":false}", "%s", watch_detail);
    said::topic(topic, sizeof(topic), "a1b2c3d4e5f6", "door/set");
    CHECK(std::string(topic) == "garage/a1b2c3d4e5f6/door/set", "%s", topic);
}

static void the_detail_says_what_the_house_cannot() {
    printf("beside the state: the board's own word, the warning, and why it last refused\n");
    Door door;
    proof::Seen seen;
    char body[256];
    said::detail(body, sizeof(body), door, seen, nullptr);
    CHECK(std::string(body) == "{\"door\":\"starting\",\"warning\":false,\"stuck\":false,\"beam\":false,"
                               "\"seen\":{\"shut\":false,\"open\":false,\"again\":false,\"stopped\":false},\"answer\":null,\"next\":null}", "%s", body);
    door.cfg.beam = true;
    door.warn = true;
    door.state = LOST;
    seen.shut = seen.open = true;
    const int n = said::detail(body, sizeof(body), door, seen, word(CANT_TELL));
    CHECK(n < (int)sizeof(body) && balanced(body), "%s", body);
    CHECK(std::string(body) == "{\"door\":\"lost\",\"warning\":true,\"stuck\":false,\"beam\":true,"
                               "\"seen\":{\"shut\":true,\"open\":true,\"again\":false,\"stopped\":false},\"answer\":\"cannot tell\",\"next\":null}", "%s", body);
    // A door the board stopped says which way its next press goes: the other way.
    door.state = STOPPED; door.after = CLOSING;
    said::detail(body, sizeof(body), door, seen, nullptr);
    CHECK(std::string(body).find("\"next\":\"open\"") != std::string::npos, "%s", body);
    door.after = OPENING;
    said::detail(body, sizeof(body), door, seen, nullptr);
    CHECK(std::string(body).find("\"next\":\"close\"") != std::string::npos, "%s", body);
    // The longest it can be still fits what door.cpp gives it.
    seen.again = seen.stopped = door.stuck = true;
    door.state = STARTING;
    CHECK(said::detail(body, sizeof(body), door, seen, word(NOT_MOVING)) < 200, "the longest detail is %zu", strlen(body));
}

static void a_second_door_is_its_own() {
    printf("the second door on one board has words of its own and is a device of its own\n");
    char leaf[24], topic[96], body[768];
    said::leaf(leaf, sizeof(leaf), "door", 0);              CHECK(std::string(leaf) == "door", "%s", leaf);
    said::leaf(leaf, sizeof(leaf), "door", 1, "set");       CHECK(std::string(leaf) == "door2/set", "%s", leaf);
    said::leaf(leaf, sizeof(leaf), "door", 1, "said");      CHECK(std::string(leaf) == "door2/said", "%s", leaf);
    said::leaf(leaf, sizeof(leaf), "setup", 1, "set");      CHECK(std::string(leaf) == "setup2/set", "%s", leaf);
    said::leaf(leaf, sizeof(leaf), "setup", 0, "set");      CHECK(std::string(leaf) == "setup/set", "%s", leaf);
    said::config_topic(topic, sizeof(topic), "a1b2c3d4e5f6", 1);
    CHECK(std::string(topic) == "homeassistant/cover/garage_a1b2c3d4e5f6_2/config", "%s", topic);
    const int n = said::announce(body, sizeof(body), "a1b2c3d4e5f6", "0.1.0", true, 1);
    const std::string b = body;
    CHECK(n > 0 && n < (int)sizeof(body) && balanced(b), "%s", body);
    for (const char *has : {"\"unique_id\":\"garage_a1b2c3d4e5f6_2\"", "\"command_topic\":\"garage/a1b2c3d4e5f6/door2/set\"",
                            "\"state_topic\":\"garage/a1b2c3d4e5f6/door2\"", "\"json_attributes_topic\":\"garage/a1b2c3d4e5f6/door2/said\"",
                            "\"availability_topic\":\"garage/a1b2c3d4e5f6/status\"", "\"identifiers\":[\"garage_a1b2c3d4e5f6_2\"]"})
        CHECK(b.find(has) != std::string::npos, "missing %s", has);
    // And the first door is exactly what a one-door board has always said.
    char one[768], first[768];
    said::announce(one, sizeof(one), "a1b2c3d4e5f6", "0.1.0", true);
    said::announce(first, sizeof(first), "a1b2c3d4e5f6", "0.1.0", true, 0);
    CHECK(std::string(one) == first, "the first door changed");
}

static void two_words_while_setting_up() {
    printf("CLOSES and FORGET are the setup page's, exactly, and are never asks\n");
    said::Setup what;
    Ask ask;
    CHECK(said::setup("CLOSES", 6, what) && what == said::CLOSES, "CLOSES");
    CHECK(said::setup("FORGET", 6, what) && what == said::FORGET, "FORGET");
    for (const char *not_one : {"", "closes", "CLOSE", "CLOSES ", "FORGOT", "OPEN"})
        CHECK(!said::setup(not_one, strlen(not_one), what), "'%s' was taken", not_one);
    CHECK(!said::ask("CLOSES", 6, ask) && !said::ask("FORGET", 6, ask), "a setup word was taken for an ask");
}

int main() {
    only_a_shut_door_is_closed();
    three_words_are_asks();
    it_announces_a_garage_door();
    the_detail_says_what_the_house_cannot();
    a_second_door_is_its_own();
    two_words_while_setting_up();
    printf(failures ? "\n%d FAILED\n" : "\nall passed\n", failures);
    return failures ? 1 : 0;
}
