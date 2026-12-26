#include "jobs.h"

#include "job_registry.h"
#include "shared_types.h"
#include "threads.h"

#include <algorithm>
#include <iterator>
#include <string>
#include <system_error>
#include <thread>
#include <utility>
#include <vector>

namespace {

std::string stringProperty(const Napi::Object& object, const char* key, const std::string& fallback) {
    Napi::Value value = object.Get(key);
    return value.IsString() ? value.As<Napi::String>().Utf8Value() : fallback;
}

size_t parseParameterType(Napi::Env env, const Napi::Value& value, const std::string& job) {
    const std::string type = value.IsString() ? value.As<Napi::String>().Utf8Value() : "";
    const auto* found = std::find(std::begin(kParameterTypes), std::end(kParameterTypes), type);
    if (found == std::end(kParameterTypes)) {
        throw Napi::TypeError::New(env, "loadJobs(): job '" + job + "' has unsupported parameter type '" + type + "'");
    }
    return static_cast<size_t>(found - std::begin(kParameterTypes));
}

JobDescriptor parseExport(Napi::Env env, const Napi::Value& value) {
    if (!value.IsObject()) {
        throw Napi::TypeError::New(env, "loadJobs(): manifest.exports entries must be objects");
    }
    auto entry = value.As<Napi::Object>();

    JobDescriptor job;
    job.name = stringProperty(entry, "name", "");
    job.symbol = stringProperty(entry, "symbol", "");
    if (job.name.empty() || job.symbol.empty()) {
        throw Napi::TypeError::New(env, "loadJobs(): manifest.exports entries need a name and symbol");
    }
    job.returnsVoid = stringProperty(entry, "returns", "f64") == "void";

    Napi::Value arity = entry.Get("arity");
    if (!arity.IsNumber()) {
        throw Napi::TypeError::New(env, "loadJobs(): job '" + job.name + "' needs a numeric arity");
    }
    const uint32_t count = arity.As<Napi::Number>().Uint32Value();
    if (count > kMaxJobArity) {
        throw Napi::Error::New(env, "loadJobs(): job '" + job.name + "' declares " + std::to_string(count) +
                                        " parameters (maximum " + std::to_string(kMaxJobArity) + ")");
    }
    job.params.assign(count, 0);  // numbers, unless the manifest says otherwise

    if (entry.Get("params").IsArray()) {
        auto params = entry.Get("params").As<Napi::Array>();
        if (params.Length() != count) {
            throw Napi::TypeError::New(env, "loadJobs(): job '" + job.name + "' has an arity that does not match its params");
        }
        for (uint32_t i = 0; i < count; ++i) job.params[i] = parseParameterType(env, params.Get(i), job.name);
    }
    return job;
}

}  // namespace

Napi::Value loadJobs(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!info[0].IsString() || !info[1].IsObject()) {
        throw Napi::TypeError::New(env, "loadJobs(libraryPath: string, manifest: object)");
    }
    const std::string path = info[0].As<Napi::String>().Utf8Value();
    auto manifest = info[1].As<Napi::Object>();

    if (!manifest.Get("exports").IsArray()) {
        throw Napi::TypeError::New(env, "loadJobs(): manifest.exports must be an array");
    }
    auto entries = manifest.Get("exports").As<Napi::Array>();
    std::vector<JobDescriptor> exports;
    exports.reserve(entries.Length());
    for (uint32_t i = 0; i < entries.Length(); ++i) {
        exports.push_back(parseExport(env, entries.Get(i)));
    }

    std::string error;
    auto library = JobLibrary::load(
        path, stringProperty(manifest, "init_symbol", "native_threads_jobs_init"),
        stringProperty(manifest, "panic_sink_symbol", "native_threads_jobs_set_panic_sink"),
        stringProperty(manifest, "callback_register_symbol", ""),
        stringProperty(manifest, "map_view_symbol", ""),
        std::move(exports), error);
    if (!library) throw Napi::Error::New(env, "loadJobs(): " + error);

    JobRegistry::instance().replace(std::move(library));
    return env.Undefined();
}

Napi::Value unloadJobs(const Napi::CallbackInfo& info) {
    JobRegistry::instance().replace(nullptr);
    return info.Env().Undefined();
}

Napi::Value spawn(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!info[0].IsString()) {
        throw Napi::TypeError::New(env, "spawn(jobName: string, ...args)");
    }
    const std::string name = info[0].As<Napi::String>().Utf8Value();

    auto library = JobRegistry::instance().current();
    const JobLibrary::Job* job = library ? library->find(name) : nullptr;
    if (!job) {
        throw Napi::RangeError::New(env, "spawn(): unknown or unloaded job function '" + name + "'");
    }

    const std::vector<size_t>& params = job->descriptor.params;
    const size_t arity = params.size();
    if (info.Length() - 1 != arity) {
        throw Napi::TypeError::New(env, "spawn(): job '" + name + "' expects " +
                                            std::to_string(arity) + " argument(s), got " +
                                            std::to_string(info.Length() - 1));
    }

    std::vector<JobArgument> args(arity);
    for (size_t i = 0; i < arity; ++i) {
        if (!toJobArgument(info[i + 1], params[i], args[i])) {
            throw Napi::TypeError::New(env, "spawn(): argument " + std::to_string(i + 1) + " of '" + name +
                                                "' must be a " + (params[i] == 0 ? "number" : kParameterTypes[params[i]]));
        }
    }

    auto state = std::make_shared<JobState>();
    try {
        // `library` keeps both the code and `job` alive until the call returns.
        std::thread([state, library, job, args = std::move(args)]() mutable {
            JobOutcome outcome = library->run(*job, args);
            library.reset();
            state->finish(std::move(outcome));
        }).detach();
    } catch (const std::system_error& e) {
        throw Napi::Error::New(env, std::string("spawn(): could not create an OS thread: ") + e.what());
    }
    return wrapHandle(env, std::move(state));
}

Napi::Value getJobNames(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Array names = Napi::Array::New(env);
    if (auto library = JobRegistry::instance().current()) {
        uint32_t i = 0;
        for (const auto& job : library->jobs()) names.Set(i++, job.descriptor.name);
    }
    return names;
}

Napi::Value getJobInfo(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Object result = Napi::Object::New(env);
    if (auto library = JobRegistry::instance().current()) {
        for (const auto& job : library->jobs()) {
            Napi::Object entry = Napi::Object::New(env);
            entry.Set("arity", Napi::Number::New(env, static_cast<double>(job.descriptor.params.size())));
            result.Set(job.descriptor.name, entry);
        }
    }
    return result;
}
