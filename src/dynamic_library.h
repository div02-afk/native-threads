#pragma once

#include <string>
#include <iostream>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
using LibHandle = HMODULE;
#else
#include <dlfcn.h>
using LibHandle = void*;
#endif

class DynamicLibrary {
public:
    DynamicLibrary() : handle_(nullptr) {}

    ~DynamicLibrary() {
        close();
    }

    // Non-copyable
    DynamicLibrary(const DynamicLibrary&) = delete;
    DynamicLibrary& operator=(const DynamicLibrary&) = delete;

    // Movable
    DynamicLibrary(DynamicLibrary&& other) noexcept : handle_(other.handle_) {
        other.handle_ = nullptr;
    }

    DynamicLibrary& operator=(DynamicLibrary&& other) noexcept {
        if (this != &other) {
            close();
            handle_ = other.handle_;
            other.handle_ = nullptr;
        }
        return *this;
    }

    bool load(const std::string& path, std::string& errorOut) {
        close();

#ifdef _WIN32
        handle_ = LoadLibraryA(path.c_str());
        if (!handle_) {
            DWORD err = GetLastError();
            LPSTR msgBuf = nullptr;
            size_t size = FormatMessageA(
                FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
                NULL, err, MAKELANGID(LANG_NEUTRAL, SUBLANG_DEFAULT),
                (LPSTR)&msgBuf, 0, NULL
            );
            if (size > 0 && msgBuf != nullptr) {
                errorOut = "LoadLibrary failed: " + std::string(msgBuf, size);
                LocalFree(msgBuf);
            } else {
                errorOut = "LoadLibrary failed with error code: " + std::to_string(err);
            }
            return false;
        }
#else
        // Clear any existing error
        dlerror();
        handle_ = dlopen(path.c_str(), RTLD_NOW | RTLD_LOCAL);
        if (!handle_) {
            const char* err = dlerror();
            errorOut = err ? err : "Unknown dlopen error";
            return false;
        }
#endif
        return true;
    }

    void* getSymbol(const std::string& symbolName) const {
        if (!handle_) return nullptr;
#ifdef _WIN32
        return reinterpret_cast<void*>(GetProcAddress(handle_, symbolName.c_str()));
#else
        return dlsym(handle_, symbolName.c_str());
#endif
    }

    void close() {
        if (handle_) {
#ifdef _WIN32
            FreeLibrary(handle_);
#else
            dlclose(handle_);
#endif
            handle_ = nullptr;
        }
    }

    bool isLoaded() const {
        return handle_ != nullptr;
    }

private:
    LibHandle handle_;
};
