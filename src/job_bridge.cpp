#include "job_bridge.h"

#include <algorithm>
#include <limits>
#include <string>
#include <type_traits>

namespace {

// Keep in sync with src/job_runtime.ts.
enum Operation : uint32_t {
    kIntGet, kIntSet, kIntAdd,
    kBufferSize,
    kGetUint8, kSetUint8, kGetInt32, kSetInt32, kGetFloat64, kSetFloat64,
    kStringSize,
    kLock, kTryLock, kUnlock,
    kReadLock, kTryReadLock, kReadUnlock, kWriteLock, kTryWriteLock, kWriteUnlock,
    kAcquire, kTryAcquire, kRelease, kCount,
    kMapView, kViewMapped,
};

// The job runtime validates what it sends and reports readable errors. These
// checks only keep jobs that call the channels directly memory-safe.
constexpr double kInvalid = std::numeric_limits<double>::quiet_NaN();

int64_t toInteger(double value) {
    constexpr double kLimit = 9223372036854775808.0;  // 2^63
    return value >= -kLimit && value < kLimit ? static_cast<int64_t>(value) : 0;
}

bool toOffset(double value, size_t& offset) {
    if (!(value >= 0 && value <= 9007199254740991.0)) return false;
    offset = static_cast<size_t>(value);
    return true;
}

template <typename T>
bool elementOffset(const SharedArrayBuffer& buffer, double value, size_t& offset) {
    return toOffset(value, offset) && static_cast<double>(offset) == value && offset % sizeof(T) == 0 && buffer.contains(offset, sizeof(T));
}

template <typename T>
double loadElement(const SharedArrayBuffer& buffer, double position) {
    size_t offset;
    return elementOffset<T>(buffer, position, offset) ? static_cast<double>(buffer.load<T>(offset))
                                                      : kInvalid;
}

template <typename T>
double storeElement(SharedArrayBuffer& buffer, double position, double value) {
    size_t offset;
    if (!elementOffset<T>(buffer, position, offset)) return kInvalid;
    if constexpr (std::is_integral_v<T>) {
        buffer.store<T>(offset, static_cast<T>(toInteger(value)));
    } else {
        buffer.store<T>(offset, value);
    }
    return 0;
}

}  // namespace

JobBridge::JobBridge(const std::vector<JobArgument>& arguments) {
    clients_.reserve(arguments.size());
    for (const auto& argument : arguments) {
        clients_.push_back(std::visit([this](const auto& object) -> Client {
            using T = std::decay_t<decltype(object)>;
            if constexpr (std::is_same_v<T, std::shared_ptr<SharedMutex>>) {
                return lockClient<MutexClient<SharedMutex>>(object);
            } else if constexpr (std::is_same_v<T, std::shared_ptr<RecursiveMutex>>) {
                return lockClient<MutexClient<RecursiveMutex>>(object);
            } else if constexpr (std::is_same_v<T, std::shared_ptr<SpinLock>>) {
                return lockClient<MutexClient<SpinLock>>(object);
            } else if constexpr (std::is_same_v<T, std::shared_ptr<RWLock>>) {
                return lockClient<RWLockClient>(object);
            } else {
                return object;
            }
        }, argument.object));
    }
}

// A lock passed as several arguments must share one client, or the job could
// deadlock with itself.
template <typename LockClient, typename Lock>
std::shared_ptr<LockClient> JobBridge::lockClient(const std::shared_ptr<Lock>& lock) const {
    for (const auto& client : clients_) {
        const auto* existing = std::get_if<std::shared_ptr<LockClient>>(&client);
        if (existing && (*existing)->state() == lock) return *existing;
    }
    return std::make_shared<LockClient>(lock);
}

void JobBridge::attach(RegisterFn registerHandler, MapViewFn mapView) {
    mapView_ = mapView;
    auto add = [&](const char* name, auto* handler) {
        registerHandler(name, reinterpret_cast<void (*)()>(handler), this);
    };
    add("native_threads_operation", &onOperation);
    add("native_threads_read", &onRead);
    add("native_threads_write", &onWrite);
    add("native_threads_set_text", &onSetText);
}

template <typename T>
T* JobBridge::get(double handle) const {
    size_t index;
    if (!toOffset(handle, index) || index >= clients_.size()) return nullptr;
    const auto* client = std::get_if<std::shared_ptr<T>>(&clients_[index]);
    return client ? client->get() : nullptr;
}

double JobBridge::operate(double handle, uint32_t operation, double a, double b) {
    if (operation <= kIntAdd) {
        auto* integer = get<SharedInt>(handle);
        if (!integer) return kInvalid;
        if (operation == kIntGet) return static_cast<double>(integer->value.load());
        if (operation == kIntAdd) return static_cast<double>(integer->add(toInteger(a)));
        integer->value.store(toInteger(a));
        return 0;
    }
    if (operation <= kSetFloat64) {
        auto* buffer = get<SharedArrayBuffer>(handle);
        if (!buffer) return kInvalid;
        switch (operation) {
            case kGetUint8:   return loadElement<uint8_t>(*buffer, a);
            case kSetUint8:   return storeElement<uint8_t>(*buffer, a, b);
            case kGetInt32:   return loadElement<int32_t>(*buffer, a);
            case kSetInt32:   return storeElement<int32_t>(*buffer, a, b);
            case kGetFloat64: return loadElement<double>(*buffer, a);
            case kSetFloat64: return storeElement<double>(*buffer, a, b);
            default:          return static_cast<double>(buffer->length());
        }
    }
    if (operation == kStringSize) {
        auto* string = get<SharedString>(handle);
        if (!string) return kInvalid;
        text_ = string->get();
        return static_cast<double>(text_.size());
    }
    if (operation <= kWriteUnlock) return lockOperation(handle, operation);
    if (operation == kMapView) {
        auto* buffer = get<SharedArrayBuffer>(handle);
        size_t length;
        if (!buffer || !mapView_ || !toOffset(a, length) || !buffer->contains(0, length)) return 0;
        return mapView_(buffer->data(), length);
    }
    if (operation == kViewMapped) return mapView_ && mapView_(nullptr, 0);

    auto* semaphore = get<Semaphore>(handle);
    if (!semaphore) return kInvalid;
    switch (operation) {
        case kAcquire:    semaphore->acquire(); return 1;
        case kTryAcquire: return semaphore->tryAcquire();
        case kRelease:    semaphore->release(std::max<int64_t>(toInteger(a), 0)); return 1;
        case kCount:      return static_cast<double>(semaphore->count());
        default:          return kInvalid;
    }
}

double JobBridge::lockOperation(double handle, uint32_t operation) {
    auto mutexOperation = [operation](auto* client) -> double {
        switch (operation) {
            case kLock:    return client->lock();
            case kTryLock: return client->tryLock();
            case kUnlock:  return client->unlock();
            default:       return kInvalid;
        }
    };
    if (auto* mutex = get<MutexClient<SharedMutex>>(handle))        return mutexOperation(mutex);
    if (auto* recursive = get<MutexClient<RecursiveMutex>>(handle)) return mutexOperation(recursive);
    if (auto* spin = get<MutexClient<SpinLock>>(handle))            return mutexOperation(spin);

    auto* rwlock = get<RWLockClient>(handle);
    if (!rwlock) return kInvalid;
    switch (operation) {
        case kReadLock:     return rwlock->readLock();
        case kTryReadLock:  return rwlock->tryReadLock();
        case kReadUnlock:   return rwlock->readUnlock();
        case kWriteLock:    return rwlock->writeLock();
        case kTryWriteLock: return rwlock->tryWriteLock();
        case kWriteUnlock:  return rwlock->writeUnlock();
        default:            return kInvalid;
    }
}

double JobBridge::onOperation(void* self, double handle, uint32_t operation, double a, double b) noexcept {
    return static_cast<JobBridge*>(self)->operate(handle, operation, a, b);
}

// Fills a Uint8Array the job runtime has just allocated. scriptc passes a
// pointer to the array's own storage, typed const because it expects channels
// to consume bytes rather than produce them.
double JobBridge::onRead(void* self, double handle, double position, const uint8_t* data, size_t length) noexcept {
    auto* bridge = static_cast<JobBridge*>(self);
    auto* out = const_cast<uint8_t*>(data);
    if (auto* buffer = bridge->get<SharedArrayBuffer>(handle)) {
        size_t offset;
        if (!toOffset(position, offset) || !buffer->contains(offset, length)) return 0;
        buffer->copyOut(offset, out, length);
        return 1;
    }
    if (!bridge->get<SharedString>(handle) || length != bridge->text_.size()) return 0;
    bridge->text_.copy(reinterpret_cast<char*>(out), length);
    return 1;
}

double JobBridge::onWrite(void* self, double handle, double position, const uint8_t* data, size_t length) noexcept {
    auto* buffer = static_cast<JobBridge*>(self)->get<SharedArrayBuffer>(handle);
    size_t offset;
    if (!buffer || !toOffset(position, offset) || !buffer->contains(offset, length)) return 0;
    buffer->copyIn(offset, data, length);
    return 1;
}

double JobBridge::onSetText(void* self, double handle, const uint8_t* data, size_t length) noexcept {
    auto* string = static_cast<JobBridge*>(self)->get<SharedString>(handle);
    if (!string) return 0;
    string->set(std::string(reinterpret_cast<const char*>(data), length));
    return 1;
}
