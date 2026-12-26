#pragma once

#include "shared_state.h"

#include <memory>
#include <string>
#include <variant>
#include <vector>

// Gives one running job access to its shared arguments. Compiled code refers
// to an argument by its position and calls back into the bridge through the
// channels declared in src/job_runtime.ts.
//
// Must be created and destroyed on the job's thread. Destruction releases any
// locks the job still holds, including after a panic.
class JobBridge {
public:
    // Registers a channel handler for the calling thread's runtime instance.
    using RegisterFn = int32_t (*)(const char* name, void (*handler)(), void* context);

    // native_threads_jobs_map_view in src/job_library/views.c.
    using MapViewFn = int32_t (*)(void* data, size_t bytes);

    explicit JobBridge(const std::vector<JobArgument>& arguments);

    void attach(RegisterFn registerHandler, MapViewFn mapView);

private:
    using Client = std::variant<
        std::monostate, std::shared_ptr<SharedInt>, std::shared_ptr<SharedArrayBuffer>,
        std::shared_ptr<SharedString>, std::shared_ptr<MutexClient<SharedMutex>>,
        std::shared_ptr<RWLockClient>, std::shared_ptr<Semaphore>,
        std::shared_ptr<MutexClient<RecursiveMutex>>, std::shared_ptr<MutexClient<SpinLock>>>;

    template <typename LockClient, typename Lock>
    std::shared_ptr<LockClient> lockClient(const std::shared_ptr<Lock>& lock) const;

    // Returns nullptr unless argument `handle` has the given type.
    template <typename T>
    T* get(double handle) const;

    double operate(double handle, uint32_t operation, double a, double b);
    double lockOperation(double handle, uint32_t operation);

    static double onOperation(void* self, double handle, uint32_t operation, double a, double b) noexcept;
    static double onRead(void* self, double handle, double offset, const uint8_t* data, size_t length) noexcept;
    static double onWrite(void* self, double handle, double offset, const uint8_t* data, size_t length) noexcept;
    static double onSetText(void* self, double handle, const uint8_t* data, size_t length) noexcept;

    MapViewFn           mapView_ = nullptr;
    std::vector<Client> clients_;
    std::string         text_;  // snapshot taken by StringSize for the following read
};
