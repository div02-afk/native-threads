#pragma once

#include <napi.h>

/**
 * loadJobs(libraryPath: string, manifest: object) -> boolean
 *
 * Dynamically loads a job shared library (.dll / .so) and registers its exported functions.
 */
Napi::Value loadJobs(const Napi::CallbackInfo& info);

/**
 * unloadJobs() -> void
 *
 * Unloads the currently active dynamic job shared library.
 */
Napi::Value unloadJobs(const Napi::CallbackInfo& info);

/**
 * spawn(functionName: string, ...args: (number | SharedPrimitive)[]) -> External<ThreadHandle>
 *
 * Spawns a new native OS thread that invokes one dynamically loaded TypeScript job function.
 */
Napi::Value spawn(const Napi::CallbackInfo& info);

/**
 * getJobNames() -> string[]
 *
 * Returns a list of all registered job function names.
 */
Napi::Value getJobNames(const Napi::CallbackInfo& info);

/**
 * getJobInfo() -> Record<string, { arity: number }>
 *
 * Returns metadata (such as arity) for all registered job functions.
 */
Napi::Value getJobInfo(const Napi::CallbackInfo& info);
