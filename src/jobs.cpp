#include "jobs.h"
#include "threads.h"
#include "job_registry.h"

#include <string>
#include <vector>
#include <thread>
#include <mutex>

// ===========================================================================
// loadJobs
// JS: loadJobs(libraryPath: string, manifest: object) -> boolean
// ===========================================================================
Napi::Value loadJobs(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    if (info.Length() < 2 || !info[0].IsString() || !info[1].IsObject()) {
        Napi::TypeError::New(env, "loadJobs(libraryPath: string, manifest: object)")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }

    std::string libPath = info[0].As<Napi::String>().Utf8Value();
    Napi::Object manifest = info[1].As<Napi::Object>();

    std::string initSym;
    if (manifest.Has("init_symbol") && manifest.Get("init_symbol").IsString()) {
        initSym = manifest.Get("init_symbol").As<Napi::String>().Utf8Value();
    }

    if (!manifest.Has("exports") || !manifest.Get("exports").IsArray()) {
        Napi::TypeError::New(env, "loadJobs(): manifest.exports must be an array")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }

    Napi::Array exportsArr = manifest.Get("exports").As<Napi::Array>();
    std::vector<DynamicJobMetadata> exportsList;
    exportsList.reserve(exportsArr.Length());

    for (uint32_t i = 0; i < exportsArr.Length(); ++i) {
        Napi::Value item = exportsArr.Get(i);
        if (!item.IsObject()) continue;
        Napi::Object obj = item.As<Napi::Object>();

        std::string name = obj.Get("name").As<Napi::String>().Utf8Value();
        std::string symbol = obj.Has("symbol") && obj.Get("symbol").IsString()
            ? obj.Get("symbol").As<Napi::String>().Utf8Value()
            : ("native_threads_jobs_" + name);
        size_t arity = 0;
        if (obj.Has("arity") && obj.Get("arity").IsNumber()) {
            arity = obj.Get("arity").As<Napi::Number>().Uint32Value();
        }

        exportsList.push_back({ name, symbol, arity });
    }

    std::string err;
    if (!JobRegistry::instance().loadLibrary(libPath, initSym, exportsList, err)) {
        Napi::Error::New(env, "loadJobs(): " + err).ThrowAsJavaScriptException();
        return Napi::Boolean::New(env, false);
    }

    return Napi::Boolean::New(env, true);
}

// ===========================================================================
// unloadJobs
// JS: unloadJobs() -> void
// ===========================================================================
Napi::Value unloadJobs(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    JobRegistry::instance().unloadLibrary();
    return env.Undefined();
}

// ===========================================================================
// ===========================================================================
// spawn
// JS: spawn(functionName: string, ...args: (number | SharedPrimitive)[]) -> External<ThreadHandle>
// ===========================================================================
Napi::Value spawn(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    if (info.Length() < 1 || !info[0].IsString()) {
        Napi::TypeError::New(env, "spawn(functionName: string, ...args: (number | SharedPrimitive)[])")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }

    std::string name = info[0].As<Napi::String>().Utf8Value();
    size_t arity = 0;
    if (!JobRegistry::instance().getJobMetadata(name, arity)) {
        Napi::RangeError::New(env, "spawn(): unknown or unloaded job function '" + name + "'")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }

    if (info.Length() - 1 != arity) {
        Napi::TypeError::New(
            env,
            "spawn(): job '" + name + "' expects " + std::to_string(arity) +
                " argument(s)")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }

    std::vector<double> args;
    args.reserve(arity);
    std::vector<SharedPrimitive> inputs;
    inputs.reserve(arity);

    for (size_t i = 0; i < arity; ++i) {
        Napi::Value arg = info[i + 1];
        SharedPrimitive prim;
        if (arg.IsNumber()) {
            double val = arg.As<Napi::Number>().DoubleValue();
            args.push_back(val);
            inputs.push_back(val);
        } else if (unwrapSharedPrimitive(arg, prim)) {
            std::visit([&args](auto&& v) {
                using T = std::decay_t<decltype(v)>;
                if constexpr (std::is_same_v<T, double>) {
                    args.push_back(v);
                } else if constexpr (std::is_same_v<T, std::shared_ptr<SharedInt>>) {
                    args.push_back(static_cast<double>(v->get()));
                } else if constexpr (std::is_same_v<T, std::shared_ptr<SharedArrayBuffer>>) {
                    uintptr_t addr = reinterpret_cast<uintptr_t>(v->data.data());
                    args.push_back(static_cast<double>(addr));
                } else {
                    uintptr_t addr = reinterpret_cast<uintptr_t>(v.get());
                    args.push_back(static_cast<double>(addr));
                }
            }, prim);
            inputs.push_back(std::move(prim));
        } else {
            Napi::TypeError::New(env, "spawn(): all job arguments must be numbers or shared primitives")
                .ThrowAsJavaScriptException();
            return env.Undefined();
        }
    }

    auto* handle = new ThreadHandle();
    handle->inputs = std::move(inputs);
    auto result_state = handle->result_state;
    auto cap_inputs = handle->inputs;

    handle->t = std::thread([result_state, name, args = std::move(args), cap_inputs]() {
        try {
            double result = JobRegistry::instance().invoke(name, args);
            std::lock_guard<std::mutex> lock(result_state->mutex);
            result_state->result = result;
            result_state->has_result = true;
        } catch (const std::exception& e) {
            std::lock_guard<std::mutex> lock(result_state->mutex);
            result_state->error = e.what();
        } catch (...) {
            std::lock_guard<std::mutex> lock(result_state->mutex);
            result_state->error = "spawn(): job failed with an unknown native exception";
        }
    });

    return Napi::External<ThreadHandle>::New(
        env, handle,
        [](Napi::Env, ThreadHandle* h) { delete h; });
}

// ===========================================================================
// getJobNames
// JS: getJobNames() -> string[]
// ===========================================================================
Napi::Value getJobNames(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    const auto names = JobRegistry::instance().getJobNames();
    Napi::Array result = Napi::Array::New(env, names.size());
    for (uint32_t i = 0; i < names.size(); ++i) {
        result.Set(i, Napi::String::New(env, names[i]));
    }
    return result;
}

// ===========================================================================
// getJobInfo
// JS: getJobInfo() -> Record<string, { arity: number }>
// ===========================================================================
Napi::Value getJobInfo(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    const auto infoMap = JobRegistry::instance().getJobInfo();
    Napi::Object result = Napi::Object::New(env);
    for (const auto& pair : infoMap) {
        Napi::Object entry = Napi::Object::New(env);
        entry.Set("arity", Napi::Number::New(env, pair.second));
        result.Set(pair.first, entry);
    }
    return result;
}
