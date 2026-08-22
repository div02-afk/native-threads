#pragma once

#include <cstddef>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

struct DynamicJobMetadata {
    std::string name;
    std::string symbol;
    size_t arity;
};

struct DynamicJobEntry {
    std::string name;
    std::string symbol;
    size_t arity;
    void* func_ptr;
};

class JobRegistry {
public:
    static JobRegistry& instance();

    bool loadLibrary(const std::string& libraryPath,
                     const std::string& initSymbolName,
                     const std::vector<DynamicJobMetadata>& exports,
                     std::string& errorOut);

    void unloadLibrary();

    bool isLoaded() const;
    bool hasJob(const std::string& name) const;
    bool getJobMetadata(const std::string& name, size_t& outArity) const;
    double invoke(const std::string& name, const std::vector<double>& args);

    std::vector<std::string> getJobNames() const;
    std::unordered_map<std::string, size_t> getJobInfo() const;

private:
    JobRegistry() = default;
    ~JobRegistry();

    JobRegistry(const JobRegistry&) = delete;
    JobRegistry& operator=(const JobRegistry&) = delete;

    double dispatchArity(void* fn, size_t arity, const std::vector<double>& args);

    mutable std::mutex mutex_;
    std::unique_ptr<class DynamicLibrary> loaded_lib_;
    void (*init_func_)(void) = nullptr;
    std::unordered_map<std::string, DynamicJobEntry> jobs_;
};
