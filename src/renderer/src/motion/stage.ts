// The picture. Two players take turns: a changed film loads out of sight, goes to the same moment, and only then takes
// the place of the old one, so working on a film never flashes or jumps.
import type { ViewTarget } from '@shared/motion';
import type { CameraMove, Grade } from '@shared/shot';
import { clock } from './clock';
import './player/hyperframes-player.js';
import type { HyperframesPlayer } from './player/hyperframes-player.js';

const PATIENCE = 9000;

export class Stage {
  /** The one that's on. */
  static now: Stage | null = null;
  private wanted: { from: number; to: number } | null = null;
  private front: HyperframesPlayer | null = null;
  private back: HyperframesPlayer | null = null;
  private length = 0;
  private frame = 0;
  private volume = 1;
  private quiet = false;
  private looping = false;
  private rate = 1;
  private nextAsk = 1;
  private readonly asks = new Map<number, (target: ViewTarget | null) => void>();
  private gone = false;

  constructor(private readonly host: HTMLElement, private readonly onShown: (shown: boolean) => void) {
    Stage.now = this;
    clock.drive((time) => this.seek(time));
    window.addEventListener('message', this.onMessage);
  }

  /** Shows this address. The first time it appears when it's ready; after that it replaces what's there. */
  load(src: string, width: number, height: number, seconds: number): void {
    this.back?.remove();
    const player = document.createElement('hyperframes-player') as HyperframesPlayer;
    player.setAttribute('sandbox-origin', 'opaque');
    player.setAttribute('src-carries-runtime', '');
    player.setAttribute('disable-click-to-play', '');
    player.setAttribute('assets-loading-ui', 'none');
    player.setAttribute('width', String(width));
    player.setAttribute('height', String(height));
    player.className = 'stage-player waiting';
    player.volume = this.volume;
    player.muted = true;
    player.playbackRate = this.rate;
    this.back = player;
    let shown = false;
    const show = () => {
      if (shown || this.gone || this.back !== player) {
        return;
      }
      shown = true;
      const going = clock.playing;
      const old = this.front;
      this.length = player.duration || seconds;
player.seek(Math.min(clock.time, Math.max(0, this.length - 0.03)));
      // The old picture only goes when this one has the same moment ready.
      void this.settled(player, old ? 2600 : 900).then(() => {
        if (this.back !== player || this.gone) {
          return;
        }
        this.front = player;
        this.back = null;
        player.classList.remove('waiting');
        player.muted = this.quiet;
        old?.pause();
        old?.remove();
        if (going) {
          player.play();
        }
        this.onShown(true);
        if (this.wanted) {
          this.run(this.wanted.from, this.wanted.to);
        }
      });
    };
    player.addEventListener('ready', show, { once: true });
    player.addEventListener('ended', () => {
      if (this.front !== player) {
        return;
      }
      if (this.looping) {
        player.seek(0);
        player.play();
      } else {
        this.stopClock();
        clock.set(this.length, false);
      }
    });
    player.addEventListener('pause', () => {
      if (this.front === player && clock.playing && player.currentTime < this.length - 0.05) {
        this.stopClock();
        clock.set(player.currentTime, false);
      }
    });
    setTimeout(show, PATIENCE);
    player.setAttribute('src', src);
    this.host.append(player);
  }

  /** When every video of a page is where it was sent to. */
  private settled(player: HyperframesPlayer, patience: number): Promise<void> {
    return new Promise((resolve) => {
      const page = player.iframeElement.contentWindow;
      const done = () => {
        window.removeEventListener('message', heard);
        clearTimeout(timer);
        clearInterval(nudge);
        resolve();
      };
      const heard = (event: MessageEvent) => event.source === page && event.data?.rout === 'settled' && done();
      const time = Math.min(clock.time, Math.max(0, this.length - 0.03));
      // A page that has just loaded may not hear where it should go the first time.
      const nudge = setInterval(() => player.seek(time), 150);
      const timer = setTimeout(done, patience);
      window.addEventListener('message', heard);
      page?.postMessage({ rout: 'settled', time }, '*');
    });
  }

  get duration(): number {
    return this.length;
  }

  private readonly tick = (): void => {
    if (this.front && clock.playing) {
      clock.set(Math.min(this.front.currentTime, this.length || Infinity), true);
      if (this.until !== null && this.front.currentTime >= this.until) {
        this.pause();
      }
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  private stopClock(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  play(): void {
    this.until = null;
    if (!this.front) {
      return;
    }
    if (clock.time >= this.length - 0.05) {
      this.front.seek(0);
      clock.set(0, false);
    }
    this.front.play();
    clock.touch();
    clock.set(clock.time, true);
    if (!this.frame) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  /** Shows a clip's camera or colours before they're kept. The film's own page isn't touched. */
  try(id: string, plan: { move?: CameraMove | null; grade?: Grade | null }): void {
    this.front?.iframeElement.contentWindow?.postMessage({ rout: 'try', id, plan }, '*');
  }

  /** Plays a stretch as soon as the change that was just made is in the picture. */
  glance(from: number, to: number): void {
    this.wanted = { from, to };
    setTimeout(() => this.wanted && !this.back && this.run(from, to), 900);
  }

  private until: number | null = null;
  private run(from: number, to: number): void {
    this.wanted = null;
    clock.seek(Math.max(0, from));
    this.play();
    this.until = to;
  }

  pause(): void {
    this.until = null;
    this.front?.pause();
    this.stopClock();
    clock.touch();
    clock.set(clock.time, false);
  }

  toggle(): void {
    if (clock.playing) {
      this.pause();
    } else {
      this.play();
    }
  }

  private seek(time: number): void {
    const to = Math.min(time, Math.max(0, this.length - 0.001));
    this.front?.seek(to, { keepPlaying: clock.playing });
  }

  sound(volume: number, quiet: boolean): void {
    this.volume = volume;
    this.quiet = quiet;
    if (this.front) {
      this.front.volume = volume;
      this.front.muted = quiet;
    }
  }

  loop(on: boolean): void {
    this.looping = on;
  }

  speed(rate: number): void {
    this.rate = rate;
    if (this.front) {
      this.front.playbackRate = rate;
    }
  }

  /** What is at this point of the picture, in film pixels. */
  at(x: number, y: number): Promise<ViewTarget | null> {
    const frame = this.front?.iframeElement.contentWindow;
    if (!frame) {
      return Promise.resolve(null);
    }
    const id = this.nextAsk++;
    return new Promise((resolve) => {
      this.asks.set(id, resolve);
      setTimeout(() => {
        if (this.asks.delete(id)) {
          resolve(null);
        }
      }, 700);
      // The film has no origin of its own to name.
      frame.postMessage({ rout: 'at', id, x, y }, '*');
    });
  }

  private readonly onMessage = (event: MessageEvent): void => {
    if (event.source !== this.front?.iframeElement.contentWindow || event.data?.rout !== 'found') {
      return;
    }
    const { id, target } = event.data as { id: number; target: ViewTarget | null };
    const answer = this.asks.get(id);
    this.asks.delete(id);
    answer?.(target && typeof target.selector === 'string' && target.box ? target : null);
  };

  close(): void {
    this.gone = true;
    Stage.now = Stage.now === this ? null : Stage.now;
    this.stopClock();
    clock.drive(null);
    window.removeEventListener('message', this.onMessage);
    this.front?.remove();
    this.back?.remove();
  }
}
