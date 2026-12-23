# A light strip controller, on ESP-IDF and esp-matter.
#
# It was a PlatformIO/Arduino project until the hardware settled it: the Arduino framework ships its
# Matter libraries with CONFIG_ENABLE_CHIPOBLE unset on every target, so a strip built that way can
# never advertise itself for commissioning -- it has to be on the Wi-Fi already. Which means a
# household with an Apple TV and no hub of ours could not set one up at all, and that is the promise
# this product line started from. docs/strip.md has the scans from both builds.
#
#     . ~/esp/esp-idf-v6.0.2/export.sh && . ~/esp/esp-matter/export.sh
#     idf.py set-target esp32s3
#     idf.py build flash monitor
#
# The shape below follows esp-matter's own examples rather than being invented, which the first
# attempt was and which cost a build.
cmake_minimum_required(VERSION 3.16)

if(NOT DEFINED ENV{ESP_MATTER_PATH})
    message(FATAL_ERROR "ESP_MATTER_PATH is not set. Run: . ~/esp/esp-matter/export.sh")
endif()

# WHICH BOARD (main/board.h). Nothing given is the devkit, built exactly as it always was: the same
# sdkconfig beside this file, the same 8 MB table, the same strip.bin. `-DSTRIP_BOARD=reva` is the
# strip controller, and it differs in three places that cannot be put right later:
#   its own sdkconfig, in its build directory, so a devkit's and a rev A's settings never mix -- a
#     setting already in an sdkconfig is never replaced by a default, so one shared file would carry
#     whichever board was built first into the other;
#   sdkconfig.defaults.reva on top of the usual defaults: 16 MB of flash, its own partition table,
#     and the module's quad PSRAM;
#   its own project name, which is written into the image and is how an update for one board is
#     refused by the other (main/fwupdate.cpp).
#
#     idf.py -B build-reva -DSTRIP_BOARD=reva set-target esp32s3
#     idf.py -B build-reva -DSTRIP_BOARD=reva build
if(NOT DEFINED STRIP_BOARD OR "${STRIP_BOARD}" STREQUAL "")
    set(STRIP_BOARD devkit)
endif()
if(STRIP_BOARD STREQUAL "reva")
    set(SDKCONFIG_DEFAULTS "sdkconfig.defaults;sdkconfig.defaults.reva")
    if(NOT DEFINED SDKCONFIG)
        set(SDKCONFIG "${CMAKE_BINARY_DIR}/sdkconfig")
    endif()
    set(STRIP_PROJECT strip-reva)
elseif(STRIP_BOARD STREQUAL "roofbox")
    # The roofline's devkit box (main/board.h): the devkit's settings, but its own sdkconfig and its
    # own project name, so a devkit image and a roof box image refuse each other.
    #     idf.py -B build-roofbox -DSTRIP_BOARD=roofbox set-target esp32s3
    #     idf.py -B build-roofbox -DSTRIP_BOARD=roofbox build
    if(NOT DEFINED SDKCONFIG)
        set(SDKCONFIG "${CMAKE_BINARY_DIR}/sdkconfig")
    endif()
    set(STRIP_PROJECT strip-roofbox)
elseif(STRIP_BOARD STREQUAL "sp803e")
    # BTF-LIGHTING's SP803E (main/board.h), an ORIGINAL ESP32 with 4 MB and no PSRAM, converted from WLED
    # over the air by strip/mover. Its own target, its own table (partitions-sp803e.csv, which keeps
    # WLED's bottom of the flash), its own sdkconfig and project name.
    #     idf.py -B build-sp803e -DSTRIP_BOARD=sp803e set-target esp32
    #     idf.py -B build-sp803e -DSTRIP_BOARD=sp803e build
    set(SDKCONFIG_DEFAULTS "sdkconfig.defaults;sdkconfig.defaults.sp803e")
    if(NOT DEFINED SDKCONFIG)
        set(SDKCONFIG "${CMAKE_BINARY_DIR}/sdkconfig")
    endif()
    set(STRIP_PROJECT strip-sp803e)
    set(STRIP_CHIP esp32)
elseif(STRIP_BOARD STREQUAL "devkit")
    set(STRIP_PROJECT strip)
else()
    message(FATAL_ERROR "STRIP_BOARD is \"${STRIP_BOARD}\": it is devkit (or unset), roofbox, reva or sp803e")
endif()
if(NOT DEFINED STRIP_CHIP)
    set(STRIP_CHIP esp32s3)
endif()
# esp-matter's notion of the board, which only has to agree with the chip: it is chosen here rather than
# taken from the shell, where one left over from an S3 build would stop an ESP32 build before it began.
set(ENV{ESP_MATTER_DEVICE_PATH} $ENV{ESP_MATTER_PATH}/device_hal/device/${STRIP_CHIP}_devkit_c)

set(PROJECT_VER "0.3.0")
set(ESP_MATTER_PATH $ENV{ESP_MATTER_PATH})
set(MATTER_SDK_PATH ${ESP_MATTER_PATH}/connectedhomeip/connectedhomeip)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
include(${ESP_MATTER_PATH}/examples/common/cmake_common/components_include.cmake)
include($ENV{ESP_MATTER_DEVICE_PATH}/esp_matter_device.cmake)

set(EXTRA_COMPONENT_DIRS
    "${ESP_MATTER_PATH}/examples/common"
    "${MATTER_SDK_PATH}/config/esp32/components"
    "${ESP_MATTER_PATH}/components"
    "${ESP_MATTER_PATH}/device_hal/device"
    ${extra_components_dirs_append})

project(${STRIP_PROJECT})

idf_build_set_property(CXX_COMPILE_OPTIONS "-std=gnu++17;-Os;-DCHIP_HAVE_CONFIG_H;-Wno-overloaded-virtual" APPEND)
idf_build_set_property(C_COMPILE_OPTIONS "-Os" APPEND)
idf_build_set_property(COMPILE_OPTIONS "-Wno-format-nonliteral;-Wno-format-security" APPEND)
