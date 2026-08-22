#include "threads.h"

#include <chrono>
#include <iostream>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#include <variant>

// Serialises stdout writes so log lines from concurrent threads don't interleave.
static std::mutex s_cout_mutex;

// ===========================================================================
// JoinWorker
// Runs thread::join() calls on the libuv thread-pool so the JS event loop
// is never blocked.  Resolves / rejects the Promise<void> it was given.
// ===========================================================================
class JoinWorker : public Napi::AsyncWorker {
public:
    JoinWorker(Napi::Promise::Deferred      deferred,
               std::vector<ThreadHandle*>   handles)
        : Napi::AsyncWorker(deferred.Env()),
          deferred_(std::move(deferred)),
          handles_(std::move(handles)) {}

    // Off the main thread — no V8 / NAPI calls allowed here.
    void Execute() override {
        for (auto* h : handles_) {
            if (!h || h->joined || !h->t.joinable()) continue;
            h->t.join();
            h->joined = true;
            std::lock_guard<std::mutex> lock(h->result_state->mutex);
            if (!h->result_state->error.empty()) {
                SetError(h->result_state->error);
                return;
            }
        }
    }

    void OnOK()                        override { deferred_.Resolve(Env().Undefined()); }
    void OnError(const Napi::Error& e) override { deferred_.Reject(e.Value()); }

private:
    Napi::Promise::Deferred    deferred_;
    std::vector<ThreadHandle*> handles_;
};

// ===========================================================================
// spawn
// JS: spawn(data?: SharedInt|SharedArrayBuffer|SharedString,
//           mutex?: SharedMutex) -> External<ThreadHandle>
// ===========================================================================
Napi::Value spawn(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    // --- arg 0: shared data (optional / nullable) ---
    SharedData data = std::monostate{};
    if (info.Length() > 0 && !info[0].IsNull() && !info[0].IsUndefined()) {
        if (!info[0].IsObject()) {
            Napi::TypeError::New(env,
                "spawn(): arg 0 must be SharedInt, SharedArrayBuffer, or SharedString")
                .ThrowAsJavaScriptException();
            return env.Undefined();
        }
        Napi::Object obj = info[0].As<Napi::Object>();
        if (obj.InstanceOf(SharedIntWrapper::constructor.Value()))
            data = SharedIntWrapper::Unwrap(obj)->inner();
        else if (obj.InstanceOf(SharedArrayBufferWrapper::constructor.Value()))
            data = SharedArrayBufferWrapper::Unwrap(obj)->inner();
        else if (obj.InstanceOf(SharedStringWrapper::constructor.Value()))
            data = SharedStringWrapper::Unwrap(obj)->inner();
        else {
            Napi::TypeError::New(env,
                "spawn(): arg 0 must be SharedInt, SharedArrayBuffer, or SharedString")
                .ThrowAsJavaScriptException();
            return env.Undefined();
        }
    }

    // --- arg 1: mutex (optional / nullable) ---
    std::shared_ptr<SharedMutex> mutex = nullptr;
    if (info.Length() > 1 && !info[1].IsNull() && !info[1].IsUndefined()) {
        if (!info[1].IsObject() ||
            !info[1].As<Napi::Object>().InstanceOf(SharedMutexWrapper::constructor.Value())) {
            Napi::TypeError::New(env, "spawn(): arg 1 must be a SharedMutex")
                .ThrowAsJavaScriptException();
            return env.Undefined();
        }
        mutex = SharedMutexWrapper::Unwrap(info[1].As<Napi::Object>())->inner();
    }

    auto* handle  = new ThreadHandle();
    handle->data  = std::move(data);
    handle->mutex = std::move(mutex);

    SharedData                   cap_data  = handle->data;
    std::shared_ptr<SharedMutex> cap_mutex = handle->mutex;

    handle->t = std::thread([cap_data, cap_mutex]() {
        // TODO: dispatch real work based on cap_data variant
    });

    return Napi::External<ThreadHandle>::New(
        env, handle,
        [](Napi::Env, ThreadHandle* h) { delete h; });
}

// ===========================================================================
// threadResult
// JS: threadResult(handle: External<ThreadHandle>) -> number | undefined
// ===========================================================================
Napi::Value threadResult(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    if (info.Length() < 1 || !info[0].IsExternal()) {
        Napi::TypeError::New(env, "threadResult(handle: External<ThreadHandle>)")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }

    ThreadHandle* handle = info[0].As<Napi::External<ThreadHandle>>().Data();
    if (!handle) return env.Undefined();

    std::lock_guard<std::mutex> lock(handle->result_state->mutex);
    if (!handle->result_state->error.empty()) {
        Napi::Error::New(env, handle->result_state->error).ThrowAsJavaScriptException();
        return env.Undefined();
    }
    if (!handle->result_state->has_result) return env.Undefined();

    return Napi::Number::New(env, handle->result_state->result);
}

// ===========================================================================
// join
// JS: join(handles: Array<External<ThreadHandle>>) -> Promise<void>
// ===========================================================================
Napi::Value join(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    auto deferred = Napi::Promise::Deferred::New(env);

    if (info.Length() < 1 || !info[0].IsArray()) {
        deferred.Reject(
            Napi::TypeError::New(env, "join() expects an array of thread handles").Value());
        return deferred.Promise();
    }

    auto arr = info[0].As<Napi::Array>();
    std::vector<ThreadHandle*> handles;
    handles.reserve(arr.Length());

    for (uint32_t i = 0; i < arr.Length(); ++i) {
        Napi::Value elem = arr.Get(i);
        if (elem.IsNull() || elem.IsUndefined()) continue;
        if (!elem.IsExternal()) {
            deferred.Reject(
                Napi::TypeError::New(
                    env,
                    "join(): element at index " + std::to_string(i) +
                        " is not a thread handle")
                    .Value());
            return deferred.Promise();
        }
        handles.push_back(elem.As<Napi::External<ThreadHandle>>().Data());
    }

    auto* worker = new JoinWorker(deferred, std::move(handles));
    worker->Queue();
    return deferred.Promise();
}
