#include "shared_types.h"

#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <mutex>
#include <new>
#include <shared_mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace {

// ===========================================================================
// Native state
//
// Free of any N-API state, so instances may be used and released on any thread.
// unlock() variants return false when the lock is not held, which would be
// undefined behaviour on the underlying std:: types.
// ===========================================================================

struct SharedInt {
    std::atomic<int64_t> value;
    explicit SharedInt(int64_t initial) : value(initial) {}
};

struct SharedArrayBuffer {
    std::vector<uint8_t>      data;
    mutable std::shared_mutex mutex;
    explicit SharedArrayBuffer(size_t length) : data(length, 0) {}
};

struct SharedString {
    std::string               value;
    mutable std::shared_mutex mutex;
    explicit SharedString(std::string initial) : value(std::move(initial)) {}
};

class SharedMutex {
public:
    void lock()    { mutex_.lock(); held_ = true; }
    bool tryLock() { return mutex_.try_lock() && (held_ = true); }
    bool unlock() {
        if (!held_.exchange(false)) return false;
        mutex_.unlock();
        return true;
    }

private:
    std::mutex        mutex_;
    std::atomic<bool> held_{false};
};

class RWLock {
public:
    void readLock()     { mutex_.lock_shared(); ++readers_; }
    bool tryReadLock()  { return mutex_.try_lock_shared() && ++readers_ > 0; }
    void writeLock()    { mutex_.lock(); writing_ = true; }
    bool tryWriteLock() { return mutex_.try_lock() && (writing_ = true); }

    bool readUnlock() {
        int64_t readers = readers_.load();
        do {
            if (readers == 0) return false;
        } while (!readers_.compare_exchange_weak(readers, readers - 1));
        mutex_.unlock_shared();
        return true;
    }
    bool writeUnlock() {
        if (!writing_.exchange(false)) return false;
        mutex_.unlock();
        return true;
    }

private:
    std::shared_mutex    mutex_;
    std::atomic<int64_t> readers_{0};
    std::atomic<bool>    writing_{false};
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

class RecursiveMutex {
public:
    void lock()    { mutex_.lock(); entered(); }
    bool tryLock() { return mutex_.try_lock() && entered(); }
    bool unlock() {
        // Only the owner can observe its own id here, so this cannot race.
        if (owner_.load() != std::this_thread::get_id()) return false;
        if (--depth_ == 0) owner_ = std::thread::id();
        mutex_.unlock();
        return true;
    }

private:
    bool entered() {
        owner_ = std::this_thread::get_id();
        ++depth_;
        return true;
    }

    std::recursive_mutex         mutex_;
    std::atomic<std::thread::id> owner_{std::thread::id()};
    int64_t                      depth_ = 0;  // guarded by mutex_
};

class SpinLock {
public:
    void lock()    { while (flag_.test_and_set(std::memory_order_acquire)) {} }
    bool tryLock() { return !flag_.test_and_set(std::memory_order_acquire); }
    bool unlock()  { flag_.clear(std::memory_order_release); return true; }

private:
    std::atomic_flag flag_ = ATOMIC_FLAG_INIT;
};

// ===========================================================================
// Argument conversion
// ===========================================================================

// Truncates toward zero, rejecting values an int64_t cannot represent (the
// cast would be undefined behaviour).
int64_t toInt64(const Napi::Value& value, const char* signature) {
    if (!value.IsNumber()) throw Napi::TypeError::New(value.Env(), signature);
    const double number = value.As<Napi::Number>().DoubleValue();
    constexpr double kLimit = 9223372036854775808.0;  // 2^63
    if (!(number >= -kLimit && number < kLimit)) {
        throw Napi::RangeError::New(value.Env(),
                                    std::string(signature) + ": value is not a 64-bit integer");
    }
    return static_cast<int64_t>(number);
}

size_t toSize(const Napi::Value& value, const char* signature) {
    const int64_t number = toInt64(value, signature);
    if (number < 0) {
        throw Napi::RangeError::New(value.Env(), std::string(signature) + ": value must be >= 0");
    }
    return static_cast<size_t>(number);
}

void requireHeld(const Napi::CallbackInfo& info, bool wasHeld, const char* message) {
    if (!wasHeld) throw Napi::Error::New(info.Env(), message);
}

// ===========================================================================
// JS wrappers
// ===========================================================================

// Shares ownership of a native object with a JS object. The type tag lets
// from() recognise instances without keeping per-environment constructor
// references, so the addon also works inside worker_threads.
template <typename Derived, typename Native>
class SharedWrapper : public Napi::ObjectWrap<Derived> {
public:
    // Returns nullptr if `object` is not a Derived.
    static std::shared_ptr<Native> from(const Napi::Object& object) {
        if (!object.CheckTypeTag(&Derived::kTypeTag)) return nullptr;
        return Derived::Unwrap(object)->native_;
    }

protected:
    template <typename... Args>
    SharedWrapper(const Napi::CallbackInfo& info, Args&&... args)
        : Napi::ObjectWrap<Derived>(info),
          native_(std::make_shared<Native>(std::forward<Args>(args)...)) {
        info.This().template As<Napi::Object>().TypeTag(&Derived::kTypeTag);
    }

    const std::shared_ptr<Native> native_;
};

class SharedIntWrapper : public SharedWrapper<SharedIntWrapper, SharedInt> {
public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, 1};

    explicit SharedIntWrapper(const Napi::CallbackInfo& info)
        : SharedWrapper(info, info[0].IsUndefined()
                                  ? 0
                                  : toInt64(info[0], "new SharedInt(initialValue?: number)")) {}

    static Napi::Function define(Napi::Env env) {
        return DefineClass(env, "SharedInt", {
            InstanceMethod<&SharedIntWrapper::get>("get"),
            InstanceMethod<&SharedIntWrapper::set>("set"),
            InstanceMethod<&SharedIntWrapper::add>("add"),
        });
    }

private:
    Napi::Value get(const Napi::CallbackInfo& info) {
        return Napi::Number::New(info.Env(), static_cast<double>(native_->value.load()));
    }
    void set(const Napi::CallbackInfo& info) {
        native_->value.store(toInt64(info[0], "SharedInt.set(value: number)"));
    }
    Napi::Value add(const Napi::CallbackInfo& info) {
        const int64_t delta = toInt64(info[0], "SharedInt.add(delta: number)");
        const int64_t before = native_->value.fetch_add(delta);
        // Add as unsigned so the reported value wraps exactly like the atomic.
        const auto after = static_cast<int64_t>(static_cast<uint64_t>(before) +
                                                static_cast<uint64_t>(delta));
        return Napi::Number::New(info.Env(), static_cast<double>(after));
    }
};

class SharedArrayBufferWrapper
    : public SharedWrapper<SharedArrayBufferWrapper, SharedArrayBuffer> {
public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, 2};

    explicit SharedArrayBufferWrapper(const Napi::CallbackInfo& info) try
        : SharedWrapper(info, toSize(info[0], "new SharedArrayBuffer(byteLength: number)")) {
    } catch (const std::bad_alloc&) {
        throw Napi::RangeError::New(info.Env(), "SharedArrayBuffer allocation failed");
    } catch (const std::length_error&) {
        throw Napi::RangeError::New(info.Env(), "SharedArrayBuffer allocation failed");
    }

    static Napi::Function define(Napi::Env env) {
        return DefineClass(env, "SharedArrayBuffer", {
            InstanceAccessor<&SharedArrayBufferWrapper::byteLength>("byteLength"),
            InstanceMethod<&SharedArrayBufferWrapper::read>("read"),
            InstanceMethod<&SharedArrayBufferWrapper::write>("write"),
        });
    }

private:
    Napi::Value byteLength(const Napi::CallbackInfo& info) {
        return Napi::Number::New(info.Env(), static_cast<double>(native_->data.size()));
    }

    Napi::Value read(const Napi::CallbackInfo& info) {
        constexpr auto kSignature = "SharedArrayBuffer.read(offset: number, length: number)";
        const size_t offset = toSize(info[0], kSignature);
        const size_t length = toSize(info[1], kSignature);

        // The size never changes after construction, so only the copy is locked.
        const auto& data = native_->data;
        const size_t readable = offset >= data.size() ? 0 : std::min(length, data.size() - offset);
        auto out = Napi::Buffer<uint8_t>::New(info.Env(), readable);
        std::shared_lock<std::shared_mutex> lock(native_->mutex);
        std::copy_n(data.data() + (readable ? offset : 0), readable, out.Data());
        return out;
    }

    void write(const Napi::CallbackInfo& info) {
        constexpr auto kSignature = "SharedArrayBuffer.write(offset: number, data: Uint8Array)";
        const size_t offset = toSize(info[0], kSignature);
        if (!info[1].IsBuffer()) throw Napi::TypeError::New(info.Env(), kSignature);

        auto bytes = info[1].As<Napi::Buffer<uint8_t>>();
        const size_t length = bytes.Length();
        auto& data = native_->data;
        if (offset > data.size() || length > data.size() - offset) {
            throw Napi::RangeError::New(info.Env(), "SharedArrayBuffer.write out of bounds");
        }
        std::unique_lock<std::shared_mutex> lock(native_->mutex);
        std::copy_n(bytes.Data(), length, data.data() + offset);
    }
};

class SharedStringWrapper : public SharedWrapper<SharedStringWrapper, SharedString> {
public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, 3};

    explicit SharedStringWrapper(const Napi::CallbackInfo& info)
        : SharedWrapper(info, info[0].IsUndefined()
                                  ? std::string()
                                  : toText(info[0], "new SharedString(initialText?: string)")) {}

    static Napi::Function define(Napi::Env env) {
        return DefineClass(env, "SharedString", {
            InstanceMethod<&SharedStringWrapper::get>("get"),
            InstanceMethod<&SharedStringWrapper::set>("set"),
        });
    }

private:
    static std::string toText(const Napi::Value& value, const char* signature) {
        if (!value.IsString()) throw Napi::TypeError::New(value.Env(), signature);
        return value.As<Napi::String>().Utf8Value();
    }

    Napi::Value get(const Napi::CallbackInfo& info) {
        std::shared_lock<std::shared_mutex> lock(native_->mutex);
        return Napi::String::New(info.Env(), native_->value);
    }
    void set(const Napi::CallbackInfo& info) {
        std::string next = toText(info[0], "SharedString.set(value: string)");
        std::unique_lock<std::shared_mutex> lock(native_->mutex);
        native_->value.swap(next);
    }
};

// SharedMutex, RecursiveMutex and SpinLock expose the same JS interface.
template <typename Native, uint64_t Tag>
class LockWrapper : public SharedWrapper<LockWrapper<Native, Tag>, Native> {
    using Self = LockWrapper;

public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, Tag};

    explicit LockWrapper(const Napi::CallbackInfo& info) : SharedWrapper<Self, Native>(info) {}

    static Napi::Function define(Napi::Env env, const char* name) {
        return Self::DefineClass(env, name, {
            Self::template InstanceMethod<&Self::lock>("lock"),
            Self::template InstanceMethod<&Self::tryLock>("tryLock"),
            Self::template InstanceMethod<&Self::unlock>("unlock"),
        });
    }

private:
    void lock(const Napi::CallbackInfo&) { this->native_->lock(); }
    Napi::Value tryLock(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), this->native_->tryLock());
    }
    void unlock(const Napi::CallbackInfo& info) {
        requireHeld(info, this->native_->unlock(), "unlock(): the lock is not held");
    }
};

using SharedMutexWrapper    = LockWrapper<SharedMutex, 4>;
using RecursiveMutexWrapper = LockWrapper<RecursiveMutex, 5>;
using SpinLockWrapper       = LockWrapper<SpinLock, 6>;

class RWLockWrapper : public SharedWrapper<RWLockWrapper, RWLock> {
public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, 7};

    explicit RWLockWrapper(const Napi::CallbackInfo& info) : SharedWrapper(info) {}

    static Napi::Function define(Napi::Env env) {
        return DefineClass(env, "RWLock", {
            InstanceMethod<&RWLockWrapper::readLock>("readLock"),
            InstanceMethod<&RWLockWrapper::tryReadLock>("tryReadLock"),
            InstanceMethod<&RWLockWrapper::readUnlock>("readUnlock"),
            InstanceMethod<&RWLockWrapper::writeLock>("writeLock"),
            InstanceMethod<&RWLockWrapper::tryWriteLock>("tryWriteLock"),
            InstanceMethod<&RWLockWrapper::writeUnlock>("writeUnlock"),
        });
    }

private:
    void readLock(const Napi::CallbackInfo&)  { native_->readLock(); }
    void writeLock(const Napi::CallbackInfo&) { native_->writeLock(); }
    Napi::Value tryReadLock(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), native_->tryReadLock());
    }
    Napi::Value tryWriteLock(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), native_->tryWriteLock());
    }
    void readUnlock(const Napi::CallbackInfo& info) {
        requireHeld(info, native_->readUnlock(), "readUnlock(): no read lock is held");
    }
    void writeUnlock(const Napi::CallbackInfo& info) {
        requireHeld(info, native_->writeUnlock(), "writeUnlock(): the write lock is not held");
    }
};

class SemaphoreWrapper : public SharedWrapper<SemaphoreWrapper, Semaphore> {
public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, 8};

    explicit SemaphoreWrapper(const Napi::CallbackInfo& info)
        : SharedWrapper(info, permits(info[0], 0, 0, "new Semaphore(initialPermits?: number)")) {}

    static Napi::Function define(Napi::Env env) {
        return DefineClass(env, "Semaphore", {
            InstanceAccessor<&SemaphoreWrapper::count>("count"),
            InstanceMethod<&SemaphoreWrapper::acquire>("acquire"),
            InstanceMethod<&SemaphoreWrapper::tryAcquire>("tryAcquire"),
            InstanceMethod<&SemaphoreWrapper::release>("release"),
        });
    }

private:
    static int64_t permits(const Napi::Value& value, int64_t fallback, int64_t minimum,
                           const char* signature) {
        if (value.IsUndefined()) return fallback;
        const int64_t number = toInt64(value, signature);
        if (number < minimum) {
            throw Napi::RangeError::New(value.Env(), std::string(signature) + ": must be >= " +
                                                         std::to_string(minimum));
        }
        return number;
    }

    Napi::Value count(const Napi::CallbackInfo& info) {
        return Napi::Number::New(info.Env(), static_cast<double>(native_->count()));
    }
    void acquire(const Napi::CallbackInfo&) { native_->acquire(); }
    Napi::Value tryAcquire(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), native_->tryAcquire());
    }
    void release(const Napi::CallbackInfo& info) {
        native_->release(permits(info[0], 1, 1, "Semaphore.release(permits?: number)"));
    }
};

template <typename Wrapper>
bool addressArgument(const Napi::Object& object, double& out, std::shared_ptr<void>& keepAlive) {
    auto native = Wrapper::from(object);
    if (!native) return false;
    out = static_cast<double>(reinterpret_cast<uintptr_t>(native.get()));
    keepAlive = std::move(native);
    return true;
}

}  // namespace

void defineSharedTypes(Napi::Env env, Napi::Object exports) {
    exports.Set("SharedInt",         SharedIntWrapper::define(env));
    exports.Set("SharedArrayBuffer", SharedArrayBufferWrapper::define(env));
    exports.Set("SharedString",      SharedStringWrapper::define(env));
    exports.Set("SharedMutex",       SharedMutexWrapper::define(env, "SharedMutex"));
    exports.Set("RWLock",            RWLockWrapper::define(env));
    exports.Set("Semaphore",         SemaphoreWrapper::define(env));
    exports.Set("RecursiveMutex",    RecursiveMutexWrapper::define(env, "RecursiveMutex"));
    exports.Set("SpinLock",          SpinLockWrapper::define(env, "SpinLock"));
}

bool toJobArgument(Napi::Value value, double& out, std::shared_ptr<void>& keepAlive) {
    if (value.IsNumber()) {
        out = value.As<Napi::Number>().DoubleValue();
        return true;
    }
    if (!value.IsObject()) return false;

    auto object = value.As<Napi::Object>();
    if (auto integer = SharedIntWrapper::from(object)) {
        out = static_cast<double>(integer->value.load());
        return true;
    }
    if (auto buffer = SharedArrayBufferWrapper::from(object)) {
        out = static_cast<double>(reinterpret_cast<uintptr_t>(buffer->data.data()));
        keepAlive = std::move(buffer);
        return true;
    }
    return addressArgument<SharedStringWrapper>(object, out, keepAlive) ||
           addressArgument<SharedMutexWrapper>(object, out, keepAlive) ||
           addressArgument<RWLockWrapper>(object, out, keepAlive) ||
           addressArgument<SemaphoreWrapper>(object, out, keepAlive) ||
           addressArgument<RecursiveMutexWrapper>(object, out, keepAlive) ||
           addressArgument<SpinLockWrapper>(object, out, keepAlive);
}
