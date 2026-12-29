/* Linux Studio window. The engine is the same offline Studio document that
 * ships with the CLI. This host has no web-to-native command interface. */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <glib/gstdio.h>
#include <gtk/gtk.h>
#include <locale.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#include "webkit.h"
#include "test-script.h"

#define ORIGIN "https://studio.tessera.invalid/"
#define POLICY "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; " \
               "style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; " \
               "font-src data:; connect-src blob:; base-uri 'none'; form-action 'none'"

static struct {
    GtkWidget *window;
    WebKitWebView *view;
    gboolean loaded, closing, ru, test;
    char *test_dir;
    unsigned opened, attempts, saved;
    int result;
} app;

static const char *label(const char *en, const char *ru) {
    return app.ru ? ru : en;
}

static void evaluate(const char *script, GAsyncReadyCallback callback) {
    wk.web_view_evaluate_javascript(app.view, script, -1, NULL, NULL, NULL, callback, NULL);
}

static void issue(const char *title, const char *reason) {
    g_printerr("%s — %s\n", title, reason);
    if (!app.test) {
        GtkWidget *box = gtk_message_dialog_new(GTK_WINDOW(app.window),
            GTK_DIALOG_MODAL | GTK_DIALOG_DESTROY_WITH_PARENT,
            GTK_MESSAGE_ERROR, GTK_BUTTONS_CLOSE, "%s", title);
        gtk_message_dialog_format_secondary_text(GTK_MESSAGE_DIALOG(box), "%s", reason);
        gtk_dialog_run(GTK_DIALOG(box));
        gtk_widget_destroy(box);
    }
}

static void fatal(const char *message) {
    app.result = 1;
    issue("Tessera Studio", message);
    if (gtk_main_level()) gtk_main_quit();
}

/* WebKit's sandbox needs a user namespace. In the default Ubuntu 24.04
 * unconfined profile, a sandbox launch would abort the process. Respect
 * the policy and offer the same editor in the user's browser instead. */
static gboolean value_is(const char *file, const char *value) {
    g_autofree char *data = NULL;
    return g_file_get_contents(file, &data, NULL, NULL) && !strcmp(g_strstrip(data), value);
}

static gboolean restricted(void) {
    return value_is("/proc/sys/kernel/unprivileged_userns_clone", "0") ||
           value_is("/proc/sys/user/max_user_namespaces", "0") ||
           (value_is("/proc/sys/kernel/apparmor_restrict_unprivileged_userns", "1") &&
            value_is("/proc/self/attr/current", "unconfined"));
}

static gboolean accept_portable(gpointer dialog) {
    gtk_dialog_response(GTK_DIALOG(dialog), GTK_RESPONSE_ACCEPT);
    return G_SOURCE_REMOVE;
}

static int portable(const char *file, gboolean blocked) {
    const char *title = blocked
        ? label("Open the offline editor in your browser?", "Открыть редактор в браузере?")
        : label("WebKitGTK is missing", "WebKitGTK не найден");
    const char *reason = blocked
        ? label("This system restricts the WebKit sandbox. Tessera.html runs locally with the same tools.",
                "Система ограничивает запуск песочницы WebKit. Те же инструменты доступны локально в Tessera.html.")
        : label("Use Tessera.html in a browser, or install WebKitGTK 4.1 (libwebkit2gtk-4.1-0 on Ubuntu).",
                "Откройте Tessera.html в браузере или установите WebKitGTK 4.1 (в Ubuntu это libwebkit2gtk-4.1-0).");
    if (app.test && !blocked) {
        g_printerr("%s\n", reason);
        return 1;
    }
    GtkWidget *box = gtk_message_dialog_new(NULL, GTK_DIALOG_MODAL, GTK_MESSAGE_INFO,
        GTK_BUTTONS_NONE, "%s", title);
    gtk_message_dialog_format_secondary_text(GTK_MESSAGE_DIALOG(box), "%s", reason);
    gtk_dialog_add_buttons(GTK_DIALOG(box), label("Close", "Закрыть"), GTK_RESPONSE_CLOSE,
        label("Open in browser", "Открыть в браузере"), GTK_RESPONSE_ACCEPT, NULL);
    gtk_dialog_set_default_response(GTK_DIALOG(box), GTK_RESPONSE_ACCEPT);
    if (app.test) g_idle_add(accept_portable, box);
    int response = gtk_dialog_run(GTK_DIALOG(box));
    gtk_widget_destroy(box);
    if (response == GTK_RESPONSE_ACCEPT) {
        g_autofree char *uri = g_filename_to_uri(file, NULL, NULL);
        if (app.test) {
            g_autofree char *resolved = uri ? g_filename_from_uri(uri, NULL, NULL) : NULL;
            if (g_strcmp0(file, resolved)) return 1;
            g_print("PASS offline Studio fallback dialog and local URI · WebKit sandbox restricted\n");
            return 77;
        }
        g_autoptr(GError) error = NULL;
        if (uri && gtk_show_uri_on_window(NULL, uri, GDK_CURRENT_TIME, &error)) return 0;
        issue("Tessera.html", error ? error->message : reason);
    }
    return 1;
}

/* Always make the first navigation from the bundled bytes. Subsequent
 * requests can only be downloads of locally generated Blob URLs. */
static gboolean local_blob(const char *uri) {
    return uri && g_str_has_prefix(uri, "blob:" ORIGIN);
}

static gboolean policy(WebKitWebView *view, WebKitPolicyDecision *decision,
                       WebKitPolicyDecisionType kind, gpointer unused) {
    WebKitURIRequest *request = NULL;
    if (kind == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION) {
        WebKitNavigationAction *action = wk.navigation_policy_decision_get_navigation_action(
            (WebKitNavigationPolicyDecision *)decision);
        request = wk.navigation_action_get_request(action);
    } else if (kind == WEBKIT_POLICY_DECISION_TYPE_RESPONSE) {
        request = wk.response_policy_decision_get_request((WebKitResponsePolicyDecision *)decision);
    }
    const char *uri = request ? wk.uri_request_get_uri(request) : NULL;
    if (!app.loaded && !g_strcmp0(uri, ORIGIN)) return FALSE;
    if (local_blob(uri)) wk.policy_decision_download(decision);
    else wk.policy_decision_ignore(decision);
    return TRUE;
}

static gboolean deny(WebKitWebView *view, WebKitPermissionRequest *req, gpointer unused) {
    wk.permission_request_deny(req);
    return TRUE;
}

static void terminated(WebKitWebView *web, WebKitWebProcessTerminationReason reason, gpointer unused) {
    fatal(label("The web process stopped. Reopen Studio to look for your draft.",
                "Сбой WebKit. Снова откройте Studio и проверьте наличие черновика."));
}

/* Every save uses a private directory on the selected filesystem. Only a
 * successful finished signal permits replacing the destination. */
static struct {
    WebKitDownload *task;
    GtkFileChooserNative *chooser;
    char *target, *folder, *temporary, *failure;
    gboolean cancelled, replace;
} transfer;

static void clear_transfer(void) {
    if (transfer.chooser) {
        gtk_native_dialog_hide(GTK_NATIVE_DIALOG(transfer.chooser));
        g_object_unref(transfer.chooser);
    }
    if (transfer.temporary) {
        g_autofree char *partial = g_strconcat(transfer.temporary, ".wkdownload", NULL);
        g_unlink(transfer.temporary);
        g_unlink(partial);
    }
    if (transfer.folder) g_rmdir(transfer.folder);
    g_free(transfer.temporary);
    g_free(transfer.folder);
    g_free(transfer.failure);
    g_free(transfer.target);
    memset(&transfer, 0, sizeof(transfer));
}

static void failed(WebKitDownload *task, GError *reason, gpointer unused) {
    if (!transfer.failure && !transfer.cancelled)
        transfer.failure = g_strdup(reason->message);
}

static void finished(WebKitDownload *task, gpointer unused) {
    gboolean ok = !transfer.cancelled && !transfer.failure && transfer.temporary;
    if (ok) {
        int result = renameat2(AT_FDCWD, transfer.temporary, AT_FDCWD, transfer.target,
                               transfer.replace ? 0 : RENAME_NOREPLACE);
        if (result != 0) {
            transfer.failure = g_strdup(g_strerror(errno));
            ok = FALSE;
        }
    }
    g_autofree char *problem = g_steal_pointer(&transfer.failure);
    clear_transfer();
    if (app.test) {
        if (problem) {
            fatal(problem);
            return;
        }
        if (ok) ++app.saved;
        evaluate(ok
            ? "window.tesseraSaves.push(window.Tessera.studio.downloaded(true) ? 1 : -1)"
            : "window.tesseraSaves.push(window.Tessera.studio.downloaded(false) ? 0 : -1)", NULL);
    } else {
        evaluate(ok ? "window.Tessera?.studio?.downloaded(true)"
                    : "window.Tessera?.studio?.downloaded(false)", NULL);
        if (problem) issue(label("Could not save your file", "Не удалось сохранить файл"), problem);
    }
}

static void cancel_save(const char *problem) {
    if (problem) transfer.failure = g_strdup(problem);
    transfer.cancelled = TRUE;
    wk.download_cancel(transfer.task);
}

static void choose_destination(char *filename) {
    if (!filename) {
        cancel_save(NULL);
        return;
    }
    transfer.target = filename;
    GStatBuf st;
    if (g_lstat(filename, &st) == 0) {
        if (!S_ISREG(st.st_mode)) {
            cancel_save(label("Choose a regular file.", "Выберите обычный файл."));
            return;
        }
        transfer.replace = TRUE;
    } else if (errno != ENOENT) {
        cancel_save(g_strerror(errno));
        return;
    }
    g_autofree char *dir = g_path_get_dirname(filename);
    g_autofree char *pattern = g_build_filename(dir, ".tessera-XXXXXX", NULL);
    if (!g_mkdtemp_full(pattern, 0700)) {
        cancel_save(g_strerror(errno));
        return;
    }
    transfer.folder = g_steal_pointer(&pattern);
    transfer.temporary = g_build_filename(transfer.folder, "export", NULL);
    g_autoptr(GError) error = NULL;
    g_autofree char *uri = g_filename_to_uri(transfer.temporary, NULL, &error);
    if (!uri) {
        cancel_save(error->message);
        return;
    }
    wk.download_set_destination(transfer.task, uri);
}

static void save_response(GtkNativeDialog *dialog, gint response, gpointer unused) {
    char *path = response == GTK_RESPONSE_ACCEPT
        ? gtk_file_chooser_get_filename(GTK_FILE_CHOOSER(dialog)) : NULL;
    g_clear_object(&transfer.chooser);
    choose_destination(path);
}

static gboolean destination(WebKitDownload *task, const char *suggested, gpointer unused) {
    if (app.test) {
        ++app.attempts;
        if (app.attempts == 1) cancel_save(NULL);
        else if (app.attempts <= 3) {
            const char *file = app.attempts == 2 ? "copy.tessera" : "frame.png";
            choose_destination(g_build_filename(app.test_dir, file, NULL));
        } else cancel_save("Unexpected download");
        return TRUE;
    }
    g_autofree char *base = g_path_get_basename(suggested && *suggested ? suggested : "Tessera");
    transfer.chooser = gtk_file_chooser_native_new(label("Save as", "Сохранить как"),
        GTK_WINDOW(app.window), GTK_FILE_CHOOSER_ACTION_SAVE, NULL, NULL);
    GtkFileChooser *chooser = GTK_FILE_CHOOSER(transfer.chooser);
    gtk_file_chooser_set_local_only(chooser, TRUE);
    gtk_file_chooser_set_do_overwrite_confirmation(chooser, TRUE);
    gtk_file_chooser_set_current_name(chooser, base[0] == '.' ? "Tessera" : base);
    gtk_native_dialog_set_modal(GTK_NATIVE_DIALOG(transfer.chooser), TRUE);
    g_signal_connect(transfer.chooser, "response", G_CALLBACK(save_response), NULL);
    gtk_native_dialog_show(GTK_NATIVE_DIALOG(transfer.chooser));
    return TRUE;
}

static void download_started(WebKitWebContext *context, WebKitDownload *task, gpointer unused) {
    const char *uri = wk.uri_request_get_uri(wk.download_get_request(task));
    if (transfer.task || wk.download_get_web_view(task) != app.view || !local_blob(uri)) {
        wk.download_cancel(task);
        return;
    }
    transfer.task = task;
    g_signal_connect(task, "decide-destination", G_CALLBACK(destination), NULL);
    g_signal_connect(task, "failed", G_CALLBACK(failed), NULL);
    g_signal_connect(task, "finished", G_CALLBACK(finished), NULL);
}
#include "selftest.h"

static void loaded(WebKitWebView *view, WebKitLoadEvent change, gpointer unused) {
    if (change != WEBKIT_LOAD_FINISHED || app.loaded) return;
    app.loaded = TRUE;
    if (app.test) {
        wk.web_view_call_async_javascript_function(view, test_script, -1,
            NULL, NULL, NULL, NULL, test_finished, NULL);
    }
}

static void close_checked(GObject *source, GAsyncResult *result, gpointer unused) {
    JSCValue *answer = wk.web_view_evaluate_javascript_finish(app.view, result, NULL);
    gboolean discard = answer && !wk.to_boolean(answer);
    if (answer) g_object_unref(answer);
    if (!discard && !app.test) {
        GtkWidget *dialog = gtk_message_dialog_new(GTK_WINDOW(app.window), GTK_DIALOG_MODAL,
            GTK_MESSAGE_WARNING, GTK_BUTTONS_NONE, "%s",
            label("Close without saving?", "Закрыть без сохранения?"));
        gtk_message_dialog_format_secondary_text(GTK_MESSAGE_DIALOG(dialog), "%s",
            label("Changes since your last save may be lost.",
                  "Изменения после последнего сохранения могут быть потеряны."));
        gtk_dialog_add_buttons(GTK_DIALOG(dialog),
            label("Keep editing", "Продолжить работу"), GTK_RESPONSE_CANCEL,
            label("Close without saving", "Закрыть без сохранения"), GTK_RESPONSE_ACCEPT, NULL);
        gtk_dialog_set_default_response(GTK_DIALOG(dialog), GTK_RESPONSE_CANCEL);
        discard = gtk_dialog_run(GTK_DIALOG(dialog)) == GTK_RESPONSE_ACCEPT;
        gtk_widget_destroy(dialog);
    }
    app.closing = FALSE;
    gtk_widget_set_sensitive(GTK_WIDGET(app.view), TRUE);
    if (discard && !transfer.task) gtk_main_quit();
}

static gboolean request_close(GtkWidget *window, GdkEvent *event, gpointer unused) {
    if (app.closing || transfer.task) return TRUE;
    if (app.test) {
        fatal("The self-test was interrupted");
        return TRUE;
    }
    if (!app.loaded) {
        gtk_main_quit();
        return TRUE;
    }
    app.closing = TRUE;
    gtk_widget_set_sensitive(GTK_WIDGET(app.view), FALSE);
    evaluate("!!window.Tessera?.studio?.unsaved", close_checked);
    return TRUE;
}

static gboolean key(GtkWidget *window, GdkEventKey *event, gpointer unused) {
    if (event->keyval == GDK_KEY_F11) {
        if (gdk_window_get_state(gtk_widget_get_window(window)) & GDK_WINDOW_STATE_FULLSCREEN)
            gtk_window_unfullscreen(GTK_WINDOW(window));
        else gtk_window_fullscreen(GTK_WINDOW(window));
        return TRUE;
    }
    if ((event->state & gtk_accelerator_get_default_mod_mask()) == GDK_CONTROL_MASK &&
            (event->keyval == GDK_KEY_q || event->keyval == GDK_KEY_w)) {
        gtk_window_close(GTK_WINDOW(window));
        return TRUE;
    }
    return FALSE;
}

static WebKitWebContext *profile(void) {
    if (app.test) return wk.web_context_new_ephemeral();
    g_autofree char *data = g_build_filename(g_get_user_data_dir(), "tessera-studio", NULL);
    g_autofree char *cache = g_build_filename(g_get_user_cache_dir(), "tessera-studio", NULL);
    WebKitWebsiteDataManager *manager = wk.website_data_manager_new(
        "base-data-directory", data, "base-cache-directory", cache, NULL);
    WebKitWebContext *context = wk.web_context_new_with_website_data_manager(manager);
    g_object_unref(manager);
    return context;
}

static void init_window(const char *dir, WebKitWebContext *context) {
    app.window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(app.window), "Tessera Studio");
    GdkMonitor *monitor = gdk_display_get_primary_monitor(gdk_display_get_default());
    GdkRectangle area = {.width = 1312, .height = 800};
    if (monitor) gdk_monitor_get_workarea(monitor, &area);
    gtk_window_set_default_size(GTK_WINDOW(app.window), CLAMP(area.width - 32, 480, 1280),
                                CLAMP(area.height - 60, 350, 800));
    gtk_window_set_position(GTK_WINDOW(app.window), GTK_WIN_POS_CENTER);
    g_autofree char *icon = g_build_filename(dir, "Tessera.png", NULL);
    gtk_window_set_icon_from_file(GTK_WINDOW(app.window), icon, NULL);
    g_signal_connect(app.window, "delete-event", G_CALLBACK(request_close), NULL);
    g_signal_connect(app.window, "key-press-event", G_CALLBACK(key), NULL);
    g_object_set(gtk_settings_get_default(), "gtk-application-prefer-dark-theme", TRUE, NULL);

    wk.web_context_set_sandbox_enabled(context, TRUE);
    app.view = g_object_new(wk.web_view_get_type(), "web-context", context,
                            "default-content-security-policy", POLICY, NULL);
    WebKitSettings *settings = wk.web_view_get_settings(app.view);
    g_object_set(settings,
        "enable-developer-extras", FALSE, "allow-file-access-from-file-urls", FALSE,
        "allow-universal-access-from-file-urls", FALSE, "javascript-can-open-windows-automatically", FALSE,
        "enable-webrtc", FALSE, "enable-media-stream", FALSE, NULL);
    /* Warm up GStreamer before the export panel first probes WebCodecs.
     * Debian's WebKitGTK 2.50 can otherwise terminate inside its encoder. */
    WebKitUserScript *script = wk.user_script_new(
        "window.__TesseraDesktop=1;document.createElement('video').canPlayType('video/mp4');",
        WEBKIT_USER_CONTENT_INJECT_TOP_FRAME, WEBKIT_USER_SCRIPT_INJECT_AT_DOCUMENT_START, NULL, NULL);
    wk.user_content_manager_add_script(wk.web_view_get_user_content_manager(app.view), script);
    wk.user_script_unref(script);
    g_signal_connect(context, "download-started", G_CALLBACK(download_started), NULL);
    g_signal_connect(app.view, "decide-policy", G_CALLBACK(policy), NULL);
    g_signal_connect(app.view, "permission-request", G_CALLBACK(deny), NULL);
    g_signal_connect(app.view, "web-process-terminated", G_CALLBACK(terminated), NULL);
    g_signal_connect(app.view, "load-changed", G_CALLBACK(loaded), NULL);
    gtk_container_add(GTK_CONTAINER(app.window), GTK_WIDGET(app.view));
}

int main(int argc, char **argv) {
    app.test = argc == 2 && !strcmp(argv[1], "--self-test");
    if (argc != 1 && !app.test) {
        g_print("Usage: tessera-studio [--self-test]\n");
        return argc == 2 && !strcmp(argv[1], "--help") ? 0 : 2;
    }
    setlocale(LC_ALL, "");
    app.ru = g_str_has_prefix(g_get_language_names()[0], "ru");
    g_set_prgname("tessera-studio");
    g_set_application_name("Tessera Studio");
    if (!gtk_init_check(NULL, NULL)) {
        g_printerr("No graphical display. Open Tessera.html in a desktop browser.\n");
        return 1;
    }
    g_autofree char *self = g_file_read_link("/proc/self/exe", NULL);
    if (!self) {
        fatal("Cannot find the directory containing tessera-studio.");
        return 1;
    }
    g_autofree char *dir = g_path_get_dirname(self);
    g_autofree char *file = g_build_filename(dir, "Tessera.html", NULL);
    g_autofree char *html = NULL;
    gsize length = 0;
    if (!g_file_get_contents(file, &html, &length, NULL)) {
        fatal(label("Place Tessera.html beside tessera-studio.",
                    "Положите Tessera.html и tessera-studio в одну папку."));
        return 1;
    }
    g_autofree char *actual = g_compute_checksum_for_data(G_CHECKSUM_SHA256, (guchar *)html, length);
    if (strcmp(actual, STUDIO_SHA256)) {
        fatal(label("Tessera.html has changed. Extract the application and editor from the same package.",
                    "Файл Tessera.html изменился. Распакуйте приложение и редактор из одного архива."));
        return 1;
    }
    if (!open_runtime()) return portable(file, FALSE);
    if (restricted()) return portable(file, TRUE);
    WebKitWebContext *context = profile();
    init_window(dir, context);
    if (app.test && !prepare_test()) {
        fatal("Could not create temporary input");
    } else {
        gtk_widget_show_all(app.window);
        gtk_widget_grab_focus(GTK_WIDGET(app.view));
        g_autoptr(GBytes) bytes = g_bytes_new_take(g_steal_pointer(&html), length);
        wk.web_view_load_bytes(app.view, bytes, "text/html", "UTF-8", ORIGIN);
        gtk_main();
    }
    clear_transfer();
    clean_test();
    gtk_widget_destroy(app.window);
    g_object_unref(context);
    return app.result;
}
