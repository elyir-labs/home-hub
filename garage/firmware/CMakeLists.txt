# The garage door board, as two programs (main/CMakeLists.txt). The default only listens: it reads
# what an opener and its wall button say to each other and prints it, and has no way to speak on
# that wire. `-DAPP=door` is the one for an opener that only has a button, and it can move a door
# and, given a Wi-Fi and a hub, is a garage door in the house (README.md).
#
# Plain ESP-IDF, without the strip's Matter build.
#
#     . ~/esp/esp-idf-v6.0.2/export.sh
#     idf.py set-target esp32s3
#     idf.py build flash monitor
cmake_minimum_required(VERSION 3.22)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(MINIMAL_BUILD ON)
# Each program is a project of its own name, because a board takes an update only from its own
# (strip/firmware/main/fwupdate.cpp): a board that watches must never be handed the one that moves a door.
if(NOT DEFINED APP OR "${APP}" STREQUAL "")
    set(APP listen)
endif()
project(garage-${APP})
