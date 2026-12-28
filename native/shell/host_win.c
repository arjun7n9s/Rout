// What Blood's UI library doesn't do yet on Windows: a WebView2 inside the window, another app's window docked in it,
// and a panel window that belongs to the main one. Everything runs on the UI thread.
//
// The library doesn't hand out its window handles, so a hook on this thread picks its windows up as they're created.
#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <objbase.h>
#include <shellapi.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "WebView2.h"

#define UI_CLASS L"BloodUiWindowClass"
#define PANEL_TITLE L"Rout panel"
#define SLOT_CLASS L"RoutNativeSlot"
#define MAX_URL 2048

typedef HRESULT(STDAPICALLTYPE *CreateEnvironment)(PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions *,
                                                   ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *);

static struct {
    HHOOK watch;
    HWND main, panel, web_slot, app_slot;
    // Automated runs: off-screen, and whoever had the keyboard gets it straight back.
    bool quiet;
    HWND before;
    // The slot, as distances from the window's sides, and the panel's place in it (96 dpi units).
    int left, top, right, bottom;
    int panel_x, panel_y;
    int show; // 0 nothing, 1 the web page, 2 the docked app
    ICoreWebView2Controller *controller;
    ICoreWebView2 *web;
    bool web_asked;
    wchar_t url[MAX_URL], data[MAX_PATH];
    // The docked window as it was, to give it back that way.
    HWND docked;
    LONG_PTR style, ex_style;
    RECT place;
    bool maximized;
} host;

static int scaled(int value) {
    UINT dpi = host.main ? GetDpiForWindow(host.main) : 96;
    return MulDiv(value, (int)dpi, 96);
}

static void to_wide(const uint8_t *text, size_t len, wchar_t *out, int cap) {
    int n = len ? MultiByteToWideChar(CP_UTF8, 0, (const char *)text, (int)len, out, cap - 1) : 0;
    out[n > 0 ? n : 0] = 0;
}

// ---------------------------------------------------------------- where things go

static void layout(void) {
    if (!host.main || !host.web_slot) return;
    RECT client;
    GetClientRect(host.main, &client);
    int x = scaled(host.left), y = scaled(host.top);
    int w = client.right - x - scaled(host.right), h = client.bottom - y - scaled(host.bottom);
    if (w < 1 || h < 1) return;
    SetWindowPos(host.web_slot, NULL, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
    SetWindowPos(host.app_slot, NULL, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
    ShowWindow(host.web_slot, host.show == 1 ? SW_SHOWNA : SW_HIDE);
    ShowWindow(host.app_slot, host.show == 2 ? SW_SHOWNA : SW_HIDE);
    if (host.controller) {
        RECT bounds = {0, 0, w, h};
        ICoreWebView2Controller_put_Bounds(host.controller, bounds);
        ICoreWebView2Controller_put_IsVisible(host.controller, host.show == 1);
    }
    if (host.docked) SetWindowPos(host.docked, NULL, 0, 0, w, h, SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
}

static void place_panel(void) {
    if (!host.main || !host.panel) return;
    POINT at = {scaled(host.panel_x), scaled(host.panel_y)};
    ClientToScreen(host.main, &at);
    SetWindowPos(host.panel, NULL, at.x, at.y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
}

// ---------------------------------------------------------------- docking

static void undock(void) {
    HWND window = host.docked;
    host.docked = NULL;
    if (!window || !IsWindow(window)) return;
    ShowWindow(window, SW_HIDE);
    SetParent(window, NULL);
    SetWindowLongPtrW(window, GWL_STYLE, host.style);
    SetWindowLongPtrW(window, GWL_EXSTYLE, host.ex_style);
    SetWindowPos(window, NULL, host.place.left, host.place.top, host.place.right - host.place.left, host.place.bottom - host.place.top,
                 SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
    if (host.maximized) ShowWindow(window, SW_SHOWMAXIMIZED);
}

static LRESULT CALLBACK main_proc(HWND window, UINT message, WPARAM wp, LPARAM lp, UINT_PTR id, DWORD_PTR data) {
    (void)id;
    (void)data;
    if (message == WM_WINDOWPOSCHANGING && host.quiet) {
        WINDOWPOS *pos = (WINDOWPOS *)lp;
        pos->x = -4000;
        pos->y = 60;
        pos->flags = (pos->flags & ~(UINT)SWP_NOMOVE) | SWP_NOACTIVATE;
    }
    if (message == WM_CLOSE || message == WM_DESTROY) undock(); // before Windows would take it down along with ours
    LRESULT result = DefSubclassProc(window, message, wp, lp);
    if (message == WM_ACTIVATE && LOWORD(wp) != WA_INACTIVE && host.quiet && host.before) SetForegroundWindow(host.before);
    if (message == WM_WINDOWPOSCHANGED || message == WM_DPICHANGED) {
        layout();
        place_panel();
        if (host.controller) ICoreWebView2Controller_NotifyParentWindowPositionChanged(host.controller);
    }
    return result;
}

static void adopt_main(HWND window) {
    host.main = window;
    SetWindowSubclass(window, main_proc, 1, 0);
    WNDCLASSW slot = {.lpfnWndProc = DefWindowProcW,
                      .hInstance = GetModuleHandleW(NULL),
                      .hCursor = LoadCursorW(NULL, IDC_ARROW),
                      .hbrBackground = CreateSolidBrush(RGB(14, 17, 17)),
                      .lpszClassName = SLOT_CLASS};
    RegisterClassW(&slot);
    host.web_slot = CreateWindowExW(0, SLOT_CLASS, L"", WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, 0, 0, 1, 1, window, NULL, slot.hInstance, NULL);
    // The UI library's window is composed by the GPU and has no surface that classic windows could draw on. A layered
    // child has one of its own, so apps of every kind show up inside it. What the library draws goes on top of both
    // slots, which is why main.blood leaves that part of the window transparent.
    host.app_slot = CreateWindowExW(WS_EX_LAYERED, SLOT_CLASS, L"", WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, 0, 0, 1, 1, window, NULL, slot.hInstance, NULL);
    if (host.app_slot) SetLayeredWindowAttributes(host.app_slot, 0, 255, LWA_ALPHA);
}

static LRESULT CALLBACK on_message(int code, WPARAM wp, LPARAM lp) {
    const CWPRETSTRUCT *seen = (const CWPRETSTRUCT *)lp;
    if (code == HC_ACTION && seen->message == WM_CREATE) {
        wchar_t name[64], title[64];
        GetClassNameW(seen->hwnd, name, 64);
        GetWindowTextW(seen->hwnd, title, 64);
        if (!wcscmp(name, UI_CLASS)) {
            if (!wcscmp(title, PANEL_TITLE)) {
                host.panel = seen->hwnd;
            } else if (!host.main) {
                adopt_main(seen->hwnd);
            }
        }
    }
    // The panel floats above our window, not above everyone's.
    if (code == HC_ACTION && seen->hwnd == host.panel && seen->message == WM_SHOWWINDOW && seen->wParam && host.main) {
        SetWindowLongPtrW(host.panel, GWLP_HWNDPARENT, (LONG_PTR)host.main);
        SetWindowPos(host.panel, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        place_panel();
    }
    return CallNextHookEx(NULL, code, wp, lp);
}

// ---------------------------------------------------------------- the web page

static void navigate(void) {
    if (host.web && host.url[0]) ICoreWebView2_Navigate(host.web, host.url);
}

static HRESULT STDMETHODCALLTYPE controller_done(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler *self, HRESULT result, ICoreWebView2Controller *controller) {
    (void)self;
    if (FAILED(result) || !controller) return S_OK;
    ICoreWebView2Controller_AddRef(controller);
    host.controller = controller;
    ICoreWebView2Controller_get_CoreWebView2(controller, &host.web);
    layout();
    navigate();
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE controller_query(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler *self, REFIID iid, void **out) {
    if (!IsEqualIID(iid, &IID_IUnknown) && !IsEqualIID(iid, &IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler)) {
        *out = NULL;
        return E_NOINTERFACE;
    }
    *out = self;
    return S_OK;
}
static ULONG STDMETHODCALLTYPE controller_ref(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler *self) {
    (void)self;
    return 1; // it lives as long as the program
}
static ICoreWebView2CreateCoreWebView2ControllerCompletedHandlerVtbl controller_calls = {controller_query, controller_ref, controller_ref, controller_done};
static ICoreWebView2CreateCoreWebView2ControllerCompletedHandler controller_handler = {&controller_calls};

static HRESULT STDMETHODCALLTYPE environment_done(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *self, HRESULT result, ICoreWebView2Environment *environment) {
    (void)self;
    if (SUCCEEDED(result) && environment) ICoreWebView2Environment_CreateCoreWebView2Controller(environment, host.web_slot, &controller_handler);
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE environment_query(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *self, REFIID iid, void **out) {
    if (!IsEqualIID(iid, &IID_IUnknown) && !IsEqualIID(iid, &IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler)) {
        *out = NULL;
        return E_NOINTERFACE;
    }
    *out = self;
    return S_OK;
}
static ULONG STDMETHODCALLTYPE environment_ref(ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *self) {
    (void)self;
    return 1;
}
static ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandlerVtbl environment_calls = {environment_query, environment_ref, environment_ref, environment_done};
static ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler environment_handler = {&environment_calls};

// ---------------------------------------------------------------- what Blood calls

// Before the window opens. `data` is where the web pages keep their cookies and cache.
void rout_host_start(bool quiet, const uint8_t *data, size_t data_len) {
    host.quiet = quiet;
    host.before = GetForegroundWindow();
    to_wide(data, data_len, host.data, MAX_PATH);
    OleInitialize(NULL);
    host.watch = SetWindowsHookExW(WH_CALLWNDPROCRET, on_message, NULL, GetCurrentThreadId());
}

void rout_host_slot(int32_t left, int32_t top, int32_t right, int32_t bottom) {
    host.left = left;
    host.top = top;
    host.right = right;
    host.bottom = bottom;
    layout();
}

void rout_host_panel(int32_t x, int32_t y) {
    host.panel_x = x;
    host.panel_y = y;
    place_panel();
}

void rout_host_show(int32_t what) {
    host.show = what;
    layout();
}

bool rout_host_web(const uint8_t *url, size_t len) {
    to_wide(url, len, host.url, MAX_URL);
    host.show = 1;
    layout();
    if (host.web) {
        navigate();
        return true;
    }
    if (host.web_asked) return true;
    HMODULE loader = LoadLibraryW(L"WebView2Loader.dll");
    CreateEnvironment create = loader ? (CreateEnvironment)(void *)GetProcAddress(loader, "CreateCoreWebView2EnvironmentWithOptions") : NULL;
    host.web_asked = create && SUCCEEDED(create(NULL, host.data[0] ? host.data : NULL, NULL, &environment_handler));
    return host.web_asked;
}

bool rout_host_dock(uint64_t handle) {
    HWND window = (HWND)(uintptr_t)handle;
    if (!host.app_slot || !IsWindow(window) || window == host.docked) return false;
    undock();
    host.style = GetWindowLongPtrW(window, GWL_STYLE);
    host.ex_style = GetWindowLongPtrW(window, GWL_EXSTYLE);
    host.maximized = IsZoomed(window);
    if (IsIconic(window) || host.maximized) ShowWindow(window, SW_SHOWNOACTIVATE);
    GetWindowRect(window, &host.place);
    // Styles first, then the parent: the order SetParent's documentation asks for.
    LONG_PTR child = (host.style & ~(LONG_PTR)(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)) | WS_CHILD | WS_CLIPSIBLINGS;
    SetWindowLongPtrW(window, GWL_STYLE, child);
    if (!SetParent(window, host.app_slot)) {
        SetWindowLongPtrW(window, GWL_STYLE, host.style);
        return false;
    }
    host.docked = window;
    host.show = 2;
    SetWindowPos(window, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    layout();
    return true;
}

void rout_host_undock(void) {
    undock();
}

typedef struct {
    uint8_t *out;
    size_t cap, used;
} Listing;

static BOOL CALLBACK list_window(HWND window, LPARAM lp) {
    Listing *list = (Listing *)lp;
    wchar_t title[160];
    DWORD pid = 0;
    BOOL cloaked = FALSE;
    GetWindowThreadProcessId(window, &pid);
    DwmGetWindowAttribute(window, DWMWA_CLOAKED, &cloaked, sizeof cloaked);
    if (!IsWindowVisible(window) || cloaked || pid == GetCurrentProcessId() || GetWindow(window, GW_OWNER) ||
        (GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) || !GetWindowTextW(window, title, 160) || !wcscmp(title, L"Program Manager"))
        return TRUE;
    char line[700];
    int head = wsprintfA(line, "%I64u ", (unsigned __int64)(uintptr_t)window);
    int text = WideCharToMultiByte(CP_UTF8, 0, title, -1, line + head, (int)sizeof line - head - 1, NULL, NULL);
    if (text <= 0) return TRUE;
    size_t len = (size_t)(head + text - 1);
    line[len++] = '\n';
    if (list->used + len > list->cap) return FALSE;
    memcpy(list->out + list->used, line, len);
    list->used += len;
    return TRUE;
}

// Open windows that could be docked, one per line: the handle, a space, the title.
uint64_t rout_host_windows(uint8_t *out, size_t cap) {
    Listing list = {out, cap, 0};
    EnumWindows(list_window, (LPARAM)&list);
    return list.used;
}
