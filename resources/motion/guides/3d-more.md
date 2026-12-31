# 3d-more: what the studio can't do. Blender for cloth, smoke, hair and things that break; three.js for thousands of things grown from numbers

Read guide 3d first: nearly everything is done there, live and faster. This is for the rest.

- **Blender** (`blender`), if it is installed: gives you a video with a transparent background (or one picture), which you lay over anything. About half a second to a second a frame, so 30 to 90 frames. Another angle means rendering again. It can also write a model for the studio: `bpy.ops.export_scene.gltf(filepath=FILM + "/assets/thing.glb")`.
- **three.js** (`get` "lib:three"): cities, landscapes, particles, data as space, made from numbers in a scene. It plays live. About a quarter of a second a frame when the film is written.

## Blender: a model turns into place
`find` kind 3d, `get` it, then `blender` with frames 45, width 1080, height 1080 and this script. `scene`, `FILM` and `FRAMES` are there; the background is transparent, 30 frames a second.
```python
import bpy, math
from mathutils import Vector

# 1. The thing: a model from Poly Haven, brought to 2 units and stood on the ground.
bpy.ops.import_scene.gltf(filepath=FILM + "/assets/3d/schooldesk-01/SchoolDesk_01_1k.gltf")
parts = [o for o in scene.objects if o.type == "MESH"]
low = Vector((min((o.matrix_world @ Vector(c))[i] for o in parts for c in o.bound_box) for i in range(3)))
high = Vector((max((o.matrix_world @ Vector(c))[i] for o in parts for c in o.bound_box) for i in range(3)))
size = 2 / max(high - low)
stand = bpy.data.objects.new("stand", None)
scene.collection.objects.link(stand)
for o in [o for o in scene.objects if o.parent is None and o is not stand]:
    o.parent = stand
stand.scale = (size,) * 3
middle = (low + high) / 2 * size
turn = bpy.data.objects.new("turn", None)
scene.collection.objects.link(turn)
stand.parent = turn
stand.location = (-middle.x, -middle.y, -low.z * size)

# 2. It turns into place: fast at first, slow at the end.
turn.rotation_euler.z = math.radians(-150)
turn.keyframe_insert("rotation_euler", frame=1)
turn.rotation_euler.z = math.radians(-28)
turn.keyframe_insert("rotation_euler", frame=FRAMES)
for layer in turn.animation_data.action.layers:
    for strip in layer.strips:
        for bag in strip.channelbags:
            for curve in bag.fcurves:
                for key in curve.keyframe_points:
                    key.interpolation = "EXPO"
                    key.easing = "EASE_OUT"

# 3. Light: a warm key, a cold edge from behind, a soft fill.
def light(place, power, size, color):
    lamp = bpy.data.lights.new("light", "AREA")
    lamp.energy, lamp.size, lamp.color = power, size, color
    o = bpy.data.objects.new("light", lamp)
    o.location = place
    o.rotation_euler = (Vector((0, 0, 0.8)) - Vector(place)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)
light((-3, -3.5, 4), 420, 1.6, (1, 0.86, 0.68))
light((3.4, 2.6, 2.6), 520, 1.2, (0.5, 0.7, 1))
light((2.5, -4, 1.2), 70, 3, (1, 1, 1))
scene.world = bpy.data.worlds.new("dark")

# 4. The camera looks at it from a little above, with a long lens.
lens = bpy.data.cameras.new("cam")
lens.lens = 62
cam = bpy.data.objects.new("cam", lens)
cam.location = (0, -5.4, 2.3)
cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(cam)
scene.camera = cam
scene.view_settings.view_transform = "AgX"
```
- Your own material: `mat = bpy.data.materials.new("gold"); mat.use_nodes = True; b = mat.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (1, .62, .12, 1); b.inputs["Metallic"].default_value = 1; b.inputs["Roughness"].default_value = .18`.
- Type in 3D: `bpy.ops.object.text_add()`, then `o.data.body`, `o.data.extrude = .12`, `o.data.bevel_depth = .015`, `o.data.align_x = "CENTER"`, a font with `bpy.data.fonts.load(path to a .ttf)`.
- Dark metal looks like nothing without something bright to mirror: add one or two big soft lights close by.
- Render one frame first (frames 1), look, correct the light and the crop, then the whole move.
- In the scene, give it a ground: a soft ellipse as shadow under it, `filter: drop-shadow` on the wrapper.

## three.js: a city grows
```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #0b0d12; }
  #city-view { position: absolute; inset: 0; width: 1920px; height: 1080px; }
</style>
<div id="root" data-composition-id="city" data-width="1920" data-height="1080" data-duration="4">
  <canvas id="city-view" width="1920" height="1080"></canvas>
</div>
<script type="module">
import * as THREE from "./assets/vendor/three.module.min.js";
const kit = window.kit(document);
const tl = gsap.timeline({ paused: true });
const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('#city-view'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(1920, 1080, false);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#10131b');
scene.fog = new THREE.Fog('#10131b', 26, 74);
const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 200);
const sun = new THREE.DirectionalLight('#ffd3a0', 4.2);
sun.position.set(-18, 16, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34 });
scene.add(sun, new THREE.HemisphereLight('#4d6a9c', '#1a1210', 1.1));

const side = 36;
const chance = kit.dice(12);
const houses = Array.from({ length: side * side }, (_, i) => {
  const [x, z] = [(i % side) - side / 2, Math.floor(i / side) - side / 2];
  const far = Math.hypot(x, z);
  return { x: x * 1.25, z: z * 1.25, tall: 0.5 + chance() ** 3 * 9 * Math.max(0.2, 1 - far / 22), late: far * 0.028 + chance() * 0.25, hot: chance() > 0.985 };
});
const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.1 }), houses.length);
mesh.castShadow = true;
mesh.receiveShadow = true;
houses.forEach(({ hot }, i) => mesh.setColorAt(i, new THREE.Color(hot ? '#ff5a2c' : '#c9cfda')));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#3a4152', roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(mesh, floor);

const place = new THREE.Matrix4();
const view = { t: 0 };
const draw = () => {
  // Every frame comes from the time alone.
  houses.forEach(({ x, z, tall, late }, i) => {
    const t = Math.min(1, Math.max(0, (view.t - late) / 0.7));
    const grow = Math.max(0.001, tall * (1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2));
    mesh.setMatrixAt(i, place.makeScale(1, grow, 1).setPosition(x, grow / 2, z));
  });
  mesh.instanceMatrix.needsUpdate = true;
  const turn = 0.5 + view.t * 0.16;
  camera.position.set(Math.sin(turn) * 34, 17 - view.t * 2.4, Math.cos(turn) * 34);
  camera.lookAt(0, 2, 0);
  renderer.render(scene, camera);
};
draw();
tl.fromTo(view, { t: 0 }, { t: 4, duration: 4, ease: 'none', onUpdate: draw }, 0);
window.__timelines['city'] = tl;
</script>
</template>
```
- Everything in `draw` follows from the time. No clocks, no `Math.random()`: `kit.dice(seed)`.
- `preserveDrawingBuffer: true`, `renderer.setSize(…, false)`, one `draw()` before the timeline.
- Light is the look: one strong low sun with shadows, a weak cold sky, fog in the ground's colour. One accent.
- Labels and type go over the canvas as normal HTML.
