/* Linked into job libraries that use shared types. See views.h. */

#include <stdint.h>
#include <stdlib.h>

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

void *native_threads_view_alloc(size_t count, size_t size) {
  if (views.next != NULL && count * size == views.bytes) {
    void *data = views.next;
    views.next = NULL;
    return data;
  }
  return calloc(count, size);
}

void native_threads_view_free(void *data) {
  if (!is_mapped(data)) free(data);
}
