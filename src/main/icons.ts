// Real icons for installed apps and browsers, exactly as Windows shows them (Start menu, taskbar), so the tray and
// docked windows never show a look-alike. Extracted once through the shell and cached in the profile.
import { app, ipcMain } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBrowser, type BrowserId } from './browser';

const SIZE = 64;
const MAX_AGE = 14 * 24 * 3600 * 1000;

interface CacheEntry {
  source: string;
  png: string;
  at: number;
}

// Asks the shell for an item's icon (IShellItemImageFactory, icon only) and keeps its alpha channel.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class RoutShellIcon {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr bitmap); }

  [StructLayout(LayoutKind.Sequential)]
  struct SIZE { public int cx; public int cy; }

  [StructLayout(LayoutKind.Sequential)]
  struct BITMAP { public int type; public int width; public int height; public int widthBytes; public ushort planes; public ushort bitsPixel; public IntPtr bits; }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid riid, out IShellItemImageFactory item);

  [DllImport("gdi32.dll")]
  static extern bool DeleteObject(IntPtr handle);

  [DllImport("gdi32.dll")]
  static extern int GetObject(IntPtr handle, int size, out BITMAP bitmap);

  public static string Png(string parsingName, int size) {
    Guid iid = typeof(IShellItemImageFactory).GUID;
    IShellItemImageFactory factory;
    if (SHCreateItemFromParsingName(parsingName, IntPtr.Zero, ref iid, out factory) != 0 || factory == null) return null;
    IntPtr handle;
    if (factory.GetImage(new SIZE { cx = size, cy = size }, 4, out handle) != 0 || handle == IntPtr.Zero) return null;
    try {
      BITMAP info;
      GetObject(handle, Marshal.SizeOf(typeof(BITMAP)), out info);
      if (info.bits == IntPtr.Zero || info.bitsPixel != 32) return null;
      byte[] pixels = new byte[info.widthBytes * info.height];
      Marshal.Copy(info.bits, pixels, 0, pixels.Length);
      using (Bitmap result = new Bitmap(info.width, info.height, PixelFormat.Format32bppArgb)) {
        for (int y = 0; y < info.height; y++) {
          int row = (info.height - 1 - y) * info.widthBytes;
          for (int x = 0; x < info.width; x++) {
            int i = row + x * 4;
            int a = pixels[i + 3], b = pixels[i], g = pixels[i + 1], r = pixels[i + 2];
            if (a > 0 && a < 255) { r = Math.Min(255, r * 255 / a); g = Math.Min(255, g * 255 / a); b = Math.Min(255, b * 255 / a); }
            result.SetPixel(x, y, Color.FromArgb(a, r, g, b));
          }
        }
        using (MemoryStream stream = new MemoryStream()) {
          result.Save(stream, ImageFormat.Png);
          return Convert.ToBase64String(stream.ToArray());
        }
      }
    } finally {
      DeleteObject(handle);
    }
  }
}
'@
$found = @{}
foreach ($item in ($env:ROUT_ICON_REQUESTS | ConvertFrom-Json)) {
  try {
    $png = [RoutShellIcon]::Png($item.source, ${SIZE})
    if ($png) { $found[$item.key] = $png }
  } catch {}
}
[Console]::Out.Write(($found | ConvertTo-Json -Compress))
`;

let cache: Record<string, CacheEntry> | null = null;
// Requests run one after another, so a second one finds the first one's icons in the cache.
let queue: Promise<unknown> = Promise.resolve();

function cachePath(): string {
  return join(app.getPath('userData'), 'app-icons.json');
}

function loadCache(): Record<string, CacheEntry> {
  if (!cache) {
    try {
      cache = existsSync(cachePath()) ? (JSON.parse(readFileSync(cachePath(), 'utf8')) as Record<string, CacheEntry>) : {};
    } catch {
      cache = {};
    }
  }
  return cache;
}

function extract(requests: Array<{ key: string; source: string }>): Promise<Record<string, string>> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ROUT_ICON_REQUESTS: JSON.stringify(requests) } },
      (error, stdout) => {
        try {
          resolve(error || !stdout.trim() ? {} : (JSON.parse(stdout) as Record<string, string>));
        } catch {
          resolve({});
        }
      },
    );
  });
}

/** Icons for the given Start-menu apps plus the installed browsers, as PNG data URLs keyed like the requests. */
async function iconsFor(apps: Array<{ key: string; appId: string }>): Promise<Record<string, string>> {
  const wanted: Array<{ key: string; source: string }> = apps
    .filter((item) => item && typeof item.key === 'string' && typeof item.appId === 'string' && item.appId.length < 300)
    .map((item) => ({ key: item.key, source: `shell:AppsFolder\\${item.appId}` }));
  for (const browser of ['chrome', 'brave', 'edge'] as BrowserId[]) {
    const exe = findBrowser(browser);
    if (exe) {
      wanted.push({ key: browser, source: exe });
    }
  }
  const stored = loadCache();
  const stale = wanted.filter((item) => stored[item.key]?.source !== item.source || Date.now() - stored[item.key].at > MAX_AGE);
  if (stale.length) {
    const fresh = await extract(stale);
    for (const item of stale) {
      if (fresh[item.key]) {
        stored[item.key] = { source: item.source, png: fresh[item.key], at: Date.now() };
      }
    }
    try {
      writeFileSync(cachePath(), JSON.stringify(stored));
    } catch {
      // the cache is only a speed-up
    }
  }
  const result: Record<string, string> = {};
  for (const item of wanted) {
    const entry = stored[item.key];
    if (entry?.source === item.source) {
      result[item.key] = `data:image/png;base64,${entry.png}`;
    }
  }
  return result;
}

export function registerIconIpc(): void {
  ipcMain.handle('icons:get', (_event, apps: Array<{ key: string; appId: string }>) => {
    if (process.platform !== 'win32') {
      return {};
    }
    const run = queue.then(() => iconsFor(Array.isArray(apps) ? apps : []));
    queue = run.catch(() => undefined);
    return run;
  });
}
