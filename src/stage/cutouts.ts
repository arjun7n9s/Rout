// A cutout in the studio: a person or a thing out of a photo, standing there like a figure of cardboard. It takes the
// light of the room, throws a shadow in its own shape, and has the soft edge its picture has.
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Texture } from 'three';

type Drawable = CanvasImageSource & { width: number; height: number };

const sheetOf = (width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  return [canvas, canvas.getContext('2d', { willReadFrequently: width <= 16 }) as CanvasRenderingContext2D];
};

/** Whether one can see past something in a picture. The round corners of a screenshot don't count. */
export function isCutout(image: Drawable): boolean {
  const [, pen] = sheetOf(16, 16);
  pen.drawImage(image, 0, 0, 16, 16);
  const { data } = pen.getImageData(0, 0, 16, 16);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) {
    clear += Number(data[i] < 26);
  }
  return clear > 12;
}

const laid = (canvas: HTMLCanvasElement, color: boolean): Texture =>
  Object.assign(new CanvasTexture(canvas), { minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 16, ...(color ? { colorSpace: SRGBColorSpace } : {}) });

/** The colours of a picture, and beside what is in it the colours nearest to it: a soft edge has nothing dark in it then. */
function spreadOut(image: Drawable, width: number, height: number): HTMLCanvasElement {
  const [canvas, pen] = sheetOf(width, height);
  for (const step of [48, 24, 12, 6, 3]) {
    const [small, brush] = sheetOf(Math.max(1, Math.round(width / step)), Math.max(1, Math.round(height / step)));
    brush.drawImage(image, 0, 0, small.width, small.height);
    for (let i = 0; i < 4; i++) {
      pen.drawImage(small, 0, 0, width, height);
    }
  }
  pen.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** How much of each place there is, from black to white. */
function shapeOf(image: Drawable, width: number, height: number): HTMLCanvasElement {
  const [canvas, pen] = sheetOf(width, height);
  pen.drawImage(image, 0, 0, width, height);
  pen.globalCompositeOperation = 'source-in';
  pen.fillStyle = '#ffffff';
  pen.fillRect(0, 0, width, height);
  pen.globalCompositeOperation = 'destination-over';
  pen.fillStyle = '#000000';
  pen.fillRect(0, 0, width, height);
  return canvas;
}

/** part: which piece of the picture, from 0 to 1. */
export function cutoutOf(image: Drawable, [across, down, wide, high]: number[], width: number, height: number): Mesh {
  const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
  const [w, h] = [Math.round(image.width * scale), Math.round(image.height * scale)];
  const body = new PlaneGeometry(width, height);
  const { uv } = body.attributes;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, across + uv.getX(i) * wide, 1 - down - high + uv.getY(i) * high);
  }
  const material = new MeshStandardMaterial({ map: laid(spreadOut(image, w, h), true), alphaMap: laid(shapeOf(image, w, h), false), alphaTest: 0.5, roughness: 1, metalness: 0 });
  // A photo has its own light in it already, so only a part of what one sees is the light of the room.
  material.color.setScalar(0.5);
  material.userData.shines = 0.9;
  const mesh = new Mesh(body, material);
  Object.assign(mesh.userData, { cutout: true });
  mesh.castShadow = true;
  return mesh;
}

/**
 * How much there has to be of a place for it to be seen in one of the pictures a frame is made of. Each has another measure,
 * and all of them together are as soft as the edge is.
 */
export const measure = (picture: number, count: number): number => (count === 1 ? 0.5 : 0.02 + 0.96 * ((picture * 0.618034 + 0.31) % 1));
