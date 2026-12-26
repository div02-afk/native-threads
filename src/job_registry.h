#pragma once

#include "dynamic_library.h"
#include "job_bridge.h"
#include "shared_state.h"

#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

// Largest parameter count a job may declare. Mirrored by MAX_ARITY in
// src/job_compiler.js.
constexpr size_t kMaxJobArity = 16;

struct JobDescriptor {
    std::string         name;
    std::string         symbol;
    std::vector<size_t> params;  // indexes into kParameterTypes
    bool                returnsVoid = false;
};

struct JobOutcome {
    std::optional<double> result;  // empty for void jobs and failures
    std::string           error;   // non-empty when the job panicked
};

// A loaded job library and its resolved entry points. Immutable once loaded.
class JobLibrary {
public:
    struct Job {
        JobDescriptor descriptor;
        void*         function = nullptr;
    };

    // Returns nullptr and sets `error` on failure.
    static std::shared_ptr<const JobLibrary> load(
        const std::string& path, const std::string& initSymbol,
        const std::string& panicSinkSymbol, const std::string& callbackSymbol,
        const std::string& mapViewSymbol, std::vector<JobDescriptor> exports, std::string& error);

    const Job* find(const std::string& name) const;
    const std::vector<Job>& jobs() const { return jobs_; }

    // Runs `job` on the calling thread. `args` must match its parameters.
    JobOutcome run(const Job& job, const std::vector<JobArgument>& args) const;

private:
    using InitFn      = void (*)();
    using PanicFn     = void (*)(void* context, const uint8_t* message, size_t length, uint64_t address);
    using PanicSinkFn = void (*)(PanicFn, void* context);

    DynamicLibrary        library_;
    InitFn                init_ = nullptr;
    PanicSinkFn           setPanicSink_ = nullptr;
    JobBridge::RegisterFn registerCallback_ = nullptr;  // only if jobs use shared types
    JobBridge::MapViewFn  mapView_ = nullptr;           // likewise
    std::vector<Job>      jobs_;
};

// Process-wide slot for the active library. Running jobs hold their own
// reference, so replacing or unloading it never unmaps code that is executing.
class JobRegistry {
public:
    static JobRegistry& instance();

    std::shared_ptr<const JobLibrary> current() const;
    void replace(std::shared_ptr<const JobLibrary> library);

private:
    mutable std::mutex                mutex_;
    std::shared_ptr<const JobLibrary> library_;
};
