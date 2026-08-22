#include <napi.h>
#include "threads.h"       // ThreadHandle, spawn, join
#include "shared_types.h"  // SharedXxxWrapper classes

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    // Thread control
    exports.Set("spawn",     Napi::Function::New(env, spawn));
    exports.Set("spawnTs",   Napi::Function::New(env, spawnTs));
    exports.Set("join",      Napi::Function::New(env, join));
    exports.Set("threadResult", Napi::Function::New(env, threadResult));
    exports.Set("getWorkerNames", Napi::Function::New(env, getWorkerNames));
    exports.Set("getWorkerInfo", Napi::Function::New(env, getWorkerInfo));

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
