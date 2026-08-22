#include "job_registry.h"
#include "dynamic_library.h"

#include <stdexcept>
#include <sstream>

JobRegistry& JobRegistry::instance() {
    static JobRegistry instance;
    return instance;
}

JobRegistry::~JobRegistry() {
    unloadLibrary();
}

bool JobRegistry::loadLibrary(const std::string& libraryPath,
                              const std::string& initSymbolName,
                              const std::vector<DynamicJobMetadata>& exports,
                              std::string& errorOut) {
    std::lock_guard<std::mutex> lock(mutex_);

    auto lib = std::make_unique<DynamicLibrary>();
    if (!lib->load(libraryPath, errorOut)) {
        return false;
    }

    void (*initFn)(void) = nullptr;
    if (!initSymbolName.empty()) {
        void* sym = lib->getSymbol(initSymbolName);
        if (sym) {
            initFn = reinterpret_cast<void(*)(void)>(sym);
        }
    }

    std::unordered_map<std::string, DynamicJobEntry> newJobs;
    for (const auto& exp : exports) {
        void* fn = lib->getSymbol(exp.symbol);
        if (!fn) {
            errorOut = "Failed to resolve job symbol '" + exp.symbol + "' (for '" + exp.name + "') in " + libraryPath;
            return false;
        }
        newJobs[exp.name] = { exp.name, exp.symbol, exp.arity, fn };
    }

    // Replace current loaded library and jobs
    loaded_lib_ = std::move(lib);
    init_func_ = initFn;
    jobs_ = std::move(newJobs);

    return true;
}

void JobRegistry::unloadLibrary() {
    std::lock_guard<std::mutex> lock(mutex_);
    jobs_.clear();
    init_func_ = nullptr;
    if (loaded_lib_) {
        loaded_lib_->close();
        loaded_lib_.reset();
    }
}

bool JobRegistry::isLoaded() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return loaded_lib_ && loaded_lib_->isLoaded();
}

bool JobRegistry::hasJob(const std::string& name) const {
    std::lock_guard<std::mutex> lock(mutex_);
    return jobs_.find(name) != jobs_.end();
}

bool JobRegistry::getJobMetadata(const std::string& name, size_t& outArity) const {
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = jobs_.find(name);
    if (it == jobs_.end()) {
        return false;
    }
    outArity = it->second.arity;
    return true;
}

double JobRegistry::dispatchArity(void* fn, size_t arity, const std::vector<double>& args) {
    if (!fn) {
        throw std::runtime_error("Null job function pointer");
    }
    switch (arity) {
        case 0: return reinterpret_cast<double(*)()>(fn)();
        case 1: return reinterpret_cast<double(*)(double)>(fn)(args[0]);
        case 2: return reinterpret_cast<double(*)(double, double)>(fn)(args[0], args[1]);
        case 3: return reinterpret_cast<double(*)(double, double, double)>(fn)(args[0], args[1], args[2]);
        case 4: return reinterpret_cast<double(*)(double, double, double, double)>(fn)(args[0], args[1], args[2], args[3]);
        case 5: return reinterpret_cast<double(*)(double, double, double, double, double)>(fn)(args[0], args[1], args[2], args[3], args[4]);
        case 6: return reinterpret_cast<double(*)(double, double, double, double, double, double)>(fn)(args[0], args[1], args[2], args[3], args[4], args[5]);
        case 7: return reinterpret_cast<double(*)(double, double, double, double, double, double, double)>(fn)(args[0], args[1], args[2], args[3], args[4], args[5], args[6]);
        case 8: return reinterpret_cast<double(*)(double, double, double, double, double, double, double, double)>(fn)(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7]);
        case 9: return reinterpret_cast<double(*)(double, double, double, double, double, double, double, double, double)>(fn)(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[8]);
        case 10: return reinterpret_cast<double(*)(double, double, double, double, double, double, double, double, double, double)>(fn)(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], args[8], args[9]);
        default:
            throw std::runtime_error("Unsupported job arity: " + std::to_string(arity));
    }
}

double JobRegistry::invoke(const std::string& name, const std::vector<double>& args) {
    void* fn = nullptr;
    size_t arity = 0;
    void (*initFn)(void) = nullptr;

    {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = jobs_.find(name);
        if (it == jobs_.end()) {
            throw std::runtime_error("Job function '" + name + "' is not loaded in dynamic registry");
        }
        fn = it->second.func_ptr;
        arity = it->second.arity;
        initFn = init_func_;
    }

    if (args.size() != arity) {
        throw std::runtime_error("Job '" + name + "' expects " + std::to_string(arity) + " arguments, got " + std::to_string(args.size()));
    }

    // Initialize thread-local runtime instance if present
    if (initFn) {
        initFn();
    }

    return dispatchArity(fn, arity, args);
}

std::vector<std::string> JobRegistry::getJobNames() const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<std::string> names;
    names.reserve(jobs_.size());
    for (const auto& pair : jobs_) {
        names.push_back(pair.first);
    }
    return names;
}

std::unordered_map<std::string, size_t> JobRegistry::getJobInfo() const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::unordered_map<std::string, size_t> info;
    for (const auto& pair : jobs_) {
        info[pair.first] = pair.second.arity;
    }
    return info;
}
