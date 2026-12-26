#include "job_registry.h"

#include <algorithm>
#include <csetjmp>
#include <cstring>
#include <utility>

namespace {

// ---------------------------------------------------------------------------
// Calling a C function whose arity is only known at runtime
// ---------------------------------------------------------------------------

template <size_t>
using Double = double;

template <typename Return, size_t... I>
Return callWith(void* function, const double* args, std::index_sequence<I...>) {
    (void)args;  // unused when arity is 0
    return reinterpret_cast<Return (*)(Double<I>...)>(function)(args[I]...);
}

template <typename Return, size_t Arity = 0>
Return call(void* function, size_t arity, const double* args) {
    if constexpr (Arity < kMaxJobArity) {
        if (arity != Arity) return call<Return, Arity + 1>(function, arity, args);
    }
    return callWith<Return>(function, args, std::make_index_sequence<Arity>{});
}

// ---------------------------------------------------------------------------
// Panic recovery
//
// Compiled jobs have no unwinder: an uncaught `throw` or runtime trap reports
// to the registered sink and then abort()s the process if the sink returns.
// Leaving the sink with longjmp is the recovery path scriptc documents.
// ---------------------------------------------------------------------------

struct PanicTrap {
    std::jmp_buf resume;
    char         message[1024];
};

void onPanic(void* context, const uint8_t* message, size_t length, uint64_t) {
    auto* trap = static_cast<PanicTrap*>(context);
    size_t copied = std::min(length, sizeof trap->message - 1);
    std::memcpy(trap->message, message, copied);
    trap->message[copied] = '\0';
    std::longjmp(trap->resume, 1);
}

struct Call {
    void       (*init)();
    void*        function;
    size_t       arity;
    bool         returnsVoid;
    const double* args;
};

#ifdef _MSC_VER
#pragma warning(push)
#pragma warning(disable : 4611)  // setjmp with C++ destructors: none live here
#endif

// Returns false if the job panicked. longjmp skips destructors, so this frame
// must only ever hold trivially destructible objects.
bool runGuarded(PanicTrap& trap, const Call& target, double& result) {
    if (setjmp(trap.resume) != 0) return false;
    if (target.init) target.init();
    if (target.returnsVoid) {
        call<void>(target.function, target.arity, target.args);
    } else {
        result = call<double>(target.function, target.arity, target.args);
    }
    return true;
}

#ifdef _MSC_VER
#pragma warning(pop)
#endif

// scriptc sends "\x01<text>\x1f<code>\x1f<symbol>"; keep the readable text.
std::string panicText(const char* raw) {
    std::string text(raw);
    if (!text.empty() && text.front() == '\x01') text.erase(0, 1);
    text.erase(std::min(text.find('\x1f'), text.size()));

    for (const std::string prefix : {"Uncaught ", "scriptc: "}) {
        if (text.compare(0, prefix.size(), prefix) == 0) text.erase(0, prefix.size());
    }
    while (!text.empty() && (text.back() == '\n' || text.back() == ' ')) text.pop_back();
    return text.empty() ? "unknown panic" : text;
}

}  // namespace

// ===========================================================================
// JobLibrary
// ===========================================================================

std::shared_ptr<const JobLibrary> JobLibrary::load(
    const std::string& path, const std::string& initSymbol,
    const std::string& panicSinkSymbol, const std::string& callbackSymbol,
    const std::string& mapViewSymbol, std::vector<JobDescriptor> exports, std::string& error) {
    auto library = std::make_shared<JobLibrary>();
    if (!library->library_.load(path, error)) return nullptr;

    library->init_ = reinterpret_cast<InitFn>(library->library_.symbol(initSymbol));
    library->setPanicSink_ =
        reinterpret_cast<PanicSinkFn>(library->library_.symbol(panicSinkSymbol));
    if (!callbackSymbol.empty()) {
        library->registerCallback_ =
            reinterpret_cast<JobBridge::RegisterFn>(library->library_.symbol(callbackSymbol));
    }
    if (!mapViewSymbol.empty()) {
        library->mapView_ =
            reinterpret_cast<JobBridge::MapViewFn>(library->library_.symbol(mapViewSymbol));
    }

    library->jobs_.reserve(exports.size());
    for (auto& descriptor : exports) {
        if (descriptor.params.size() > kMaxJobArity) {
            error = "job '" + descriptor.name + "' declares " + std::to_string(descriptor.params.size()) +
                    " parameters (maximum " + std::to_string(kMaxJobArity) + ")";
            return nullptr;
        }
        const bool usesShared = std::any_of(descriptor.params.begin(), descriptor.params.end(),
                                            [](size_t type) { return type != 0; });
        if (usesShared && !library->registerCallback_) {
            error = "job '" + descriptor.name + "' takes shared objects, but the library has no callback symbol";
            return nullptr;
        }
        void* function = library->library_.symbol(descriptor.symbol);
        if (!function) {
            error = "symbol '" + descriptor.symbol + "' for job '" + descriptor.name +
                    "' not found in " + path;
            return nullptr;
        }
        library->jobs_.push_back({std::move(descriptor), function});
    }
    return library;
}

const JobLibrary::Job* JobLibrary::find(const std::string& name) const {
    auto it = std::find_if(jobs_.begin(), jobs_.end(),
                           [&](const Job& job) { return job.descriptor.name == name; });
    return it == jobs_.end() ? nullptr : &*it;
}

JobOutcome JobLibrary::run(const Job& job, const std::vector<JobArgument>& args) const {
    // Destroyed on return, which releases any locks the job left behind.
    JobBridge bridge(args);
    if (registerCallback_) bridge.attach(registerCallback_, mapView_);

    // Compiled code sees shared objects as their argument position.
    std::vector<double> values;
    values.reserve(args.size());
    for (const auto& arg : args) {
        const bool isNumber = std::holds_alternative<std::monostate>(arg.object);
        values.push_back(isNumber ? arg.number : static_cast<double>(values.size()));
    }

    PanicTrap trap;
    // The sink is per thread, so every job thread registers its own.
    if (setPanicSink_) setPanicSink_(onPanic, &trap);

    const Call target{init_, job.function, values.size(), job.descriptor.returnsVoid, values.data()};
    double value = 0;
    const bool completed = runGuarded(trap, target, value);
    if (setPanicSink_) setPanicSink_(nullptr, nullptr);

    JobOutcome outcome;
    if (!completed) {
        outcome.error = "Job '" + job.descriptor.name + "' failed: " + panicText(trap.message);
    } else if (!job.descriptor.returnsVoid) {
        outcome.result = value;
    }
    return outcome;
}

// ===========================================================================
// JobRegistry
// ===========================================================================

JobRegistry& JobRegistry::instance() {
    static JobRegistry registry;
    return registry;
}

std::shared_ptr<const JobLibrary> JobRegistry::current() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return library_;
}

void JobRegistry::replace(std::shared_ptr<const JobLibrary> library) {
    std::lock_guard<std::mutex> lock(mutex_);
    library_.swap(library);
}
