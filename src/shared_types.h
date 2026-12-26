#pragma once

#include <napi.h>

#include <memory>

// Defines SharedInt, SharedArrayBuffer, SharedString, SharedMutex, RWLock,
// Semaphore, RecursiveMutex and SpinLock on `exports`.
void defineSharedTypes(Napi::Env env, Napi::Object exports);

// Converts a spawn() argument to the double a compiled job receives:
//   number     -> itself
//   SharedInt  -> its value at spawn time
//   any other shared object -> an opaque address (jobs cannot dereference it)
// `keepAlive` retains the native object for the duration of the job. Returns
// false if `value` is none of these.
bool toJobArgument(Napi::Value value, double& out, std::shared_ptr<void>& keepAlive);
