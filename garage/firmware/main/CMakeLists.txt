# Two programs share this directory, one built at a time: `listen` (the default) reads a LiftMaster
# wire and cannot transmit, `door` works an opener that only has a button. `idf.py -DAPP=door build`.
if(NOT DEFINED APP OR "${APP}" STREQUAL "")
    set(APP listen)
endif()
if(NOT APP STREQUAL "listen" AND NOT APP STREQUAL "door")
    message(FATAL_ERROR "APP is '${APP}': it is listen or door")
endif()

idf_component_register(SRCS "${APP}.cpp" PRIV_REQUIRES esp_driver_uart esp_driver_gpio esp_timer INCLUDE_DIRS "")

# Forwarded so `idf.py -DRX_PIN=5 build` means what it says (strip/firmware/main/CMakeLists.txt has
# the story of the build that ignored one).
foreach(opt RX_PIN RX_INVERT BAUD CONTACT_PIN CLOSED_PIN OPEN_PIN BEEP_PIN LIGHT_PIN BEAM)
    if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${opt}=${${opt}})
    endif()
endforeach()
