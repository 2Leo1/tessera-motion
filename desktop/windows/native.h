#pragma once

#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <dwmapi.h>
#include <ole2.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shobjidl.h>
#include <wrl.h>
#include <WebView2.h>
#include <algorithm>
#include <filesystem>
#include <fstream>
#include <string>
#include <string_view>
#include <vector>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
namespace fs = std::filesystem;

namespace native {
constexpr auto title = L"Tessera Studio";

struct Text {
    LPWSTR value = nullptr;
    Text() = default;
    Text(const Text&) = delete;
    Text& operator=(const Text&) = delete;
    ~Text() { CoTaskMemFree(value); }
    const wchar_t* get() const { return value ? value : L""; }
};

inline bool russian() {
    return PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_RUSSIAN;
}

inline fs::path applicationDirectory() {
    std::wstring path(32768, L'\0');
    DWORD n = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    if (n == 0 || n >= path.size()) return {};
    path.resize(n);
    return fs::path(path).parent_path();
}

inline fs::path localProfile() {
    Text where;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &where.value))) return {};
    return fs::path(where.get()) / L"Tessera" / L"Studio" / L"WebView2";
}

inline bool readPage(const fs::path& file, std::vector<BYTE>& bytes) {
    std::ifstream input(file, std::ios::binary | std::ios::ate);
    const std::streamoff n = input.tellg();
    if (n <= 0 || n > 64 * 1024 * 1024) return false;
    bytes.resize(static_cast<size_t>(n));
    return !!input.seekg(0).read(reinterpret_cast<char*>(bytes.data()), n);
}

inline bool outputType(const std::wstring& extension) {
    for (auto allowed : {L".tessera", L".obj", L".png", L".gif", L".zip", L".webm",
                         L".mp4", L".html"}) {
        if (!_wcsicmp(extension.c_str(), allowed)) return true;
    }
    return false;
}

// Only the user's chosen absolute path leaves this function. Ignore the
// directory from WebView's suggested path. A title like "D:\foo"
// must never influence the location or extension of a save.
inline HRESULT chooseFile(HWND owner, const fs::path& name, fs::path& selected) {
    const auto suffix = name.extension().wstring();
    if (!outputType(suffix)) return E_INVALIDARG;
    const auto pattern = L"*" + suffix;
    COMDLG_FILTERSPEC filter{pattern.c_str(), pattern.c_str()};
    ComPtr<IFileSaveDialog> dialog;
    HRESULT hr = CoCreateInstance(CLSID_FileSaveDialog, nullptr, CLSCTX_INPROC_SERVER,
                                  IID_PPV_ARGS(&dialog));
    if (FAILED(hr)) return hr;
    DWORD options = 0;
    hr = dialog->GetOptions(&options);
    if (SUCCEEDED(hr)) hr = dialog->SetOptions(options | FOS_FORCEFILESYSTEM |
        FOS_PATHMUSTEXIST | FOS_OVERWRITEPROMPT | FOS_NOREADONLYRETURN | FOS_STRICTFILETYPES);
    if (SUCCEEDED(hr)) hr = dialog->SetFileTypes(1, &filter);
    if (SUCCEEDED(hr)) hr = dialog->SetDefaultExtension(suffix.c_str() + 1);
    if (SUCCEEDED(hr)) hr = dialog->SetFileName(name.filename().c_str());
    if (SUCCEEDED(hr)) hr = dialog->Show(owner);
    ComPtr<IShellItem> item;
    if (SUCCEEDED(hr)) hr = dialog->GetResult(&item);
    Text result;
    if (SUCCEEDED(hr)) hr = item->GetDisplayName(SIGDN_FILESYSPATH, &result.value);
    if (FAILED(hr)) return hr;
    selected = result.get();
    return selected.is_absolute() && !_wcsicmp(selected.extension().c_str(), suffix.c_str())
        ? S_OK : E_INVALIDARG;
}

inline void showError(HWND owner, const wchar_t* english, const wchar_t* localized) {
    MessageBoxW(owner, russian() ? localized : english, title, MB_ICONWARNING | MB_OK);
}
}
