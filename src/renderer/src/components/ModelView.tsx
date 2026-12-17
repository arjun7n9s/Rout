// 3D models and CAD in the IDE: STL, OBJ, PLY, glTF / GLB, 3MF and FBX through three.js; STEP, IGES and BREP through
// OpenCascade (occt-import-js, WebAssembly) on a worker, started the first time a CAD file opens. Drag to orbit,
// scroll to zoom.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import occtWasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import OcctWorker from '../occt.worker?worker';

const CAD = new Set(['step', 'stp', 'iges', 'igs', 'brep', 'brp']);
// Formats that are usually modelled with Z up; three.js has Y up.
const Z_UP = new Set(['stl', '3mf', 'ply', ...CAD]);

let worker: Worker | null = null;
let wasmSent = false;
let nextRequest = 0;
const waiting = new Map<number, { resolve: (result: OcctResult) => void; reject: (error: Error) => void }>();

/** OpenCascade's WebAssembly, from Rout's own files (read by the main process when Rout runs packaged). */
async function occtWasm(): Promise<Uint8Array> {
  const wasm = new URL(occtWasmUrl, location.href).href;
  return wasm.startsWith('file:') ? window.rout.folders.readAsset(wasm) : new Uint8Array(await (await fetch(wasm)).arrayBuffer());
}

/** Reads a CAD file into meshes on the OpenCascade worker. */
async function readCad(data: Uint8Array, ext: string): Promise<OcctResult> {
  if (!worker) {
    worker = new OcctWorker();
    worker.onmessage = (event: MessageEvent<{ id: number; result?: OcctResult; error?: string }>) => {
      const pending = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      if (event.data.result) {
        pending?.resolve(event.data.result);
      } else {
        pending?.reject(new Error(event.data.error ?? "Couldn't read this CAD file"));
      }
    };
  }
  const wasm = wasmSent ? undefined : await occtWasm();
  wasmSent = true;
  const id = ++nextRequest;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker?.postMessage({ id, ext, data, wasm });
  });
}

function material(color?: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: color ?? 0xb9c6c3, metalness: 0.12, roughness: 0.55, side: THREE.DoubleSide });
}

function meshOf(geometry: THREE.BufferGeometry): THREE.Mesh {
  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  const mat = material();
  if (geometry.getAttribute('color')) {
    mat.vertexColors = true;
    mat.color.set(0xffffff);
  }
  return new THREE.Mesh(geometry, mat);
}

async function loadCad(url: string, ext: string): Promise<THREE.Object3D> {
  const data = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const result = await readCad(data, ext);
  if (!result.success || !result.meshes.length) {
    throw new Error("Couldn't read this CAD file");
  }
  const group = new THREE.Group();
  for (const part of result.meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.attributes.position.array, 3));
    if (part.attributes.normal) {
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(part.attributes.normal.array, 3));
    }
    geometry.setIndex(Array.from(part.index.array));
    const mesh = meshOf(geometry);
    if (part.color) {
      (mesh.material as THREE.MeshStandardMaterial).color.setRGB(part.color[0], part.color[1], part.color[2]);
    }
    mesh.name = part.name ?? '';
    group.add(mesh);
  }
  return group;
}

async function loadModel(url: string, ext: string): Promise<THREE.Object3D> {
  if (CAD.has(ext)) {
    return loadCad(url, ext);
  }
  switch (ext) {
    case 'stl':
      return meshOf(await new STLLoader().loadAsync(url));
    case 'ply':
      return meshOf(await new PLYLoader().loadAsync(url));
    case 'obj': {
      const group = await new OBJLoader().loadAsync(url);
      // Without a material file every part is plain white: give them the viewer's material.
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.material = material();
        }
      });
      return group;
    }
    case 'glb':
    case 'gltf':
      return (await new GLTFLoader().loadAsync(url)).scene;
    case '3mf':
      return new ThreeMFLoader().loadAsync(url);
    case 'fbx':
      return new FBXLoader().loadAsync(url);
    default:
      throw new Error(`.${ext} files aren't supported yet`);
  }
}

interface Stats {
  size: THREE.Vector3;
  triangles: number;
}

export default function ModelView({ url, ext }: { url: string; ext: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const actions = useRef<{ fit: () => void; wireframe: (on: boolean) => void; grid: (on: boolean) => void } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | string>('loading');
  const [stats, setStats] = useState<Stats | null>(null);
  const [wire, setWire] = useState(false);
  const [grid, setGrid] = useState(true);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    let disposed = false;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
    scene.add(camera);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4644, 1.25));
    // The key light rides with the camera, so the side you look at is always lit.
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(2, 3, 4);
    camera.add(key);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    let gridHelper: THREE.GridHelper | null = null;
    let model: THREE.Object3D | null = null;
    let home = { position: new THREE.Vector3(3, 2, 4), target: new THREE.Vector3() };

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    };
    loop();

    actions.current = {
      fit: () => {
        camera.position.copy(home.position);
        controls.target.copy(home.target);
        controls.update();
      },
      wireframe: (on) =>
        model?.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            for (const mat of Array.isArray(child.material) ? child.material : [child.material]) {
              (mat as THREE.MeshStandardMaterial).wireframe = on;
            }
          }
        }),
      grid: (on) => {
        if (gridHelper) {
          gridHelper.visible = on;
        }
      },
    };

    loadModel(url, ext)
      .then((object) => {
        if (disposed) {
          return;
        }
        if (Z_UP.has(ext)) {
          object.rotation.x = -Math.PI / 2;
        }
        const box = new THREE.Box3().setFromObject(object);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // Sit it on the floor, centred.
        object.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
        const holder = new THREE.Group();
        holder.add(object);
        scene.add(holder);
        model = holder;
        const largest = Math.max(size.x, size.y, size.z) || 1;
        gridHelper = new THREE.GridHelper(largest * 3, 24, 0x5f7470, 0x2c3a37);
        (gridHelper.material as THREE.Material).transparent = true;
        (gridHelper.material as THREE.Material).opacity = 0.55;
        scene.add(gridHelper);
        const distance = largest / (2 * Math.tan((camera.fov * Math.PI) / 360)) * 1.7;
        camera.near = largest / 1000;
        camera.far = largest * 100;
        camera.updateProjectionMatrix();
        home = {
          position: new THREE.Vector3(distance * 0.62, size.y * 0.5 + distance * 0.42, distance * 0.78),
          target: new THREE.Vector3(0, size.y * 0.45, 0),
        };
        actions.current?.fit();
        let triangles = 0;
        object.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const geometry = child.geometry as THREE.BufferGeometry;
            triangles += (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3;
          }
        });
        setStats({ size, triangles: Math.round(triangles) });
        setState('ready');
      })
      .catch((error: unknown) => {
        if (!disposed) {
          setState(String((error as Error)?.message ?? error));
        }
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
          child.geometry.dispose();
          for (const mat of Array.isArray(child.material) ? child.material : [child.material]) {
            mat.dispose();
          }
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      actions.current = null;
    };
  }, [url, ext]);

  const format = (value: number) => (value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2));
  return (
    <div className="model-view">
      <div className="model-stage" ref={hostRef} />
      {state === 'loading' ? <div className="model-note">{CAD.has(ext) ? 'Reading the CAD file…' : 'Loading the model…'}</div> : null}
      {state !== 'loading' && state !== 'ready' ? <div className="model-note">{state}</div> : null}
      <div className="model-bar glass">
        {stats ? (
          <span className="model-stats">
            {format(stats.size.x)} × {format(stats.size.z)} × {format(stats.size.y)} · {stats.triangles.toLocaleString()} triangles
          </span>
        ) : (
          <span className="model-stats">.{ext.toUpperCase()}</span>
        )}
        <button className="chip-btn" title="Back to the starting view" onClick={() => actions.current?.fit()}>
          Fit
        </button>
        <button
          className={`chip-btn ${wire ? 'on' : ''}`}
          onClick={() => {
            actions.current?.wireframe(!wire);
            setWire(!wire);
          }}
        >
          Wireframe
        </button>
        <button
          className={`chip-btn ${grid ? 'on' : ''}`}
          onClick={() => {
            actions.current?.grid(!grid);
            setGrid(!grid);
          }}
        >
          Grid
        </button>
      </div>
    </div>
  );
}
