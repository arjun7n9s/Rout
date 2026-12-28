// Windows drag and drop for the shelf. Only accept drops on the drawer, never
// offer MOVE to a destination: the thing we move is a reference, not a file.
#include <windows.h>
#include <ole2.h>
#include <shellapi.h>
#include <shlobj.h>
#include <stdint.h>
#include <stdbool.h>
#include <string.h>

static HWND owner;
static RECT area, landing;
static bool dismissed;
// An off-screen window gets a synthetic pointer instead of using the mouse on the desktop.
static POINT pointer = {-1, -1};
void shelf_pointer(int x, int y) { pointer = (POINT){x, y}; }
static bool enabled, hovering, dragging, can_drop, quiet, registered, ole;
static UINT png;
static uint8_t *parcel;
static size_t length;
static const int limit = 1024 * 1024;
extern uint64_t rout_host_paste(uint8_t *, size_t);

static bool inside(POINT p) {
    ScreenToClient(owner, &p);
    return enabled && (PtInRect(&area, p) || PtInRect(&landing, p));
}

static void CALLBACK watch(HWND window, UINT msg, UINT_PTR id, DWORD time) {
    (void)msg;
    (void)id;
    (void)time;
    POINT p;
    bool want = GetCursorPos(&p) && GetAncestor(WindowFromPoint(p), GA_ROOT) == window && inside(p);
    if (want == hovering) return;
    hovering = want;
    ScreenToClient(window, &p);
    PostMessageW(window, WM_MOUSEMOVE, 0, MAKELPARAM(p.x, p.y));
}

static RECT box(const float *at, float scale) {
    return (RECT){(LONG)(at[0] * scale), (LONG)(at[1] * scale),
                  (LONG)((at[0] + at[2]) * scale + 0.5f), (LONG)((at[1] + at[3]) * scale + 0.5f)};
}

// The drawer can be on either edge or floating, in which case only its dot wakes it up.
bool rout_host_shelf(bool on, bool out, bool blocked, const float *bounds, size_t len) {
    if (!owner || len < 8) return false;
    if (!quiet && on != enabled) {
        if (on) SetTimer(owner, 0x5253, 40, watch);
        else KillTimer(owner, 0x5253);
        hovering = false;
    }
    enabled = on;
    dismissed = blocked;
    float k = GetDpiForWindow(owner) / 96.0f;
    landing = box(bounds + 4, k);
    area = (out || blocked) ? box(bounds, k) : landing;
    if (out || blocked) InflateRect(&area, (int)(6 * k), (int)(6 * k));
    if (quiet) return enabled && (PtInRect(&area, pointer) || PtInRect(&landing, pointer));
    return hovering;
}

static FORMATETC format(CLIPFORMAT kind) {
    return (FORMATETC){kind, NULL, DVASPECT_CONTENT, -1, TYMED_HGLOBAL};
}

static bool take(IDataObject *obj, CLIPFORMAT kind) {
    FORMATETC type = format(kind);
    STGMEDIUM med = {0};
    if (FAILED(IDataObject_GetData(obj, &type, &med))) return false;
    HGLOBAL data = med.tymed == TYMED_HGLOBAL ? med.hGlobal : NULL;
    size_t bytes = data ? GlobalSize(data) : 0;
    if (kind == CF_HDROP && bytes >= sizeof(DROPFILES)) {
        HDROP files = (HDROP)data;
        UINT count = DragQueryFileW(files, 0xffffffff, NULL, 0);
        if (count && count <= 500 && (parcel = malloc(limit))) {
            parcel[0] = 'f';
            size_t pos = 1;
            wchar_t path[32768];
            for (UINT i = 0; i < count; ++i) {
                UINT n = DragQueryFileW(files, i, path, 32768);
                if (!n || n >= 32767 || wcspbrk(path, L"\r\n") || pos + 1 >= (size_t)limit) break;
                int wrote = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, path, n, (char *)parcel + pos, limit - (int)pos - 1, NULL, NULL);
                if (!wrote) break;
                pos += wrote;
                parcel[pos++] = '\n';
                if (i + 1 == count) length = pos;
            }
        }
    } else if (bytes && bytes <= 16 * (size_t)limit) {
        const void *raw = GlobalLock(data);
        if (raw && kind == png && bytes > 24 && !memcmp(raw, "\x89PNG\r\n\x1a\n", 8) && (parcel = malloc(bytes + 1))) {
            parcel[0] = 'p';
            memcpy(parcel + 1, raw, bytes);
            length = bytes + 1;
        } else if (raw && kind == CF_UNICODETEXT && bytes <= 2 * (size_t)limit && (parcel = malloc(limit))) {
            size_t n = wcsnlen(raw, bytes / sizeof(wchar_t));
            parcel[0] = 't';
            int wrote = WideCharToMultiByte(CP_UTF8, 0, raw, (int)n, (char *)parcel + 1, limit - 1, NULL, NULL);
            if (wrote) length = (size_t)wrote + 1;
        }
        if (raw) GlobalUnlock(data);
    }
    ReleaseStgMedium(&med);
    if (!length) {
        free(parcel);
        parcel = NULL;
    }
    return length != 0;
}

static bool receive(IDataObject *obj) {
    return !length && (take(obj, CF_HDROP) || (png && take(obj, (CLIPFORMAT)png)) || take(obj, CF_UNICODETEXT));
}

// No background clipboard reads. Only the explicit Paste command reaches here.
uint64_t rout_host_pending(bool paste) {
    if (paste && !length) {
        if (quiet) {
            parcel = malloc(limit);
            if (parcel) {
                parcel[0] = 't';
                size_t n = rout_host_paste(parcel + 1, limit - 1);
                if (n) length = 1 + n;
                else { free(parcel); parcel = NULL; }
            }
        } else {
            IDataObject *obj = NULL;
            if (SUCCEEDED(OleGetClipboard(&obj)) && obj) {
                receive(obj);
                IDataObject_Release(obj);
            }
        }
    }
    return length;
}

bool rout_host_take(uint8_t *out, size_t cap) {
    if (!length || length != cap) return false;
    memcpy(out, parcel, length);
    free(parcel);
    parcel = NULL;
    length = 0;
    return true;
}

static HRESULT STDMETHODCALLTYPE query(IDropTarget *self, REFIID iid, void **out) {
    if (!out) return E_POINTER;
    *out = IsEqualIID(iid, &IID_IUnknown) || IsEqualIID(iid, &IID_IDropTarget) ? self : NULL;
    return *out ? S_OK : E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE ref(IDropTarget *self) { (void)self; return 1; }
static HRESULT STDMETHODCALLTYPE over(IDropTarget *self, DWORD keys, POINTL pt, DWORD *effect) {
    (void)self;
    (void)keys;
    *effect &= can_drop && !dismissed && inside((POINT){pt.x, pt.y}) ? DROPEFFECT_COPY : DROPEFFECT_NONE;
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE enter(IDropTarget *self, IDataObject *obj, DWORD keys, POINTL pt, DWORD *effect) {
    FORMATETC files = format(CF_HDROP), text = format(CF_UNICODETEXT), image = format((CLIPFORMAT)png);
    can_drop = !dragging && !length && (IDataObject_QueryGetData(obj, &files) == S_OK ||
        IDataObject_QueryGetData(obj, &text) == S_OK || (png && IDataObject_QueryGetData(obj, &image) == S_OK));
    return over(self, keys, pt, effect);
}
static HRESULT STDMETHODCALLTYPE leave(IDropTarget *self) { (void)self; can_drop = false; return S_OK; }
static HRESULT STDMETHODCALLTYPE drop(IDropTarget *self, IDataObject *obj, DWORD keys, POINTL pt, DWORD *effect) {
    over(self, keys, pt, effect);
    can_drop = false;
    if (*effect && receive(obj)) PostMessageW(owner, WM_MOUSEMOVE, 0, 0);
    else *effect = DROPEFFECT_NONE;
    return S_OK;
}
static IDropTargetVtbl calls = {query, ref, ref, enter, over, leave, drop};
static IDropTarget target = {&calls};

void shelf_start(HWND window, bool silent) {
    owner = window;
    quiet = silent;
    if (!quiet && SUCCEEDED(OleInitialize(NULL))) {
        ole = true;
        png = RegisterClipboardFormatW(L"PNG");
        registered = SUCCEEDED(RegisterDragDrop(window, &target));
    }
}
void shelf_stop(void) {
    KillTimer(owner, 0x5253);
    if (registered) RevokeDragDrop(owner);
    if (ole) OleUninitialize();
    owner = NULL;
    free(parcel);
    parcel = NULL;
    length = 0;
}

static IDataObject *outgoing(bool file, const uint8_t *data, size_t len) {
    if (!len || len > (size_t)limit || memchr(data, 0, len)) return NULL;
    int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, (const char *)data, (int)len, NULL, 0);
    if (size <= 0) return NULL;
    size_t skip = file ? sizeof(DROPFILES) : 0;
    HGLOBAL mem = GlobalAlloc(GHND, skip + (size + 2) * sizeof(wchar_t));
    if (!mem) return NULL;
    uint8_t *base = GlobalLock(mem);
    if (!base) { GlobalFree(mem); return NULL; }
    if (file) *(DROPFILES *)base = (DROPFILES){.pFiles = sizeof(DROPFILES), .fWide = TRUE};
    MultiByteToWideChar(CP_UTF8, 0, (const char *)data, (int)len, (wchar_t *)(base + skip), size);
    GlobalUnlock(mem);
    IDataObject *obj = NULL;
    FORMATETC fmt = format(file ? CF_HDROP : CF_UNICODETEXT);
    STGMEDIUM med = {.tymed = TYMED_HGLOBAL, .hGlobal = mem};
    if (FAILED(SHCreateDataObject(NULL, 0, NULL, NULL, &IID_IDataObject, (void **)&obj)) ||
        FAILED(IDataObject_SetData(obj, &fmt, &med, TRUE))) {
        if (obj) IDataObject_Release(obj);
        GlobalFree(mem);
        return NULL;
    }
    return obj;
}

bool rout_host_drag(bool file, const uint8_t *data, size_t len) {
    if (!owner || quiet || !ole || dragging || !(GetKeyState(VK_LBUTTON) & 0x8000)) return false;
    bool keep = (GetKeyState(VK_MENU) & 0x8000) != 0;
    IDataObject *obj = outgoing(file, data, len);
    if (!obj) return false;
    dragging = true;
    // The toolkit captures the press for an in-app drag. The shell needs its own capture to track other windows.
    if (GetCapture() == owner) ReleaseCapture();
    DWORD effect = DROPEFFECT_NONE;
    HRESULT result = SHDoDragDrop(owner, obj, NULL, DROPEFFECT_COPY, &effect);
    dragging = false;
    IDataObject_Release(obj);
    return !keep && result == DRAGDROP_S_DROP && (effect & DROPEFFECT_COPY);
}
