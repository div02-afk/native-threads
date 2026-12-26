/* Linked into job libraries that use shared types. Lets a typed array in a job
 * use shared memory as its storage.
 *
 * scriptc has no API for this. Its runtime allocates that storage with calloc()
 * and releases it with free(), so job_compiler.js links the runtime's calls to
 * those two against the functions below. If an upgrade of scriptc changes how it
 * allocates, views stop being mapped, which job_runtime.ts detects and reports. */

#include <stdint.h>
#include <stdlib.h>

#if defined(_WIN32)
/* job_compiler.js renames the symbols in the archive. */
#define RUNTIME_CALLOC nt_alloc
#define RUNTIME_FREE nt_free
#define real_calloc calloc
#define real_free free
#elif defined(__APPLE__)
/* Definitions here take precedence over the system's, but only within this
 * library because they are hidden. */
#include <dlfcn.h>
#define RUNTIME_CALLOC __attribute__((visibility("hidden"))) calloc
#define RUNTIME_FREE __attribute__((visibility("hidden"))) free

static void *system_symbol(const char *name) {
  void *symbol = dlsym(dlopen("/usr/lib/libSystem.B.dylib", RTLD_LAZY), name);
  if (symbol == NULL) abort();
  return symbol;
}

/* Threads may race to look a function up, but they all find the same one. */
static void *real_calloc(size_t count, size_t size) {
  static void *(*_Atomic function)(size_t, size_t);
  if (function == NULL) function = (void *(*)(size_t, size_t))system_symbol("calloc");
  return function(count, size);
}

static void real_free(void *data) {
  static void (*_Atomic function)(void *);
  if (function == NULL) function = (void (*)(void *))system_symbol("free");
  function(data);
}
#else
/* The linker's --wrap option. */
#define RUNTIME_CALLOC __wrap_calloc
#define RUNTIME_FREE __wrap_free
#define real_calloc __real_calloc
#define real_free __real_free
void *real_calloc(size_t count, size_t size);
void real_free(void *data);
#endif

/* A job has at most this many arguments, and so distinct buffers. */
#define MAX_VIEWS 16

static _Thread_local struct {
  void *next; /* backs the next typed array of exactly `bytes` bytes */
  size_t bytes;
  void *mapped[MAX_VIEWS]; /* memory that typed arrays must not free */
  size_t count;
} views;

static int is_mapped(const void *data) {
  for (size_t i = 0; i < views.count; i++) {
    if (views.mapped[i] == data) return 1;
  }
  return 0;
}

/* Called by src/job_bridge.cpp. With `data`, makes it the storage of the next
 * typed array of `bytes` bytes that this thread creates. The memory must outlive
 * the thread's job. With NULL, returns whether that happened. */
int32_t native_threads_jobs_map_view(void *data, size_t bytes) {
  const int32_t used = views.next == NULL;
  views.next = NULL;
  if (data == NULL) return used;
  if (!is_mapped(data)) {
    if (views.count == MAX_VIEWS) return 0;
    views.mapped[views.count++] = data;
  }
  views.next = data;
  views.bytes = bytes;
  return 1;
}

void *RUNTIME_CALLOC(size_t count, size_t size) {
  if (views.next != NULL && count * size == views.bytes) {
    void *data = views.next;
    views.next = NULL;
    return data;
  }
  return real_calloc(count, size);
}

void RUNTIME_FREE(void *data) {
  if (!is_mapped(data)) real_free(data);
}
