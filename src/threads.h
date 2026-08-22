#pragma once
#include "shared_types.h"  // brings in all SharedXxx structs + wrappers
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <variant>

// A nullable union of the shared data types a thread may operate on.
using SharedData = std::variant<
    std::monostate,
    std::shared_ptr<SharedArrayBuffer>,
    std::shared_ptr<SharedInt>,
    std::shared_ptr<SharedString>
>;

struct ThreadResultState {
    std::mutex  mutex;
    bool        has_result = false;
    double      result = 0;
    std::string error;
};

// ---------------------------------------------------------------------------
// ThreadHandle
// Owns a std::thread and the shared data / mutex associated with it.
// ---------------------------------------------------------------------------
struct ThreadHandle {
    std::thread               t;
    SharedData                data;
    std::shared_ptr<SharedMutex> mutex;
    bool                      joined = false;
    std::shared_ptr<ThreadResultState> result_state =
        std::make_shared<ThreadResultState>();

    // If somehow the handle is destroyed before join(), detach so we don't
    // call std::terminate.
    ~ThreadHandle() {
        if (t.joinable()) t.detach();
    }

    // Non-copyable, non-movable: thread handles are owned through Napi::External.
    ThreadHandle()                               = default;
    ThreadHandle(const ThreadHandle&)            = delete;
    ThreadHandle& operator=(const ThreadHandle&) = delete;
    ThreadHandle(ThreadHandle&&)                 = delete;
    ThreadHandle& operator=(ThreadHandle&&)      = delete;
};

// ---------------------------------------------------------------------------
// NAPI function declarations
// ---------------------------------------------------------------------------

/**
 * spawn(sharedData?: SharedData, mutex?: SharedMutex) -> External<ThreadHandle>
 *
 * Spawns a new thread, optionally attached to shared data and a mutex.
 * Returns a Napi::External wrapping a heap-allocated ThreadHandle.
 * The External's finaliser deletes the handle when GC'd.
 */
Napi::Value spawn(const Napi::CallbackInfo& info);

/**
 * spawnTs(functionName: string, ...args: number[]) -> External<ThreadHandle>
 *
 * Spawns a new thread that initializes the scriptc worker runtime and invokes
 * one compiled TypeScript worker function by registry name.
 */
Napi::Value spawnTs(const Napi::CallbackInfo& info);

/**
 * threadResult(handle: External<ThreadHandle>) -> number | undefined
 *
 * Reads the numeric result captured by a completed spawnTs thread.
 */
Napi::Value threadResult(const Napi::CallbackInfo& info);

/**
 * join(handles: Array<External<ThreadHandle>>) -> Promise<void>
 *
 * Async NAPI method.  Accepts an array of thread-handle Externals, joins
 * every thread on the libuv thread-pool, and resolves the returned promise
 * when all joins complete.
 */
Napi::Value join(const Napi::CallbackInfo& info);

/**
 * getWorkerNames() -> string[]
 *
 * Returns a list of all registered worker function names.
 */
Napi::Value getWorkerNames(const Napi::CallbackInfo& info);

/**
 * getWorkerInfo() -> Record<string, { arity: number }>
 *
 * Returns metadata (such as arity) for all registered worker functions.
 */
Napi::Value getWorkerInfo(const Napi::CallbackInfo& info);

