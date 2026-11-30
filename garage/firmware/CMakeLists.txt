# The garage door board. For now it only listens: it reads what an opener and its wall button say
# to each other and prints it, and has no way to speak on that wire (README.md).
#
# Plain ESP-IDF, without the strip's Matter build: nothing here joins a network yet.
#
#     . ~/esp/esp-idf-v6.0.2/export.sh
#     idf.py set-target esp32s3
#     idf.py build flash monitor
cmake_minimum_required(VERSION 3.22)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(MINIMAL_BUILD ON)
project(garage)
