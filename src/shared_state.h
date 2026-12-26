#pragma once

#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <iterator>
#include <memory>
#include <mutex>
#include <shared_mutex>
#include <string>
#include <thread>
#include <type_traits>
#include <utility>
#include <variant>
#include <vector>

// Native state behind the shared types, used by both the JS wrappers
// (shared_types.cpp) and compiled jobs (job_bridge.cpp). Nothing here touches
// N-API, so instances may be used and released on any thread.

struct SharedInt {
    std::atomic<int64_t> value;
    explicit SharedInt(int64_t initial) : value(initial) {}

    // Returns the new value, wrapping on overflow like the atomic itself.
    int64_t add(int64_t delta) {
        const int64_t before = value.fetch_add(delta);
        return static_cast<int64_t>(static_cast<uint64_t>(before) + static_cast<uint64_t>(delta));
    }
};

// Element accesses are lock-free and individually atomic. Bulk copies are
// atomic with respect to each other, but not to element accesses. Memory
// reached through data() is not synchronised at all.
class SharedArrayBuffer {
public:
    explicit SharedArrayBuffer(size_t length)
        : length_(length), words_(length / sizeof(uint64_t) + 1, 0) {}

    size_t length() const { return length_; }

    // 8-byte aligned, and valid for as long as this object.
    uint8_t* data() const { return reinterpret_cast<uint8_t*>(words_.data()); }

    bool contains(size_t offset, size_t length) const {
        return offset <= length_ && length <= length_ - offset;
    }

    // Callers check contains() and that `offset` is a multiple of sizeof(T).
    template <typename T>
    T load(size_t offset) const {
        return element<T>(offset)->load(std::memory_order_acquire);
    }
    template <typename T>
    void store(size_t offset, T value) {
        element<T>(offset)->store(value, std::memory_order_release);
    }

    void copyOut(size_t offset, uint8_t* out, size_t length) const {
        std::shared_lock<std::shared_mutex> lock(mutex_);
        if (length > 0) std::memcpy(out, data() + offset, length);
    }
    void copyIn(size_t offset, const uint8_t* in, size_t length) {
        std::unique_lock<std::shared_mutex> lock(mutex_);
        if (length > 0) std::memcpy(data() + offset, in, length);
    }

private:
    template <typename T>
    std::atomic<T>* element(size_t offset) const {
        static_assert(sizeof(std::atomic<T>) == sizeof(T) && std::atomic<T>::is_always_lock_free,
                      "elements must be plain lock-free atomics");
        return reinterpret_cast<std::atomic<T>*>(data() + offset);
    }

    size_t                        length_;
    mutable std::vector<uint64_t> words_;  // 8-byte aligned storage
    mutable std::shared_mutex     mutex_;
};

class SharedString {
public:
    explicit SharedString(std::string initial) : value_(std::move(initial)) {}

    std::string get() const {
        std::shared_lock<std::shared_mutex> lock(mutex_);
        return value_;
    }
    void set(std::string next) {
        std::unique_lock<std::shared_mutex> lock(mutex_);
        value_.swap(next);
    }

private:
    std::string               value_;
    mutable std::shared_mutex mutex_;
};

class Semaphore {
public:
    explicit Semaphore(int64_t initial) : count_(initial) {}

    void acquire() {
        std::unique_lock<std::mutex> lock(mutex_);
        available_.wait(lock, [this] { return count_ > 0; });
        --count_;
    }
    bool tryAcquire() {
        std::lock_guard<std::mutex> lock(mutex_);
        if (count_ == 0) return false;
        --count_;
        return true;
    }
    void release(int64_t permits) {
        {
            std::lock_guard<std::mutex> lock(mutex_);
            count_ += permits;
        }
        available_.notify_all();
    }
    int64_t count() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return count_;
    }

private:
    mutable std::mutex      mutex_;
    std::condition_variable available_;
    int64_t                 count_;
};

class SpinFlag {
public:
    void lock() {
        for (int spins = 0; !try_lock(); ++spins) {
            // The holder may have been descheduled; stop burning its core.
            if (spins >= 1000) std::this_thread::yield();
        }
    }
    bool try_lock() { return !flag_.test_and_set(std::memory_order_acquire); }
    void unlock()   { flag_.clear(std::memory_order_release); }

private:
    std::atomic_flag flag_ = ATOMIC_FLAG_INIT;
};

struct SharedMutex    { std::mutex native; };
struct RecursiveMutex { std::mutex native; };  // recursion is handled by MutexClient
struct SpinLock       { SpinFlag native; };
struct RWLock         { std::shared_mutex native; };

// ---------------------------------------------------------------------------
// Lock clients
//
// One thread's use of a lock. Tracking what the thread holds turns releasing
// a lock it does not hold, or blocking on one it already does, into a `false`
// result rather than undefined behaviour or a deadlock, and lets whatever is
// still held be released when the client goes away.
// ---------------------------------------------------------------------------

template <typename Lock>
class MutexClient {
public:
    static constexpr bool kRecursive = std::is_same_v<Lock, RecursiveMutex>;

    explicit MutexClient(std::shared_ptr<Lock> lock) : lock_(std::move(lock)) {}
    ~MutexClient() { if (depth_ > 0) lock_->native.unlock(); }

    MutexClient(const MutexClient&)            = delete;
    MutexClient& operator=(const MutexClient&) = delete;

    const std::shared_ptr<Lock>& state() const { return lock_; }

    // Returns false if it would deadlock.
    bool lock() {
        if (depth_ > 0 && !kRecursive) return false;
        if (depth_ == 0) lock_->native.lock();
        ++depth_;
        return true;
    }
    bool tryLock() {
        if (depth_ > 0 ? !kRecursive : !lock_->native.try_lock()) return false;
        ++depth_;
        return true;
    }
    // Returns false if not held.
    bool unlock() {
        if (depth_ == 0) return false;
        if (--depth_ == 0) lock_->native.unlock();
        return true;
    }

private:
    std::shared_ptr<Lock> lock_;
    int64_t               depth_ = 0;
};

class RWLockClient {
public:
    explicit RWLockClient(std::shared_ptr<RWLock> lock) : lock_(std::move(lock)) {}
    ~RWLockClient() {
        if (readers_ > 0) lock_->native.unlock_shared();
        if (writing_) lock_->native.unlock();
    }

    RWLockClient(const RWLockClient&)            = delete;
    RWLockClient& operator=(const RWLockClient&) = delete;

    const std::shared_ptr<RWLock>& state() const { return lock_; }

    // Nested reads share one native lock, so a waiting writer cannot come
    // between them.
    bool readLock() {
        if (writing_) return false;
        if (readers_ == 0) lock_->native.lock_shared();
        ++readers_;
        return true;
    }
    bool tryReadLock() {
        if (writing_ || (readers_ == 0 && !lock_->native.try_lock_shared())) return false;
        ++readers_;
        return true;
    }
    bool readUnlock() {
        if (readers_ == 0) return false;
        if (--readers_ == 0) lock_->native.unlock_shared();
        return true;
    }
    bool writeLock() {
        if (writing_ || readers_ > 0) return false;
        lock_->native.lock();
        return writing_ = true;
    }
    bool tryWriteLock() {
        if (writing_ || readers_ > 0 || !lock_->native.try_lock()) return false;
        return writing_ = true;
    }
    bool writeUnlock() {
        if (!writing_) return false;
        writing_ = false;
        lock_->native.unlock();
        return true;
    }

private:
    std::shared_ptr<RWLock> lock_;
    int64_t                 readers_ = 0;
    bool                    writing_ = false;
};

// ---------------------------------------------------------------------------
// Job arguments
// ---------------------------------------------------------------------------

// monostate stands for a plain number.
using SharedObject = std::variant<
    std::monostate, std::shared_ptr<SharedInt>, std::shared_ptr<SharedArrayBuffer>,
    std::shared_ptr<SharedString>, std::shared_ptr<SharedMutex>, std::shared_ptr<RWLock>,
    std::shared_ptr<Semaphore>, std::shared_ptr<RecursiveMutex>, std::shared_ptr<SpinLock>>;

// Type names used in job signatures and manifests, by SharedObject index.
constexpr const char* kParameterTypes[] = {
    "f64", "SharedInt", "SharedArrayBuffer", "SharedString", "SharedMutex",
    "RWLock", "Semaphore", "RecursiveMutex", "SpinLock"};
static_assert(std::size(kParameterTypes) == std::variant_size_v<SharedObject>);

struct JobArgument {
    double       number = 0;
    SharedObject object;
};
