// A page on a screen: an app, a map, a dial, drawn with HTML and SVG in the scene itself and alive there. It lies in a canvas
// that stays empty. The browser lays it out and paints it as it is at this moment, and the studio takes that as a picture.
import { LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Texture } from 'three';

/** Where the kit put it: the canvas, a frame in it that is as big as the picture, and what was written in the scene. */
export interface Shelf {
  canvas: HTMLCanvasElement;
  page: HTMLElement;
  node: HTMLElement | SVGSVGElement;
  /** How the scene calls it: #map. */
  name: string;
  /** A room that is on a screen and is seen for itself as well: what stands in its place. */
  twin?: HTMLCanvasElement | null;
}

export interface Page {
  texture: Texture;
  /** Whether something in it is different from what was painted last. */
  stale(): boolean;
  /** Paints it as it is now, and says whether there was anything new. */
  paint(): Promise<boolean>;
}

/** What Chromium has for this is so new that nobody has written its types down. */
type Painted = HTMLCanvasElement & { requestPaint(): void };
type Pen = CanvasRenderingContext2D & { drawElementImage(element: Element, x: number, y: number, width: number, height: number): void };

/** So many pixels along its longer side: enough for a screen that fills the frame. */
const LONGEST = 2400;
/** In a window nobody looks at the browser paints nothing. Then it stays what it was. */
const PATIENCE = 1500;

/** How big it is where it was written. Something drawn that doesn't say so is as big as the scene has room for. */
function sizeOf({ node, name }: Shelf, width: number, height: number): [number, number] {
  const view = (node as SVGSVGElement).viewBox?.baseVal;
  if (view?.width && view.height) {
    const fit = Math.min(width / view.width, height / view.height);
    const [wide, high] = [view.width * fit, view.height * fit];
    Object.assign(node.style, { width: `${wide}px`, height: `${high}px` });
    return [wide, high];
  }
  const size: [number, number] = [(node as HTMLElement).offsetWidth || node.clientWidth, (node as HTMLElement).offsetHeight || node.clientHeight];
  if (!size[0] || !size[1]) {
    throw new Error(`${name} has no size. Give it a width and a height in pixels, like the screen it lies on: a phone is 390 by 844, a laptop 1440 by 900.`);
  }
  return size;
}

export async function pageOf(shelf: Shelf): Promise<Page> {
  const { canvas, page, node, name } = shelf;
  const pen = canvas.getContext('2d') as Pen;
  if (!('requestPaint' in canvas) || !pen.drawElementImage) {
    throw new Error(`${name} can't be laid on a screen here: this browser doesn't know how.`);
  }
  const scene = canvas.parentElement as HTMLElement;
  const [width, height] = [scene.offsetWidth || 1920, scene.offsetHeight || 1080];
  Object.assign(page.style, { width: `${width}px`, height: `${height}px` });
  Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
  // Written hidden, so that nobody sees it where it doesn't belong. Here it is seen.
  node.removeAttribute('hidden');
  const { display, visibility } = getComputedStyle(node);
  Object.assign(node.style, { ...(display === 'none' ? { display: 'block' } : {}), ...(visibility === 'hidden' ? { visibility: 'visible' } : {}), margin: '0' });
  await Promise.all([document.fonts.ready, ...[...node.querySelectorAll('img')].map((image) => image.decode().catch(() => undefined))]);
  const [wide, high] = sizeOf(shelf, width, height);
  // What doesn't lie within the scene isn't painted: something larger lies there smaller, and is as sharp all the same.
  const small = Math.min(1, width / wide, height / high);
  const scaled = page.firstElementChild as HTMLElement;
  Object.assign(scaled.style, { width: `${wide}px`, height: `${high}px`, transform: small < 1 ? `scale(${small})` : '' });
  Object.assign(page.style, { width: `${wide * small}px`, height: `${high * small}px` });
  Object.assign(canvas.style, { width: `${wide * small}px`, height: `${high * small}px` });
  const sharp = Math.min(4 / small, Math.max(1, LONGEST / Math.max(wide, high)));
  const [w, h] = [Math.round(wide * sharp), Math.round(high * sharp)];
  Object.assign(canvas, { width: w, height: h });
  const picture = Object.assign(shelf.twin ?? document.createElement('canvas'), { width: w, height: h });
  const brush = picture.getContext('2d') as CanvasRenderingContext2D;
  const texture = new Texture(picture);
  Object.assign(texture, { colorSpace: SRGBColorSpace, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 16, needsUpdate: true });

  let old = true;
  const watch = new MutationObserver(() => (old = true));
  watch.observe(page, { attributes: true, characterData: true, childList: true, subtree: true });
  // A canvas in it changes without a word.
  const restless = Boolean(node.querySelector('canvas'));
  const stale = (): boolean => (old = watch.takeRecords().length > 0 || old || restless);
  const seen = (): boolean => canvas.checkVisibility({ visibilityProperty: true });
  let painting: Promise<boolean> | null = null;
  const paint = (): Promise<boolean> => {
    if (painting || !stale() || !seen()) {
      return painting ?? Promise.resolve(false);
    }
    old = false;
    painting = new Promise<boolean>((done) => {
      const take = (): void => {
        clearTimeout(late);
        pen.reset();
        pen.drawElementImage(page, 0, 0, w, h);
        brush.clearRect(0, 0, w, h);
        brush.drawImage(canvas, 0, 0);
        // It is gone again before anybody could see it.
        pen.clearRect(0, 0, w, h);
        texture.needsUpdate = true;
        done(true);
      };
      const late = setTimeout(() => {
        canvas.removeEventListener('paint', take);
        old = true;
        done(false);
      }, PATIENCE);
      canvas.addEventListener('paint', take, { once: true });
      (canvas as Painted).requestPaint();
    }).finally(() => (painting = null));
    return painting;
  };
  await paint();
  return { texture, stale, paint };
}
