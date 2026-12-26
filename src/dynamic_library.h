#pragma once

#include <string>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#else
#include <dlfcn.h>
#endif

// RAII owner of a dynamically loaded library. Paths are UTF-8.
class DynamicLibrary {
public:
    DynamicLibrary() = default;
    ~DynamicLibrary() { close(); }

    DynamicLibrary(const DynamicLibrary&)            = delete;
    DynamicLibrary& operator=(const DynamicLibrary&) = delete;

    bool load(const std::string& path, std::string& error) {
        close();
#ifdef _WIN32
        int length = MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, nullptr, 0);
        std::wstring wide(length > 0 ? length : 1, L'\0');
        MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, &wide[0], length);

        handle_ = LoadLibraryW(wide.c_str());
        if (!handle_) {
            error = "LoadLibrary failed for '" + path + "' (error " +
                    std::to_string(GetLastError()) + ")";
        }
#else
        handle_ = dlopen(path.c_str(), RTLD_NOW | RTLD_LOCAL);
        if (!handle_) {
            const char* reason = dlerror();
            error = reason ? reason : "unknown dlopen error";
        }
#endif
        return handle_ != nullptr;
    }

    void* symbol(const std::string& name) const {
        if (!handle_) return nullptr;
#ifdef _WIN32
        return reinterpret_cast<void*>(GetProcAddress(handle_, name.c_str()));
#else
        return dlsym(handle_, name.c_str());
#endif
    }

private:
    void close() {
        if (!handle_) return;
#ifdef _WIN32
        FreeLibrary(handle_);
#else
        dlclose(handle_);
#endif
        handle_ = nullptr;
    }

#ifdef _WIN32
    HMODULE handle_ = nullptr;
#else
    void* handle_ = nullptr;
#endif
};
