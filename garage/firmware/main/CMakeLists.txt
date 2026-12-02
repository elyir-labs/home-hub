# Three programs share this directory, one built at a time: `listen` (the default) reads a
# LiftMaster wire and cannot transmit, `watch` does the same and tells the hub where the door is,
# `door` works an opener that only has a button. `idf.py -DAPP=door build`.
if(NOT DEFINED APP OR "${APP}" STREQUAL "")
    set(APP listen)
endif()
if(NOT APP STREQUAL "listen" AND NOT APP STREQUAL "door" AND NOT APP STREQUAL "watch")
    message(FATAL_ERROR "APP is '${APP}': it is listen, watch or door")
endif()

set(srcs "${APP}.cpp")
if(APP STREQUAL "door" OR APP STREQUAL "watch")
    list(APPEND srcs "link.cpp")
endif()

idf_component_register(SRCS ${srcs} INCLUDE_DIRS ""
                       PRIV_REQUIRES esp_driver_uart esp_driver_gpio esp_timer esp_wifi esp_netif esp_event nvs_flash
                                     espressif__mqtt)

# Forwarded so `idf.py -DRX_PIN=5 build` means what it says (strip/firmware/main/CMakeLists.txt has
# the story of the build that ignored one).
foreach(opt RX_PIN RX_INVERT BAUD CONTACT_PIN CLOSED_PIN OPEN_PIN BEEP_PIN LIGHT_PIN BEAM)
    if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${opt}=${${opt}})
    endif()
endforeach()

if(APP STREQUAL "watch")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MOVES=0)
endif()

# The same, for the ones that are words: where a desk build's door finds the house (link.cpp).
foreach(opt WIFI_NAME WIFI_PASSWORD HUB HUB_USER HUB_PASSWORD GARAGE_FW)
    if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${opt}="${${opt}}")
    endif()
endforeach()
