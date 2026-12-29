// What Blood's UI library doesn't do yet on Windows: a window without the system's frame, a WebView2 inside it, and
// other apps' windows docked in it. Everything runs on the UI thread.
//
// The library doesn't hand out its window handle, so a hook on this thread picks the window up as it's created.
#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <objbase.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <windowsx.h>
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "WebView2.h"

void shelf_start(HWND window, bool silent);
void shelf_stop(void);
void shelf_pointer(int x, int y);

#define UI_CLASS L"BloodUiWindowClass"
#define SLOT_CLASS L"RoutNativeSlot"
#define MAX_URL 4097
#define MAX_RECTS 48
#define MAX_DOCKS 12

typedef HRESULT(STDAPICALLTYPE *CreateEnvironment)(PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions *,
                                                   ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *);

typedef struct {
    float x, y, w, h;
} Area;

typedef struct {
    Area at;
    float radius;
} Cover;

typedef struct {
    HWND slot, window;
    LONG_PTR style, extended;
    RECT place;
    bool maximized;
    Area at;
} DockSlot;

static DockSlot slots[MAX_DOCKS];

static struct {
    HHOOK watch;
    HWND main, web_slot;
    // Automated runs: off-screen, and whoever had the keyboard gets it straight back.
    bool quiet;
    HWND before, test_window;
    // Where the page and the docked app go; nothing shows while the width is 0 (96 dpi units, like everything here).
    Area web_at;
    // What moves the window when it's dragged, and what's drawn over the slots and wants the mouse for itself.
    Area drags[MAX_RECTS], dividers[MAX_RECTS];
    Cover covers[MAX_RECTS];
    POINT test_pointer;
    bool test_moved, test_alt;
    size_t drag_count, cover_count, divider_count;
    ICoreWebView2Controller *controller;
    ICoreWebView2 *web;
    bool web_asked;
    // A player on the page wanted Widevine and got nothing, says the page's watcher.
    bool hint;
    wchar_t url[MAX_URL], data[MAX_PATH];
    // The sidebar that hides at the left edge: where it comes out to, whether it's out, whether it should be.
    Area drawer;
    bool drawer_out, drawer_wanted;
    UINT_PTR drawer_timer;
    bool close_apps, dirty, busy;
} host;

static float scale(void) {
    return (float)(host.main ? GetDpiForWindow(host.main) : 96) / 96.0f;
}

static RECT pixels(Area at) {
    float s = scale();
    return (RECT){(LONG)(at.x * s + 0.5f), (LONG)(at.y * s + 0.5f), (LONG)((at.x + at.w) * s + 0.5f), (LONG)((at.y + at.h) * s + 0.5f)};
}

static void to_wide(const uint8_t *text, size_t len, wchar_t *out, int cap) {
    int n = len ? MultiByteToWideChar(CP_UTF8, 0, (const char *)text, (int)len, out, cap - 1) : 0;
    out[n > 0 ? n : 0] = 0;
}

// ---------------------------------------------------------------- where things go

/// A slot without the parts that something of Rout's is drawn over. What's cut out doesn't get the mouse: the window
/// underneath does, and that's the one the interface lives in.
static void cut(HWND slot, RECT at) {
    HRGN shape = CreateRectRgn(0, 0, at.right - at.left, at.bottom - at.top);
    bool any = false;
    for (size_t i = 0; i < host.cover_count; i++) {
        Cover panel = host.covers[i];
        RECT cover = pixels(panel.at), both;
        // Keep the antialiased border over the page. Round the actual panel, not the intersection with the slot.
        InflateRect(&cover, -1, -1);
        if (!IntersectRect(&both, &cover, &at)) continue;
        OffsetRect(&cover, -at.left, -at.top);
        int diameter = (int)(2 * panel.radius * scale() + 0.5f);
        HRGN hole = CreateRoundRectRgn(cover.left, cover.top, cover.right + 1, cover.bottom + 1, diameter, diameter);
        if (!hole) continue;
        CombineRgn(shape, shape, hole, RGN_DIFF);
        DeleteObject(hole);
        any = true;
    }
    // Windows owns the region from here on.
    if (any) {
        SetWindowRgn(slot, shape, TRUE);
    } else {
        SetWindowRgn(slot, NULL, TRUE);
        DeleteObject(shape);
    }
}

static void put(HWND slot, Area where) {
    bool shown = where.w > 0;
    if (shown) {
        RECT at = pixels(where);
        SetWindowPos(slot, NULL, at.left, at.top, at.right - at.left, at.bottom - at.top, SWP_NOZORDER | SWP_NOACTIVATE);
        cut(slot, at);
    }
    ShowWindow(slot, shown ? SW_SHOWNA : SW_HIDE);
}

static void layout(void) {
    if (!host.main || !host.web_slot) return;
    put(host.web_slot, host.web_at);
    if (host.controller) {
        RECT at = pixels(host.web_at), bounds = {0, 0, at.right - at.left, at.bottom - at.top};
        if (host.web_at.w > 0) ICoreWebView2Controller_put_Bounds(host.controller, bounds);
        ICoreWebView2Controller_put_IsVisible(host.controller, host.web_at.w > 0);
    }
    for (size_t i = 0; i < MAX_DOCKS; ++i) {
        DockSlot *dock = &slots[i];
        if (!dock->slot) continue;
        if (dock->at.w <= 0 && !host.quiet && GetForegroundWindow() == host.main && IsChild(dock->slot, GetFocus())) SetFocus(host.main);
        put(dock->slot, dock->at);
        if (!dock->window || dock->at.w <= 0 || GetParent(dock->window) != dock->slot) continue;
        RECT at = pixels(dock->at);
        SetWindowPos(dock->window, NULL, 0, 0, at.right - at.left, at.bottom - at.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        RedrawWindow(dock->window, NULL, NULL, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN);
    }
}

static bool give_back(DockSlot *dock, bool close_app) {
    if (!dock->slot) return true;
    HWND window = dock->window;
    if (window && IsWindow(window) && GetParent(window) == dock->slot) {
        // Never destroy a slot that still owns someone else's window.
        if (!SetParent(window, NULL)) return false;
        SetWindowLongPtrW(window, GWL_STYLE, dock->style);
        SetWindowLongPtrW(window, GWL_EXSTYLE, dock->extended);
        SetWindowPos(window, NULL, dock->place.left, dock->place.top, dock->place.right - dock->place.left, dock->place.bottom - dock->place.top,
                     SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        if (dock->maximized) ShowWindowAsync(window, SW_SHOWMAXIMIZED);
        if (close_app) PostMessageW(window, WM_CLOSE, 0, 0);
    }
    DestroyWindow(dock->slot);
    *dock = (DockSlot){0};
    return true;
}

// ---------------------------------------------------------------- the window's own frame

/// Windows keeps the shadow, the round corners, snapping and resizing; the title bar and the edges are Rout's to draw.
static LRESULT frame_hit(HWND window, LPARAM lp) {
    POINT at = {GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
    ScreenToClient(window, &at);
    RECT client;
    GetClientRect(window, &client);
    if (!IsZoomed(window)) {
        // Use the full margin, not just the last few pixels. A corner extends along both edges.
        UINT dpi = GetDpiForWindow(window);
        LONG edge = GetSystemMetricsForDpi(SM_CXSIZEFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi);
        if (edge < MulDiv(8, dpi, 96)) edge = MulDiv(8, dpi, 96);
        LONG corner = 2 * edge;
        bool left = at.x < edge, right = at.x >= client.right - edge;
        bool top = at.y < edge, bottom = at.y >= client.bottom - edge;
        if (top || bottom) {
            if (at.x < corner) return top ? HTTOPLEFT : HTBOTTOMLEFT;
            if (at.x >= client.right - corner) return top ? HTTOPRIGHT : HTBOTTOMRIGHT;
            return top ? HTTOP : HTBOTTOM;
        }
        if (left || right) {
            if (at.y < corner) return left ? HTTOPLEFT : HTTOPRIGHT;
            if (at.y >= client.bottom - corner) return left ? HTBOTTOMLEFT : HTBOTTOMRIGHT;
        }
        if (left) return HTLEFT;
        if (right) return HTRIGHT;
    }
    for (size_t i = 0; i < host.drag_count; i++) {
        RECT drag = pixels(host.drags[i]);
        if (PtInRect(&drag, at)) return HTCAPTION;
    }
    return HTCLIENT;
}

static LRESULT CALLBACK main_proc(HWND window, UINT message, WPARAM wp, LPARAM lp, UINT_PTR id, DWORD_PTR data) {
    (void)id;
    (void)data;
    if (message == WM_NCCALCSIZE && wp) {
        // A maximized window hangs over the screen's edges by the width of the frame it no longer has.
        if (IsZoomed(window)) {
            UINT dpi = GetDpiForWindow(window);
            int frame = GetSystemMetricsForDpi(SM_CXFRAME, dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi);
            InflateRect(&((NCCALCSIZE_PARAMS *)lp)->rgrc[0], -frame, -frame);
        }
        return 0;
    }
    // Coming back from another app's child window should also bring the keyboard back to Rout.
    if (message == WM_LBUTTONDOWN && !host.quiet && GetForegroundWindow() == window && GetFocus() != window) SetFocus(window);
    if (message == WM_PARENTNOTIFY && LOWORD(wp) == WM_LBUTTONDOWN && !host.quiet && GetForegroundWindow() == window) {
        // Clicking a child doesn't activate a new top-level window. Give its app the keyboard, not the previous pane.
        POINT at = {GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
        for (size_t i = 0; i < MAX_DOCKS; ++i) {
            DockSlot *dock = &slots[i];
            if (!dock->window || !IsWindowVisible(dock->slot) || GetParent(dock->window) != dock->slot) continue;
            RECT bounds = pixels(dock->at);
            if (!PtInRect(&bounds, at)) continue;
            if (!IsChild(dock->slot, GetFocus())) SetFocus(dock->window);
            break;
        }
    }
    if (host.quiet && wp == VK_MENU && (message == WM_SYSKEYDOWN || message == WM_SYSKEYUP)) {
        host.test_alt = message == WM_SYSKEYDOWN;
        return 0;
    }
    if (host.quiet && message == WM_MOUSEMOVE) {
        host.test_pointer = (POINT){GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
        host.test_moved = true;
        shelf_pointer(host.test_pointer.x, host.test_pointer.y);
    }
    if (message == WM_NCHITTEST) return frame_hit(window, lp);
    if (message == WM_SETCURSOR && (HWND)wp == window && LOWORD(lp) == HTCLIENT) {
        POINT at;
        GetCursorPos(&at);
        ScreenToClient(window, &at);
        for (size_t i = 0; i < host.cover_count; ++i) {
            RECT cover = pixels(host.covers[i].at);
            if (PtInRect(&cover, at)) return DefSubclassProc(window, message, wp, lp);
        }
        for (size_t i = 0; i < host.divider_count; ++i) {
            Area bar = host.dividers[i];
            RECT r = pixels(bar);
            if (!PtInRect(&r, at)) continue;
            SetCursor(LoadCursorW(NULL, bar.w > bar.h ? IDC_SIZENS : IDC_SIZEWE));
            return TRUE;
        }
    }
    if (message == WM_WINDOWPOSCHANGING && host.quiet) {
        WINDOWPOS *pos = (WINDOWPOS *)lp;
        pos->x = -4000;
        pos->y = 60;
        pos->flags = (pos->flags & ~(UINT)SWP_NOMOVE) | SWP_NOACTIVATE;
    }
    if (message == WM_CLOSE && !host.quiet && (host.dirty || host.busy)) {
        const wchar_t *warning = host.dirty && host.busy ? L"Discard unsaved edits and stop working agents?" :
                                 host.dirty ? L"Discard your unsaved edits and quit?" : L"Stop working agents and quit?";
        if (MessageBoxW(window, warning, L"Quit Rout", MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2) != IDYES) return 0;
    }
    if (message == WM_DESTROY) shelf_stop();
    if (message == WM_CLOSE || message == WM_DESTROY) {
        for (size_t i = 0; i < MAX_DOCKS; ++i) {
            if (!give_back(&slots[i], host.close_apps) && message == WM_CLOSE) return 0;
        }
    }
    LRESULT result = DefSubclassProc(window, message, wp, lp);
    if (message == WM_ACTIVATE && LOWORD(wp) != WA_INACTIVE && host.quiet && host.before) SetForegroundWindow(host.before);
    if (message == WM_WINDOWPOSCHANGED || message == WM_DPICHANGED) {
        layout();
        if (host.controller) ICoreWebView2Controller_NotifyParentWindowPositionChanged(host.controller);
    }
    return result;
}

static void adopt_main(HWND window) {
    host.main = window;
    shelf_start(window, host.quiet);
    SetWindowSubclass(window, main_proc, 1, 0);
    // Asks for WM_NCCALCSIZE again, now that it comes here first.
    SetWindowPos(window, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    WNDCLASSW slot = {.lpfnWndProc = DefWindowProcW,
                      .hInstance = GetModuleHandleW(NULL),
                      .hCursor = LoadCursorW(NULL, IDC_ARROW),
                      .hbrBackground = CreateSolidBrush(RGB(14, 17, 17)),
                      .lpszClassName = SLOT_CLASS};
    RegisterClassW(&slot);
    host.web_slot = CreateWindowExW(0, SLOT_CLASS, L"", WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, 0, 0, 1, 1, window, NULL, slot.hInstance, NULL);
}

static LRESULT CALLBACK on_message(int code, WPARAM wp, LPARAM lp) {
    const CWPRETSTRUCT *seen = (const CWPRETSTRUCT *)lp;
    if (code == HC_ACTION && seen->message == WM_CREATE) {
        wchar_t name[64];
        GetClassNameW(seen->hwnd, name, 64);
        if (!wcscmp(name, UI_CLASS) && !host.main) adopt_main(seen->hwnd);
    }
    return CallNextHookEx(NULL, code, wp, lp);
}

// ---------------------------------------------------------------- the web page

static void navigate(void) {
    if (host.web && host.url[0]) ICoreWebView2_Navigate(host.web, host.url);
}

// The watcher Rout's own tabs use too (resources/media-hint). It notices a player that asked for Widevine and got
// nothing while you're trying to watch, and says one of two fixed words. A page could say them as well, and all
// that happens then is a suggestion showing up or going away.
static HRESULT STDMETHODCALLTYPE message_done(ICoreWebView2WebMessageReceivedEventHandler *self, ICoreWebView2 *sender, ICoreWebView2WebMessageReceivedEventArgs *args) {
    (void)self;
    (void)sender;
    LPWSTR text = NULL;
    if (SUCCEEDED(ICoreWebView2WebMessageReceivedEventArgs_TryGetWebMessageAsString(args, &text)) && text) {
        if (!wcscmp(text, L"rout:widevine-unavailable")) host.hint = true;
        if (!wcscmp(text, L"rout:widevine-clear")) host.hint = false;
    }
    CoTaskMemFree(text);
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE message_query(ICoreWebView2WebMessageReceivedEventHandler *self, REFIID iid, void **out) {
    if (!IsEqualIID(iid, &IID_IUnknown) && !IsEqualIID(iid, &IID_ICoreWebView2WebMessageReceivedEventHandler)) {
        *out = NULL;
        return E_NOINTERFACE;
    }
    *out = self;
    return S_OK;
}
static ULONG STDMETHODCALLTYPE message_ref(ICoreWebView2WebMessageReceivedEventHandler *self) {
    (void)self;
    return 1;
}
static ICoreWebView2WebMessageReceivedEventHandlerVtbl message_calls = {message_query, message_ref, message_ref, message_done};
static ICoreWebView2WebMessageReceivedEventHandler message_handler = {&message_calls};

/// Another page: whatever the last one wanted is over.
static HRESULT STDMETHODCALLTYPE starting_done(ICoreWebView2NavigationStartingEventHandler *self, ICoreWebView2 *sender, ICoreWebView2NavigationStartingEventArgs *args) {
    (void)self;
    (void)sender;
    (void)args;
    host.hint = false;
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE starting_query(ICoreWebView2NavigationStartingEventHandler *self, REFIID iid, void **out) {
    if (!IsEqualIID(iid, &IID_IUnknown) && !IsEqualIID(iid, &IID_ICoreWebView2NavigationStartingEventHandler)) {
        *out = NULL;
        return E_NOINTERFACE;
    }
    *out = self;
    return S_OK;
}
static ULONG STDMETHODCALLTYPE starting_ref(ICoreWebView2NavigationStartingEventHandler *self) {
    (void)self;
    return 1;
}
static ICoreWebView2NavigationStartingEventHandlerVtbl starting_calls = {starting_query, starting_ref, starting_ref, starting_done};
static ICoreWebView2NavigationStartingEventHandler starting_handler = {&starting_calls};

/// assets\media-hint.js next to the program, as the wide text WebView2 takes. NULL when it isn't there.
static wchar_t *hint_script(void) {
    wchar_t path[MAX_PATH * 4];
    DWORD len = GetModuleFileNameW(NULL, path, MAX_PATH * 4);
    while (len && path[len - 1] != L'\\') len--;
    if (!len || len + 24 >= MAX_PATH * 4) return NULL;
    wcscpy_s(path + len, MAX_PATH * 4 - len, L"assets\\media-hint.js");
    HANDLE file = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (file == INVALID_HANDLE_VALUE) return NULL;
    LARGE_INTEGER size = {0};
    char *bytes = NULL;
    wchar_t *text = NULL;
    DWORD read = 0;
    if (GetFileSizeEx(file, &size) && size.QuadPart > 0 && size.QuadPart < 256 * 1024 &&
        (bytes = (char *)HeapAlloc(GetProcessHeap(), 0, (size_t)size.QuadPart)) &&
        ReadFile(file, bytes, (DWORD)size.QuadPart, &read, NULL) && read == (DWORD)size.QuadPart) {
        int wide = MultiByteToWideChar(CP_UTF8, 0, bytes, (int)read, NULL, 0);
        text = wide > 0 ? (wchar_t *)HeapAlloc(GetProcessHeap(), 0, ((size_t)wide + 1) * sizeof(wchar_t)) : NULL;
        if (text) {
            MultiByteToWideChar(CP_UTF8, 0, bytes, (int)read, text, wide);
            text[wide] = 0;
        }
    }
    if (bytes) HeapFree(GetProcessHeap(), 0, bytes);
    CloseHandle(file);
    return text;
}

static HRESULT STDMETHODCALLTYPE controller_done(ICoreWebView2CreateCoreWebView2ControllerCompletedHandler *self, HRESULT result, ICoreWebView2Controller *controller) {
    (void)self;
    if (FAILED(result) || !controller) return S_OK;
    ICoreWebView2Controller_AddRef(controller);
    host.controller = controller;
    ICoreWebView2Controller_get_CoreWebView2(controller, &host.web);
    EventRegistrationToken token;
    ICoreWebView2_add_WebMessageReceived(host.web, &message_handler, &token);
    ICoreWebView2_add_NavigationStarting(host.web, &starting_handler, &token);
    wchar_t *script = hint_script();
    if (script) {
        ICoreWebView2_AddScriptToExecuteOnDocumentCreated(host.web, script, NULL);
        HeapFree(GetProcessHeap(), 0, script);
    }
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
void rout_host_start(bool quiet, const uint8_t *data, size_t data_len, uint64_t test_window) {
    host.quiet = quiet;
    if (quiet) host.test_window = (HWND)(uintptr_t)test_window;
    host.before = GetForegroundWindow();
    to_wide(data, data_len, host.data, MAX_PATH);
    host.watch = SetWindowsHookExW(WH_CALLWNDPROCRET, on_message, NULL, GetCurrentThreadId());
}

/// Four numbers to an area. A cover adds the corner radius of the panel on top.
void rout_host_place(const float *web, size_t web_len, const float *app, size_t app_len, const float *drags, size_t drags_len,
                     const float *covers, size_t covers_len, const float *dividers, size_t dividers_len) {
    Area web_at = web_len >= 4 ? *(const Area *)web : (Area){0};
    Area apps[MAX_DOCKS] = {0};
    for (size_t j = 0; j + 4 < app_len; j += 5) {
        size_t slot = (size_t)app[j];
        if (slot < MAX_DOCKS) memcpy(&apps[slot], app + j + 1, sizeof(Area));
    }
    host.drag_count = min(drags_len / 4, MAX_RECTS);
    if (host.drag_count) memcpy(host.drags, drags, host.drag_count * sizeof(Area));
    host.divider_count = min(dividers_len / 4, MAX_RECTS);
    if (host.divider_count) memcpy(host.dividers, dividers, host.divider_count * sizeof(Area));
    size_t count = min(covers_len / 5, MAX_RECTS);
    bool moved = count != host.cover_count || (count && memcmp(covers, host.covers, count * sizeof(Cover)));
    bool changed = memcmp(&web_at, &host.web_at, sizeof web_at) != 0;
    for (size_t i = 0; i < MAX_DOCKS; ++i) {
        if (memcmp(&apps[i], &slots[i].at, sizeof(Area))) changed = true;
        slots[i].at = apps[i];
    }
    if (!changed && !moved) return;
    host.web_at = web_at;
    host.cover_count = count;
    if (count) memcpy(host.covers, covers, count * sizeof(Cover));
    if (changed) {
        layout();
    } else {
        // A drawer sliding over a child does not resize it or invalidate its entire client area.
        if (host.web_slot && web_at.w > 0) cut(host.web_slot, pixels(web_at));
        for (size_t i = 0; i < MAX_DOCKS; ++i) {
            if (slots[i].slot && slots[i].at.w > 0) cut(slots[i].slot, pixels(slots[i].at));
        }
    }
}

/// The folder this program is in.
uint64_t rout_host_folder(uint8_t *out, size_t cap) {
    wchar_t path[MAX_PATH * 4];
    DWORD len = GetModuleFileNameW(NULL, path, MAX_PATH * 4);
    while (len && path[len - 1] != L'\\') len--;
    if (len < 2) return 0;
    return (uint64_t)WideCharToMultiByte(CP_UTF8, 0, path, (int)len - 1, (char *)out, (int)cap, NULL, NULL);
}

static bool in_drawer(POINT at, Area r, bool out) {
    float x = (float)at.x / scale(), y = (float)at.y / scale(), slack = 14.0f;
    return out ? x < r.x + r.w + slack && y < r.y + r.h + slack : x < 10.0f && y > r.y && y < r.y + r.h;
}

static void CALLBACK watch_edge(HWND window, UINT message, UINT_PTR id, DWORD time) {
    (void)message;
    (void)id;
    (void)time;
    POINT at;
    if (!GetCursorPos(&at) || GetAncestor(WindowFromPoint(at), GA_ROOT) != window) at = (POINT){1 << 20, 1 << 20};
    else ScreenToClient(window, &at);
    bool wanted = in_drawer(at, host.drawer, host.drawer_out);
    if (wanted == host.drawer_wanted) return;
    host.drawer_wanted = wanted;
    // Any mouse message makes the interface look again; docked apps keep theirs to themselves.
    PostMessageW(window, WM_MOUSEMOVE, 0, MAKELPARAM(at.x, at.y));
}

/// Watches the left edge for the pointer while the sidebar hides there. Returns whether it should be out. Watching from
/// here costs nothing: the interface is only woken when the answer changes.
bool rout_host_drawer(bool hiding, float x, float y, float w, float h, bool out) {
    if (!host.main) return out;
    if (host.quiet) return hiding && (host.test_moved ? in_drawer(host.test_pointer, (Area){x, y, w, h}, out) : out);
    if (!hiding) {
        if (host.drawer_timer) KillTimer(host.main, host.drawer_timer);
        host.drawer_timer = 0;
        host.drawer_wanted = false;
        return false;
    }
    host.drawer = (Area){x, y, w, h};
    host.drawer_out = out;
    if (!host.drawer_timer) host.drawer_timer = SetTimer(host.main, 0x524F, 40, watch_edge);
    return host.drawer_wanted;
}

void rout_host_size(float w, float h) {
    float s = scale();
    if (host.main) SetWindowPos(host.main, NULL, 0, 0, (int)(w * s + 0.5f), (int)(h * s + 0.5f), SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
}

/// 0 minimizes, 1 maximizes or restores, 2 closes.
void rout_host_window(int32_t what) {
    if (!host.main) return;
    if (what == 2) {
        PostMessageW(host.main, WM_CLOSE, 0, 0);
    } else if (what == 1) {
        PostMessageW(host.main, WM_SYSCOMMAND, IsZoomed(host.main) ? SC_RESTORE : SC_MAXIMIZE, 0);
    } else {
        PostMessageW(host.main, WM_SYSCOMMAND, SC_MINIMIZE, 0);
    }
}

bool rout_host_alt(void) {
    return host.quiet ? host.test_alt : (GetKeyState(VK_MENU) & 0x8000) != 0;
}

bool rout_host_zoomed(void) {
    return host.main && IsZoomed(host.main);
}

/// Asks for attention in the taskbar, unless the window has it.
void rout_host_call(void) {
    if (!host.main || host.quiet || GetForegroundWindow() == host.main) return;
    FLASHWINFO flash = {.cbSize = sizeof flash, .hwnd = host.main, .dwFlags = FLASHW_TRAY | FLASHW_TIMERNOFG, .uCount = 3};
    FlashWindowEx(&flash);
}

// The off-screen test window never reads or replaces the Windows clipboard.
static uint8_t test_copy[65536];
static size_t copied;

bool rout_host_copy(const uint8_t *text, size_t len) {
    if (host.quiet) {
        if (!len || len > sizeof test_copy) return false;
        memcpy(test_copy, text, len);
        copied = len;
        return true;
    }
    int n = len ? MultiByteToWideChar(CP_UTF8, 0, (const char *)text, (int)len, NULL, 0) : 0;
    HGLOBAL memory = n && !host.quiet ? GlobalAlloc(GMEM_MOVEABLE, ((size_t)n + 1) * sizeof(wchar_t)) : NULL;
    if (!memory) return false;
    wchar_t *to = GlobalLock(memory);
    MultiByteToWideChar(CP_UTF8, 0, (const char *)text, (int)len, to, n);
    to[n] = 0;
    GlobalUnlock(memory);
    bool ok = OpenClipboard(host.main);
    if (ok) {
        EmptyClipboard();
        ok = SetClipboardData(CF_UNICODETEXT, memory) != NULL;
        CloseClipboard();
    }
    // The clipboard owns it only if it took it.
    if (!ok) GlobalFree(memory);
    return ok;
}

uint64_t rout_host_paste(uint8_t *out, size_t cap) {
    if (host.quiet) {
        if (copied > cap) return 0;
        memcpy(out, test_copy, copied);
        return copied;
    }
    if (!OpenClipboard(host.main)) return 0;
    HANDLE memory = GetClipboardData(CF_UNICODETEXT);
    const wchar_t *text = memory ? GlobalLock(memory) : NULL;
    size_t len = text ? wcslen(text) : 0;
    // Too much of it: as much as surely fits.
    if (len > cap / 3) len = cap / 3;
    int n = len ? WideCharToMultiByte(CP_UTF8, 0, text, (int)len, (char *)out, (int)cap, NULL, NULL) : 0;
    if (text) GlobalUnlock(memory);
    CloseClipboard();
    return n > 0 ? (uint64_t)n : 0;
}

/// Opens a terminal that runs a command and stays. The commands are Rout's own, written in agents/launch.blood.
bool rout_host_terminal(const uint8_t *command, size_t len) {
    wchar_t line[512] = L"/k ";
    if (len > 400) return false;
    to_wide(command, len, line + 3, 500);
    return (INT_PTR)ShellExecuteW(NULL, L"open", L"cmd.exe", line, NULL, SW_SHOWNORMAL) > 32;
}

/// Opens a file with whatever Windows opens it with, or shows it in Explorer.
bool rout_host_open(const uint8_t *path, size_t len, bool reveal) {
    wchar_t file[MAX_PATH * 4], line[MAX_PATH * 4 + 16] = L"/select,\"";
    if (!len || len >= MAX_PATH * 4 - 1) return false;
    to_wide(path, len, file, MAX_PATH * 4);
    if (host.quiet) return true;
    if (!reveal) return (INT_PTR)ShellExecuteW(host.main, L"open", file, NULL, NULL, SW_SHOWNORMAL) > 32;
    wcscat_s(line, MAX_PATH * 4 + 16, file);
    wcscat_s(line, MAX_PATH * 4 + 16, L"\"");
    return (INT_PTR)ShellExecuteW(host.main, L"open", L"explorer.exe", line, NULL, SW_SHOWNORMAL) > 32;
}

/// Only a deliberate click opens the system picker. Cancel is not an empty folder.
uint64_t rout_host_pick_folder(uint8_t *out, size_t cap) {
    if (host.quiet || !host.main || !cap) return 0;
    HRESULT init = OleInitialize(NULL);
    if (FAILED(init)) return 0;
    IFileOpenDialog *dialog = NULL;
    IShellItem *item = NULL;
    PWSTR path = NULL;
    int count = 0;
    if (SUCCEEDED(CoCreateInstance(&CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER,
                                   &IID_IFileOpenDialog, (void **)&dialog))) {
        FILEOPENDIALOGOPTIONS flags = 0;
        IFileOpenDialog_GetOptions(dialog, &flags);
        IFileOpenDialog_SetOptions(dialog, flags | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_DONTADDTORECENT);
        IFileOpenDialog_SetTitle(dialog, L"Add a folder to Rout");
        if (SUCCEEDED(IFileOpenDialog_Show(dialog, host.main)) && SUCCEEDED(IFileOpenDialog_GetResult(dialog, &item)) &&
            SUCCEEDED(IShellItem_GetDisplayName(item, SIGDN_FILESYSPATH, &path))) {
            count = WideCharToMultiByte(CP_UTF8, 0, path, (int)wcslen(path), (char *)out, (int)cap, NULL, NULL);
        }
    }
    CoTaskMemFree(path);
    if (item) IShellItem_Release(item);
    if (dialog) IFileOpenDialog_Release(dialog);
    OleUninitialize();
    return count > 0 ? (uint64_t)count : 0;
}

/// Whether Rout itself is running on this folder. Chromium marks the folder it keeps its data in with a window nobody
/// sees, to notice when it's started twice.
bool rout_host_taken(const uint8_t *folder, size_t len) {
    wchar_t path[MAX_PATH * 4];
    if (!len || len >= MAX_PATH * 4) return false;
    to_wide(folder, len, path, MAX_PATH * 4);
    return FindWindowExW(HWND_MESSAGE, NULL, L"Chrome_MessageWindow", path) != NULL;
}

/// 0 back, 1 forward, 2 reload.
void rout_host_go(int32_t where) {
    if (!host.web) return;
    if (where == 0) ICoreWebView2_GoBack(host.web);
    if (where == 1) ICoreWebView2_GoForward(host.web);
    if (where == 2) ICoreWebView2_Reload(host.web);
}

/// Whether to suggest another browser: see message_done.
bool rout_host_hint(void) {
    return host.web && host.hint;
}

/// The page's title and address, each on a line of its own.
uint64_t rout_host_page(uint8_t *out, size_t cap) {
    if (!host.web || !cap) return 0;
    LPWSTR title = NULL, url = NULL;
    ICoreWebView2_get_DocumentTitle(host.web, &title);
    ICoreWebView2_get_Source(host.web, &url);
    size_t used = 0;
    LPWSTR parts[2] = {title, url};
    for (int i = 0; i < 2; i++) {
        int n = parts[i] ? WideCharToMultiByte(CP_UTF8, 0, parts[i], -1, (char *)out + used, (int)(cap - used), NULL, NULL) : 0;
        if (n > 0) used += (size_t)n - 1;
        if (used + 1 < cap) out[used++] = '\n';
        CoTaskMemFree(parts[i]);
    }
    return used;
}

bool rout_http_fixture(void) { return host.quiet && host.test_window; }

bool rout_host_web(const uint8_t *url, size_t len) {
    to_wide(url, len, host.url, MAX_URL);
    if (host.web) {
        navigate();
        return true;
    }
    if (host.web_asked) return true;
    OleInitialize(NULL);
    HMODULE loader = LoadLibraryW(L"WebView2Loader.dll");
    CreateEnvironment create = loader ? (CreateEnvironment)(void *)GetProcAddress(loader, "CreateCoreWebView2EnvironmentWithOptions") : NULL;
    host.web_asked = create && SUCCEEDED(create(NULL, host.data[0] ? host.data : NULL, NULL, &environment_handler));
    return host.web_asked;
}

// Match the process, never just the end of a window title. Keep these in APPS order.
static const wchar_t *desktop_apps[][4] = {
    {L"ChatGPT.exe", L"Codex.exe"}, {L"Claude.exe"}, {L"Gemini.exe"}, {L"Grok.exe", L"Grok Bot.exe"},
    {L"Cursor.exe"}, {L"Kiro.exe"}, {L"Antigravity.exe", L"Antigravity IDE.exe"},
    {L"IBM Bob.exe", L"IBM-Bob.exe", L"Bob.exe"}, {L"Vector.exe"}
};

static bool image_name(HWND window, wchar_t *path, DWORD size) {
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (!pid || pid == GetCurrentProcessId()) return false;
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!process) return false;
    bool read = QueryFullProcessImageNameW(process, 0, path, &size);
    CloseHandle(process);
    return read;
}

int32_t rout_host_app_kind(uint64_t handle) {
    HWND window = (HWND)(uintptr_t)handle;
    wchar_t path[2048];
    if (!image_name(window, path, 2048)) return -1;
    const wchar_t *base = wcsrchr(path, L'\\');
    if (!base) return -1;
    for (int32_t i = 0; i < (int32_t)ARRAYSIZE(desktop_apps); ++i) {
        for (int j = 0; desktop_apps[i][j]; ++j) {
            if (!_wcsicmp(base + 1, desktop_apps[i][j])) return i;
        }
    }
    return -1;
}

// A folder is one argument, never a command. Use known install locations, not a program from the project or PATH.
bool rout_host_editor_start(uint64_t kind, const uint8_t *folder, size_t len) {
    if (host.quiet || kind < 4 || kind > 7 || !len || len >= 8192) return false;
    wchar_t directory[8192], args[8224];
    if (memchr(folder, 0, len)) return false;
    to_wide(folder, len, directory, ARRAYSIZE(directory));
    if (!directory[0] || directory[1] != L':' || directory[2] != L'\\' || wcspbrk(directory, L"\"\r\n")) return false;
    DWORD attr = GetFileAttributesW(directory);
    if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY)) return false;
    wcscpy_s(args, ARRAYSIZE(args), L"--new-window \"");
    wcscat_s(args, ARRAYSIZE(args), directory);
    // Avoid an escape before the closing quote for paths such as a drive root.
    if (directory[wcslen(directory) - 1] == L'\\') wcscat_s(args, ARRAYSIZE(args), L".");
    wcscat_s(args, ARRAYSIZE(args), L"\"");
    const KNOWNFOLDERID *roots[] = {&FOLDERID_LocalAppData, &FOLDERID_ProgramFiles, &FOLDERID_ProgramFilesX86};
    const wchar_t *editors[][3] = {
        {L"Cursor\\Cursor.exe"}, {L"Kiro\\Kiro.exe"},
        {L"Antigravity IDE\\Antigravity IDE.exe", L"Antigravity\\Antigravity.exe"}, {L"IBM Bob\\IBM Bob.exe"}
    };
    for (size_t root = 0; root < ARRAYSIZE(roots); ++root) {
        PWSTR base = NULL;
        if (FAILED(SHGetKnownFolderPath(roots[root], KF_FLAG_DEFAULT, NULL, &base))) continue;
        for (int j = 0; editors[kind - 4][j]; ++j) {
            wchar_t exe[2048];
            if (wcslen(base) + 64 >= ARRAYSIZE(exe)) continue;
            wcscpy_s(exe, ARRAYSIZE(exe), base);
            wcscat_s(exe, ARRAYSIZE(exe), root == 0 ? L"\\Programs\\" : L"\\");
            wcscat_s(exe, ARRAYSIZE(exe), editors[kind - 4][j]);
            DWORD found = GetFileAttributesW(exe);
            if (found == INVALID_FILE_ATTRIBUTES || (found & FILE_ATTRIBUTE_DIRECTORY)) continue;
            CoTaskMemFree(base);
            return (INT_PTR)ShellExecuteW(host.main, L"open", exe, args, NULL, SW_SHOWNOACTIVATE) > 32;
        }
        CoTaskMemFree(base);
    }
    return false;
}

// The picker only offers windows of the exact browser. A page title isn't
// enough to identify an app, and the user chooses which profile to dock.
static const wchar_t *browsers[] = {L"chrome.exe", L"brave.exe", L"msedge.exe"};

bool rout_host_browser_window(uint64_t handle, uint64_t kind) {
    if (kind >= 3 || host.quiet) return false;
    HWND window = (HWND)(uintptr_t)handle;
    wchar_t name[128];
    if (!GetClassNameW(window, name, 128) || wcscmp(name, L"Chrome_WidgetWin_1")) return false;
    wchar_t path[2048];
    const wchar_t *base = image_name(window, path, 2048) ? wcsrchr(path, L'\\') : NULL;
    return base && !_wcsicmp(base + 1, browsers[kind]);
}

/// A new window of it, on this page (nothing: a blank one).
bool rout_host_browser_start(uint64_t kind, const uint8_t *url, size_t url_len) {
    if (kind >= 3 || host.quiet) return false;
    wchar_t address[MAX_URL], arguments[MAX_URL + 32];
    to_wide(url, url_len < MAX_URL ? url_len : 0, address, MAX_URL);
    // It goes on a command line: only a plain web address, nothing that could be read as another option.
    bool plain = !wcsncmp(address, L"https://", 8) || !wcsncmp(address, L"http://", 7);
    for (const wchar_t *c = address; plain && *c; c++) plain = *c > L' ' && *c < 127 && *c != L'"' && *c != L'\\';
    wcscpy_s(arguments, MAX_URL + 32, L"--new-window \"");
    wcscat_s(arguments, MAX_URL + 32, plain ? address : L"about:blank");
    wcscat_s(arguments, MAX_URL + 32, L"\"");
    wchar_t key[160], path[2048];
    wsprintfW(key, L"Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\%s", browsers[kind]);
    HKEY roots[] = {HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    for (int i = 0; i < 2; ++i) {
        DWORD size = sizeof(path);
        if (RegGetValueW(roots[i], key, NULL, RRF_RT_REG_SZ, NULL, path, &size) != ERROR_SUCCESS) continue;
        const wchar_t *base = wcsrchr(path, L'\\');
        if (!base || _wcsicmp(base + 1, browsers[kind]) || path[1] != L':' || path[2] != L'\\') continue;
        return (INT_PTR)ShellExecuteW(host.main, L"open", path, arguments, NULL, SW_SHOWNOACTIVATE) > 32;
    }
    return false;
}

int32_t rout_host_dock(uint64_t handle) {
    HWND window = (HWND)(uintptr_t)handle;
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    if (!host.main || !IsWindow(window) || !pid || pid == GetCurrentProcessId()) return -1;
    for (int i = 0; i < MAX_DOCKS; ++i) {
        if (slots[i].window == window && GetParent(window) == slots[i].slot) return i;
    }
    if (GetAncestor(window, GA_ROOT) != window || !IsWindowVisible(window) || window == GetDesktopWindow() || window == GetShellWindow()) return -1;
    int i = 0;
    while (i < MAX_DOCKS && slots[i].slot) ++i;
    if (i == MAX_DOCKS) return -1;
    DockSlot *dock = &slots[i];
    dock->slot = CreateWindowExW(WS_EX_LAYERED, SLOT_CLASS, L"", WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
                                 0, 0, 1, 1, host.main, NULL, GetModuleHandleW(NULL), NULL);
    if (!dock->slot) return -1;
    SetLayeredWindowAttributes(dock->slot, 0, 255, LWA_ALPHA);
    dock->style = GetWindowLongPtrW(window, GWL_STYLE);
    dock->extended = GetWindowLongPtrW(window, GWL_EXSTYLE);
    dock->maximized = IsZoomed(window);
    if (IsIconic(window) || dock->maximized) ShowWindow(window, SW_SHOWNOACTIVATE);
    GetWindowRect(window, &dock->place);
    LONG_PTR child = (dock->style & ~(LONG_PTR)(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_MINIMIZE | WS_MAXIMIZE)) | WS_CHILD | WS_CLIPSIBLINGS;
    SetWindowLongPtrW(window, GWL_STYLE, child);
    SetLastError(ERROR_SUCCESS);
    if (!SetParent(window, dock->slot) && GetLastError() != ERROR_SUCCESS) {
        SetWindowLongPtrW(window, GWL_STYLE, dock->style);
        if (dock->maximized) ShowWindowAsync(window, SW_SHOWMAXIMIZED);
        give_back(dock, false);
        return -1;
    }
    dock->window = window;
    SetWindowPos(window, NULL, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    return i;
}

bool rout_host_dock_live(uint64_t i) {
    return i < MAX_DOCKS && slots[i].window && IsWindow(slots[i].window) && GetParent(slots[i].window) == slots[i].slot;
}

bool rout_host_release(uint64_t i, bool close_app) {
    return i < MAX_DOCKS && give_back(&slots[i], close_app);
}

void rout_host_close_apps(bool on, bool dirty, bool busy) {
    host.close_apps = on;
    host.dirty = dirty;
    host.busy = busy;
}

bool rout_host_overwrite(void) {
    return !host.quiet && MessageBoxW(host.main, L"The file changed on disk or was deleted. Replace it with your edits?",
                                      L"Save file", MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2) == IDYES;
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
    // A title cannot insert another handle in the list.
    for (wchar_t *c = title; *c; ++c) if (*c < L' ') *c = L' ';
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
    if (host.quiet) {
        if (host.test_window && GetAncestor(host.test_window, GA_ROOT) == host.test_window) list_window(host.test_window, (LPARAM)&list);
    } else {
        EnumWindows(list_window, (LPARAM)&list);
    }
    return list.used;
}

// ---------------------------------------------------------------- the apps on this computer

#define MAX_WANTED 32
#define MAX_FOUND 16
#define ICON 48

// Going through the Start menu's list takes Windows a second or so, so it happens on a thread of its own. Until `ready`
// is set, everything here belongs to that thread.
typedef struct {
    int32_t kind;
    wchar_t id[512];
    uint8_t icon[ICON * ICON * 4];
} FoundApp;

static struct {
    struct {
        int32_t kind;
        wchar_t name[80];
    } wanted[MAX_WANTED];
    size_t wanted_count;
    FoundApp found[MAX_FOUND];
    size_t found_count;
    volatile LONG ready;
} apps;

// What the search finds, only ever touched by its thread.
static FoundApp fresh[MAX_FOUND];
static size_t fresh_count;

/// The app's icon as straight RGBA.
static bool draw_icon(IShellItem *item, uint8_t *out) {
    IShellItemImageFactory *maker = NULL;
    HBITMAP picture = NULL;
    SIZE size = {ICON, ICON};
    bool ok = false;
    if (FAILED(IShellItem_QueryInterface(item, &IID_IShellItemImageFactory, (void **)&maker))) return false;
    if (SUCCEEDED(IShellItemImageFactory_GetImage(maker, size, SIIGBF_ICONONLY, &picture)) && picture) {
        BITMAPINFO info = {.bmiHeader = {.biSize = sizeof(BITMAPINFOHEADER), .biWidth = ICON, .biHeight = -ICON, .biPlanes = 1, .biBitCount = 32}};
        HDC dc = GetDC(NULL);
        ok = GetDIBits(dc, picture, 0, ICON, out, &info, DIB_RGB_COLORS) == ICON;
        ReleaseDC(NULL, dc);
        DeleteObject(picture);
    }
    IShellItemImageFactory_Release(maker);
    // Windows gives BGRA with the alpha already multiplied in.
    for (size_t i = 0; ok && i < ICON * ICON; i++) {
        uint8_t *px = out + i * 4, blue = px[0], a = px[3];
        px[0] = px[2];
        px[2] = blue;
        for (int c = 0; a && c < 3; c++) px[c] = (uint8_t)min(255, px[c] * 255 / a);
    }
    return ok;
}

static void consider(IShellItem *item) {
    LPWSTR name = NULL, id = NULL;
    if (FAILED(IShellItem_GetDisplayName(item, SIGDN_NORMALDISPLAY, &name))) return;
    for (size_t i = 0; i < apps.wanted_count && fresh_count < MAX_FOUND; i++) {
        if (_wcsicmp(name, apps.wanted[i].name)) continue;
        if (SUCCEEDED(IShellItem_GetDisplayName(item, SIGDN_PARENTRELATIVEPARSING, &id)) && wcslen(id) < 512 &&
            draw_icon(item, fresh[fresh_count].icon)) {
            fresh[fresh_count].kind = apps.wanted[i].kind;
            wcscpy_s(fresh[fresh_count++].id, 512, id);
        }
        CoTaskMemFree(id);
        break;
    }
    CoTaskMemFree(name);
}

static HANDLE open_memory(DWORD access, DWORD how) {
    wchar_t path[MAX_PATH + 16];
    if (!host.data[0]) return INVALID_HANDLE_VALUE;
    CreateDirectoryW(host.data, NULL);
    wcscpy_s(path, MAX_PATH + 16, host.data);
    wcscat_s(path, MAX_PATH + 16, L"\\apps.bin");
    return CreateFileW(path, access, FILE_SHARE_READ, NULL, how, FILE_ATTRIBUTE_NORMAL, NULL);
}

/// What was found last time, so the bar is complete from the start.
static bool remember_apps(void) {
    HANDLE file = open_memory(GENERIC_READ, OPEN_EXISTING);
    DWORD got = 0;
    if (file == INVALID_HANDLE_VALUE) return false;
    bool ok = ReadFile(file, apps.found, sizeof apps.found, &got, NULL) && got && got % sizeof apps.found[0] == 0;
    CloseHandle(file);
    for (size_t i = 0; ok && i < got / sizeof apps.found[0]; i++) ok = wcsnlen(apps.found[i].id, 512) < 512 && apps.found[i].kind >= 0;
    if (ok) apps.found_count = got / sizeof apps.found[0];
    return ok;
}

static void keep_apps(void) {
    DWORD put = 0;
    HANDLE file = open_memory(GENERIC_WRITE, CREATE_ALWAYS);
    if (file == INVALID_HANDLE_VALUE) return;
    WriteFile(file, fresh, (DWORD)(fresh_count * sizeof fresh[0]), &put, NULL);
    CloseHandle(file);
}

static DWORD WINAPI look_for_apps(void *unused) {
    (void)unused;
    // The search still runs when there's something to remember, for the next start.
    bool remembered = remember_apps();
    if (remembered) InterlockedExchange(&apps.ready, 1);
    IShellItem *folder = NULL, *item = NULL;
    IEnumShellItems *each = NULL;
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (SUCCEEDED(SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, NULL, &IID_IShellItem, (void **)&folder))) {
        if (SUCCEEDED(IShellItem_BindToHandler(folder, NULL, &BHID_EnumItems, &IID_IEnumShellItems, (void **)&each))) {
            while (IEnumShellItems_Next(each, 1, &item, NULL) == S_OK) {
                consider(item);
                IShellItem_Release(item);
            }
            IEnumShellItems_Release(each);
        }
        IShellItem_Release(folder);
    }
    CoUninitialize();
    if (!remembered) {
        memcpy(apps.found, fresh, sizeof fresh);
        apps.found_count = fresh_count;
        InterlockedExchange(&apps.ready, 1);
    }
    keep_apps();
    return 0;
}

/// Starts looking for apps in the Start menu's list: lines of a number, a space and a name.
void rout_host_find_apps(const uint8_t *lines, size_t len) {
    if (host.quiet && host.test_window) {
        InterlockedExchange(&apps.ready, 1);
        return;
    }
    size_t at = 0;
    while (at < len && apps.wanted_count < MAX_WANTED) {
        size_t end = at;
        while (end < len && lines[end] != '\n') end++;
        int32_t kind = 0;
        while (at < end && lines[at] >= '0' && lines[at] <= '9') kind = kind * 10 + (lines[at++] - '0');
        if (at + 1 < end) {
            apps.wanted[apps.wanted_count].kind = kind;
            to_wide(lines + at + 1, end - at - 1, apps.wanted[apps.wanted_count++].name, 80);
        }
        at = end + 1;
    }
    HANDLE thread = CreateThread(NULL, 0, look_for_apps, NULL, 0, NULL);
    if (thread) CloseHandle(thread);
}

/// How many were found, or -1 while still looking.
int32_t rout_host_apps(void) {
    return InterlockedCompareExchange(&apps.ready, 0, 0) ? (int32_t)apps.found_count : -1;
}

/// The number a found app was asked for with. Its icon goes to `out`, 48 pixels square.
int32_t rout_host_app(uint64_t app, uint8_t *out, size_t cap) {
    if (!apps.ready || app >= apps.found_count) return -1;
    memcpy(out, apps.found[app].icon, min(cap, sizeof apps.found[app].icon));
    return apps.found[app].kind;
}

bool rout_host_launch(uint64_t app) {
    if (host.quiet || !apps.ready || app >= apps.found_count) return false;
    wchar_t path[540] = L"shell:AppsFolder\\";
    wcscat_s(path, 540, apps.found[app].id);
    return (INT_PTR)ShellExecuteW(NULL, L"open", path, NULL, NULL, SW_SHOWNORMAL) > 32;
}
