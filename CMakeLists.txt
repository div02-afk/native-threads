cmake_minimum_required(VERSION 3.15)

project(threaded)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

add_compile_definitions(NAPI_VERSION=7)

if(WIN32 AND EXISTS "${CMAKE_SOURCE_DIR}/node_modules/.bin/scriptc.cmd")
    set(SCRIPTC_EXECUTABLE "${CMAKE_SOURCE_DIR}/node_modules/.bin/scriptc.cmd")
elseif(EXISTS "${CMAKE_SOURCE_DIR}/node_modules/.bin/scriptc")
    set(SCRIPTC_EXECUTABLE "${CMAKE_SOURCE_DIR}/node_modules/.bin/scriptc")
else()
    find_program(SCRIPTC_EXECUTABLE NAMES scriptc.cmd scriptc REQUIRED)
endif()

find_program(NODE_EXECUTABLE NAMES node node.exe REQUIRED)

set(WORKERS_INPUT_DIR "${CMAKE_SOURCE_DIR}/example/complex" CACHE PATH "Directory containing worker TypeScript definitions")
set(SCRIPTC_WORKER_PROFILE ${CMAKE_SOURCE_DIR}/.scriptc/scriptc.workers.json)
set(SCRIPTC_WORKER_ARCHIVE ${CMAKE_SOURCE_DIR}/.scriptc/workers.lib.a)
set(GENERATED_WORKER_REGISTRY ${CMAKE_SOURCE_DIR}/src/worker_registry.generated.cpp)

if(WIN32)
    set(ENV_PATH_SEP ";")
else()
    set(ENV_PATH_SEP ":")
endif()

add_custom_command(
    OUTPUT ${SCRIPTC_WORKER_PROFILE} ${GENERATED_WORKER_REGISTRY}
    COMMAND ${NODE_EXECUTABLE} ${CMAKE_SOURCE_DIR}/src/generate_workers.js --dir ${WORKERS_INPUT_DIR} --out-profile ${SCRIPTC_WORKER_PROFILE} --out-cpp ${GENERATED_WORKER_REGISTRY}
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
    DEPENDS ${WORKERS_INPUT_DIR}/workers.ts ${CMAKE_SOURCE_DIR}/src/generate_workers.js
    COMMENT "Generating worker profile and C++ registry from ${WORKERS_INPUT_DIR}"
    VERBATIM
)

add_custom_target(generate_workers_target DEPENDS ${SCRIPTC_WORKER_PROFILE} ${GENERATED_WORKER_REGISTRY})

add_custom_command(
    OUTPUT ${SCRIPTC_WORKER_ARCHIVE}
    COMMAND ${CMAKE_COMMAND} -E env "PATH=${CMAKE_SOURCE_DIR}/scripts/bin${ENV_PATH_SEP}$ENV{PATH}" ${SCRIPTC_EXECUTABLE} build --lib --profile ${SCRIPTC_WORKER_PROFILE} -o ${SCRIPTC_WORKER_ARCHIVE}
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
    DEPENDS ${SCRIPTC_WORKER_PROFILE} ${WORKERS_INPUT_DIR}/workers.ts
    COMMENT "Compiling TypeScript workers with scriptc (with clang wrapper)"
    VERBATIM
)

add_custom_target(scriptc_workers DEPENDS ${SCRIPTC_WORKER_ARCHIVE})
add_dependencies(scriptc_workers generate_workers_target)

add_library(${PROJECT_NAME} SHARED
    src/addon.cpp
    src/threads.cpp
    src/worker_registry.generated.cpp
    src/shared_types.cpp
    ${CMAKE_JS_SRC}
)

add_dependencies(${PROJECT_NAME} scriptc_workers generate_workers_target)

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
    ${SCRIPTC_WORKER_ARCHIVE}
)

if(WIN32)
    target_link_libraries(${PROJECT_NAME} PRIVATE advapi32 iphlpapi ws2_32)
endif()

target_compile_features(${PROJECT_NAME} PRIVATE
    cxx_std_17
)

# MSVC needs an explicit /std:c++17 flag; cmake-js can otherwise override
# the standard set by target_compile_features above.
if(MSVC)
    target_compile_options(${PROJECT_NAME} PRIVATE /std:c++17)
endif()
