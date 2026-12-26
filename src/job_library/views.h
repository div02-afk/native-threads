/* Force-included (-include) into every C file scriptc compiles for a job
 * library that uses shared types. Redirects the allocation behind typed arrays
 * to views.c, so that one can be backed by shared memory. Nothing else that
 * scriptc compiles is affected.
 *
 * scriptc has no API for this, so the two expressions below are quoted from
 * scr_bytes.c in @scriptc/runtime 0.0.32. If an upgrade changes them, views stop
 * being mapped, which the job runtime detects and reports (see job_runtime.ts). */
#ifdef SCR_LIB
#include <stdlib.h>

void *native_threads_view_alloc(size_t count, size_t size);
void native_threads_view_free(void *data);

#define calloc(count, size)                                      \
  (__builtin_strcmp(#size, "scr_bytes_elem_size(elem)") == 0     \
       ? native_threads_view_alloc(count, size)                  \
       : (calloc)(count, size))
#define free(pointer)                                            \
  (__builtin_strcmp(#pointer, "b->data") == 0                    \
       ? native_threads_view_free(pointer)                       \
       : (free)(pointer))
#endif
