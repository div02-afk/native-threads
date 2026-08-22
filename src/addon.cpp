#include <napi.h>
#include "threads.h"       // ThreadHandle, spawn, join, threadResult
#include "jobs.h"          // loadJobs, unloadJobs, spawnJob, getJobNames, getJobInfo
#include "shared_types.h"  // SharedXxxWrapper classes

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    // Thread control
    exports.Set("spawn",         Napi::Function::New(env, spawn));
    exports.Set("join",          Napi::Function::New(env, join));
    exports.Set("threadResult",  Napi::Function::New(env, threadResult));

    // Job control
    exports.Set("loadJobs",      Napi::Function::New(env, loadJobs));
    exports.Set("unloadJobs",    Napi::Function::New(env, unloadJobs));
    exports.Set("spawnJob",      Napi::Function::New(env, spawnJob));
    exports.Set("getJobNames",   Napi::Function::New(env, getJobNames));
    exports.Set("getJobInfo",    Napi::Function::New(env, getJobInfo));

    // Shared data types (JS constructors)
    SharedIntWrapper::Init(env, exports);
    SharedArrayBufferWrapper::Init(env, exports);
    SharedStringWrapper::Init(env, exports);
    SharedMutexWrapper::Init(env, exports);

    // Synchronization primitives (JS constructors)
    RWLockWrapper::Init(env, exports);
    SemaphoreWrapper::Init(env, exports);
    RecursiveMutexWrapper::Init(env, exports);
    SpinLockWrapper::Init(env, exports);

    return exports;
}

NODE_API_MODULE(addon, Init)
