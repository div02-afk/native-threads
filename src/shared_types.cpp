#include "shared_types.h"

#include <algorithm>
#include <stdexcept>

// ===========================================================================
// SharedArrayBuffer
// ===========================================================================

size_t SharedArrayBuffer::read(size_t offset, size_t length, uint8_t* out) const {
    std::shared_lock lock(rw_mutex);
    if (offset >= data.size()) return 0;
    size_t readable = std::min(length, data.size() - offset);
    std::copy(data.begin() + offset, data.begin() + offset + readable, out);
    return readable;
}

void SharedArrayBuffer::write(size_t offset, const uint8_t* in, size_t length) {
    if (offset + length > data.size())
        throw std::out_of_range("SharedArrayBuffer::write out of bounds");
    std::unique_lock lock(rw_mutex);
    std::copy(in, in + length, data.begin() + offset);
}

// ===========================================================================
// SharedString
// ===========================================================================

std::string SharedString::get() const {
    std::shared_lock lock(rw_mutex);
    return value;
}

void SharedString::set(std::string s) {
    std::unique_lock lock(rw_mutex);
    value = std::move(s);
}

// ===========================================================================
// SharedIntWrapper  ->  JS class SharedInt
//
//   new SharedInt(initialValue?: number)
//   .get()           -> number
//   .set(v: number)  -> void
//   .add(d: number)  -> number   (returns value after addition)
// ===========================================================================

Napi::FunctionReference SharedIntWrapper::constructor;

Napi::Object SharedIntWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "SharedInt", {
        InstanceMethod("get", &SharedIntWrapper::NapiGet),
        InstanceMethod("set", &SharedIntWrapper::NapiSet),
        InstanceMethod("add", &SharedIntWrapper::NapiAdd),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("SharedInt", func);
    return exports;
}

SharedIntWrapper::SharedIntWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<SharedIntWrapper>(info) {
    int64_t initial = 0;
    if (info.Length() > 0 && info[0].IsNumber())
        initial = static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue());
    inner_ = std::make_shared<SharedInt>(initial);
}

Napi::Value SharedIntWrapper::NapiGet(const Napi::CallbackInfo& info) {
    return Napi::Number::New(info.Env(), static_cast<double>(inner_->get()));
}

void SharedIntWrapper::NapiSet(const Napi::CallbackInfo& info) {
    if (info.Length() < 1 || !info[0].IsNumber()) {
        Napi::TypeError::New(info.Env(), "SharedInt.set(value: number)")
            .ThrowAsJavaScriptException();
        return;
    }
    inner_->set(static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue()));
}

Napi::Value SharedIntWrapper::NapiAdd(const Napi::CallbackInfo& info) {
    if (info.Length() < 1 || !info[0].IsNumber()) {
        Napi::TypeError::New(info.Env(), "SharedInt.add(delta: number)")
            .ThrowAsJavaScriptException();
        return info.Env().Undefined();
    }
    int64_t result =
        inner_->add(static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue()));
    return Napi::Number::New(info.Env(), static_cast<double>(result));
}

// ===========================================================================
// SharedArrayBufferWrapper  ->  JS class SharedArrayBuffer
//
//   new SharedArrayBuffer(byteLength: number)
//   .byteLength          -> number  (accessor)
//   .read(offset, length) -> Buffer
//   .write(offset, Buffer) -> void
// ===========================================================================

Napi::FunctionReference SharedArrayBufferWrapper::constructor;

Napi::Object SharedArrayBufferWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "SharedArrayBuffer", {
        InstanceAccessor("byteLength",
            &SharedArrayBufferWrapper::NapiByteLength, nullptr),
        InstanceMethod("read",  &SharedArrayBufferWrapper::NapiRead),
        InstanceMethod("write", &SharedArrayBufferWrapper::NapiWrite),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("SharedArrayBuffer", func);
    return exports;
}

SharedArrayBufferWrapper::SharedArrayBufferWrapper(
    const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<SharedArrayBufferWrapper>(info) {
    if (info.Length() < 1 || !info[0].IsNumber()) {
        Napi::TypeError::New(info.Env(), "SharedArrayBuffer(byteLength: number)")
            .ThrowAsJavaScriptException();
        return;
    }
    size_t len = static_cast<size_t>(info[0].As<Napi::Number>().Uint32Value());
    inner_ = std::make_shared<SharedArrayBuffer>(len);
}

Napi::Value SharedArrayBufferWrapper::NapiByteLength(
    const Napi::CallbackInfo& info) {
    return Napi::Number::New(info.Env(),
        static_cast<double>(inner_->byteLength()));
}

Napi::Value SharedArrayBufferWrapper::NapiRead(
    const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
        Napi::TypeError::New(env,
            "SharedArrayBuffer.read(offset: number, length: number)")
            .ThrowAsJavaScriptException();
        return env.Undefined();
    }
    size_t offset = info[0].As<Napi::Number>().Uint32Value();
    size_t length = info[1].As<Napi::Number>().Uint32Value();

    size_t total_len = inner_->byteLength();
    size_t readable = (offset >= total_len) ? 0 : std::min(length, total_len - offset);

    auto out = Napi::Buffer<uint8_t>::New(env, readable);
    if (readable > 0) {
        inner_->read(offset, readable, out.Data());
    }
    return out;
}

void SharedArrayBufferWrapper::NapiWrite(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsBuffer()) {
        Napi::TypeError::New(env,
            "SharedArrayBuffer.write(offset: number, data: Buffer)")
            .ThrowAsJavaScriptException();
        return;
    }
    size_t offset = info[0].As<Napi::Number>().Uint32Value();
    auto   buf    = info[1].As<Napi::Buffer<uint8_t>>();
    try {
        inner_->write(offset, buf.Data(), buf.ByteLength());
    } catch (const std::out_of_range& e) {
        Napi::RangeError::New(env, e.what()).ThrowAsJavaScriptException();
    }
}

// ===========================================================================
// SharedStringWrapper  ->  JS class SharedString
//
//   new SharedString(initialValue?: string)
//   .get()          -> string
//   .set(s: string) -> void
// ===========================================================================

Napi::FunctionReference SharedStringWrapper::constructor;

Napi::Object SharedStringWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "SharedString", {
        InstanceMethod("get", &SharedStringWrapper::NapiGet),
        InstanceMethod("set", &SharedStringWrapper::NapiSet),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("SharedString", func);
    return exports;
}

SharedStringWrapper::SharedStringWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<SharedStringWrapper>(info) {
    std::string initial;
    if (info.Length() > 0 && info[0].IsString())
        initial = info[0].As<Napi::String>().Utf8Value();
    inner_ = std::make_shared<SharedString>(std::move(initial));
}

Napi::Value SharedStringWrapper::NapiGet(const Napi::CallbackInfo& info) {
    return Napi::String::New(info.Env(), inner_->get());
}

void SharedStringWrapper::NapiSet(const Napi::CallbackInfo& info) {
    if (info.Length() < 1 || !info[0].IsString()) {
        Napi::TypeError::New(info.Env(), "SharedString.set(value: string)")
            .ThrowAsJavaScriptException();
        return;
    }
    inner_->set(info[0].As<Napi::String>().Utf8Value());
}

// ===========================================================================
// SharedMutexWrapper  ->  JS class SharedMutex
//
//   new SharedMutex()
//   .lock()    -> void
//   .unlock()  -> void
//   .tryLock() -> boolean
// ===========================================================================

Napi::FunctionReference SharedMutexWrapper::constructor;

Napi::Object SharedMutexWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "SharedMutex", {
        InstanceMethod("lock",    &SharedMutexWrapper::NapiLock),
        InstanceMethod("unlock",  &SharedMutexWrapper::NapiUnlock),
        InstanceMethod("tryLock", &SharedMutexWrapper::NapiTryLock),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("SharedMutex", func);
    return exports;
}

SharedMutexWrapper::SharedMutexWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<SharedMutexWrapper>(info) {
    inner_ = std::make_shared<SharedMutex>();
}

void SharedMutexWrapper::NapiLock(const Napi::CallbackInfo& info) {
    inner_->lock();
}

void SharedMutexWrapper::NapiUnlock(const Napi::CallbackInfo& info) {
    inner_->unlock();
}

Napi::Value SharedMutexWrapper::NapiTryLock(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), inner_->try_lock());
}

// ===========================================================================
// RWLockWrapper  ->  JS class RWLock
//
//   new RWLock()
//   .readLock()       -> void   (blocks until read-lock acquired)
//   .readUnlock()     -> void
//   .tryReadLock()    -> boolean
//   .writeLock()      -> void   (blocks until exclusive write-lock acquired)
//   .writeUnlock()    -> void
//   .tryWriteLock()   -> boolean
// ===========================================================================

Napi::FunctionReference RWLockWrapper::constructor;

Napi::Object RWLockWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "RWLock", {
        InstanceMethod("readLock",      &RWLockWrapper::NapiReadLock),
        InstanceMethod("readUnlock",    &RWLockWrapper::NapiReadUnlock),
        InstanceMethod("tryReadLock",   &RWLockWrapper::NapiTryReadLock),
        InstanceMethod("writeLock",     &RWLockWrapper::NapiWriteLock),
        InstanceMethod("writeUnlock",   &RWLockWrapper::NapiWriteUnlock),
        InstanceMethod("tryWriteLock",  &RWLockWrapper::NapiTryWriteLock),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("RWLock", func);
    return exports;
}

RWLockWrapper::RWLockWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<RWLockWrapper>(info) {
    inner_ = std::make_shared<RWLock>();
}

void RWLockWrapper::NapiReadLock(const Napi::CallbackInfo& info) {
    inner_->read_lock();
}
void RWLockWrapper::NapiReadUnlock(const Napi::CallbackInfo& info) {
    inner_->read_unlock();
}
Napi::Value RWLockWrapper::NapiTryReadLock(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), inner_->try_read_lock());
}
void RWLockWrapper::NapiWriteLock(const Napi::CallbackInfo& info) {
    inner_->write_lock();
}
void RWLockWrapper::NapiWriteUnlock(const Napi::CallbackInfo& info) {
    inner_->write_unlock();
}
Napi::Value RWLockWrapper::NapiTryWriteLock(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), inner_->try_write_lock());
}

// ===========================================================================
// SemaphoreWrapper  ->  JS class Semaphore
//
//   new Semaphore(initialCount = 0)
//   .acquire()          -> void     (blocks until count > 0, then decrements)
//   .tryAcquire()       -> boolean  (non-blocking)
//   .release(n = 1)     -> void     (increments count by n, wakes waiters)
//   .count              -> number   (accessor, snapshot of current count)
// ===========================================================================

Napi::FunctionReference SemaphoreWrapper::constructor;

Napi::Object SemaphoreWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "Semaphore", {
        InstanceMethod("acquire",    &SemaphoreWrapper::NapiAcquire),
        InstanceMethod("tryAcquire", &SemaphoreWrapper::NapiTryAcquire),
        InstanceMethod("release",    &SemaphoreWrapper::NapiRelease),
        InstanceAccessor("count",    &SemaphoreWrapper::NapiCount, nullptr),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("Semaphore", func);
    return exports;
}

SemaphoreWrapper::SemaphoreWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<SemaphoreWrapper>(info) {
    int64_t initial = 0;
    if (info.Length() > 0 && info[0].IsNumber())
        initial = static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue());
    if (initial < 0) {
        Napi::RangeError::New(info.Env(), "Semaphore initial count must be >= 0")
            .ThrowAsJavaScriptException();
        return;
    }
    inner_ = std::make_shared<Semaphore>(initial);
}

void SemaphoreWrapper::NapiAcquire(const Napi::CallbackInfo& info) {
    // NOTE: blocks the calling thread — call only from spawned threads,
    // never from the Node.js event-loop thread.
    inner_->acquire();
}

Napi::Value SemaphoreWrapper::NapiTryAcquire(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), inner_->try_acquire());
}

void SemaphoreWrapper::NapiRelease(const Napi::CallbackInfo& info) {
    int64_t n = 1;
    if (info.Length() > 0 && info[0].IsNumber())
        n = static_cast<int64_t>(info[0].As<Napi::Number>().DoubleValue());
    if (n < 1) {
        Napi::RangeError::New(info.Env(), "Semaphore.release(n) must be >= 1")
            .ThrowAsJavaScriptException();
        return;
    }
    inner_->release(n);
}

Napi::Value SemaphoreWrapper::NapiCount(const Napi::CallbackInfo& info) {
    return Napi::Number::New(info.Env(),
        static_cast<double>(inner_->current_count()));
}

// ===========================================================================
// RecursiveMutexWrapper  ->  JS class RecursiveMutex
//
//   new RecursiveMutex()
//   .lock()    -> void
//   .unlock()  -> void
//   .tryLock() -> boolean
// ===========================================================================

Napi::FunctionReference RecursiveMutexWrapper::constructor;

Napi::Object RecursiveMutexWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "RecursiveMutex", {
        InstanceMethod("lock",    &RecursiveMutexWrapper::NapiLock),
        InstanceMethod("unlock",  &RecursiveMutexWrapper::NapiUnlock),
        InstanceMethod("tryLock", &RecursiveMutexWrapper::NapiTryLock),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("RecursiveMutex", func);
    return exports;
}

RecursiveMutexWrapper::RecursiveMutexWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<RecursiveMutexWrapper>(info) {
    inner_ = std::make_shared<RecursiveMutex>();
}

void RecursiveMutexWrapper::NapiLock(const Napi::CallbackInfo& info) {
    inner_->lock();
}
void RecursiveMutexWrapper::NapiUnlock(const Napi::CallbackInfo& info) {
    inner_->unlock();
}
Napi::Value RecursiveMutexWrapper::NapiTryLock(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), inner_->try_lock());
}

// ===========================================================================
// SpinLockWrapper  ->  JS class SpinLock
//
//   new SpinLock()
//   .lock()    -> void     (busy-wait; no OS syscall; ideal for <μs sections)
//   .unlock()  -> void
//   .tryLock() -> boolean
// ===========================================================================

Napi::FunctionReference SpinLockWrapper::constructor;

Napi::Object SpinLockWrapper::Init(Napi::Env env, Napi::Object exports) {
    Napi::Function func = DefineClass(env, "SpinLock", {
        InstanceMethod("lock",    &SpinLockWrapper::NapiLock),
        InstanceMethod("unlock",  &SpinLockWrapper::NapiUnlock),
        InstanceMethod("tryLock", &SpinLockWrapper::NapiTryLock),
    });
    constructor = Napi::Persistent(func);
    constructor.SuppressDestruct();
    exports.Set("SpinLock", func);
    return exports;
}

SpinLockWrapper::SpinLockWrapper(const Napi::CallbackInfo& info)
    : Napi::ObjectWrap<SpinLockWrapper>(info) {
    inner_ = std::make_shared<SpinLock>();
}

void SpinLockWrapper::NapiLock(const Napi::CallbackInfo& info) {
    inner_->lock();
}
void SpinLockWrapper::NapiUnlock(const Napi::CallbackInfo& info) {
    inner_->unlock();
}
Napi::Value SpinLockWrapper::NapiTryLock(const Napi::CallbackInfo& info) {
    return Napi::Boolean::New(info.Env(), inner_->try_lock());
}

// ===========================================================================
// unwrapSharedPrimitive & isSharedPrimitive
// ===========================================================================

bool unwrapSharedPrimitive(Napi::Value val, SharedPrimitive& out) {
    if (val.IsNumber()) {
        out = val.As<Napi::Number>().DoubleValue();
        return true;
    }
    if (val.IsObject()) {
        Napi::Object obj = val.As<Napi::Object>();
        if (!SharedIntWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(SharedIntWrapper::constructor.Value())) {
            out = SharedIntWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!SharedArrayBufferWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(SharedArrayBufferWrapper::constructor.Value())) {
            out = SharedArrayBufferWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!SharedStringWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(SharedStringWrapper::constructor.Value())) {
            out = SharedStringWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!SharedMutexWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(SharedMutexWrapper::constructor.Value())) {
            out = SharedMutexWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!RWLockWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(RWLockWrapper::constructor.Value())) {
            out = RWLockWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!SemaphoreWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(SemaphoreWrapper::constructor.Value())) {
            out = SemaphoreWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!RecursiveMutexWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(RecursiveMutexWrapper::constructor.Value())) {
            out = RecursiveMutexWrapper::Unwrap(obj)->inner();
            return true;
        }
        if (!SpinLockWrapper::constructor.IsEmpty() &&
            obj.InstanceOf(SpinLockWrapper::constructor.Value())) {
            out = SpinLockWrapper::Unwrap(obj)->inner();
            return true;
        }
    }
    return false;
}

bool isSharedPrimitive(Napi::Value val) {
    SharedPrimitive dummy;
    return unwrapSharedPrimitive(val, dummy);
}

