# The mover: a one-time app that turns a WLED controller into one of our strips over the air (README.md).
#
# Small on purpose: Wi-Fi, a web page and the flash, and no Bluetooth or Matter. It has to fit WLED's
# 1.5 MB slot and stay below 0x1D0000 once it has moved down, where the strip firmware is written.
#
#     . ~/esp/esp-idf-v6.0.2/export.sh
#     idf.py -B build set-target esp32
#     idf.py -B build build              -> build/strip-mover.bin, for WLED's update page
#
# Its sdkconfig lives in its build directory, so nothing generated sits beside the sources.
cmake_minimum_required(VERSION 3.16)

if(NOT DEFINED SDKCONFIG)
    set(SDKCONFIG "${CMAKE_BINARY_DIR}/sdkconfig")
endif()
set(PROJECT_VER "1.0.0")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(strip-mover)
