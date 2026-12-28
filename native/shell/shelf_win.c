// Windows drag and drop for the shelf. Only accept drops on the drawer, never
// offer MOVE to a destination: the thing we move is a reference, not a file.
#include <windows.h>
#include <ole2.h>
#include <wincodec.h>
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
static UINT png, contents;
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

// Browsers can supply a virtual file instead of a path. Only take recognised picture bytes, never the
// sender's proposed filename, and don't fetch URLs in the background.
static bool picture(const uint8_t *raw, size_t bytes) {
    if (bytes < 24 || bytes > 16 * (size_t)limit) return false;
    uint8_t kind = 0;
    if (!memcmp(raw, "\x89PNG\r\n\x1a\n", 8)) kind = 'p';
    else if (!memcmp(raw, "\xff\xd8\xff", 3)) kind = 'j';
    else if (!memcmp(raw, "GIF87a", 6) || !memcmp(raw, "GIF89a", 6)) kind = 'g';
    else if (!memcmp(raw, "RIFF", 4) && !memcmp(raw + 8, "WEBP", 4)) kind = 'w';
    if (!kind || !(parcel = malloc(bytes + 1))) return false;
    parcel[0] = kind;
    memcpy(parcel + 1, raw, bytes);
    length = bytes + 1;
    return true;
}

static FORMATETC first_file(void) {
    FORMATETC type = format((CLIPFORMAT)contents);
    type.lindex = 0;
    type.tymed = TYMED_ISTREAM | TYMED_HGLOBAL;
    return type;
}

static bool virtual_picture(IDataObject *obj) {
    FORMATETC type = first_file();
    STGMEDIUM med = {0};
    if (!contents || IDataObject_QueryGetData(obj, &type) != S_OK || FAILED(IDataObject_GetData(obj, &type, &med))) return false;
    bool ok = false;
    if (med.tymed == TYMED_ISTREAM && med.pstm) {
        const ULONG max_bytes = 16 * (ULONG)limit + 1;
        uint8_t *buffer = malloc(max_bytes);
        ULONG used = 0;
        while (buffer && used < max_bytes) {
            ULONG got = 0;
            HRESULT hr = IStream_Read(med.pstm, buffer + used, max_bytes - used, &got);
            if (FAILED(hr) || got > max_bytes - used) break;
            used += got;
            if (hr == S_FALSE || !got) {
                ok = picture(buffer, used);
                break;
            }
        }
        free(buffer);
    } else if (med.tymed == TYMED_HGLOBAL && med.hGlobal) {
        const uint8_t *raw = GlobalLock(med.hGlobal);
        if (raw) {
            ok = picture(raw, GlobalSize(med.hGlobal));
            GlobalUnlock(med.hGlobal);
        }
    }
    ReleaseStgMedium(&med);
    return ok;
}

// A screenshot may come only as a bottom-up BGR bitmap. Windows' own PNG writer accepts scanlines,
// so we don't need to ship a second encoder or allocate a second full-size bitmap.
static void bitmap(const BITMAPINFOHEADER *info, size_t bytes) {
    if (bytes < sizeof(*info) || info->biSize < sizeof(*info) || info->biSize > bytes || info->biPlanes != 1) return;
    if ((info->biBitCount != 24 && info->biBitCount != 32) || (info->biCompression != BI_RGB && info->biCompression != BI_BITFIELDS)) return;
    if (info->biWidth <= 0 || info->biWidth > 16384 || !info->biHeight || info->biHeight < -16384 || info->biHeight > 16384) return;
    size_t offset = info->biSize + (size_t)info->biClrUsed * sizeof(RGBQUAD);
    bool alpha = false;
    if (info->biCompression == BI_BITFIELDS) {
        if (bytes < 52 || (info->biSize != 40 && info->biSize < 52)) return;
        if (info->biSize == 40) offset += 3 * sizeof(DWORD);
        const DWORD *mask = (const DWORD *)(info + 1);
        if (mask[0] != 0xff0000 || mask[1] != 0xff00 || mask[2] != 0xff) return;
        alpha = info->biSize >= 56 && mask[3] == 0xff000000;
    }
    UINT width = (UINT)info->biWidth, height = (UINT)labs(info->biHeight);
    UINT pitch = ((width * info->biBitCount + 31) / 32) * 4;
    if (offset > bytes || (size_t)height * pitch > bytes - offset) return;
    IWICImagingFactory *factory = NULL;
    IWICBitmapEncoder *encoder = NULL;
    IWICBitmapFrameEncode *frame = NULL;
    IStream *stream = NULL;
    bool rgba = info->biBitCount == 32;
    GUID requested = rgba ? GUID_WICPixelFormat32bppBGRA : GUID_WICPixelFormat24bppBGR;
    GUID format = requested;
    BYTE *row = malloc(pitch);
    if (!row || FAILED(CoCreateInstance(&CLSID_WICImagingFactory, NULL, CLSCTX_INPROC_SERVER, &IID_IWICImagingFactory, (void **)&factory)) ||
        FAILED(CreateStreamOnHGlobal(NULL, TRUE, &stream)) ||
        FAILED(IWICImagingFactory_CreateEncoder(factory, &GUID_ContainerFormatPng, NULL, &encoder)) ||
        FAILED(IWICBitmapEncoder_Initialize(encoder, stream, WICBitmapEncoderNoCache)) ||
        FAILED(IWICBitmapEncoder_CreateNewFrame(encoder, &frame, NULL)) ||
        FAILED(IWICBitmapFrameEncode_Initialize(frame, NULL)) ||
        FAILED(IWICBitmapFrameEncode_SetSize(frame, width, height)) ||
        FAILED(IWICBitmapFrameEncode_SetPixelFormat(frame, &format)) || !IsEqualGUID(&format, &requested)) goto done;
    for (UINT y = 0; y < height; ++y) {
        UINT source = info->biHeight > 0 ? height - y - 1 : y;
        memcpy(row, (const BYTE *)info + offset + (size_t)source * pitch, pitch);
        // In an ordinary 32-bit DIB the fourth byte is padding, not opacity.
        if (rgba && !alpha) for (UINT i = 3; i < pitch; i += 4) row[i] = 255;
        if (FAILED(IWICBitmapFrameEncode_WritePixels(frame, 1, pitch, pitch, row))) goto done;
    }
    STATSTG stat;
    HGLOBAL output = NULL;
    if (SUCCEEDED(IWICBitmapFrameEncode_Commit(frame)) && SUCCEEDED(IWICBitmapEncoder_Commit(encoder)) &&
        SUCCEEDED(IStream_Stat(stream, &stat, STATFLAG_NONAME)) && SUCCEEDED(GetHGlobalFromStream(stream, &output))) {
        const uint8_t *raw = GlobalLock(output);
        if (raw) {
            picture(raw, (size_t)stat.cbSize.QuadPart);
            GlobalUnlock(output);
        }
    }
done:
    free(row);
    if (frame) IWICBitmapFrameEncode_Release(frame);
    if (encoder) IWICBitmapEncoder_Release(encoder);
    if (stream) IStream_Release(stream);
    if (factory) IWICImagingFactory_Release(factory);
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
    } else if (bytes && bytes <= 64 * (size_t)limit) {
        const void *raw = GlobalLock(data);
        if (raw && kind == png) {
            picture(raw, bytes);
        } else if (raw && (kind == CF_DIBV5 || kind == CF_DIB)) {
            bitmap(raw, bytes);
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
    return !length && (take(obj, CF_HDROP) || (png && take(obj, (CLIPFORMAT)png)) || virtual_picture(obj) ||
                       take(obj, CF_DIBV5) || take(obj, CF_DIB) || take(obj, CF_UNICODETEXT));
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
    bool accept = can_drop && !dismissed && inside((POINT){pt.x, pt.y});
    if (accept && !hovering) {
        hovering = true;
        POINT local = {pt.x, pt.y};
        ScreenToClient(owner, &local);
        PostMessageW(owner, WM_MOUSEMOVE, 0, MAKELPARAM(local.x, local.y));
    }
    if (!accept) *effect = DROPEFFECT_NONE;
    else *effect &= (*effect & DROPEFFECT_COPY) ? DROPEFFECT_COPY : DROPEFFECT_LINK;
    return S_OK;
}
static HRESULT STDMETHODCALLTYPE enter(IDropTarget *self, IDataObject *obj, DWORD keys, POINTL pt, DWORD *effect) {
    FORMATETC files = format(CF_HDROP), text = format(CF_UNICODETEXT), image = format((CLIPFORMAT)png);
    FORMATETC dib = format(CF_DIB), v5 = format(CF_DIBV5), file = first_file();
    can_drop = !dragging && !length && (IDataObject_QueryGetData(obj, &files) == S_OK ||
        IDataObject_QueryGetData(obj, &dib) == S_OK || IDataObject_QueryGetData(obj, &v5) == S_OK ||
        (contents && IDataObject_QueryGetData(obj, &file) == S_OK) ||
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
        contents = RegisterClipboardFormatW(CFSTR_FILECONTENTS);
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
