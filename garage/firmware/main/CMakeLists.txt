# Five programs share this directory, one built at a time: `listen` (the default) reads a
# LiftMaster wire and cannot transmit, `watch` does the same and tells the hub where the door is,
# `door` works an opener that only has a button, `speak` is a wall button of its own on a bench,
# and `unit` is the wall unit, a key per door for one or two LiftMaster doors.
# `idf.py -DAPP=door build`.
if(NOT DEFINED APP OR "${APP}" STREQUAL "")
    set(APP listen)
endif()
if(NOT APP MATCHES "^(listen|door|watch|speak|unit)$")
    message(FATAL_ERROR "APP is '${APP}': it is listen, watch, door, speak or unit")
endif()

set(srcs "${APP}.cpp")
# A board that reaches the hub also takes its fixes from it, the light strip's way and with the light
# strip's own code (strip/firmware/main/fwupdate.h), so there is one of these to keep right.
if(APP MATCHES "^(door|watch|unit)$")
    list(APPEND srcs "link.cpp" "../../../strip/firmware/main/fwupdate.cpp")
    # And a board not built with a Wi-Fi is told one over Bluetooth, after a press (way_in.h).
    list(APPEND srcs "way_in.cpp")
endif()

idf_component_register(SRCS ${srcs} INCLUDE_DIRS ""
                       PRIV_REQUIRES esp_driver_uart esp_driver_gpio esp_timer esp_wifi esp_netif esp_event nvs_flash
                                     espressif__mqtt esp_http_client app_update mbedtls
                                     espressif__led_strip esp_driver_rmt
                                     bt protocomm espressif__network_provisioning)

# Forwarded so `idf.py -DRX_PIN=5 build` means what it says (strip/firmware/main/CMakeLists.txt has
# the story of the build that ignored one).
foreach(opt RX_PIN TX_PIN RX2_PIN TX2_PIN KEYLIGHT_PIN RX_INVERT BAUD DOORS CONTACT_PIN CLOSED_PIN OPEN_PIN CONTACT2_PIN CLOSED2_PIN OPEN2_PIN BEEP_PIN LIGHT_PIN BEAM GLOW_PIN BUTTON_PIN)
    if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${opt}=${${opt}})
    endif()
endforeach()

# Neither takes an ask from the house: watch cannot move its door, and the unit moves one only from
# its own keys until its warning is wired (unit.cpp).
if(APP MATCHES "^(watch|unit)$")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MOVES=0)
endif()
if(APP STREQUAL "unit" AND (NOT DEFINED DOORS OR "${DOORS}" STREQUAL ""))
    target_compile_definitions(${COMPONENT_LIB} PRIVATE DOORS=2)
endif()

# The version this build is, which is what an update is measured against. The strip's update code
# calls it STRIP_FW; here it is the garage board's. It names the NEXT release from the moment the
# last one is cut, and a working-tree build is that plus "-d<minutes>" (tools/dev.sh garage), which
# sorts after the last release and before this one.
#
# It starts at 0.5 and not 0.1 because of one board: the first one was a light strip's devkit before
# it was this, it kept the strip's floor (0.4.x) where this firmware then read it, and it refused
# 0.1.1 as older. A board keeps its own floor from here on (UPDATE_NVS), and that one had to be
# handed something above the strip's to get there.
if(NOT DEFINED GARAGE_FW OR "${GARAGE_FW}" STREQUAL "")
    set(GARAGE_FW "0.5.0")
endif()
target_compile_definitions(${COMPONENT_LIB} PRIVATE STRIP_FW="${GARAGE_FW}" PROGRAM="${APP}" UPDATE_NVS="garage-fw")

# The same, for the ones that are words: where a desk build's door finds the house (link.cpp).
foreach(opt WIFI_NAME WIFI_PASSWORD HUB HUB_USER HUB_PASSWORD GARAGE_FW)
    if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${opt}="${${opt}}")
    endif()
endforeach()
