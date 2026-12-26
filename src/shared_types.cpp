#include "shared_types.h"

#include <algorithm>
#include <cstdint>
#include <memory>
#include <new>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <utility>
#include <variant>

namespace {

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

void require(const Napi::CallbackInfo& info, bool condition, const char* message) {
    if (!condition) throw Napi::Error::New(info.Env(), message);
}

constexpr auto kWouldDeadlock =
    "this thread already holds the lock; waiting for it would deadlock";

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
        return Napi::Number::New(info.Env(), static_cast<double>(native_->add(delta)));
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
            InstanceMethod<&SharedArrayBufferWrapper::view<uint8_t>>("bytes"),
            InstanceMethod<&SharedArrayBufferWrapper::view<int32_t>>("int32"),
            InstanceMethod<&SharedArrayBufferWrapper::view<uint32_t>>("uint32"),
            InstanceMethod<&SharedArrayBufferWrapper::view<float>>("float32"),
            InstanceMethod<&SharedArrayBufferWrapper::view<double>>("float64"),
            InstanceMethod<&SharedArrayBufferWrapper::get<uint8_t>>("getUint8"),
            InstanceMethod<&SharedArrayBufferWrapper::set<uint8_t>>("setUint8"),
            InstanceMethod<&SharedArrayBufferWrapper::get<int32_t>>("getInt32"),
            InstanceMethod<&SharedArrayBufferWrapper::set<int32_t>>("setInt32"),
            InstanceMethod<&SharedArrayBufferWrapper::get<double>>("getFloat64"),
            InstanceMethod<&SharedArrayBufferWrapper::set<double>>("setFloat64"),
        });
    }

private:
    Napi::Value byteLength(const Napi::CallbackInfo& info) {
        return Napi::Number::New(info.Env(), static_cast<double>(native_->length()));
    }

    Napi::Value read(const Napi::CallbackInfo& info) {
        constexpr auto kSignature = "SharedArrayBuffer.read(offset: number, length: number)";
        const size_t offset = toSize(info[0], kSignature);
        const size_t length = toSize(info[1], kSignature);

        const size_t start = std::min(offset, native_->length());
        auto out = Napi::Buffer<uint8_t>::New(info.Env(), std::min(length, native_->length() - start));
        native_->copyOut(start, out.Data(), out.Length());
        return out;
    }

    void write(const Napi::CallbackInfo& info) {
        constexpr auto kSignature = "SharedArrayBuffer.write(offset: number, data: Uint8Array)";
        const size_t offset = toSize(info[0], kSignature);
        if (!info[1].IsBuffer()) throw Napi::TypeError::New(info.Env(), kSignature);

        auto bytes = info[1].As<Napi::Buffer<uint8_t>>();
        if (!native_->contains(offset, bytes.Length())) {
            throw Napi::RangeError::New(info.Env(), "SharedArrayBuffer.write out of bounds");
        }
        native_->copyIn(offset, bytes.Data(), bytes.Length());
    }

    // All views share one ArrayBuffer, which keeps the native memory alive on
    // its own and so may outlive this object.
    template <typename T>
    Napi::Value view(const Napi::CallbackInfo& info) {
        if (arrayBuffer_.IsEmpty()) {
            auto owner = std::make_unique<std::shared_ptr<SharedArrayBuffer>>(native_);
            auto created = Napi::ArrayBuffer::New(
                info.Env(), native_->data(), native_->length(),
                [](Napi::Env, void*, std::shared_ptr<SharedArrayBuffer>* hint) { delete hint; },
                owner.get());
            owner.release();
            arrayBuffer_ = Napi::Persistent(created);
        }
        return Napi::TypedArrayOf<T>::New(info.Env(), native_->length() / sizeof(T),
                                          arrayBuffer_.Value(), 0);
    }

    template <typename T>
    size_t elementOffset(const Napi::Value& value) {
        const size_t offset = toSize(value, "SharedArrayBuffer: offset must be a number");
        if (offset % sizeof(T) != 0 || !native_->contains(offset, sizeof(T))) {
            throw Napi::RangeError::New(value.Env(), "SharedArrayBuffer: offset " + std::to_string(offset) +
                                                         " is out of bounds or not a multiple of " +
                                                         std::to_string(sizeof(T)));
        }
        return offset;
    }

    template <typename T>
    Napi::Value get(const Napi::CallbackInfo& info) {
        return Napi::Number::New(info.Env(),
                                 static_cast<double>(native_->load<T>(elementOffset<T>(info[0]))));
    }

    template <typename T>
    void set(const Napi::CallbackInfo& info) {
        const size_t offset = elementOffset<T>(info[0]);
        if (!info[1].IsNumber()) {
            throw Napi::TypeError::New(info.Env(), "SharedArrayBuffer: value must be a number");
        }
        auto value = info[1].As<Napi::Number>();
        if constexpr (std::is_integral_v<T>) {
            native_->store<T>(offset, static_cast<T>(value.Int32Value()));  // wraps like a typed array
        } else {
            native_->store<T>(offset, value.DoubleValue());
        }
    }

    Napi::Reference<Napi::ArrayBuffer> arrayBuffer_;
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
        return Napi::String::New(info.Env(), native_->get());
    }
    void set(const Napi::CallbackInfo& info) {
        native_->set(toText(info[0], "SharedString.set(value: string)"));
    }
};

// SharedMutex, RecursiveMutex and SpinLock expose the same JS interface.
template <typename Native, uint64_t Tag>
class LockWrapper : public SharedWrapper<LockWrapper<Native, Tag>, Native> {
    using Self = LockWrapper;

public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, Tag};

    explicit LockWrapper(const Napi::CallbackInfo& info)
        : SharedWrapper<Self, Native>(info), client_(this->native_) {}

    static Napi::Function define(Napi::Env env, const char* name) {
        return Self::DefineClass(env, name, {
            Self::template InstanceMethod<&Self::lock>("lock"),
            Self::template InstanceMethod<&Self::tryLock>("tryLock"),
            Self::template InstanceMethod<&Self::unlock>("unlock"),
        });
    }

private:
    void lock(const Napi::CallbackInfo& info) { require(info, client_.lock(), kWouldDeadlock); }
    Napi::Value tryLock(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), client_.tryLock());
    }
    void unlock(const Napi::CallbackInfo& info) {
        require(info, client_.unlock(), "unlock(): the lock is not held by this thread");
    }

    MutexClient<Native> client_;
};

using SharedMutexWrapper    = LockWrapper<SharedMutex, 4>;
using RecursiveMutexWrapper = LockWrapper<RecursiveMutex, 5>;
using SpinLockWrapper       = LockWrapper<SpinLock, 6>;

class RWLockWrapper : public SharedWrapper<RWLockWrapper, RWLock> {
public:
    static constexpr napi_type_tag kTypeTag{0x6e61746976652d74, 7};

    explicit RWLockWrapper(const Napi::CallbackInfo& info)
        : SharedWrapper(info), client_(native_) {}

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
    void readLock(const Napi::CallbackInfo& info) {
        require(info, client_.readLock(), kWouldDeadlock);
    }
    void writeLock(const Napi::CallbackInfo& info) {
        require(info, client_.writeLock(), kWouldDeadlock);
    }
    Napi::Value tryReadLock(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), client_.tryReadLock());
    }
    Napi::Value tryWriteLock(const Napi::CallbackInfo& info) {
        return Napi::Boolean::New(info.Env(), client_.tryWriteLock());
    }
    void readUnlock(const Napi::CallbackInfo& info) {
        require(info, client_.readUnlock(), "readUnlock(): no read lock is held by this thread");
    }
    void writeUnlock(const Napi::CallbackInfo& info) {
        require(info, client_.writeUnlock(), "writeUnlock(): the write lock is not held by this thread");
    }

    RWLockClient client_;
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
bool extract(const Napi::Object& object, SharedObject& out) {
    auto native = Wrapper::from(object);
    if (!native) return false;
    out = std::move(native);
    return true;
}

// Returns monostate if `object` is not one of ours.
SharedObject toSharedObject(const Napi::Object& object) {
    SharedObject out;
    (void)(extract<SharedIntWrapper>(object, out) || extract<SharedArrayBufferWrapper>(object, out) ||
           extract<SharedStringWrapper>(object, out) || extract<SharedMutexWrapper>(object, out) ||
           extract<RWLockWrapper>(object, out) || extract<SemaphoreWrapper>(object, out) ||
           extract<RecursiveMutexWrapper>(object, out) || extract<SpinLockWrapper>(object, out));
    return out;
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

bool toJobArgument(Napi::Value value, size_t type, JobArgument& out) {
    if (value.IsNumber()) {
        out.number = value.As<Napi::Number>().DoubleValue();
        return type == 0;
    }
    if (!value.IsObject()) return false;

    const SharedObject object = toSharedObject(value.As<Napi::Object>());
    if (type == 0) {
        const auto* integer = std::get_if<std::shared_ptr<SharedInt>>(&object);
        if (!integer) return false;
        out.number = static_cast<double>((*integer)->value.load());
        return true;
    }
    if (object.index() != type) return false;
    out.object = object;
    return true;
}
