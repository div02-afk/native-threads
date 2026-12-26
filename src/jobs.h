#pragma once

#include <napi.h>

// loadJobs(libraryPath: string, manifest: JobManifest) -> void
Napi::Value loadJobs(const Napi::CallbackInfo& info);

// unloadJobs() -> void
Napi::Value unloadJobs(const Napi::CallbackInfo& info);

// spawn(jobName: string, ...args: SpawnInput[]) -> ThreadHandle
Napi::Value spawn(const Napi::CallbackInfo& info);

// getJobNames() -> string[]
Napi::Value getJobNames(const Napi::CallbackInfo& info);

// getJobInfo() -> Record<string, { arity: number }>
Napi::Value getJobInfo(const Napi::CallbackInfo& info);
