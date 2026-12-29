#ifndef TESSERA_H_INCLUDED
#define TESSERA_H_INCLUDED

/* Tessera C ABI v1. A native CPU scene or sequence lives in the library.
   The host owns the input bytes, metadata, diagnostics and output buffers.
   Pass valid, nonoverlapping regions. Keep them accessible only to the
   current call. A byte pointer may be NULL only if its length is zero. */

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TESSERA_ABI_VERSION 1u
#define TESSERA_DETAIL_AUTO 4u

enum tessera_result {
    TESSERA_OK = 1,
    TESSERA_ABI_TRAP = 0,       /* Inspect tessera_rt_last_trap_* immediately. */
    TESSERA_INVALID = -1,       /* Invalid input, asset, edit or render setting. */
    TESSERA_UNSUPPORTED = -2,   /* A visible feature requires Tessera Studio. */
    TESSERA_HANDLE = -3,        /* Handle is unknown, closed or currently busy. */
    TESSERA_TIME = -4,          /* Outside the timeline or invalid frame rate. */
    TESSERA_BUFFER = -5,        /* Destination smaller than film.bytes. */
    TESSERA_ALLOCATION = -6     /* Could not reserve a handle. */
};

/* Returned once by tessera_open. Copying these numbers does not duplicate
   ownership. The handle is opaque and can require all 64 bits. */
/* During ABI tests, Blood supplies the record for an independent layout check. */
#ifndef TESSERA_USE_GENERATED_TYPES
typedef struct tessera_c_Film {
    uint64_t handle;
    double duration;
    uint64_t bytes;
    uint32_t width;
    uint32_t height;
    uint32_t fps;
    uint32_t channels;
} tessera_c_Film;
#endif
typedef tessera_c_Film tessera_film;

#if defined(__cplusplus) && (__cplusplus >= 201103L || (defined(_MSVC_LANG) && _MSVC_LANG >= 201103L))
static_assert(sizeof(tessera_film) == 40 && alignof(tessera_film) == 8, "Unexpected Tessera ABI layout");
#elif defined(__STDC_VERSION__) && __STDC_VERSION__ >= 201112L
_Static_assert(sizeof(tessera_film) == 40 && _Alignof(tessera_film) == 8, "Unexpected Tessera ABI layout");
#endif

uint32_t tessera_abi_version(void);

/* A complete UTF-8 .tessera document, without a trailing NUL. The input
   can be released immediately on return. Use scale=1, samples=1 and
   TESSERA_DETAIL_AUTO for regular output. Scale is 0.1..4, samples 1..4
   per side and detail 0..4. Supply a fresh writable film on each open.
   On normal errors film is zeroed and error is a NUL-terminated UTF-8
   diagnostic truncated to fit. Pass NULL, 0 to omit the diagnostic. */
int32_t tessera_open(const uint8_t *json, size_t length, double scale,
                     uint32_t samples, uint32_t detail, tessera_film *film,
                     uint8_t *error, size_t error_capacity);

/* Draw in any order. Seconds belong to [0, duration). Frames start at
   zero on the supplied 1..240 fps grid. Each success writes exactly
   film.bytes (width * height * channels). Rows run top to bottom with
   no padding. Channels are RGB24 (3) or straight RGBA8 (4). A negative
   result leaves the destination unchanged. */
int32_t tessera_render(uint64_t handle, double seconds, uint8_t *dst, size_t capacity);
int32_t tessera_render_frame(uint64_t handle, uint64_t index, uint32_t rate,
                             uint8_t *dst, size_t capacity);

/* Close each successful open once. Calls on different handles can run
   concurrently. Serialize all access to a given handle, including close.
   Sequential calls may switch host threads. */
int32_t tessera_close(uint64_t handle);

/* Optional Blood runtime diagnostics, built with --rt-prefix tessera_rt.
   A zero result from any API above signals a runtime trap. Read the
   borrowed message on this thread before any further calls to Tessera. */
int32_t tessera_rt_last_trap_code(void);
const char *tessera_rt_last_trap_msg(void);

#ifdef __cplusplus
}
#endif
#endif
