#include "threads.h"

#include <atomic>
#include <string>
#include <utility>

// ===========================================================================
// JoinRequest
//
// One pending join() call. The last job to finish schedules settlement on the
// JS thread, so waiting occupies neither the event loop nor a libuv worker.
// ===========================================================================
class JoinRequest : public std::enable_shared_from_this<JoinRequest> {
public:
    JoinRequest(Napi::Env env, std::vector<JobHandle> jobs)
        : deferred_(Napi::Promise::Deferred::New(env)),
          jobs_(std::move(jobs)),
          settle_(Napi::ThreadSafeFunction::New(
              env, Napi::Function::New(env, [](const Napi::CallbackInfo&) {}),
              "native_threads.join", 0, 1)) {}

    Napi::Promise start() {
        // `remaining_` starts at 1 so it cannot reach zero until every job has
        // been registered.
        for (const auto& job : jobs_) {
            remaining_.fetch_add(1);
            if (!job->notifyWhenDone(shared_from_this())) release();
        }
        release();
        return deferred_.Promise();
    }

    // Callable from any thread.
    void release() {
        if (remaining_.fetch_sub(1) != 1) return;

        auto* self = new std::shared_ptr<JoinRequest>(shared_from_this());
        napi_status status = settle_.BlockingCall(
            self, [](Napi::Env env, Napi::Function, std::shared_ptr<JoinRequest>* request) {
                (*request)->settle(env);
                delete request;
            });
        if (status != napi_ok) delete self;  // the environment is shutting down
        settle_.Release();
    }

private:
    void settle(Napi::Env env) {
        for (const auto& job : jobs_) {
            const JobOutcome outcome = job->outcome();
            if (!outcome.error.empty()) {
                deferred_.Reject(Napi::Error::New(env, outcome.error).Value());
                return;
            }
        }
        deferred_.Resolve(env.Undefined());
    }

    Napi::Promise::Deferred  deferred_;
    std::vector<JobHandle>   jobs_;
    std::atomic<size_t>      remaining_{1};
    Napi::ThreadSafeFunction settle_;
};

// ===========================================================================
// JobState
// ===========================================================================

void JobState::finish(JobOutcome outcome) {
    std::vector<std::shared_ptr<JoinRequest>> waiters;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        outcome_ = std::move(outcome);
        done_ = true;
        waiters.swap(waiters_);
    }
    for (const auto& waiter : waiters) waiter->release();
}

bool JobState::notifyWhenDone(const std::shared_ptr<JoinRequest>& request) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (done_) return false;
    waiters_.push_back(request);
    return true;
}

JobOutcome JobState::outcome() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return outcome_;
}

// ===========================================================================
// JS bindings
// ===========================================================================

Napi::Value wrapHandle(Napi::Env env, JobHandle handle) {
    return Napi::External<JobHandle>::New(env, new JobHandle(std::move(handle)),
                                          [](Napi::Env, JobHandle* data) { delete data; });
}

Napi::Value join(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    auto reject = [env](const std::string& message) -> Napi::Value {
        auto deferred = Napi::Promise::Deferred::New(env);
        deferred.Reject(Napi::TypeError::New(env, message).Value());
        return deferred.Promise();
    };

    if (!info[0].IsArray()) return reject("join() expects an array of thread handles");

    auto array = info[0].As<Napi::Array>();
    std::vector<JobHandle> jobs;
    jobs.reserve(array.Length());
    for (uint32_t i = 0; i < array.Length(); ++i) {
        Napi::Value element = array.Get(i);
        if (element.IsNull() || element.IsUndefined()) continue;
        if (!element.IsExternal()) {
            return reject("join(): element at index " + std::to_string(i) +
                          " is not a thread handle");
        }
        jobs.push_back(*element.As<Napi::External<JobHandle>>().Data());
    }
    return std::make_shared<JoinRequest>(env, std::move(jobs))->start();
}

Napi::Value threadResult(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!info[0].IsExternal()) {
        throw Napi::TypeError::New(env, "threadResult(handle): expected a thread handle");
    }

    const JobOutcome outcome = (*info[0].As<Napi::External<JobHandle>>().Data())->outcome();
    if (!outcome.error.empty()) throw Napi::Error::New(env, outcome.error);
    if (!outcome.result) return env.Undefined();
    return Napi::Number::New(env, *outcome.result);
}
