#pragma once

#include "shared_state.h"

#include <napi.h>

#include <cstddef>

// Defines SharedInt, SharedArrayBuffer, SharedString, SharedMutex, RWLock,
// Semaphore, RecursiveMutex and SpinLock on `exports`.
void defineSharedTypes(Napi::Env env, Napi::Object exports);

// Converts a spawn() argument for a parameter of the given type (an index into
// kParameterTypes). Number parameters also accept a SharedInt, which is passed
// as its value at spawn time. Returns false if the value does not fit.
bool toJobArgument(Napi::Value value, size_t type, JobArgument& out);
