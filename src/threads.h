#pragma once

#include "job_registry.h"

#include <napi.h>

#include <memory>
#include <mutex>
#include <vector>

class JoinRequest;

// Completion state shared by a job's thread, its JS handle and pending joins.
// Any of them may outlive the others.
class JobState {
public:
    // Called exactly once, from the job's thread.
    void finish(JobOutcome outcome);

    // Registers `request` to be notified on completion. Returns false, without
    // registering, if the job has already finished.
    bool notifyWhenDone(const std::shared_ptr<JoinRequest>& request);

    // Snapshot of the outcome; empty while the job is still running.
    JobOutcome outcome() const;

private:
    mutable std::mutex                        mutex_;
    bool                                      done_ = false;
    JobOutcome                                outcome_;
    std::vector<std::shared_ptr<JoinRequest>> waiters_;
};

using JobHandle = std::shared_ptr<JobState>;

Napi::Value wrapHandle(Napi::Env env, JobHandle handle);

// join(handles: (ThreadHandle | null | undefined)[]) -> Promise<void>
Napi::Value join(const Napi::CallbackInfo& info);

// threadResult(handle: ThreadHandle) -> number | undefined
Napi::Value threadResult(const Napi::CallbackInfo& info);
