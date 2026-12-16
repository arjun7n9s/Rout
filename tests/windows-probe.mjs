// Lists visible top-level windows (title, process, frame bounds) using the same calls Rout's dock uses.
import koffi from 'koffi';

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const dwmapi = koffi.load('dwmapi.dll');

const RECT = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(intptr_t hwnd, intptr_t lParam)');
const EnumWindows = user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)');
const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(intptr_t hwnd, void *buffer, int max)');
const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buffer, int max)');
const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ RECT *rect)');
const GetWindow = user32.func('intptr_t __stdcall GetWindow(intptr_t hwnd, uint32_t cmd)');
const GetWindowLongPtrW = user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)');
const OpenProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32_t flags, void *buffer, _Inout_ uint32_t *size)');
const CloseHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)');
const DwmGetRect = dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ RECT *value, uint32_t size)');
const DwmGetInt = dwmapi.func('long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ int *value, uint32_t size)');

function text(fn, hwnd) {
  const buffer = Buffer.alloc(1024);
  const length = fn(hwnd, buffer, 512);
  return buffer.toString('utf16le', 0, length * 2);
}

function exeOf(hwnd) {
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  const handle = OpenProcess(0x1000, false, pid[0]);
  if (!handle) {
    return { pid: pid[0], exe: '' };
  }
  const buffer = Buffer.alloc(2048);
  const size = [1024];
  const ok = QueryFullProcessImageNameW(handle, 0, buffer, size);
  CloseHandle(handle);
  return { pid: pid[0], exe: ok ? buffer.toString('utf16le', 0, size[0] * 2) : '' };
}

const started = performance.now();
const list = [];
EnumWindows((hwnd) => {
  if (!IsWindowVisible(hwnd) || GetWindow(hwnd, 4)) {
    return true;
  }
  const exStyle = Number(GetWindowLongPtrW(hwnd, -20));
  if (exStyle & 0x80) {
    return true;
  }
  const cloaked = [0];
  DwmGetInt(hwnd, 14, cloaked, 4);
  if (cloaked[0]) {
    return true;
  }
  const title = text(GetWindowTextW, hwnd);
  if (!title) {
    return true;
  }
  const rect = {};
  GetWindowRect(hwnd, rect);
  const frame = {};
  DwmGetRect(hwnd, 9, frame, 16);
  list.push({ hwnd, title: title.slice(0, 60), cls: text(GetClassNameW, hwnd), ...exeOf(hwnd), rect, frame });
  return true;
}, 0);
console.log(`enumerated in ${(performance.now() - started).toFixed(1)} ms`);
for (const item of list) {
  const inset = `${item.frame.left - item.rect.left},${item.frame.top - item.rect.top},${item.rect.right - item.frame.right},${item.rect.bottom - item.frame.bottom}`;
  console.log(`${String(item.hwnd).padEnd(9)} ${item.cls.slice(0, 22).padEnd(23)} ${item.exe.split('\\').slice(-1)[0].padEnd(18)} border:${inset.padEnd(10)} ${item.title}`);
}
