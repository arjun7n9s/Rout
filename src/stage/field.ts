// A field of dots, bars or cloth that moves by a rule: pressure in air, waves on water, a landscape of numbers. And the
// globe, with the land on it.
import { BoxGeometry, BufferAttribute, CanvasTexture, Color, type Group, IcosahedronGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace, Vector3 } from 'three';
import { LAND } from './land';

export interface FieldLook {
  /** dots, bars, or sheet: one cloth. */
  as: string;
  /** How far it reaches, in metres, and how many there are each way. */
  wide: number;
  deep: number;
  cols: number;
  rows: number;
  /** How big a dot or a bar is, as a share of the room it has. */
  fill: number;
  colors: string[];
  /** How much it shines by itself. */
  glow: number;
}

export interface Field {
  mesh: Mesh;
  /** How high each is and which colour it has, 0 to 1, row by row from the back. size: how big, aside: how far it has gone sideways. */
  put: (high: Float32Array, tint: Float32Array, size: Float32Array | null, aside: Float32Array | null) => void;
}

const ramp = (colors: Color[], much: number, into: Color): Color => {
  const at = Math.min(1, Math.max(0, much)) * (colors.length - 1);
  const low = Math.min(colors.length - 1, Math.floor(at));
  return into.copy(colors[low]).lerp(colors[Math.min(colors.length - 1, low + 1)], at - low);
};

export function fieldOf({ as, wide, deep, cols, rows, fill, colors, glow }: FieldLook): Field {
  const ramped = (colors.length ? colors : ['#8fb7ff', '#ffffff']).map((color) => new Color(color));
  const tone = new Color();
  const material = new MeshStandardMaterial({ roughness: 0.55, metalness: 0, ...(as === 'sheet' ? { vertexColors: true, side: 2 } : {}) });
  // Instances have a colour each; what shines takes it too.
  if (glow > 0) {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(3)};`);
    };
    material.customProgramCacheKey = () => `field ${glow}`;
  }
  const [dx, dz] = [wide / Math.max(1, cols - 1), deep / Math.max(1, rows - 1)];
  if (as === 'sheet') {
    const cloth = new PlaneGeometry(wide, deep, cols - 1, rows - 1).rotateX(-Math.PI / 2);
    cloth.setAttribute('color', new BufferAttribute(new Float32Array(cols * rows * 3), 3));
    const mesh = new Mesh(cloth, material);
    Object.assign(mesh, { castShadow: true, receiveShadow: true, frustumCulled: false });
    return {
      mesh,
      put(high, tint) {
        const [place, paint] = [cloth.attributes.position as BufferAttribute, cloth.attributes.color as BufferAttribute];
        for (let i = 0; i < cols * rows; i++) {
          place.setY(i, high[i]);
          ramp(ramped, tint[i], tone);
          paint.setXYZ(i, tone.r, tone.g, tone.b);
        }
        place.needsUpdate = true;
        paint.needsUpdate = true;
        cloth.computeVertexNormals();
      },
    };
  }
  const bars = as === 'bars';
  const shape = bars ? new BoxGeometry(1, 1, 1).translate(0, 0.5, 0) : new IcosahedronGeometry(0.5, cols * rows > 1500 ? 2 : 3);
  const mesh = new InstancedMesh(shape, material, cols * rows);
  Object.assign(mesh, { castShadow: true, receiveShadow: true, frustumCulled: false });
  const one = new Matrix4();
  const across = Math.min(dx, dz) * fill;
  return {
    mesh,
    put(high, tint, size, aside) {
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const i = row * cols + col;
          const wideNow = Math.max(1e-5, across * (size ? size[i] : 1));
          one.makeScale(wideNow, bars ? Math.max(1e-4, high[i]) : wideNow, wideNow).setPosition(-wide / 2 + col * dx + (aside ? aside[i] : 0), bars ? 0 : high[i], -deep / 2 + row * dz);
          mesh.setMatrixAt(i, one);
          mesh.setColorAt(i, ramp(ramped, tint[i], tone));
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}

export interface GlobeLook {
  size: number;
  /** dots, or land as it is on maps. */
  as: string;
  land: string;
  sea: string;
  /** How much the land shines by itself. */
  glow: number;
}

/** A place on a globe of radius 1, from its latitude and longitude. With 0, 0 it is in front. */
export function placeOn(lat: number, lon: number): Vector3 {
  const [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  return new Vector3(Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o));
}

/** The land, drawn on the sheet a ball is wrapped in. */
function sheetOf(as: string, land: string, sea: string): HTMLCanvasElement {
  const [wide, high] = [4096, 2048];
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: wide, height: high });
  const pen = canvas.getContext('2d', { willReadFrequently: as === 'dots' }) as CanvasRenderingContext2D;
  const shape = new Path2D(LAND);
  pen.fillStyle = sea;
  pen.fillRect(0, 0, wide, high);
  pen.fillStyle = land;
  pen.scale(wide / 2000, high / 1000);
  if (as !== 'dots') {
    pen.fill(shape);
    return canvas;
  }
  // Dots as far from each other near the poles as on the equator. On the sheet they are drawn as wide as they'd be pulled.
  const step = 1.55;
  const list: Array<[number, number, number]> = [];
  for (let lat = -84; lat <= 84; lat += step) {
    const around = Math.cos((lat * Math.PI) / 180);
    const count = Math.max(1, Math.round((360 * around) / step));
    for (let n = 0; n < count; n++) {
      const lon = -180 + ((n + 0.5) * 360) / count;
      const [x, y] = [((lon + 180) / 360) * 2000, ((90 - lat) / 180) * 1000];
      if (pen.isPointInPath(shape, (x * wide) / 2000, (y * high) / 1000)) {
        list.push([x, y, around]);
      }
    }
  }
  for (const [x, y, around] of list) {
    pen.beginPath();
    pen.ellipse(x, y, 2.9 / Math.max(0.12, around), 2.9, 0, 0, Math.PI * 2);
    pen.fill();
  }
  return canvas;
}

export function globeOf({ size, as, land, sea, glow }: GlobeLook, holder: Group): Mesh {
  const texture = new CanvasTexture(sheetOf(as, land, sea));
  Object.assign(texture, { colorSpace: SRGBColorSpace, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 16 });
  const material = new MeshStandardMaterial({ map: texture, roughness: 0.62, metalness: 0, ...(glow ? { emissive: new Color('#ffffff'), emissiveMap: texture, emissiveIntensity: glow } : {}) });
  const ball = new SphereGeometry(size / 2, 128, 96);
  // three.js has longitude 0 on the right; here it looks at us.
  ball.rotateY(-Math.PI / 2);
  const mesh = new Mesh(ball, material);
  Object.assign(mesh, { castShadow: true, receiveShadow: true });
  mesh.position.y = size / 2;
  holder.add(mesh);
  return mesh;
}
