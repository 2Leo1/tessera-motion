/* This mode never opens an interactive chooser. All working files live
 * under one new private directory. Test input paths cannot be supplied. */
static const char input_file[] = "Ночь 42.tessera";

/* A screenshot is optional. Validate actual canvas and exported pixels
 * independently so compositor capture can never mask a rendering error. */
static void snapshot(void) {
    if (!g_getenv("TESSERA_TEST_CAPTURE")) return;
    GdkWindow *window = gtk_widget_get_window(app.window);
    int w = gdk_window_get_width(window), h = gdk_window_get_height(window);
    g_autoptr(GdkPixbuf) pixels = gdk_pixbuf_get_from_window(window, 0, 0, w, h);
    g_autofree char *bytes = NULL;
    gsize length = 0;
    if (pixels && gdk_pixbuf_save_to_buffer(pixels, &bytes, &length, "png", NULL, NULL)) {
        g_autofree char *encoded = g_base64_encode((const guchar *)bytes, length);
        g_print("SNAPSHOT %s\n", encoded);
    }
}

static gboolean choose_test_file(WebKitWebView *view, WebKitFileChooserRequest *request, gpointer unused) {
    g_autofree char *path = g_build_filename(app.test_dir, input_file, NULL);
    const char *names[] = {path, NULL};
    ++app.opened;
    snapshot();
    wk.file_chooser_request_select_files(request, names);
    return TRUE;
}

static gboolean expected_pixels(const char *path) {
    g_autoptr(GdkPixbuf) image = gdk_pixbuf_new_from_file(path, NULL);
    if (!image || gdk_pixbuf_get_width(image) != 320 || gdk_pixbuf_get_height(image) != 180)
        return FALSE;
    const guchar *edge = gdk_pixbuf_read_pixels(image);
    const guchar *center = edge + 90*gdk_pixbuf_get_rowstride(image) + 160*gdk_pixbuf_get_n_channels(image);
    return center[0] > 220 && center[1] < 110 && center[2] < 80 &&
        edge[0] < 40 && edge[1] < 40 && edge[2] < 65;
}

static void test_finished(GObject *source, GAsyncResult *result, gpointer unused) {
    g_autoptr(GError) error = NULL;
    JSCValue *answer = wk.web_view_call_async_javascript_function_finish(app.view, result, &error);
    if (!answer) {
        fatal(error ? error->message : "No reply from Studio");
        return;
    }
    g_autofree char *expected = wk.to_string(answer);
    g_object_unref(answer);
    g_autofree char *project = g_build_filename(app.test_dir, "copy.tessera", NULL);
    g_autofree char *image = g_build_filename(app.test_dir, "frame.png", NULL);
    g_autofree char *contents = NULL;
    gsize length = 0;
    if (app.opened != 1 || app.attempts != 3 || app.saved != 2) {
        fatal("Unexpected file request count");
        return;
    }
    if (!g_file_get_contents(project, &contents, &length, NULL) ||
            !expected || length != strlen(expected) || memcmp(contents, expected, length)) {
        fatal("The exported scene differs from the active document");
        return;
    }
    if (!expected_pixels(image)) {
        fatal("Expected 320x180 PNG with a red-orange center on dark blue");
        return;
    }
    g_print("PASS WebKitGTK · gallery, file input, edit, cancelled save, exact project, PNG pixels and drop\n");
    gtk_main_quit();
}

static gboolean watchdog(gpointer unused) {
    g_autofree char *detail = g_strdup_printf("Timeout. Loaded %d, opened %u, downloads %u, saved %u.",
        app.loaded, app.opened, app.attempts, app.saved);
    fatal(detail);
    return G_SOURCE_REMOVE;
}

static gboolean activate_chooser(gpointer unused) {
    if (app.opened) return G_SOURCE_REMOVE;
    if (app.loaded) evaluate(
        "if (window.chooserReady) {window.chooserReady=false;document.querySelector('#file').click()}", NULL);
    return G_SOURCE_CONTINUE;
}

static gboolean prepare_test(void) {
    const char content[] =
        "{\"name\":\"Ночь 42\",\"width\":320,\"height\":180,\"duration\":2,\"fps\":30,"
        "\"background\":\"#091223\",\"layers\":[{\"shape\":\"disc\",\"size\":36,\"color\":\"#fd481a\"}]}";
    app.test_dir = g_dir_make_tmp("tessera-test-XXXXXX", NULL);
    if (!app.test_dir) return FALSE;
    g_autofree char *file = g_build_filename(app.test_dir, input_file, NULL);
    if (!g_file_set_contents(file, content, -1, NULL)) return FALSE;
    g_signal_connect(app.view, "run-file-chooser", G_CALLBACK(choose_test_file), NULL);
    g_timeout_add(100, activate_chooser, NULL);
    g_timeout_add_seconds(55, watchdog, NULL);
    return TRUE;
}

static void clean_test(void) {
    if (!app.test_dir) return;
    const char *files[] = {input_file, "copy.tessera", "frame.png"};
    for (unsigned i = 0; i < G_N_ELEMENTS(files); ++i) {
        g_autofree char *file = g_build_filename(app.test_dir, files[i], NULL);
        g_unlink(file);
    }
    if (g_rmdir(app.test_dir)) {
        g_printerr("Unexpected file left in temporary download directory\n");
        app.result = 1;
    }
    g_free(app.test_dir);
}
