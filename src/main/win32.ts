// The few Win32 calls Rout needs to manage other apps' windows, through koffi (prebuilt FFI, no compiler).
// Docked windows are embedded as child windows of Rout's window: re-parented, restyled as children, and
// restored exactly when they are given back.
import koffi from 'koffi';

export interface WinRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface WindowInfo {
  hwnd: number;
  title: string;
  className: string;
  pid: number;
  exe: string;
}

const SW_HIDE = 0;
const SW_SHOWMINNOACTIVE = 7;
const SW_SHOWNOACTIVATE = 4;
const SW_RESTORE = 9;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOZORDER = 0x0004;
const SWP_NOACTIVATE = 0x0010;
const SWP_NOOWNERZORDER = 0x0200;
const SWP_ASYNCWINDOWPOS = 0x4000;
const GW_OWNER = 4;
const GW_HWNDPREV = 3;
const GWL_EXSTYLE = -20;
const GWL_STYLE = -16;
const WS_POPUP = 0x80000000;
const WS_CHILD = 0x40000000;
const WS_CAPTION = 0x00c00000;
const WS_THICKFRAME = 0x00040000;
const WS_SYSMENU = 0x00080000;
const WS_MINIMIZEBOX = 0x00020000;
const WS_MAXIMIZEBOX = 0x00010000;
const WS_CLIPSIBLINGS = 0x04000000;
const WS_EX_APPWINDOW = 0x00040000;
const WS_EX_WINDOWEDGE = 0x00000100;
const WS_EX_CLIENTEDGE = 0x00000200;
const WS_EX_DLGMODALFRAME = 0x00000001;
const WS_EX_TOPMOST = 0x00000008;
const SWP_FRAMECHANGED = 0x0020;
const SWP_SHOWWINDOW = 0x0040;
const WS_EX_TOOLWINDOW = 0x80;
const WS_EX_NOACTIVATE = 0x08000000;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;
const WM_CLOSE = 0x0010;
const WM_ACTIVATE = 0x0006;
const WM_CHAR = 0x0102;
const WM_LBUTTONDOWN = 0x0201;
const WM_LBUTTONUP = 0x0202;
const MK_LBUTTON = 0x0001;
const WM_NCACTIVATE = 0x0086;
const WA_INACTIVE = 0;
const WA_CLICKACTIVE = 2;
const GA_PARENT = 1;
const GA_ROOT = 2;
const VK_LBUTTON = 0x01;
const VK_RBUTTON = 0x02;
const VK_MBUTTON = 0x04;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

type Bindings = ReturnType<typeof bind>;
let api: Bindings | null = null;
let loadError: string | null = null;

function bind() {
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const gdi32 = koffi.load('gdi32.dll');
  koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
  koffi.proto('bool __stdcall EnumWindowsProc(intptr_t hwnd, intptr_t lParam)');
  koffi.struct('POINT', { x: 'long', y: 'long' });
  koffi.struct('MONITORINFO', { cbSize: 'uint32_t', rcMonitor: 'RECT', rcWork: 'RECT', dwFlags: 'uint32_t' });
  koffi.struct('LASTINPUTINFO', { cbSize: 'uint32_t', dwTime: 'uint32_t' });
  koffi.struct('CURSORINFO', { cbSize: 'uint32_t', flags: 'uint32_t', hCursor: 'intptr_t', ptScreenPos: 'POINT' });
  koffi.struct('BITMAPINFOHEADER', {
    biSize: 'uint32_t',
    biWidth: 'int32_t',
    biHeight: 'int32_t',
    biPlanes: 'uint16_t',
    biBitCount: 'uint16_t',
    biCompression: 'uint32_t',
    biSizeImage: 'uint32_t',
    biXPelsPerMeter: 'int32_t',
    biYPelsPerMeter: 'int32_t',
    biClrUsed: 'uint32_t',
    biClrImportant: 'uint32_t',
  });
  koffi.struct('GUITHREADINFO', {
    cbSize: 'uint32_t',
    flags: 'uint32_t',
    hwndActive: 'intptr_t',
    hwndFocus: 'intptr_t',
    hwndCapture: 'intptr_t',
    hwndMenuOwner: 'intptr_t',
    hwndMoveSize: 'intptr_t',
    hwndCaret: 'intptr_t',
    rcCaret: 'RECT',
  });
  return {
    EnumWindows: user32.func('bool __stdcall EnumWindows(EnumWindowsProc *callback, intptr_t lParam)'),
    IsWindow: user32.func('bool __stdcall IsWindow(intptr_t hwnd)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)'),
    IsIconic: user32.func('bool __stdcall IsIconic(intptr_t hwnd)'),
    IsZoomed: user32.func('bool __stdcall IsZoomed(intptr_t hwnd)'),
    GetWindowTextW: user32.func('int __stdcall GetWindowTextW(intptr_t hwnd, void *buffer, int max)'),
    GetClassNameW: user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buffer, int max)'),
    GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)'),
    GetWindowRect: user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ RECT *rect)'),
    GetWindow: user32.func('intptr_t __stdcall GetWindow(intptr_t hwnd, uint32_t cmd)'),
    GetWindowLongPtrW: user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)'),
    SetWindowLongPtrW: user32.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t hwnd, int index, intptr_t value)'),
    GetParent: user32.func('intptr_t __stdcall GetParent(intptr_t hwnd)'),
    SetParent: user32.func('intptr_t __stdcall SetParent(intptr_t child, intptr_t parent)'),
    GetAncestor: user32.func('intptr_t __stdcall GetAncestor(intptr_t hwnd, uint32_t flags)'),
    GetForegroundWindow: user32.func('intptr_t __stdcall GetForegroundWindow()'),
    GetAsyncKeyState: user32.func('int16_t __stdcall GetAsyncKeyState(int key)'),
    SetWindowPos: user32.func('bool __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)'),
    ShowWindowAsync: user32.func('bool __stdcall ShowWindowAsync(intptr_t hwnd, int cmd)'),
    SetForegroundWindow: user32.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)'),
    SetFocus: user32.func('intptr_t __stdcall SetFocus(intptr_t hwnd)'),
    PostMessageW: user32.func('bool __stdcall PostMessageW(intptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam)'),
    OpenProcess: kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)'),
    QueryFullProcessImageNameW: kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, void *buffer, _Inout_ uint32_t *size)'),
    CloseHandle: kernel32.func('bool __stdcall CloseHandle(intptr_t handle)'),
    ClientToScreen: user32.func('bool __stdcall ClientToScreen(intptr_t hwnd, _Inout_ POINT *point)'),
    GetCursorPos: user32.func('bool __stdcall GetCursorPos(_Out_ POINT *point)'),
    WindowFromPoint: user32.func('intptr_t __stdcall WindowFromPoint(POINT point)'),
    MonitorFromWindow: user32.func('intptr_t __stdcall MonitorFromWindow(intptr_t hwnd, uint32_t flags)'),
    MonitorFromPoint: user32.func('intptr_t __stdcall MonitorFromPoint(POINT point, uint32_t flags)'),
    GetMonitorInfoW: user32.func('bool __stdcall GetMonitorInfoW(intptr_t monitor, _Inout_ MONITORINFO *info)'),
    GetLastInputInfo: user32.func('bool __stdcall GetLastInputInfo(_Inout_ LASTINPUTINFO *info)'),
    GetCursorInfo: user32.func('bool __stdcall GetCursorInfo(_Inout_ CURSORINFO *info)'),
    LoadCursorW: user32.func('intptr_t __stdcall LoadCursorW(intptr_t instance, uintptr_t name)'),
    GetGUIThreadInfo: user32.func('bool __stdcall GetGUIThreadInfo(uint32_t thread, _Inout_ GUITHREADINFO *info)'),
    IsHungAppWindow: user32.func('bool __stdcall IsHungAppWindow(intptr_t hwnd)'),
    GetDesktopWindow: user32.func('intptr_t __stdcall GetDesktopWindow()'),
    SendMessageTimeoutW: user32.func(
      'intptr_t __stdcall SendMessageTimeoutW(intptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam, uint32_t flags, uint32_t timeout, _Out_ uintptr_t *result)',
    ),
    GetDC: user32.func('intptr_t __stdcall GetDC(intptr_t hwnd)'),
    ReleaseDC: user32.func('int __stdcall ReleaseDC(intptr_t hwnd, intptr_t dc)'),
    GetPixel: gdi32.func('uint32_t __stdcall GetPixel(intptr_t dc, int x, int y)'),
    SetWindowRgn: user32.func('int __stdcall SetWindowRgn(intptr_t hwnd, intptr_t region, bool redraw)'),
    GetWindowRgnBox: user32.func('int __stdcall GetWindowRgnBox(intptr_t hwnd, _Out_ RECT *rect)'),
    CreateRectRgn: gdi32.func('intptr_t __stdcall CreateRectRgn(int left, int top, int right, int bottom)'),
    CreateRoundRectRgn: gdi32.func('intptr_t __stdcall CreateRoundRectRgn(int left, int top, int right, int bottom, int width, int height)'),
    CombineRgn: gdi32.func('int __stdcall CombineRgn(intptr_t dest, intptr_t first, intptr_t second, int mode)'),
    DeleteObject: gdi32.func('bool __stdcall DeleteObject(intptr_t object)'),
    GetClientRect: user32.func('bool __stdcall GetClientRect(intptr_t hwnd, _Out_ RECT *rect)'),
    OpenClipboard: user32.func('bool __stdcall OpenClipboard(intptr_t owner)'),
    CloseClipboard: user32.func('bool __stdcall CloseClipboard()'),
    IsClipboardFormatAvailable: user32.func('bool __stdcall IsClipboardFormatAvailable(uint32_t format)'),
    GetClipboardData: user32.func('intptr_t __stdcall GetClipboardData(uint32_t format)'),
    DragQueryFileW: koffi.load('shell32.dll').func('uint32_t __stdcall DragQueryFileW(intptr_t drop, uint32_t index, _Out_ uint16_t *file, uint32_t length)'),
    PrintWindow: user32.func('bool __stdcall PrintWindow(intptr_t hwnd, intptr_t dc, uint32_t flags)'),
    CreateCompatibleDC: gdi32.func('intptr_t __stdcall CreateCompatibleDC(intptr_t dc)'),
    CreateCompatibleBitmap: gdi32.func('intptr_t __stdcall CreateCompatibleBitmap(intptr_t dc, int width, int height)'),
    SelectObject: gdi32.func('intptr_t __stdcall SelectObject(intptr_t dc, intptr_t object)'),
    DeleteDC: gdi32.func('bool __stdcall DeleteDC(intptr_t dc)'),
    BitBlt: gdi32.func('bool __stdcall BitBlt(intptr_t dest, int x, int y, int width, int height, intptr_t source, int sx, int sy, uint32_t rop)'),
    GetDIBits: gdi32.func(
      'int __stdcall GetDIBits(intptr_t dc, intptr_t bitmap, uint32_t start, uint32_t lines, _Out_ uint8_t *bits, _Inout_ BITMAPINFOHEADER *info, uint32_t usage)',
    ),
    DwmGetRect: dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ RECT *value, uint32_t size)'),
    DwmGetInt: dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ int *value, uint32_t size)'),
  };
}

function win(): Bindings {
  if (api) {
    return api;
  }
  if (loadError) {
    throw new Error(loadError);
  }
  try {
    api = bind();
    return api;
  } catch (error) {
    loadError = `Window docking is unavailable: ${String((error as Error)?.message ?? error)}`;
    throw new Error(loadError);
  }
}

export function dockingAvailable(): boolean {
  if (process.platform !== 'win32') {
    return false;
  }
  try {
    win();
    return true;
  } catch {
    return false;
  }
}

function readText(fn: (hwnd: number, buffer: Buffer, max: number) => number, hwnd: number): string {
  const buffer = Buffer.alloc(1024);
  const length = fn(hwnd, buffer, 511);
  return buffer.toString('utf16le', 0, Math.max(0, length) * 2);
}

export function titleOf(hwnd: number): string {
  return readText(win().GetWindowTextW, hwnd);
}

export function processOf(hwnd: number): { pid: number; exe: string } {
  const w = win();
  const pid = [0];
  w.GetWindowThreadProcessId(hwnd, pid);
  const handle = Number(w.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid[0]));
  if (!handle) {
    return { pid: pid[0], exe: '' };
  }
  try {
    const buffer = Buffer.alloc(2048);
    const size = [1024];
    const ok = w.QueryFullProcessImageNameW(handle, 0, buffer, size);
    return { pid: pid[0], exe: ok ? buffer.toString('utf16le', 0, size[0] * 2) : '' };
  } finally {
    w.CloseHandle(handle);
  }
}

/** A visible, un-owned, normal-sized window with a title that isn't a tool window: what a person calls "a window". */
export function isAppWindow(hwnd: number, minWidth = 120, minHeight = 80): boolean {
  const w = win();
  if (!w.IsWindowVisible(hwnd) || Number(w.GetWindow(hwnd, GW_OWNER))) {
    return false;
  }
  const exStyle = Number(w.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
  if (exStyle & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)) {
    return false;
  }
  const cloaked = [0];
  w.DwmGetInt(hwnd, DWMWA_CLOAKED, cloaked, 4);
  if (cloaked[0] || !titleOf(hwnd).trim()) {
    return false;
  }
  const rect = windowRect(hwnd);
  if (!w.IsIconic(hwnd) && (rect.right - rect.left < minWidth || rect.bottom - rect.top < minHeight)) {
    return false;
  }
  const className = readText(w.GetClassNameW, hwnd);
  return className !== 'Progman' && className !== 'WorkerW' && className !== 'Shell_TrayWnd';
}

/** Visible, top-level, un-owned app windows with a title: the ones a person would call "a window". */
export function listWindows(excludePid: number): WindowInfo[] {
  const w = win();
  const found: WindowInfo[] = [];
  w.EnumWindows((raw: number | bigint) => {
    const hwnd = Number(raw);
    if (!isAppWindow(hwnd)) {
      return true;
    }
    const owner = processOf(hwnd);
    if (owner.pid === excludePid) {
      return true;
    }
    found.push({ hwnd, title: titleOf(hwnd), className: readText(w.GetClassNameW, hwnd), pid: owner.pid, exe: owner.exe });
    return true;
  }, 0);
  return found;
}

/** Every top-level window handle, cheaply (no per-window queries). */
export function topLevelWindows(): number[] {
  const found: number[] = [];
  win().EnumWindows((raw: number | bigint) => {
    found.push(Number(raw));
    return true;
  }, 0);
  return found;
}

/** The process that owns a window (cheap: no process handle is opened). */
export function pidOf(hwnd: number): number {
  const pid = [0];
  win().GetWindowThreadProcessId(hwnd, pid);
  return pid[0];
}

export function isWindow(hwnd: number): boolean {
  return Boolean(win().IsWindow(hwnd));
}

export function isVisible(hwnd: number): boolean {
  return Boolean(win().IsWindowVisible(hwnd));
}

export function isMinimized(hwnd: number): boolean {
  return Boolean(win().IsIconic(hwnd));
}

export function isMaximized(hwnd: number): boolean {
  return Boolean(win().IsZoomed(hwnd));
}

export function windowRect(hwnd: number): WinRect {
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  win().GetWindowRect(hwnd, rect);
  return rect;
}

/** The invisible resize border around a window (GetWindowRect minus the visible DWM frame). */
export function frameInsets(hwnd: number): WinRect {
  const rect = windowRect(hwnd);
  const frame = { left: 0, top: 0, right: 0, bottom: 0 };
  if (win().DwmGetRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, frame, 16) !== 0) {
    return { left: 0, top: 0, right: 0, bottom: 0 };
  }
  const clamp = (value: number) => Math.max(0, Math.min(24, value));
  return {
    left: clamp(frame.left - rect.left),
    top: clamp(frame.top - rect.top),
    right: clamp(rect.right - frame.right),
    bottom: clamp(rect.bottom - frame.bottom),
  };
}

/** Moves a window so its visible frame fills the given physical-pixel rect. Never activates it. */
export function placeWindow(hwnd: number, target: WinRect, insets: WinRect): WinRect {
  const outer = {
    left: target.left - insets.left,
    top: target.top - insets.top,
    right: target.right + insets.right,
    bottom: target.bottom + insets.bottom,
  };
  win().SetWindowPos(
    hwnd,
    0,
    outer.left,
    outer.top,
    outer.right - outer.left,
    outer.bottom - outer.top,
    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS,
  );
  return outer;
}

/** Puts a window at the top of the stacking order without activating it. */
export function raiseWindow(hwnd: number): void {
  win().SetWindowPos(hwnd, 0, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS);
}

/** True when window `a` is somewhere above window `b` in the stacking order. */
export function isAbove(a: number, b: number): boolean {
  const w = win();
  let current = Number(w.GetWindow(b, GW_HWNDPREV));
  for (let steps = 0; current && steps < 400; steps++) {
    if (current === a) {
      return true;
    }
    current = Number(w.GetWindow(current, GW_HWNDPREV));
  }
  return false;
}

/** Parks a window far off every screen without hiding it: the gentlest way to put an unknown window away. */
export function parkWindow(hwnd: number): void {
  win().SetWindowPos(hwnd, 0, -32000, -32000, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
}

export function hideWindow(hwnd: number): void {
  win().ShowWindowAsync(hwnd, SW_HIDE);
}

export function showWindow(hwnd: number): void {
  win().ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE);
}

export function restoreWindow(hwnd: number): void {
  win().ShowWindowAsync(hwnd, SW_RESTORE);
}

export function minimizeWindow(hwnd: number): void {
  win().ShowWindowAsync(hwnd, SW_SHOWMINNOACTIVE);
}

export function focusWindow(hwnd: number): void {
  win().SetForegroundWindow(hwnd);
}

export function closeWindow(hwnd: number): void {
  win().PostMessageW(hwnd, WM_CLOSE, 0, 0);
}

export function foregroundWindow(): number {
  return Number(win().GetForegroundWindow());
}

export function mouseButtonDown(): boolean {
  return (win().GetAsyncKeyState(VK_LBUTTON) & 0x8000) !== 0;
}

/** Whether any mouse button is held now, and whether one went down since the last look (a quick click between polls). */
export function mouseButtons(): { down: boolean; clicked: boolean } {
  const w = win();
  let down = false;
  let clicked = false;
  for (const key of [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]) {
    const state = w.GetAsyncKeyState(key);
    down ||= (state & 0x8000) !== 0;
    clicked ||= (state & 1) !== 0;
  }
  return { down, clicked };
}

export function cursorPos(): { x: number; y: number } {
  const point = { x: 0, y: 0 };
  win().GetCursorPos(point);
  return point;
}

/** Has a window put on the screen once more, just as it is. Whoever films it gets a picture, also when nothing moves in it. */
export function stirWindow(hwnd: number): void {
  win().SetWindowPos(hwnd, 0, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS);
}

let pointers: { hand: number; text: number } | null = null;
/** What the pointer looks like now: the hand over a link, the bar over text, nothing while somebody types, or else an arrow. */
export function pointerLook(): 'arrow' | 'hand' | 'text' | 'hidden' {
  const w = win();
  const info = { cbSize: koffi.sizeof('CURSORINFO'), flags: 0, hCursor: 0, ptScreenPos: { x: 0, y: 0 } };
  if (!w.GetCursorInfo(info) || !(info.flags & 1)) {
    return 'hidden';
  }
  pointers ??= { hand: Number(w.LoadCursorW(0, 32649)), text: Number(w.LoadCursorW(0, 32513)) };
  const now = Number(info.hCursor);
  return now === pointers.hand ? 'hand' : now === pointers.text ? 'text' : 'arrow';
}

/** When a key, a button, the wheel or the mouse was last used, in Windows' own milliseconds. Not which one. */
export function lastInput(): number {
  const info = { cbSize: koffi.sizeof('LASTINPUTINFO'), dwTime: 0 };
  return win().GetLastInputInfo(info) ? info.dwTime : 0;
}

/** The screen a window or a point is on, and where that screen lies among the others. */
export function screenOf(where: number | { x: number; y: number }): { handle: number; rect: WinRect } {
  const w = win();
  const nearest = 2;
  const handle = Number(typeof where === 'number' ? w.MonitorFromWindow(where, nearest) : w.MonitorFromPoint(where, nearest));
  const none = { left: 0, top: 0, right: 0, bottom: 0 };
  const info = { cbSize: koffi.sizeof('MONITORINFO'), rcMonitor: { ...none }, rcWork: { ...none }, dwFlags: 0 };
  w.GetMonitorInfoW(handle, info);
  return { handle, rect: info.rcMonitor };
}

/** What one sees of a window: without the border around it that only the mouse feels. */
export function seenRect(hwnd: number): WinRect {
  const [rect, border] = [windowRect(hwnd), frameInsets(hwnd)];
  return { left: rect.left + border.left, top: rect.top + border.top, right: rect.right - border.right, bottom: rect.bottom - border.bottom };
}

/** The deepest visible window under a screen point. */
export function windowAt(point: { x: number; y: number }): number {
  return Number(win().WindowFromPoint(point));
}

/** The real parent of a child window (never its owner); 0 for top-level windows. */
export function containerOf(hwnd: number): number {
  const w = win();
  const parent = Number(w.GetAncestor(hwnd, GA_PARENT));
  return parent && parent !== Number(w.GetDesktopWindow()) ? parent : 0;
}

export function rootOf(hwnd: number): number {
  return Number(win().GetAncestor(hwnd, GA_ROOT));
}

export function threadOf(hwnd: number): number {
  return win().GetWindowThreadProcessId(hwnd, [0]);
}

/** The window holding keyboard focus in a thread's (shared) input queue. */
export function focusIn(thread: number): number {
  const info = {
    cbSize: koffi.sizeof('GUITHREADINFO'),
    flags: 0,
    hwndActive: 0,
    hwndFocus: 0,
    hwndCapture: 0,
    hwndMenuOwner: 0,
    hwndMoveSize: 0,
    hwndCaret: 0,
    rcCaret: { left: 0, top: 0, right: 0, bottom: 0 },
  };
  return win().GetGUIThreadInfo(thread, info) ? Number(info.hwndFocus) : 0;
}

/** True when a window's app has stopped answering messages (so nothing should wait on it). */
export function isHung(hwnd: number): boolean {
  return Boolean(win().IsHungAppWindow(hwnd));
}

export function setFocus(hwnd: number): void {
  win().SetFocus(hwnd);
}

/**
 * Gives this process a console that has no window (Windows 11 24H2 and later). Console programs started without a
 * console of their own share it, and so does everything they start, so none of them can open a terminal window.
 * Returns false where Windows doesn't support it.
 */
export function allocWindowlessConsole(): boolean {
  try {
    const kernel32 = koffi.load('kernel32.dll');
    koffi.struct('ALLOC_CONSOLE_OPTIONS', { mode: 'int', useShowWindow: 'int', showWindow: 'uint16_t' });
    const allocConsole = kernel32.func('long __stdcall AllocConsoleWithOptions(ALLOC_CONSOLE_OPTIONS *options, _Out_ int *result)');
    const result = [0];
    // ALLOC_CONSOLE_MODE_NO_WINDOW = 2; result 1 = a new console, 2 = this process already had one.
    return allocConsole({ mode: 2, useShowWindow: 0, showWindow: 0 }, result) >= 0 && result[0] > 0;
  } catch {
    return false;
  }
}

/** Posts a left click at a screen point to the window under it (tests use it in place of a real mouse). */
export function postClick(point: { x: number; y: number }): number {
  const w = win();
  const hwnd = Number(w.WindowFromPoint(point));
  if (!hwnd) {
    return 0;
  }
  const origin = clientOrigin(hwnd);
  const lParam = ((point.y - origin.y) & 0xffff) * 0x10000 + ((point.x - origin.x) & 0xffff);
  w.PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lParam);
  w.PostMessageW(hwnd, WM_LBUTTONUP, 0, lParam);
  return hwnd;
}

/** Posts typed characters to a window (tests use it to see where keys end up). */
export function postChars(hwnd: number, text: string): void {
  const w = win();
  for (const char of text) {
    w.PostMessageW(hwnd, WM_CHAR, char.codePointAt(0) ?? 0, 1);
  }
}

/** Moves a window without changing visibility or activation (used to put windows back). */
export function moveWindow(hwnd: number, rect: WinRect): void {
  win().SetWindowPos(hwnd, 0, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
}

/** Where a window's client area starts on screen, in physical pixels. */
export function clientOrigin(hwnd: number): { x: number; y: number } {
  const point = { x: 0, y: 0 };
  win().ClientToScreen(hwnd, point);
  return point;
}

function u32(value: number | bigint): number {
  return typeof value === 'bigint' ? Number(BigInt.asUintN(32, value)) : value >>> 0;
}

export interface EmbedState {
  style: number;
  exStyle: number;
}

/**
 * Makes another app's top-level window a child of `parent`. The window leaves the taskbar and Alt+Tab, moves and
 * clips with the parent, and keeps working normally inside it. Returns its original styles for unembedWindow.
 */
export function embedWindow(hwnd: number, parent: number): EmbedState {
  const w = win();
  const style = u32(w.GetWindowLongPtrW(hwnd, GWL_STYLE));
  const exStyle = u32(w.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
  const childStyle = ((style & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)) | WS_CHILD | WS_CLIPSIBLINGS) >>> 0;
  const childExStyle = (exStyle & ~(WS_EX_APPWINDOW | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_DLGMODALFRAME | WS_EX_TOPMOST)) >>> 0;
  // Styles first, then the parent (that's the order SetParent's documentation asks for).
  w.SetWindowLongPtrW(hwnd, GWL_STYLE, childStyle);
  w.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, childExStyle);
  w.SetParent(hwnd, parent);
  w.SetWindowPos(hwnd, 0, -30000, -30000, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
  return { style, exStyle };
}

/** A hole cut into a docked window, in its window pixels, with rounded corners when `radius` is set. */
export interface Cutout extends WinRect {
  radius: number;
}

const RGN_DIFF = 4;
const NULLREGION = 1;
// Cutout regions are "everything minus the holes", reaching well past the window on every side, so they stay right
// when the window is resized.
const REGION_REACH = 30000;

function cutoutRegion(clip: WinRect | null, cuts: Cutout[]): number {
  const w = win();
  const region = Number(
    clip ? w.CreateRectRgn(clip.left, clip.top, clip.right, clip.bottom) : w.CreateRectRgn(-REGION_REACH, -REGION_REACH, REGION_REACH, REGION_REACH),
  );
  if (!region) {
    return 0;
  }
  for (const cut of cuts) {
    const diameter = Math.max(0, Math.round(cut.radius * 2));
    // Rounded regions come out a pixel short on the right and bottom.
    const hole = Number(
      diameter > 1
        ? w.CreateRoundRectRgn(cut.left, cut.top, cut.right + 1, cut.bottom + 1, diameter, diameter)
        : w.CreateRectRgn(cut.left, cut.top, cut.right, cut.bottom),
    );
    if (hole) {
      w.CombineRgn(region, region, hole, RGN_DIFF);
      w.DeleteObject(hole);
    }
  }
  return region;
}

/** What a window's region looks like now (its kind and bounding box): enough to tell whether its app replaced it. */
export function regionSignature(hwnd: number): string {
  const box = { left: 0, top: 0, right: 0, bottom: 0 };
  const kind = win().GetWindowRgnBox(hwnd, box);
  return kind && kind !== NULLREGION ? `${kind}:${box.left},${box.top},${box.right},${box.bottom}` : 'none';
}

/**
 * Shapes a window: only `clip` of it shows (all of it when null), minus holes where whatever is behind it shows and
 * takes the clicks. Neither moves or resizes the window. Setting a region waits on the window's app, so this runs on
 * a worker thread and reports back with the region's signature (or null when it didn't take).
 */
export function setCutouts(hwnd: number, clip: WinRect | null, cuts: Cutout[], done: (signature: string | null) => void): void {
  const w = win();
  const shaped = Boolean(clip) || cuts.length > 0;
  const region = shaped ? cutoutRegion(clip, cuts) : 0;
  if (shaped && !region) {
    done(null);
    return;
  }
  w.SetWindowRgn.async(hwnd, region, true, (error: unknown, applied: number) => {
    if (error || !applied) {
      if (region) {
        // Only a region the window took belongs to Windows; this one is still ours to free.
        w.DeleteObject(region);
      }
      done(null);
      return;
    }
    done(regionSignature(hwnd));
  });
}

const WM_NCHITTEST = 0x0084;
const WM_KEYDOWN = 0x0100;
const WM_KEYUP = 0x0101;
const VK_ESCAPE = 0x1b;
const SMTO_ABORTIFHUNG = 0x0002;
const GUI_INMOVESIZE = 0x0002;

/** What a window says is at a screen point (its WM_NCHITTEST answer), asked on a worker; null if it didn't answer. */
export function hitTest(hwnd: number, point: { x: number; y: number }, done: (code: number | null) => void): void {
  const lParam = (point.y & 0xffff) * 0x10000 + (point.x & 0xffff);
  const result = [0];
  win().SendMessageTimeoutW.async(hwnd, WM_NCHITTEST, 0, lParam, SMTO_ABORTIFHUNG, 250, result, (error: unknown, answered: number) => {
    done(error || !answered ? null : Number(result[0]));
  });
}

/** The window of a thread that's in a move or size loop (dragged by its title bar or border), or 0. */
export function movingIn(thread: number): number {
  const info = {
    cbSize: koffi.sizeof('GUITHREADINFO'),
    flags: 0,
    hwndActive: 0,
    hwndFocus: 0,
    hwndCapture: 0,
    hwndMenuOwner: 0,
    hwndMoveSize: 0,
    hwndCaret: 0,
    rcCaret: { left: 0, top: 0, right: 0, bottom: 0 },
  };
  return win().GetGUIThreadInfo(thread, info) && info.flags & GUI_INMOVESIZE ? Number(info.hwndMoveSize) : 0;
}

/** Ends a window's move or size loop the way Esc does: it goes back to where it was. */
export function cancelMoveSize(hwnd: number): void {
  const w = win();
  w.PostMessageW(hwnd, WM_KEYDOWN, VK_ESCAPE, 0x00010001);
  w.PostMessageW(hwnd, WM_KEYUP, VK_ESCAPE, 0xc0010001);
}

/** The colour on screen at a point (physical pixels), or null where nothing can be read. */
export function screenColor(point: { x: number; y: number }): [number, number, number] | null {
  const w = win();
  const dc = Number(w.GetDC(0));
  if (!dc) {
    return null;
  }
  try {
    const value = Number(w.GetPixel(dc, point.x, point.y));
    // CLR_INVALID: off every screen.
    return value === 0xffffffff ? null : [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff];
  } finally {
    w.ReleaseDC(0, dc);
  }
}

/** Makes a window whole again right away, without waiting on a worker (for windows about to be handed back). */
export function clearCutouts(hwnd: number): void {
  win().SetWindowRgn(hwnd, 0, true);
}

/** Gives an embedded window back as a normal top-level window with its original styles, at `rect` (screen px). */
export function unembedWindow(hwnd: number, original: EmbedState, rect: WinRect): void {
  const w = win();
  w.SetParent(hwnd, 0);
  w.SetWindowLongPtrW(hwnd, GWL_STYLE, original.style);
  w.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, original.exStyle);
  w.SetWindowPos(hwnd, 0, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
}

/** Positions an embedded window inside its parent (client pixels), on top of its siblings. */
export function placeChild(hwnd: number, rect: WinRect): void {
  win().SetWindowPos(hwnd, 0, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | SWP_SHOWWINDOW);
}

/** Moves an embedded window far outside its parent's client area, so it is clipped away without being hidden. */
export function parkChild(hwnd: number): void {
  win().SetWindowPos(hwnd, 0, -30000, -30000, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
}

export function parentOf(hwnd: number): number {
  return Number(win().GetParent(hwnd));
}

const WS_CLIPCHILDREN = 0x02000000;

/** Makes a window (Rout's own) leave its children's area alone when it draws, so embedded windows show. */
export function clipChildren(hwnd: number): void {
  const w = win();
  const style = u32(w.GetWindowLongPtrW(hwnd, GWL_STYLE));
  if (!(style & WS_CLIPCHILDREN)) {
    w.SetWindowLongPtrW(hwnd, GWL_STYLE, (style | WS_CLIPCHILDREN) >>> 0);
  }
}

/**
 * Makes an embedded window the one you're typing in. Windows never activates child windows, and most apps only take
 * keyboard focus when they're activated, so it's told it was clicked active and is given focus. The messages are
 * posted, never sent, so a frozen app can't freeze Rout.
 */
export function activateChild(hwnd: number, previous: number): void {
  const w = win();
  w.PostMessageW(hwnd, WM_NCACTIVATE, 1, 0);
  w.PostMessageW(hwnd, WM_ACTIVATE, WA_CLICKACTIVE, previous);
  if (!w.IsHungAppWindow(hwnd)) {
    w.SetFocus(hwnd);
  }
}

/** Tells an embedded window it isn't the active one anymore (it stops drawing a caret and taking keys). */
export function deactivateChild(hwnd: number, next: number): void {
  const w = win();
  w.PostMessageW(hwnd, WM_NCACTIVATE, 0, 0);
  w.PostMessageW(hwnd, WM_ACTIVATE, WA_INACTIVE, next);
}

const PW_CLIENTONLY = 0x1;
const PW_RENDERFULLCONTENT = 0x2;
const SRCCOPY = 0x00cc0020;

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** RGBA pixels, top row first. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Copies one part of a picture of a whole client area out as RGBA. */
function cutOut(fullDc: number, screenDc: number, rect: PixelRect, clientWidth: number, clientHeight: number): Picture | null {
  const w = win();
  const left = Math.max(0, Math.round(rect.x));
  const top = Math.max(0, Math.round(rect.y));
  const width = Math.min(clientWidth, Math.round(rect.x + rect.width)) - left;
  const height = Math.min(clientHeight, Math.round(rect.y + rect.height)) - top;
  if (width <= 0 || height <= 0) {
    return null;
  }
  const dc = Number(w.CreateCompatibleDC(screenDc));
  const bitmap = Number(w.CreateCompatibleBitmap(screenDc, width, height));
  try {
    const previous = Number(w.SelectObject(dc, bitmap));
    w.BitBlt(dc, 0, 0, width, height, fullDc, left, top, SRCCOPY);
    // GetDIBits wants the bitmap out of every DC.
    w.SelectObject(dc, previous);
    const data = Buffer.alloc(width * height * 4);
    const info = {
      biSize: 40,
      biWidth: width,
      biHeight: -height,
      biPlanes: 1,
      biBitCount: 32,
      biCompression: 0,
      biSizeImage: 0,
      biXPelsPerMeter: 0,
      biYPelsPerMeter: 0,
      biClrUsed: 0,
      biClrImportant: 0,
    };
    if (!w.GetDIBits(dc, bitmap, 0, height, data, info, 0)) {
      return null;
    }
    for (let i = 0; i < data.length; i += 4) {
      const blue = data[i];
      data[i] = data[i + 2];
      data[i + 2] = blue;
      data[i + 3] = 255;
    }
    return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
  } finally {
    w.DeleteObject(bitmap);
    w.DeleteDC(dc);
  }
}

/**
 * Pictures of parts of a window's client area as Windows composes it, child windows included, whether or not the
 * window is on screen. Rects are device pixels from the client area's corner. The rendering runs on a worker thread.
 */
export function picture(hwnd: number, rects: PixelRect[], done: (pictures: Array<Picture | null> | null) => void): void {
  const w = win();
  const client = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!w.GetClientRect(hwnd, client)) {
    done(null);
    return;
  }
  const clientWidth = client.right - client.left;
  const clientHeight = client.bottom - client.top;
  if (clientWidth <= 0 || clientHeight <= 0) {
    done(null);
    return;
  }
  const screenDc = Number(w.GetDC(0));
  const fullDc = Number(w.CreateCompatibleDC(screenDc));
  const fullBitmap = Number(w.CreateCompatibleBitmap(screenDc, clientWidth, clientHeight));
  const previous = Number(w.SelectObject(fullDc, fullBitmap));
  const finish = (result: Array<Picture | null> | null) => {
    w.SelectObject(fullDc, previous);
    w.DeleteObject(fullBitmap);
    w.DeleteDC(fullDc);
    w.ReleaseDC(0, screenDc);
    done(result);
  };
  w.PrintWindow.async(hwnd, fullDc, PW_CLIENTONLY | PW_RENDERFULLCONTENT, (error: unknown, ok: boolean) => {
    if (error || !ok) {
      finish(null);
      return;
    }
    try {
      finish(rects.map((rect) => cutOut(fullDc, screenDc, rect, clientWidth, clientHeight)));
    } catch {
      finish(null);
    }
  });
}

const VK_ESCAPE_KEY = 0x1b;
const CF_HDROP = 15;

/** Whether Esc went down since the last time this was asked (ask once first to start counting). */
export function escapePressed(): boolean {
  return (win().GetAsyncKeyState(VK_ESCAPE_KEY) & 1) !== 0;
}

/** The files on the clipboard (copied in Explorer, say), or none. */
export function clipboardFiles(): string[] {
  const w = win();
  if (!w.IsClipboardFormatAvailable(CF_HDROP) || !w.OpenClipboard(0)) {
    return [];
  }
  try {
    const drop = Number(w.GetClipboardData(CF_HDROP));
    if (!drop) {
      return [];
    }
    const count = w.DragQueryFileW(drop, 0xffffffff, null, 0);
    const files: string[] = [];
    for (let index = 0; index < Math.min(count, 200); index++) {
      const length = w.DragQueryFileW(drop, index, null, 0);
      const buffer = new Uint16Array(length + 1);
      w.DragQueryFileW(drop, index, buffer, length + 1);
      files.push(String.fromCharCode(...buffer.subarray(0, length)));
    }
    return files;
  } finally {
    w.CloseClipboard();
  }
}
