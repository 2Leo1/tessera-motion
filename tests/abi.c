/* Build and run through tests/abi.py in a temporary directory. */
#include "tessera.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#  define WIN32_LEAN_AND_MEAN
#  include <windows.h>
#else
#  include <pthread.h>
#endif

#define CHECK(expression) do {                                                \
    if (!(expression)) {                                                      \
        fprintf(stderr, "%s:%d: failed %s\n", __FILE__, __LINE__, #expression); \
        exit(1);                                                              \
    }                                                                         \
} while (0)
#define STRING(value) (value), (sizeof(value) - 1)
#define FIELD(field, kind, n) \
    _Static_assert(offsetof(tessera_film, field) == (n), "offset: " #field); \
    _Static_assert(_Generic(((tessera_film *)0)->field, kind: 1, default: 0), "type: " #field)

FIELD(handle, uint64_t, 0);
FIELD(duration, double, 8);
FIELD(bytes, uint64_t, 16);
FIELD(width, uint32_t, 24);
FIELD(height, uint32_t, 28);
FIELD(fps, uint32_t, 32);
FIELD(channels, uint32_t, 36);

enum { WIDTH = 64, HEIGHT = 48, BYTES = WIDTH * HEIGHT * 3 };
static const uint8_t rgb[] =
    "{\"width\":64,\"height\":48,\"fps\":30,\"duration\":2,"
    "\"background\":\"#112244\",\"layers\":[{\"shape\":\"rect\","
    "\"size\":12,\"color\":\"#fdbe2b\",\"keys\":["
    "{\"field\":\"x\",\"time\":0,\"value\":-12,\"ease\":\"linear\"},"
    "{\"field\":\"x\",\"time\":1,\"value\":12}]}]}";

static const uint8_t movie[] =
    "{\"version\":2,\"kind\":\"sequence\",\"width\":64,\"height\":48,\"fps\":30,"
    "\"sources\":[{\"id\":\"a\",\"project\":{\"width\":64,\"height\":48,"
    "\"transparent\":true,\"fps\":24,\"layers\":[{\"shape\":\"disc\","
    "\"size\":32,\"color\":\"#ff8000\",\"opacity\":0.5}]}},"
    "{\"id\":\"b\",\"project\":{\"width\":48,\"height\":48,\"fps\":60,"
    "\"layers\":[{\"shape\":\"cube\",\"motion\":\"tumble\",\"size\":22,"
    "\"color\":\"#0000ff\",\"material\":\"satin\"}]}}],"
    "\"clips\":[{\"id\":\"first\",\"source\":\"a\",\"frames\":12,\"num\":0},"
    "{\"id\":\"second\",\"source\":\"b\",\"frames\":24,\"reverse\":true,"
    "\"overlap\":6,\"transition\":\"iris\"}]}";

static void malformed(void) {
    tessera_film film;
    uint8_t error[160];
    memset(&film, 0xab, sizeof film);
    memset(error, 0xee, sizeof error);
    CHECK(tessera_open(NULL, 0, 1, 1, 4, &film, error, 1) == TESSERA_INVALID);
    CHECK(film.handle == 0 && film.width == 0 && film.bytes == 0 && film.duration == 0.0);
    CHECK(error[0] == 0 && error[1] == 0xee);
    static const uint8_t invalid[] = { '{', '"', 0xff, '"', ':', '1', '}' };
    CHECK(tessera_open(invalid, sizeof invalid, 1, 1, 4, &film, NULL, 0) == TESSERA_INVALID);
    CHECK(tessera_open(STRING(rgb), NAN, 1, 4, &film, NULL, 0) == TESSERA_INVALID);
    CHECK(tessera_open(STRING(rgb), 1.0, 0, 4, &film, NULL, 0) == TESSERA_INVALID);
    CHECK(tessera_open(STRING(rgb), 1.0, 1, 5, &film, NULL, 0) == TESSERA_INVALID);
    static const uint8_t studio[] = "{\"layers\":[{\"shape\":\"shader\"}]}";
    CHECK(tessera_open(STRING(studio), 1, 1, 4, &film, error, sizeof error) == TESSERA_UNSUPPORTED);
    CHECK(film.handle == 0 && strstr((const char *)error, "Studio") != NULL);

    /* Blood refuses invalid pointer/length pairs and overlapping mutable
       regions before entering the function. All other calls obey its ABI. */
    CHECK(tessera_open(STRING(rgb), 1.0, 1, 4, NULL, NULL, 0) == TESSERA_ABI_TRAP);
    CHECK(tessera_rt_last_trap_code() != 0 && tessera_rt_last_trap_msg() != NULL);
    uint8_t input[sizeof rgb];
    memcpy(input, rgb, sizeof rgb);
    CHECK(tessera_open(STRING(input), 1.0, 1, 4, &film, input + 10, 4) == TESSERA_ABI_TRAP);
    CHECK(tessera_rt_last_trap_code() != 0 && !memcmp(input, rgb, sizeof rgb));
    CHECK(tessera_abi_version() == TESSERA_ABI_VERSION && tessera_rt_last_trap_code() == 0);
}

static void lifetime(void) {
    uint8_t input[sizeof rgb], guard[BYTES + 2], saved[BYTES];
    memcpy(input, rgb, sizeof rgb);
    memset(guard, 0xd5, sizeof guard);
    uint8_t *out = guard + 1;
    tessera_film film;
    CHECK(tessera_open(STRING(input), 1, 1, TESSERA_DETAIL_AUTO, &film, NULL, 0) == TESSERA_OK);
    /* Any access to the caller's original JSON is now a bug. */
    memset(input, 0, sizeof input);
    CHECK(film.width == WIDTH && film.height == HEIGHT && film.bytes == BYTES);
    CHECK(film.channels == 3 && film.fps == 30 && film.duration == 2.0);
    uint64_t id = film.handle;
    CHECK(tessera_render(id, 1.0, NULL, BYTES) == TESSERA_ABI_TRAP);
    CHECK(tessera_rt_last_trap_code() != 0);
    CHECK(tessera_render(id, 1.0, NULL, 0) == TESSERA_BUFFER);
    CHECK(tessera_render(id, 1.0, out, BYTES - 1) == TESSERA_BUFFER);
    CHECK(tessera_render_frame(id, 61, 30, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render_frame(id, UINT64_MAX, 1, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render_frame(id, 0, 0, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render_frame(id, 0, 241, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render(id, -0.01, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render(id, NAN, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render(id, INFINITY, out, BYTES) == TESSERA_TIME);
    CHECK(tessera_render(id, film.duration, out, BYTES) == TESSERA_TIME);
    for (size_t i = 0; i < sizeof guard; ++i) CHECK(guard[i] == 0xd5);
    CHECK(tessera_render(id, 0.5, out, BYTES + 1) == TESSERA_OK);
    CHECK(guard[0] == 0xd5 && guard[BYTES + 1] == 0xd5);
    CHECK(!memcmp(out, "\x11\x22\x44", 3));
    CHECK(!memcmp(out + (WIDTH * HEIGHT / 2 + WIDTH / 2) * 3, "\xfd\xbe\x2b", 3));
    memcpy(saved, out, BYTES);
    CHECK(tessera_render_frame(id, 0, 24, out, BYTES) == TESSERA_OK && memcmp(saved, out, BYTES));
    CHECK(tessera_render_frame(id, 12, 24, out, BYTES) == TESSERA_OK && !memcmp(saved, out, BYTES));
    CHECK(tessera_close(id) == TESSERA_OK);
    CHECK(tessera_close(id) == TESSERA_HANDLE);
    CHECK(tessera_close(0) == TESSERA_HANDLE && tessera_close(UINT64_MAX) == TESSERA_HANDLE);
    for (int i = 0; i < 128; ++i) {
        CHECK(tessera_open(STRING(rgb), 0.5, 2, 1, &film, NULL, 0) == TESSERA_OK);
        CHECK(film.handle != id && film.bytes == BYTES / 4);
        CHECK(tessera_render(id, 0.5, out, BYTES) == TESSERA_HANDLE);
        CHECK(tessera_close(film.handle) == TESSERA_OK);
    }
    CHECK(!memcmp(saved, out, BYTES));
}

static void sequence(void) {
    enum { W = WIDTH / 2, H = HEIGHT / 2, N = W * H * 4, RATE = 48 };
    uint8_t out[N], by_time[N];
    tessera_film film;
    CHECK(tessera_open(STRING(movie), 0.5, 2, 4, &film, NULL, 0) == TESSERA_OK);
    CHECK(film.duration == 1 && film.fps == 30 && film.channels == 4);
    CHECK(film.bytes == N && film.width == W && film.height == H);
    uint64_t id = film.handle;
    CHECK(tessera_render(id, 0.0, out, N) == TESSERA_OK);
    const uint8_t *center = out + (H * W / 2 + W / 2) * 4;
    CHECK(out[3] == 0 && center[0] == 255 && center[1] >= 127 && center[2] == 0);
    CHECK(center[3] == 127 || center[3] == 128);
    CHECK(tessera_render_frame(id, UINT64_MAX, 240, out, N) == TESSERA_TIME);
    CHECK(tessera_render_frame(id, RATE, RATE, out, N) == TESSERA_TIME);
    FILE *source = fopen("edit.tessera", "wb");
    CHECK(source && fwrite(movie, 1, sizeof(movie) - 1, source) == sizeof(movie) - 1);
    CHECK(fclose(source) == 0);
    FILE *raw = fopen("edit.rgba", "wb");
    CHECK(raw != NULL);
    for (int i = 0; i < RATE; ++i) {
        CHECK(tessera_render_frame(id, (uint64_t)i, RATE, out, N) == TESSERA_OK);
        CHECK(fwrite(out, 1, N, raw) == N);
        /* Revisit an unrelated frame to exercise both transition caches. */
        CHECK(tessera_render(id, i % 2 ? 0.0 : 0.9, by_time, N) == TESSERA_OK);
        CHECK(tessera_render(id, (double)i / RATE, by_time, N) == TESSERA_OK);
        CHECK(!memcmp(out, by_time, N));
    }
    CHECK(fclose(raw) == 0 && tessera_close(id) == TESSERA_OK);
}

typedef struct {
    uint64_t id;
    uint64_t shared;
    unsigned completed;
} job;

#ifdef _WIN32
static DWORD WINAPI worker(LPVOID arg)
#else
static void *worker(void *arg)
#endif
{
    job *j = (job *)arg;
    uint8_t expected[BYTES], out[BYTES];
    /* Each worker exclusively borrows a different film from the main thread.
       The deliberately contended film can also report TESSERA_HANDLE. */
    for (unsigned i = 0; i < 80; ++i) {
        uint64_t frame = i % 60;
        CHECK(tessera_render_frame(j->id, frame, 30, expected, BYTES) == TESSERA_OK);
        int result = tessera_render_frame(j->shared, frame, 30, out, BYTES);
        if (result == TESSERA_OK) {
            CHECK(!memcmp(out, expected, BYTES));
            ++j->completed;
        } else {
            CHECK(result == TESSERA_HANDLE);
        }
    }
    CHECK(tessera_close(j->id) == TESSERA_OK);
    return 0;
}

static void threads(void) {
    enum { COUNT = 4 };
    job jobs[COUNT];
#ifdef _WIN32
    HANDLE pool[COUNT];
#else
    pthread_t pool[COUNT];
#endif
    tessera_film common, single;
    CHECK(tessera_open(STRING(rgb), 1, 1, 4, &common, NULL, 0) == TESSERA_OK);
    for (int i = 0; i < COUNT; ++i) {
        CHECK(tessera_open(STRING(rgb), 1, 1, 4, &single, NULL, 0) == TESSERA_OK);
        jobs[i] = (job){single.handle, common.handle, 0};
#ifdef _WIN32
        pool[i] = CreateThread(NULL, 0, worker, jobs + i, 0, NULL);
        CHECK(pool[i] != NULL);
#else
        CHECK(!pthread_create(&pool[i], NULL, worker, jobs + i));
#endif
    }
    unsigned successes = 0;
    for (int i = 0; i < COUNT; ++i) {
#ifdef _WIN32
        CHECK(WaitForSingleObject(pool[i], INFINITE) == WAIT_OBJECT_0);
        CHECK(CloseHandle(pool[i]));
#else
        CHECK(!pthread_join(pool[i], NULL));
#endif
        successes += jobs[i].completed;
        CHECK(tessera_close(jobs[i].id) == TESSERA_HANDLE);
    }
    CHECK(successes > 0 && tessera_close(common.handle) == TESSERA_OK);
}

int main(void) {
    CHECK(tessera_abi_version() == TESSERA_ABI_VERSION);
    malformed();
    lifetime();
    sequence();
    threads();
    puts("PASS C ABI v1, bounds, stale handles, traps, RGB/straight alpha, cuts, host threads");
    return 0;
}
