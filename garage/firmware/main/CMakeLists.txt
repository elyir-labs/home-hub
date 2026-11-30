idf_component_register(SRCS "listen.cpp" PRIV_REQUIRES esp_driver_uart INCLUDE_DIRS "")

# Forwarded so `idf.py -DRX_PIN=5 build` means what it says (strip/firmware/main/CMakeLists.txt has
# the story of the build that ignored one).
foreach(opt RX_PIN RX_INVERT BAUD)
    if(DEFINED ${opt} AND NOT "${${opt}}" STREQUAL "")
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${opt}=${${opt}})
    endif()
endforeach()
