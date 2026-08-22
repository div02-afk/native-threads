#pragma once
#include <napi.h>
#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <shared_mutex>
#include <condition_variable>
#include <string>
#include <vector>
#include <variant>
#include <type_traits>


// ---------------------------------------------------------------------------
// Thread-safe C++ data structures
// These hold no V8/NAPI state and are safe to access from any thread.
// Ownership is shared via shared_ptr between the JS wrapper and ThreadHandles.
// ---------------------------------------------------------------------------

struct SharedInt {
    std::atomic<int64_t> value{ 0 };

    SharedInt() = default;
    explicit SharedInt(int64_t v) : value(v) {}

    int64_t get() const noexcept {
        return value.load(std::memory_order_seq_cst);
    }
    void set(int64_t v) noexcept {
        value.store(v, std::memory_order_seq_cst);
    }
    // Returns the value *after* the addition.
    int64_t add(int64_t delta) noexcept {
        return value.fetch_add(delta, std::memory_order_seq_cst) + delta;
    }

    SharedInt(const SharedInt&)            = delete;
    SharedInt& operator=(const SharedInt&) = delete;
};

struct SharedArrayBuffer {
    std::vector<uint8_t>      data;
    mutable std::shared_mutex rw_mutex;

    explicit SharedArrayBuffer(size_t byte_length) : data(byte_length, 0) {}

    size_t byteLength() const noexcept { return data.size(); }

    // Returns bytes actually copied (may be less than length near the end).
    size_t read(size_t offset, size_t length, uint8_t* out) const;

    // Throws std::out_of_range if [offset, offset+length) exceeds the buffer.
    void write(size_t offset, const uint8_t* in, size_t length);

    SharedArrayBuffer(const SharedArrayBuffer&)            = delete;
    SharedArrayBuffer& operator=(const SharedArrayBuffer&) = delete;
};

struct SharedString {
    std::string           value;
    mutable std::shared_mutex rw_mutex;

    SharedString() = default;
    explicit SharedString(std::string s) : value(std::move(s)) {}

    std::string get() const;
    void        set(std::string s);

    SharedString(const SharedString&)            = delete;
    SharedString& operator=(const SharedString&) = delete;
};

struct SharedMutex {
    std::mutex mutex;

    void lock()     { mutex.lock(); }
    void unlock()   { mutex.unlock(); }
    bool try_lock() { return mutex.try_lock(); }

    SharedMutex()                              = default;
    SharedMutex(const SharedMutex&)            = delete;
    SharedMutex& operator=(const SharedMutex&) = delete;
};

// ---------------------------------------------------------------------------
// NAPI ObjectWrap wrappers
// Each class exposes the corresponding C++ struct as a proper JS class.
// The inner() accessor returns the shared_ptr so it can be passed into threads.
// ---------------------------------------------------------------------------

class SharedIntWrapper : public Napi::ObjectWrap<SharedIntWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit SharedIntWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedInt> inner() const { return inner_; }

private:
    Napi::Value NapiGet(const Napi::CallbackInfo& info);
    void        NapiSet(const Napi::CallbackInfo& info);
    Napi::Value NapiAdd(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedInt> inner_;
};

class SharedArrayBufferWrapper
    : public Napi::ObjectWrap<SharedArrayBufferWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit SharedArrayBufferWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedArrayBuffer> inner() const { return inner_; }

private:
    Napi::Value NapiByteLength(const Napi::CallbackInfo& info);
    Napi::Value NapiRead(const Napi::CallbackInfo& info);
    void        NapiWrite(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedArrayBuffer> inner_;
};

class SharedStringWrapper : public Napi::ObjectWrap<SharedStringWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit SharedStringWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedString> inner() const { return inner_; }

private:
    Napi::Value NapiGet(const Napi::CallbackInfo& info);
    void        NapiSet(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedString> inner_;
};

class SharedMutexWrapper : public Napi::ObjectWrap<SharedMutexWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit SharedMutexWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedMutex> inner() const { return inner_; }

private:
    void        NapiLock(const Napi::CallbackInfo& info);
    void        NapiUnlock(const Napi::CallbackInfo& info);
    Napi::Value NapiTryLock(const Napi::CallbackInfo& info);

    std::shared_ptr<SharedMutex> inner_;
};

// ===========================================================================
// Additional synchronization primitives
// ===========================================================================

// ---------------------------------------------------------------------------
// RWLock  —  std::shared_mutex exposed as separate read / write lock halves
// ---------------------------------------------------------------------------
struct RWLock {
    std::shared_mutex mutex;

    void read_lock()       { mutex.lock_shared(); }
    void read_unlock()     { mutex.unlock_shared(); }
    bool try_read_lock()   { return mutex.try_lock_shared(); }
    void write_lock()      { mutex.lock(); }
    void write_unlock()    { mutex.unlock(); }
    bool try_write_lock()  { return mutex.try_lock(); }

    RWLock()                           = default;
    RWLock(const RWLock&)              = delete;
    RWLock& operator=(const RWLock&)   = delete;
};

// ---------------------------------------------------------------------------
// Semaphore  —  counting semaphore (C++17 compatible, no <semaphore> needed)
// ---------------------------------------------------------------------------
struct Semaphore {
    std::mutex              mtx;
    std::condition_variable cv;
    int64_t                 count;

    explicit Semaphore(int64_t initial = 0) : count(initial) {}

    // Blocks until count > 0, then decrements.
    void acquire() {
        std::unique_lock lock(mtx);
        cv.wait(lock, [this] { return count > 0; });
        --count;
    }

    // Non-blocking; returns true if acquired.
    bool try_acquire() {
        std::unique_lock lock(mtx);
        if (count > 0) { --count; return true; }
        return false;
    }

    // Increments count by n (default 1) and wakes waiters.
    void release(int64_t n = 1) {
        { std::unique_lock lock(mtx); count += n; }
        if (n == 1) cv.notify_one();
        else        cv.notify_all();
    }

    int64_t current_count() {
        std::unique_lock lock(mtx);
        return count;
    }

    Semaphore(const Semaphore&)            = delete;
    Semaphore& operator=(const Semaphore&) = delete;
};

// ---------------------------------------------------------------------------
// RecursiveMutex  —  same thread may lock multiple times without deadlocking
// ---------------------------------------------------------------------------
struct RecursiveMutex {
    std::recursive_mutex mutex;

    void lock()     { mutex.lock(); }
    void unlock()   { mutex.unlock(); }
    bool try_lock() { return mutex.try_lock(); }

    RecursiveMutex()                                 = default;
    RecursiveMutex(const RecursiveMutex&)            = delete;
    RecursiveMutex& operator=(const RecursiveMutex&) = delete;
};

// ---------------------------------------------------------------------------
// SpinLock  —  busy-wait lock via std::atomic_flag (lock-free, no OS call)
// ---------------------------------------------------------------------------
struct SpinLock {
    std::atomic_flag flag = ATOMIC_FLAG_INIT;

    void lock() {
        while (flag.test_and_set(std::memory_order_acquire))
            ; // spin
    }

    void unlock()   { flag.clear(std::memory_order_release); }
    bool try_lock() { return !flag.test_and_set(std::memory_order_acquire); }

    SpinLock()                           = default;
    SpinLock(const SpinLock&)            = delete;
    SpinLock& operator=(const SpinLock&) = delete;
};

// ===========================================================================
// NAPI ObjectWrap declarations for the new primitives
// ===========================================================================

class RWLockWrapper : public Napi::ObjectWrap<RWLockWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit RWLockWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<RWLock> inner() const { return inner_; }

private:
    void        NapiReadLock(const Napi::CallbackInfo& info);
    void        NapiReadUnlock(const Napi::CallbackInfo& info);
    Napi::Value NapiTryReadLock(const Napi::CallbackInfo& info);
    void        NapiWriteLock(const Napi::CallbackInfo& info);
    void        NapiWriteUnlock(const Napi::CallbackInfo& info);
    Napi::Value NapiTryWriteLock(const Napi::CallbackInfo& info);

    std::shared_ptr<RWLock> inner_;
};

class SemaphoreWrapper : public Napi::ObjectWrap<SemaphoreWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit SemaphoreWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<Semaphore> inner() const { return inner_; }

private:
    void        NapiAcquire(const Napi::CallbackInfo& info);
    Napi::Value NapiTryAcquire(const Napi::CallbackInfo& info);
    void        NapiRelease(const Napi::CallbackInfo& info);
    Napi::Value NapiCount(const Napi::CallbackInfo& info);

    std::shared_ptr<Semaphore> inner_;
};

class RecursiveMutexWrapper : public Napi::ObjectWrap<RecursiveMutexWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit RecursiveMutexWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<RecursiveMutex> inner() const { return inner_; }

private:
    void        NapiLock(const Napi::CallbackInfo& info);
    void        NapiUnlock(const Napi::CallbackInfo& info);
    Napi::Value NapiTryLock(const Napi::CallbackInfo& info);

    std::shared_ptr<RecursiveMutex> inner_;
};

class SpinLockWrapper : public Napi::ObjectWrap<SpinLockWrapper> {
public:
    static Napi::Object            Init(Napi::Env env, Napi::Object exports);
    static Napi::FunctionReference constructor;

    explicit SpinLockWrapper(const Napi::CallbackInfo& info);

    std::shared_ptr<SpinLock> inner() const { return inner_; }

private:
    void        NapiLock(const Napi::CallbackInfo& info);
    void        NapiUnlock(const Napi::CallbackInfo& info);
    Napi::Value NapiTryLock(const Napi::CallbackInfo& info);

    std::shared_ptr<SpinLock> inner_;
};

// ===========================================================================
// Unified Shared Primitive Variant & Unwrapping
// ===========================================================================

using SharedPrimitive = std::variant<
    double,
    std::shared_ptr<SharedInt>,
    std::shared_ptr<SharedArrayBuffer>,
    std::shared_ptr<SharedString>,
    std::shared_ptr<SharedMutex>,
    std::shared_ptr<RWLock>,
    std::shared_ptr<Semaphore>,
    std::shared_ptr<RecursiveMutex>,
    std::shared_ptr<SpinLock>
>;

bool unwrapSharedPrimitive(Napi::Value val, SharedPrimitive& out);
bool isSharedPrimitive(Napi::Value val);

