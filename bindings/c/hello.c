/* Build beside tessera.h and the native library. See abi.md for commands. */
#include "tessera.h"
#include <stdio.h>
#include <stdlib.h>

/* One loop, editable in Studio. The host can also read these bytes from disk. */
static const uint8_t project[] =
    "{\"width\":640,\"height\":360,\"duration\":4,\"fps\":30,"
    "\"name\":\"Pearl diver\",\"background\":\"#091223\",\"layers\":["
    "{\"shape\":\"disc\",\"layout\":\"trefoil\",\"motion\":\"orbit\","
    "\"count\":720,\"size\":2,\"radius\":193,\"flatness\":0.61,"
    "\"links\":\"skip\",\"skip\":70,\"stroke\":0.8,\"opacity\":0.35,"
    "\"color\":\"#f89461\",\"end_color\":\"#68e1fc\"},"
    "{\"shape\":\"diamond\",\"layout\":\"trefoil\",\"motion\":\"orbit\","
    "\"count\":240,\"size\":6,\"radius\":193,\"flatness\":0.61,"
    "\"spin\":1,\"color\":\"#fff8cd\",\"end_color\":\"#81ebed\"}]}";

static int save(const char *path, const uint8_t *bytes, size_t count) {
    FILE *file = fopen(path, "wb");
    if (!file) return 0;
    size_t written = fwrite(bytes, 1, count, file);
    return fclose(file) == 0 && written == count;
}

int main(void) {
    if (tessera_abi_version() != TESSERA_ABI_VERSION) {
        fputs("Incompatible Tessera library\n", stderr);
        return 1;
    }
    tessera_film film;
    uint8_t error[256] = {0};
    int status = tessera_open(project, sizeof(project) - 1, 1.0, 2, TESSERA_DETAIL_AUTO,
                              &film, error, sizeof(error));
    if (status != TESSERA_OK) {
        fprintf(stderr, "Open failed (%d) %s\n", status, (const char *)error);
        return 1;
    }

    /* Replace save() with an upload to your application texture. */
    uint8_t *pixels = (uint8_t *)malloc((size_t)film.bytes);
    int ok = pixels && film.channels == 3 && save("hello.tessera", project, sizeof(project) - 1);
    if (ok) {
        status = tessera_render_frame(film.handle, 9, film.fps, pixels, (size_t)film.bytes);
        ok = status == TESSERA_OK && save("hello.rgb", pixels, (size_t)film.bytes);
    }
    free(pixels);
    if (tessera_close(film.handle) != TESSERA_OK || !ok) {
        fputs("Could not render or write the sample\n", stderr);
        return 1;
    }
    puts("Play hello.tessera in Studio. hello.rgb is frame 9 at 640x360 RGB24.");
    return 0;
}
