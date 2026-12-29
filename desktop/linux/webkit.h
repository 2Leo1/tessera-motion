/* GTK remains available to explain how to open the portable editor when
 * WebKitGTK isn't installed. Resolve the 4.1 API with its header types. */
#pragma once

#include <dlfcn.h>
#include <webkit2/webkit2.h>

#define TESSERA_WEBKIT_API(X) \
    X(download_cancel) \
    X(download_get_request) \
    X(download_get_web_view) \
    X(download_set_destination) \
    X(file_chooser_request_select_files) \
    X(navigation_action_get_request) \
    X(navigation_policy_decision_get_navigation_action) \
    X(permission_request_deny) \
    X(policy_decision_download) \
    X(policy_decision_ignore) \
    X(response_policy_decision_get_request) \
    X(uri_request_get_uri) \
    X(user_content_manager_add_script) \
    X(user_script_new) \
    X(user_script_unref) \
    X(web_context_new_ephemeral) \
    X(web_context_new_with_website_data_manager) \
    X(web_context_set_sandbox_enabled) \
    X(web_view_call_async_javascript_function) \
    X(web_view_call_async_javascript_function_finish) \
    X(web_view_evaluate_javascript) \
    X(web_view_evaluate_javascript_finish) \
    X(web_view_get_settings) \
    X(web_view_get_type) \
    X(web_view_get_user_content_manager) \
    X(web_view_load_bytes) \
    X(website_data_manager_new)

#define WK_MEMBER(name) __typeof__(&webkit_##name) name;
static struct {
    TESSERA_WEBKIT_API(WK_MEMBER)
    __typeof__(&jsc_value_to_string) to_string;
    __typeof__(&jsc_value_to_boolean) to_boolean;
} wk;
#undef WK_MEMBER

static gboolean open_runtime(void) {
    void *lib = dlopen("libwebkit2gtk-4.1.so.0", RTLD_NOW | RTLD_LOCAL);
    if (!lib) return FALSE;
#define WK_BIND(name) if (!(wk.name = dlsym(lib, "webkit_" #name))) return FALSE;
    TESSERA_WEBKIT_API(WK_BIND)
#undef WK_BIND
    wk.to_string = dlsym(lib, "jsc_value_to_string");
    wk.to_boolean = dlsym(lib, "jsc_value_to_boolean");
    return wk.to_string && wk.to_boolean;
}
#undef TESSERA_WEBKIT_API
