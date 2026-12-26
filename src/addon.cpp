#include "jobs.h"
#include "shared_types.h"
#include "threads.h"

#include <napi.h>

static Napi::Object Init(Napi::Env env, Napi::Object exports) {
    exports.Set("loadJobs",     Napi::Function::New(env, loadJobs, "loadJobs"));
    exports.Set("unloadJobs",   Napi::Function::New(env, unloadJobs, "unloadJobs"));
    exports.Set("getJobNames",  Napi::Function::New(env, getJobNames, "getJobNames"));
    exports.Set("getJobInfo",   Napi::Function::New(env, getJobInfo, "getJobInfo"));

    exports.Set("spawn",        Napi::Function::New(env, spawn, "spawn"));
    exports.Set("join",         Napi::Function::New(env, join, "join"));
    exports.Set("threadResult", Napi::Function::New(env, threadResult, "threadResult"));

    defineSharedTypes(env, exports);
    return exports;
}

NODE_API_MODULE(native_threads, Init)
