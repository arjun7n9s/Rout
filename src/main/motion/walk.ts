// A web app, filmed while it's used. Rout opens the page, moves the pointer, clicks and types like a person does, and takes
// every single frame with the page's clock stopped in between: it's as smooth as the app was meant to be, however long a frame
// takes to draw. What was done when, and where on the picture, goes to the camera (kit.tour).
import type { NativeImage } from 'electron';
import { open, strip, STRIP, type Opened, type Shot } from './capture';
import type { Film } from './films';

export type Deed = 'click' | 'type' | 'press' | 'hover' | 'drag' | 'scroll' | 'wait';

export interface Step {
  do: Deed;
  /** What it's done to: words one can read on the page, or a selector. */
  on?: string;
  /** For places without words, on a map or a drawing: across and down, in percent of what is seen. */
  at?: [number, number];
  /** Where a drag ends, in percent too. */
  to?: [number, number];
  /** What is typed, or the key that is pressed: enter, ctrl+k. */
  text?: string;
  /** How far to scroll, in pixels of the page. */
  by?: number;
  /** How long it takes, or how long to wait. */
  seconds?: number;
}

export interface Done {
  at: number;
  /** shows: what changed on the page because of the step before. */
  do: Deed | 'shows';
  what: string;
  /** Where on the picture, in percent: x, y, width, height. */
  part: number[];
}

/**
 * Runs in the page before anything of its own does. Until filming starts its clock is the real one; then it only moves when
 * it's told to, and takes timers, animation frames, transitions and animations along.
 */
const CLOCK = `(() => {
  if (window !== window.top || window.__rout) return;
  const real = { now: performance.now.bind(performance), date: Date, frame: requestAnimationFrame.bind(window), every: setInterval.bind(window) };
  const born = real.date.now() - real.now();
  let [held, now, next] = [false, 0, 1];
  const time = () => (held ? now : real.now());
  const timers = new Map();
  let frames = new Map();
  Object.defineProperty(performance, 'now', { configurable: true, value: () => time() });
  const today = () => Math.floor(born + time());
  window.Date = new Proxy(real.date, {
    construct: (date, given, as) => Reflect.construct(date, given.length ? given : [today()], as),
    apply: (date) => new date(today()).toString(),
    get: (date, name) => (name === 'now' ? today : Reflect.get(date, name)),
  });
  const plan = (run, wait, again, rest) => {
    if (typeof run !== 'function') run = new Function(String(run));
    timers.set(next, { run, at: time() + Math.max(0, Number(wait) || 0), again: again ? Math.max(4, Number(wait) || 0) : 0, rest });
    return next++;
  };
  window.setTimeout = (run, wait, ...rest) => plan(run, wait, false, rest);
  window.setInterval = (run, wait, ...rest) => plan(run, wait, true, rest);
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);
  window.requestAnimationFrame = (run) => (frames.set(next, run), next++);
  window.cancelAnimationFrame = (id) => void frames.delete(id);
  const safely = (run, ...given) => { try { run(...given); } catch (error) { console.error(error); } };
  const due = (until) => {
    for (let turns = 0; turns < 5000; turns++) {
      let first = null;
      for (const [id, timer] of timers) if (timer.at <= until && (!first || timer.at < first[1].at)) first = [id, timer];
      if (!first) return;
      const [id, timer] = first;
      if (timer.again) timer.at = Math.max(timer.at + timer.again, until - 1000); else timers.delete(id);
      safely(timer.run, ...timer.rest);
    }
  };
  const draw = () => {
    const run = frames;
    frames = new Map();
    run.forEach((one) => safely(one, time()));
  };
  real.every(() => { if (!held) due(time()); }, 4);
  const pump = () => { if (!held) draw(); real.frame(pump); };
  real.frame(pump);
  // Transitions and animations go by the clock too: held still, and set to where they'd be.
  const begun = new WeakMap();
  const move = (young) => {
    for (const one of document.getAnimations()) {
      try {
        if (!begun.has(one)) {
          if (one.playState !== 'running') continue;
          // One that began while the clock stood still has gone on in real time: it is as old as this frame at most.
          const age = (Number(one.currentTime) || 0) / (one.playbackRate || 1);
          begun.set(one, now - (young ? Math.min(age, 8) : age));
          one.pause();
        }
        const at = (now - begun.get(one)) * (one.playbackRate || 1);
        const end = one.effect?.getComputedTiming().endTime ?? Infinity;
        if (at >= end) one.finish(); else one.currentTime = at;
      } catch { /* One that can't be moved stays as it is. */ }
    }
  };
  const seen = (node) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && Number(style.opacity) > 0.05 && style.display !== 'none';
  };
  const every = (root) => [...root.querySelectorAll('*')].flatMap((node) => (node.shadowRoot ? [node, ...every(node.shadowRoot)] : [node]));
  const boxOf = (node) => { const { x, y, width, height } = node.getBoundingClientRect(); return { x, y, width, height }; };
  let found = null;
  const calm = () => { const style = document.createElement('style'); style.textContent = '::-webkit-scrollbar{display:none!important}'; document.documentElement.append(style); };
  if (document.documentElement) calm(); else new MutationObserver((_seen, watcher) => { if (document.documentElement) { watcher.disconnect(); calm(); } }).observe(document, { childList: true });
  window.__rout = {
    hold() { now = time(); held = true; move(false); },
    // A page that was opened by a click has a clock of its own: it's stopped with the first frame of it.
    step(by) { if (!held) this.hold(); now += by; due(now); draw(); move(true); return new Promise((done) => real.frame(() => real.frame(() => done(true)))); },
    /** The thing somebody means: by selector, by exactly these words, or the smallest thing that has them in it. */
    find(on) {
      let node = null;
      try { node = [...document.querySelectorAll(on)].find(seen) ?? null; } catch { /* Then it's words. */ }
      if (!node) {
        const wanted = on.trim().toLowerCase().replace(/\\s+/g, ' ');
        const says = (one) => [one.tagName === 'INPUT' || one.tagName === 'TEXTAREA' ? one.placeholder : one.innerText, one.value, one.getAttribute('aria-label'), one.title, one.alt].filter((words) => typeof words === 'string' && words).map((words) => words.trim().toLowerCase().replace(/\\s+/g, ' '));
        const size = (one) => { const box = one.getBoundingClientRect(); return box.width * box.height; };
        const all = every(document).filter((one) => !/^(HTML|BODY|SCRIPT|STYLE)$/.test(one.tagName) && seen(one)).map((one) => ({ one, words: says(one) }));
        const best = (list) => list.sort((a, b) => size(a.one) - size(b.one))[0]?.one ?? null;
        node = best(all.filter(({ words }) => words.includes(wanted))) ?? best(all.filter(({ words }) => words.some((said) => said.includes(wanted))));
        node = node?.closest('button, a, input, textarea, select, label, summary, [role="button"], [role="menuitem"], [role="tab"], [role="option"]') ?? node;
      }
      found = node;
      if (!node) return null;
      return { ...boxOf(node), outside: node.getBoundingClientRect().bottom > innerHeight || node.getBoundingClientRect().top < 0 };
    },
    /** The same thing again. Some pages put another one in its place as soon as it's used. */
    again() {
      const node = found?.isConnected && seen(found) ? found : document.activeElement;
      return node && node !== document.body && seen(node) ? boxOf(node) : null;
    },
    /** What scrolls here: the page, or the box in it that does. */
    scroller() {
      const page = document.scrollingElement;
      if (page.scrollHeight > innerHeight + 4) return page;
      return every(document).filter((one) => one.scrollHeight > one.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(one).overflowY) && seen(one)).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ?? page;
    },
    /** The pointer, over everything a page can put on top of itself, and a mark in the strip below the picture that says which frame this is. */
    pointer(x, y, press, frame) {
      let top = document.getElementById('__rout-top');
      if (!top) {
        top = document.createElement('div');
        top.id = '__rout-top';
        top.popover = 'manual';
        top.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:none;overflow:hidden;pointer-events:none;z-index:2147483647';
        top.innerHTML = '<div style="position:absolute;left:0;top:0;transform-origin:4px 3px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M5 2.6 L5 19.4 L9.6 15.2 L12.5 21.6 L15.4 20.3 L12.6 14.1 L18.7 13.7 Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg></div><i style="position:absolute;left:0;bottom:0;width:24px;height:' + ${STRIP} + 'px"></i>';
        document.documentElement.append(top);
      }
      const others = document.querySelectorAll(':modal, :popover-open').length;
      if (!top.matches(':popover-open') || top.others !== others) {
        try { top.hidePopover(); top.showPopover(); } catch { /* It lies on top as well as it can. */ }
        top.others = document.querySelectorAll(':modal, :popover-open').length;
      }
      top.firstChild.style.transform = 'translate(' + (x - 6) + 'px,' + (y - 3) + 'px) scale(' + press + ')';
      top.lastChild.style.background = 'rgb(' + ((frame & 15) * 16 + 8) + ',' + (((frame >> 4) & 15) * 16 + 8) + ',120)';
    },
  };
})();`;

const KEYS: Record<string, { key: string; code: string; keyCode: number; text?: string }> = {
  enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
};
const HELD: Record<string, number> = { alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, shift: 8 };

/** A key by name, alone or with others held down: enter, ctrl+k, shift+tab. */
export function keyOf(said: string): { key: string; code: string; keyCode: number; text?: string; modifiers: number } | null {
  const parts = said.toLowerCase().trim().split(/\s*\+\s*/).filter(Boolean);
  const name = (parts.pop() ?? '').replace(/^arrow/, '');
  if (parts.some((part) => !(part in HELD))) {
    return null;
  }
  const modifiers = parts.reduce((sum, part) => sum | HELD[part], 0);
  const known = KEYS[name] ?? (/^[a-z0-9/]$/.test(name) ? { key: name, code: /\d/.test(name) ? `Digit${name}` : name === '/' ? 'Slash' : `Key${name.toUpperCase()}`, keyCode: name === '/' ? 191 : name.toUpperCase().charCodeAt(0), text: name } : null);
  // With ctrl held down a letter is a command and writes nothing.
  return known && { ...known, ...(modifiers & ~8 ? { text: undefined } : {}), modifiers };
}

const MOST_SECONDS = 40;
const ease = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Small enough to compare two frames in no time, large enough to know a line of a list. */
const GRID = 96;

/** Where two frames differ, in percent, or null when they hardly do. Everything, when most of it does. */
export function changedIn(before: Uint8Array, after: Uint8Array, wide: number): number[] | null {
  const high = before.length / 4 / wide;
  const columns = new Uint16Array(wide);
  const rows = new Uint16Array(high);
  let count = 0;
  for (let i = 0; i < before.length; i += 4) {
    if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]) > 26) {
      columns[(i / 4) % wide]++;
      rows[Math.floor(i / 4 / wide)]++;
      count++;
    }
  }
  if (count < 6) {
    return null;
  }
  if (count > wide * high * 0.5) {
    return [0, 0, 100, 100];
  }
  // A stray dot far off isn't part of it.
  const span = (list: Uint16Array): [number, number] => {
    const least = Math.max(1, Math.max(...list) * 0.12);
    return [list.findIndex((value) => value >= least), list.findLastIndex((value) => value >= least) + 1];
  };
  const [[left, right], [top, bottom]] = [span(columns), span(rows)];
  return [left / wide, top / high, (right - left) / wide, (bottom - top) / high].map((value) => Math.round(value * 1000) / 10);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  outside?: boolean;
}

/** Uses a page and films it. The pointer is in the picture, as large as a pointer is. */
export async function walk(film: Film, shot: Shot & { steps: Step[]; fps?: number }, signal?: AbortSignal): Promise<{ rel: string; title: string; width: number; height: number; seconds: number; done: Done[] }> {
  const page = await open(shot, signal, CLOCK);
  const { width, height, scale, send } = page;
  const fps = shot.fps === 60 ? 60 : 30;
  const rel = film.freeName(`${shot.name}.mp4`);
  const reel = strip(film.path(rel), fps, { width: Math.round(width * scale), height: Math.round(height * scale) });
  const done: Done[] = [];
  let frames = 0;
  let latest: NativeImage | null = null;
  let last: Box = { x: 0, y: 0, width, height };
  let [x, y, press] = [width * 0.62, height * 0.78, 1];
  const seconds = (): number => Math.round((frames / fps) * 100) / 100;
  const inPage = <T>(code: string): Promise<T> => page.contents.executeJavaScript(code) as Promise<T>;
  const quiet = busyLine(page);

  const take = async (): Promise<void> => {
    if (signal?.aborted) {
      throw new Error('Stopped.');
    }
    if (frames / fps > MOST_SECONDS) {
      throw new Error(`That is longer than ${MOST_SECONDS} seconds. Film it in parts.`);
    }
    await inPage(`__rout.pointer(${x.toFixed(1)}, ${y.toFixed(1)}, ${press.toFixed(3)}, ${frames}); __rout.step(${1000 / fps})`);
    // What was painted a moment ago can still be on its way. The mark tells.
    latest = await page.paint([(frames & 15) * 16 + 8, ((frames >> 4) & 15) * 16 + 8, 120]);
    await reel.add(latest.toBitmap());
    frames++;
  };
  const rest = async (long: number): Promise<void> => {
    for (let n = Math.round(long * fps); n > 0; n--) {
      await take();
    }
  };
  /** Rests after something was done, and notes where the page answered. */
  const answer = async (long: number, before: NativeImage | null): Promise<void> => {
    const at = seconds();
    await rest(long);
    if (before && latest) {
      const [one, two] = [before, latest].map((picture) => picture.resize({ width: GRID, quality: 'better' }).toBitmap());
      const where = one.length === two.length ? changedIn(one, two, GRID) : null;
      if (where) {
        done.push({ at: Math.round((at + Math.min(0.3, long / 2)) * 100) / 100, do: 'shows', what: '', part: where });
      }
    }
  };
  const mouse = (type: string, more: object = {}): Promise<unknown> => send('Input.dispatchMouseEvent', { type, x, y, ...more });
  const go = async (toX: number, toY: number, more: object = {}, long?: number): Promise<void> => {
    const [fromX, fromY] = [x, y];
    const way = Math.hypot(toX - fromX, toY - fromY);
    const count = Math.max(3, Math.round((long ?? Math.min(0.85, 0.3 + way / 2400)) * fps));
    // Hands move in arcs.
    const bend = way * 0.07 * (toX > fromX ? 1 : -1);
    for (let n = 1; n <= count && way > 2; n++) {
      const t = ease(n / count);
      const arc = Math.sin(t * Math.PI) * bend;
      x = fromX + (toX - fromX) * t + ((toY - fromY) / way) * arc;
      y = fromY + (toY - fromY) * t - ((toX - fromX) / way) * arc;
      await mouse('mouseMoved', more);
      await take();
    }
  };
  const part = (box: Box): number[] => [box.x / width, box.y / height, box.width / width, box.height / height].map((value) => Math.round(value * 10_000) / 100);
  const scrollBy = async (by: number, long: number): Promise<void> => {
    const from = await inPage<number>('__rout.scroller().scrollTop');
    const count = Math.max(2, Math.round(long * fps));
    for (let n = 1; n <= count; n++) {
      await inPage(`(() => { const node = __rout.scroller(); node.style.scrollBehavior = 'auto'; node.scrollTop = ${(from + by * ease(n / count)).toFixed(1)}; })()`);
      await take();
    }
  };
  /** Finds what is meant and goes there, scrolling to it first when it's further down. */
  const reach = async (on: string): Promise<Box> => {
    let box = await inPage<Box | null>(`__rout.find(${JSON.stringify(on)})`);
    for (let tries = 0; !box && tries < 20; tries++) {
      // It may be about to appear: time goes on a little.
      await rest(0.1);
      box = await inPage<Box | null>(`__rout.find(${JSON.stringify(on)})`);
    }
    if (!box) {
      throw new Error(`There is no “${on}” on the page at ${seconds()} s. Look at the page (capture without steps), or give a selector.`);
    }
    if (box.outside) {
      await scrollBy(box.y + box.height / 2 - height / 2, Math.min(1.4, 0.5 + Math.abs(box.y) / 2500));
      box = (await inPage<Box | null>('__rout.again()')) ?? box;
    }
    await go(box.x + Math.min(box.width * 0.5, 240), box.y + box.height * 0.55);
    last = box;
    return box;
  };

  /** A place without words. What is around it counts as the thing. */
  const spot = async ([across, down]: [number, number]): Promise<Box> => {
    const [toX, toY] = [(across * width) / 100, (down * height) / 100];
    await go(toX, toY);
    last = { x: toX - width * 0.06, y: toY - height * 0.06, width: width * 0.12, height: height * 0.12 };
    return last;
  };

  try {
    await inPage('__rout.hold()');
    await rest(0.5);
    for (const step of shot.steps) {
      const what = step.on ?? '';
      if (step.do === 'wait') {
        await rest(Math.min(8, step.seconds ?? 1));
        continue;
      }
      if (step.do === 'scroll') {
        const target = step.on ? await inPage<Box | null>(`__rout.find(${JSON.stringify(step.on)})`) : null;
        const at = seconds();
        await scrollBy(target ? target.y - height * 0.2 : (step.by ?? height * 0.8), step.seconds ?? 1.1);
        done.push({ at, do: 'scroll', what, part: [0, 0, 100, 100] });
        await rest(0.25);
        continue;
      }
      if (step.do === 'press') {
        const key = keyOf(step.text ?? 'enter');
        if (!key) {
          throw new Error(`press knows letters, ${Object.keys(KEYS).join(', ')}, and ctrl, shift, alt with them (ctrl+k).`);
        }
        const box = (await inPage<Box | null>('__rout.again()')) ?? last;
        done.push({ at: seconds(), do: 'press', what: step.text ?? 'enter', part: part(box) });
        const before = latest;
        const { keyCode, ...named } = key;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...named, windowsVirtualKeyCode: keyCode });
        await rest(0.06);
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...named, text: undefined, windowsVirtualKeyCode: keyCode });
        await quiet();
        await answer(step.seconds ?? 0.8, before);
        continue;
      }
      if (step.do === 'drag') {
        const from = step.on ? await reach(step.on) : await spot(step.at ?? [50, 50]);
        const [toX, toY] = step.to ?? [60, 60];
        const begun = seconds();
        const before = latest;
        await mouse('mousePressed', { button: 'left', clickCount: 1 });
        press = 0.84;
        await go((toX * width) / 100, (toY * height) / 100, { button: 'left', buttons: 1 }, step.seconds ?? 0.9);
        const all: Box = { x: Math.min(from.x, x), y: Math.min(from.y, y), width: Math.abs(x - from.x - from.width / 2) + from.width / 2, height: Math.abs(y - from.y - from.height / 2) + from.height / 2 };
        done.push({ at: begun, do: 'drag', what, part: part(all) });
        await mouse('mouseReleased', { button: 'left', clickCount: 1 });
        press = 1;
        await quiet();
        await answer(0.5, before);
        continue;
      }
      if (step.on || step.at) {
        const box = step.on ? await reach(step.on) : await spot(step.at as [number, number]);
        if (step.do === 'hover') {
          done.push({ at: seconds(), do: 'hover', what, part: part(box) });
          await rest(step.seconds ?? 0.6);
          continue;
        }
        done.push({ at: seconds(), do: 'click', what, part: part(box) });
        const before = latest;
        await mouse('mousePressed', { button: 'left', clickCount: 1 });
        press = 0.84;
        await rest(0.08);
        await mouse('mouseReleased', { button: 'left', clickCount: 1 });
        press = 1;
        await quiet();
        await (step.do === 'click' ? answer(step.seconds ?? 0.7, before) : rest(0.15));
      }
      if (step.do === 'type') {
        const letters = [...(step.text ?? '')];
        const box = (await inPage<Box | null>('__rout.again()')) ?? last;
        done.push({ at: seconds(), do: 'type', what: step.text ?? '', part: part(box) });
        // As fast as somebody who can type, and never quite even.
        const long = step.seconds ?? Math.min(3.2, letters.length * 0.068);
        const start = frames;
        let due = 0;
        for (const [i, letter] of letters.entries()) {
          await send('Input.insertText', { text: letter });
          due += (long / letters.length) * (0.7 + 0.6 * ((i * 0.618) % 1));
          while ((frames - start) / fps < due) {
            await take();
          }
        }
        await quiet();
        await rest(0.35);
      }
    }
    await rest(0.6);
    await reel.end();
    return { rel, title: page.title, width: Math.round(width * scale), height: Math.round(height * scale), seconds: seconds(), done };
  } catch (error) {
    reel.stop();
    throw error;
  } finally {
    page.close();
  }
}

/** Waits until what a click asked the network for is there. The page's clock stands still meanwhile. */
function busyLine(page: Opened): () => Promise<void> {
  const going = new Set<string>();
  page.contents.debugger.on('message', (_event, method: string, { requestId, type }: { requestId: string; type?: string }) => {
    if (method === 'Network.requestWillBeSent' && !/^(EventSource|WebSocket|Media|Ping)$/.test(type ?? '')) {
      going.add(requestId);
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      going.delete(requestId);
    }
  });
  void page.send('Network.enable').catch(() => undefined);
  const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));
  return async () => {
    await pause(40);
    for (let waited = 0; going.size && waited < 4000; waited += 40) {
      await pause(40);
    }
    going.clear();
    await pause(20);
  };
}

/** What happened, for whoever builds the scene around it. */
export function walked({ rel, width, height, seconds, done }: { rel: string; width: number; height: number; seconds: number; done: Done[] }): string {
  const steps = done.map(({ at, do: deed, what, part }) => `${at} s ${deed}${what ? ` “${what.slice(0, 40)}”` : ''} [${part.join(', ')}]`);
  return `${rel} (${width}×${height}, ${seconds} s) shows the page while it's used, the pointer is in it. What happened when, and where on the picture in percent:\n${steps.join('\n')}\nIn a scene: <video id="take" src="${rel}" muted playsinline data-start="0" data-duration="${seconds}" data-track-index="1"> inside the world of a camera, and kit.tour(tl, cam, '#take', [${done.map(({ at, do: deed, part }) => `[${at}, '${deed}', [${part.join(', ')}]]`).join(', ')}]) goes in where something happens and back out again. Sounds: a click at each click, typing under what is typed.`;
}
