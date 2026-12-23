idf_component_register(SRCS "mover.cpp" PRIV_INCLUDE_DIRS "."
                       PRIV_REQUIRES esp_wifi esp_netif esp_event esp_http_server spi_flash esp_partition
                                     app_update bootloader_support esp_app_format esp_rom esp_timer mbedtls
                                     esp_hw_support hal)

# THE TABLE THE SWITCH WRITES, made from the firmware's own CSV at build time rather than copied, so the
# mover can never carry a table the firmware was not built for. The mover checks it against layout.h at
# every start and will not switch if the two disagree.
idf_build_get_property(python PYTHON)
idf_build_get_property(idf_path IDF_PATH)
set(csv "${CMAKE_CURRENT_LIST_DIR}/../../firmware/partitions-sp803e.csv")
set(table "${CMAKE_CURRENT_BINARY_DIR}/sp803e_table.bin")
add_custom_command(OUTPUT "${table}"
    COMMAND "${python}" "${idf_path}/components/partition_table/gen_esp32part.py" --flash-size 4MB -q "${csv}" "${table}"
    DEPENDS "${csv}" VERBATIM)
add_custom_target(sp803e_table DEPENDS "${table}")
target_add_binary_data(${COMPONENT_LIB} "${table}" BINARY DEPENDS sp803e_table)
