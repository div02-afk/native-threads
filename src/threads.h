#pragma once
#include "shared_types.h"  // brings in all SharedXxx structs + wrappers
#include <memory>
#include <thread>
#include <variant>

// A nullable union of the shared data types a thread may operate on.
using SharedData = std::variant<
    std::monostate,
    std::shared_ptr<SharedArrayBuffer>,
    std::shared_ptr<SharedInt>,
    std::shared_ptr<SharedString>
>;

// ---------------------------------------------------------------------------
// ThreadHandle
// Owns a std::thread and the shared data / mutex associated with it.
// ---------------------------------------------------------------------------
struct ThreadHandle {
    std::thread               t;
    SharedData                data;
    std::shared_ptr<SharedMutex> mutex;
    bool                      joined = false;

    // If somehow the handle is destroyed before join(), detach so we don't
    // call std::terminate.
    ~ThreadHandle() {
        if (t.joinable()) t.detach();
    }

    // Non-copyable, movable
    ThreadHandle()                               = default;
    ThreadHandle(const ThreadHandle&)            = delete;
    ThreadHandle& operator=(const ThreadHandle&) = delete;
    ThreadHandle(ThreadHandle&&)                 = default;
    ThreadHandle& operator=(ThreadHandle&&)      = default;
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
 * join(handles: Array<External<ThreadHandle>>) -> Promise<void>
 *
 * Async NAPI method.  Accepts an array of thread-handle Externals, joins
 * every thread on the libuv thread-pool, and resolves the returned promise
 * when all joins complete.
 */
Napi::Value join(const Napi::CallbackInfo& info);

/**
 * spawnTest(waitMs: number, label?: string) -> External<ThreadHandle>
 *
 * Spawns a thread that sleeps for `waitMs` milliseconds then prints a
 * timestamped completion message to stdout.  Useful for exercising the
 * spawn / join pipeline without real shared data.
 */
Napi::Value spawnTest(const Napi::CallbackInfo& info);
