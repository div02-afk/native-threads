cmake_minimum_required(VERSION 3.15)

project(native_threads)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

add_compile_definitions(NAPI_VERSION=7)

add_library(${PROJECT_NAME} SHARED
    src/addon.cpp
    src/threads.cpp
    src/jobs.cpp
    src/job_registry.cpp
    src/shared_types.cpp
    ${CMAKE_JS_SRC}
)

set_target_properties(${PROJECT_NAME} PROPERTIES
    PREFIX ""
    SUFFIX ".node"
)

execute_process(
  COMMAND node -p "require('node-addon-api').include"
  WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
  OUTPUT_VARIABLE NODE_ADDON_API_DIR
  OUTPUT_STRIP_TRAILING_WHITESPACE
)

string(REPLACE "\"" "" NODE_ADDON_API_DIR ${NODE_ADDON_API_DIR})

target_include_directories(${PROJECT_NAME} PRIVATE
    ${CMAKE_JS_INC}
    ${NODE_ADDON_API_DIR}
)

target_link_libraries(${PROJECT_NAME} PRIVATE
    ${CMAKE_JS_LIB}
)

if(WIN32)
    target_link_libraries(${PROJECT_NAME} PRIVATE advapi32 iphlpapi ws2_32)
else()
    target_link_libraries(${PROJECT_NAME} PRIVATE ${CMAKE_DL_LIBS} pthread)
endif()

target_compile_features(${PROJECT_NAME} PRIVATE
    cxx_std_17
)

# MSVC needs an explicit /std:c++17 flag; cmake-js can otherwise override
# the standard set by target_compile_features above.
if(MSVC)
    target_compile_options(${PROJECT_NAME} PRIVATE /std:c++17)
endif()
