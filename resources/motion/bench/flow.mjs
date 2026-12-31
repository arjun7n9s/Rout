// Slow motion that wasn't filmed as such: the pictures between two frames, drawn by a small model that sees where
// everything goes (RIFE). And the blur of what runs fast, the way a shutter would have it. A picture goes onto the graphics
// card once and stays there until it comes out finished.

const STEP = 64;
/** With its usual layout the runner gets this model wrong on the graphics card, by a lot. With this one it's exact. */
const EXACT = { name: 'webgpu', preferredLayout: 'NCHW' };
/** Two pictures this different aren't one move: there is a cut between them. 0 to 255. */
const CUT = 45;
const AT_ONCE = 4;

const LOAD = `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> values: array<f32>;
override wide: u32;
override high: u32;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) at: vec3u) {
  if (at.x >= wide || at.y >= high) { return; }
  // The model wants whole tiles. Beyond the edge the edge goes on.
  let c = textureLoad(picture, min(at.xy, textureDimensions(picture) - 1), 0);
  let i = at.y * wide + at.x;
  values[i] = c.r;
  values[wide * high + i] = c.g;
  values[2 * wide * high + i] = c.b;
}`;

// Light adds up, not the numbers a screen gets for it.
const ADD = `
struct How { share: f32, first: u32 }
@group(0) @binding(0) var<storage, read> values: array<f32>;
@group(0) @binding(1) var<storage, read_write> sum: array<f32>;
@group(0) @binding(2) var<uniform> how: How;
override wide: u32;
override high: u32;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) at: vec3u) {
  if (at.x >= wide || at.y >= high) { return; }
  for (var c = 0u; c < 3; c++) {
    let i = c * wide * high + at.y * wide + at.x;
    let light = pow(clamp(values[i], 0, 1), 2.2) * how.share;
    sum[i] = select(sum[i] + light, light, how.first == 1);
  }
}`;

const SHOW = `
@group(0) @binding(0) var<storage, read> sum: array<f32>;
override wide: u32;
override high: u32;
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i32(i & 1) * 4 - 1), f32(i32(i >> 1) * 4 - 1), 0, 1);
}
@fragment fn dot(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let i = u32(at.y) * wide + u32(at.x);
  let light = vec3f(sum[i], sum[wide * high + i], sum[2 * wide * high + i]);
  return vec4f(pow(clamp(light, vec3f(0), vec3f(1)), vec3f(1 / 2.2)), 1);
}`;

export function makeFlow({ ortReady, file, picture, write, canvas }) {
  let kept = null;

  /** The model for one size of picture. Knowing the size, all of it runs on the graphics card. */
  async function ready(home, width, height) {
    const [wide, high] = [width, height].map((size) => Math.ceil(size / STEP) * STEP);
    const key = `${width}x${height}`;
    if (kept?.key === key) {
      return kept;
    }
    await kept?.session.release();
    kept = null;
    if (!(await navigator.gpu?.requestAdapter().catch(() => null))) {
      throw new Error('There is no graphics card for that.');
    }
    const ort = await ortReady(home);
    const session = await ort.InferenceSession.create(file(`${home}/models/flow.onnx`), { executionProviders: [EXACT], freeDimensionOverrides: { h: high, w: wide }, preferredOutputLocation: 'gpu-buffer', logSeverityLevel: 3 });
    const device = await ort.env.webgpu.device;
    const shape = { wide, high };
    const compute = (code) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main', constants: shape } });
    const shown = new OffscreenCanvas(width, height);
    const screen = shown.getContext('webgpu');
    screen.configure({ device, format: 'rgba8unorm', alphaMode: 'opaque' });
    const module = device.createShaderModule({ code: SHOW });
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const bytes = 3 * wide * high * 4;
    kept = {
      key, ort, session, device, wide, high, shown, screen, usage, bytes,
      load: compute(LOAD),
      add: compute(ADD),
      show: device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'corner' }, fragment: { module, entryPoint: 'dot', targets: [{ format: 'rgba8unorm' }], constants: shape } }),
      sum: device.createBuffer({ size: bytes, usage }),
      how: device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
    };
    return kept;
  }

  const bound = (device, pipeline, entries) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource })) });

  /** A picture as the model wants it, on the card. */
  function loaded({ device, load, wide, high, bytes, usage, ort }, image) {
    const texture = device.createTexture({ size: [image.width, image.height], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    device.queue.copyExternalImageToTexture({ source: image }, { texture }, [image.width, image.height]);
    const buffer = device.createBuffer({ size: bytes, usage });
    const work = device.createCommandEncoder();
    const pass = work.beginComputePass();
    pass.setPipeline(load);
    pass.setBindGroup(0, bound(device, load, [texture.createView(), { buffer }]));
    pass.dispatchWorkgroups(wide / 8, high / 8);
    pass.end();
    device.queue.submit([work.finish()]);
    texture.destroy();
    return { buffer, tensor: ort.Tensor.fromGpuBuffer(buffer, { dataType: 'float32', dims: [1, 3, high, wide] }) };
  }

  /**
   * Pictures out of the frames of a clip. plan has for each of them the moments it shows, counted in frames of the clip: one
   * between two frames when it's slow, several when it's fast and the shutter was open for all of them. first: how many
   * came out before these.
   */
  async function flow({ home, folder, plan, out, first = 0 }) {
    const name = (i) => `${folder}/f${String(i + 1).padStart(5, '0')}.jpg`;
    const opening = await picture(name(0));
    const card = await ready(home, opening.width, opening.height);
    const { device, session, ort, sum, how, add, show, shown, screen, wide, high } = card;
    const frames = new Map();
    const [, small] = canvas(48, 27);
    const frame = async (i) => {
      const known = frames.get(i);
      if (known) {
        // The ones used last are the ones needed next.
        frames.delete(i);
        frames.set(i, known);
        return known;
      }
      const image = i ? await picture(name(i)) : opening;
      small.drawImage(image, 0, 0, 48, 27);
      const one = { ...loaded(card, image), look: small.getImageData(0, 0, 48, 27).data };
      frames.set(i, one);
      if (frames.size > 14) {
        const [oldest, gone] = frames.entries().next().value;
        frames.delete(oldest);
        gone.buffer.destroy();
      }
      return one;
    };
    const apart = (one, two) => one.look.reduce((all, value, i) => all + Math.abs(value - two.look[i]), 0) / (48 * 27 * 3);
    const put = (buffer, share, isFirst) => {
      device.queue.writeBuffer(how, 0, new Uint8Array(new Float32Array([share, 0]).buffer));
      device.queue.writeBuffer(how, 4, new Uint32Array([isFirst ? 1 : 0]));
      const work = device.createCommandEncoder();
      const pass = work.beginComputePass();
      pass.setPipeline(add);
      pass.setBindGroup(0, bound(device, add, [{ buffer }, { buffer: sum }, { buffer: how }]));
      pass.dispatchWorkgroups(wide / 8, high / 8);
      pass.end();
      device.queue.submit([work.finish()]);
    };
    let drawn = 0;
    const writing = new Set();
    try {
      for (const [n, moments] of plan.entries()) {
        for (const [k, moment] of moments.entries()) {
          const [i, part] = [Math.floor(moment), moment % 1];
          const [one, two] = part > 0.04 && part < 0.96 ? [await frame(i), await frame(i + 1)] : [await frame(Math.round(moment)), null];
          if (!two || apart(one, two) > CUT) {
            put((two && part > 0.5 ? two : one).buffer, 1 / moments.length, !k);
            continue;
          }
          const made = await session.run({ img0: one.tensor, img1: two.tensor, timestep: new ort.Tensor('float32', Float32Array.of(part), [1, 1, 1, 1]) });
          put(made.frame.gpuBuffer, 1 / moments.length, !k);
          made.frame.dispose();
          drawn++;
        }
        const work = device.createCommandEncoder();
        const pass = work.beginRenderPass({ colorAttachments: [{ view: screen.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
        pass.setPipeline(show);
        pass.setBindGroup(0, bound(device, show, [{ buffer: sum }]));
        pass.draw(3);
        pass.end();
        device.queue.submit([work.finish()]);
        const saved = shown.convertToBlob({ type: 'image/jpeg', quality: 0.98 }).then((blob) => write(`${out}/o${String(first + n + 1).padStart(5, '0')}.jpg`, blob));
        writing.add(saved);
        saved.finally(() => writing.delete(saved)).catch(() => undefined);
        if (writing.size >= AT_ONCE) {
          await Promise.race(writing);
        }
      }
      await Promise.all(writing);
    } finally {
      frames.forEach(({ buffer }) => buffer.destroy());
    }
    return { pictures: plan.length, drawn };
  }

  return { flow };
}
