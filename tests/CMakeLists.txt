# Headless engine tests. No JUCE, so they build on their own in seconds:
#   cmake -S tests -B build-tests -DFRINGE_TSAN=ON && cmake --build build-tests && ctest --test-dir build-tests --output-on-failure
cmake_minimum_required(VERSION 3.22)
project(FringeTests LANGUAGES CXX)

option(FRINGE_TSAN "Run the engine tests under ThreadSanitizer" OFF)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE RelWithDebInfo)
endif()

find_package(Threads REQUIRED)
set(_core ${CMAKE_CURRENT_SOURCE_DIR}/../src/core)

add_executable(fringe_engine_test
  engine_threads_test.cpp
  ${_core}/DetectorVoice.cpp
  ${_core}/FdtdSimulator.cpp
  ${_core}/FringeEngine.cpp
  ${_core}/FxChain.cpp
  ${_core}/OpticsBuilder.cpp)
target_include_directories(fringe_engine_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../src)
target_link_libraries(fringe_engine_test PRIVATE Threads::Threads)

if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
  # Lets the test see a blocking lock taken inside the audio callback.
  target_compile_definitions(fringe_engine_test PRIVATE FRINGE_WRAP_MUTEX=1)
  target_link_options(fringe_engine_test PRIVATE -Wl,--wrap=pthread_mutex_lock)
endif()

if(FRINGE_TSAN)
  target_compile_definitions(fringe_engine_test PRIVATE FRINGE_TSAN=1)
  target_compile_options(fringe_engine_test PRIVATE -fsanitize=thread -g)
  target_link_options(fringe_engine_test PRIVATE -fsanitize=thread)
endif()

enable_testing()
add_test(NAME fringe_engine COMMAND fringe_engine_test)
set_tests_properties(fringe_engine PROPERTIES TIMEOUT 300 ENVIRONMENT "TSAN_OPTIONS=halt_on_error=0:exitcode=66")
