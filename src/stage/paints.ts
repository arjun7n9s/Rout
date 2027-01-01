// What things look like, and what can be done to their surface: paints that make a dozen models from a dozen makers one
// family, a cut that opens them, a line that runs over them and leaves another paint behind, and grains they fall into.
// Every material of the studio goes through worked(), so all of this goes together with all of the rest.
import {
  BackSide, Color, CustomBlending, DoubleSide, FrontSide, Matrix4, MeshDepthMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NoBlending, OneFactor, OneMinusSrcAlphaFactor, MeshLambertMaterial, ShaderChunk, ShaderMaterial,
  SrcAlphaFactor, type Material, type Texture, Vector3, Vector4, ZeroFactor,
} from 'three';

export interface Paint {
  /** One of PAINTS, or what something can be made of: gold, glass, … */
  name: string;
  /** One colour for paints that have one: clay, xray, flat. */
  color: string;
  /** From dark to light, for palette and flat; from one end to the other for ramp. */
  colors: string[];
  /** The colour of the lines round it and along its edges, or '' for none. */
  lines: string;
  /** How thick those are, in pixels of a picture 1080 high. */
  thick: number;
  /** ramp: along which axis. */
  axis: string;
}

/** What every material of a thing listens to. Places are in the thing's own metres, from its foot. */
export interface Touch {
  intoThing: { value: Matrix4 };
  eyeIn: { value: Vector3 };
  /** One side goes where both planes say so; with one of them it is a clean cut, with two a corner is taken out. */
  cutA: { value: Vector4 };
  cutB: { value: Vector4 };
  cutOn: { value: number };
  capColor: { value: Color };
  /** 1: what is cut is full inside. 0: one looks into it. */
  capOn: { value: number };
  deep: { value: number };
  lineColor: { value: Color };
  lineWide: { value: number };
  /** How much of it has fallen into grains. */
  gone: { value: number };
  grain: { value: number };
}
/** The side of a line that runs over a thing on which a paint is seen. */
export interface Keep {
  keep: { value: Vector4 };
  keepOn: { value: number };
}

export const touchOf = (size: number): Touch => ({
  intoThing: { value: new Matrix4() },
  eyeIn: { value: new Vector3() },
  cutA: { value: new Vector4() },
  cutB: { value: new Vector4() },
  cutOn: { value: 0 },
  capColor: { value: new Color('#ff6a3d') },
  capOn: { value: 1 },
  deep: { value: 1.6 / Math.max(1e-3, size) },
  lineColor: { value: new Color('#ffffff') },
  lineWide: { value: 0 },
  gone: { value: 0 },
  grain: { value: 34 / Math.max(1e-3, size) },
});
export const keepAll = (): Keep => ({ keep: { value: new Vector4() }, keepOn: { value: 0 } });

const SPOT_VERTEX = `varying vec3 spotAt; uniform mat4 intoThing;`;
const SPOT_PLACED = `spotAt = (intoThing * modelMatrix * vec4(transformed, 1.)).xyz;`;
const SPOT_FRAGMENT = `varying vec3 spotAt; uniform vec3 eyeIn, capColor, lineColor; uniform vec4 cutA, cutB, keep; uniform float cutOn, capOn, deep, keepOn, lineWide, gone, grain;
  float speckAt(vec3 p) { vec3 q = fract(p * .1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
  float speck(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(speckAt(i), speckAt(i + vec3(1, 0, 0)), f.x), mix(speckAt(i + vec3(0, 1, 0)), speckAt(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(speckAt(i + vec3(0, 0, 1)), speckAt(i + vec3(1, 0, 1)), f.x), mix(speckAt(i + vec3(0, 1, 1)), speckAt(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float past(vec4 plane, vec3 p) { return dot(p, plane.xyz) - plane.w; }
  /** Leaves out what is cut away, what shows another paint, and what has fallen off. Gives how near the nearest line is. */
  float leftOut() {
    float a = past(cutA, spotAt), b = cutOn > 1.5 ? past(cutB, spotAt) : 1e9;
    if (cutOn > .5 && a > 0. && b > 0.) discard;
    float other = past(keep, spotAt);
    if (keepOn > .5 && other > 0.) discard;
    float near = 1e9;
    if (cutOn > .5) near = min(near, cutOn > 1.5 ? max(-a, -b) : -a);
    if (keepOn > .5) near = min(near, -other);
    if (gone > 0.) { float grains = speck(spotAt * grain) * .8 + speck(spotAt * grain * 2.7) * .2 + .001; if (grains < gone * 1.02) discard; near = min(near, (grains - gone * 1.02) * 1.5 / grain); }
    return near;
  }
  /** Whether this is the inside of something that has been cut open, seen from where the cut is. */
  bool inside() { return cutOn > .5 && !gl_FrontFacing && past(cutA, eyeIn) > 0. && (cutOn < 1.5 || past(cutB, eyeIn) > -1e3); }
  vec3 capped() { float far = cutOn > 1.5 ? min(max(-past(cutA, spotAt), 0.), max(-past(cutB, spotAt), 0.)) : max(-past(cutA, spotAt), 0.); return capColor * mix(.5, 1., exp(-far * deep)); }
  vec3 lined(vec3 c, float near) { return lineWide > 0. ? mix(c, lineColor, 1. - smoothstep(lineWide * .35, lineWide, near)) : c; }`;

type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, { value: unknown }> };

/** Lets a material of three.js be cut, scanned and taken apart. more: what this paint does in the shader besides. */
export function worked<T extends Material>(material: T, touch: Touch, keep: Keep, more?: (shader: Shader) => void, key = ''): T {
  // How much it shines in the colour it has. In the material's own data, because copies of it have that too.
  const shines = Number(material.userData.shines ?? 0);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, touch, keep);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SPOT_VERTEX}`).replace('#include <project_vertex>', `#include <project_vertex>\n${SPOT_PLACED}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SPOT_FRAGMENT}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat nearLine = leftOut();')
      // Of many, one that is marked takes the colour of its mark, as light or dark as it was. White is no mark.
      .replace('#include <color_fragment>', '#ifndef MARKED\n#include <color_fragment>\n#endif')
      .replace('#include <alphahash_fragment>', `#ifdef MARKED
        float marked = clamp(distance(vColor.rgb, vec3(1.)) * 2.5, 0., 1.);
        diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb * (.45 + .75 * sqrt(dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)))), marked);
      #endif
      #include <alphahash_fragment>`)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance *= .1;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (capOn > .5 && inside()) gl_FragColor = vec4(capped(), 1.);\ngl_FragColor.rgb = lined(gl_FragColor.rgb, nearLine);');
    if (shines) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${shines.toFixed(3)};`);
    }
    if (material.userData.orb) {
      // A ball of light is hottest where one looks straight into it.
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nfloat into = pow(clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 1.7);\ntotalEmissiveRadiance = mix(totalEmissiveRadiance * .5, mix(totalEmissiveRadiance, vec3(max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b))), .45) * 1.35, into);`);
    }
    more?.(shader);
  };
  material.customProgramCacheKey = () => `worked ${key} ${shines} ${material.userData.orb ? 'orb' : ''}`;
  return material;
}

/** The same for its shadow: what is gone throws none. */
export function shadowOf(touch: Touch, keep: Keep): MeshDepthMaterial {
  const made = new MeshDepthMaterial();
  made.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, touch, keep);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SPOT_VERTEX}`).replace('#include <project_vertex>', `#include <project_vertex>\n${SPOT_PLACED}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${SPOT_FRAGMENT}`).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nleftOut();');
  };
  made.customProgramCacheKey = () => 'worked shadow';
  return made;
}

// ---- paints ------------------------------------------------------------------------------------------------------------

/** What a paint is good for, for guides and for error messages. */
export const PAINTS: Record<string, string> = {
  own: 'as its maker painted it',
  palette: 'its lights and darks in your colours: makes models from anywhere one family',
  clay: 'one matt colour, its shape alone',
  flat: 'like a drawing: a light and a shaded tone in your colours, with lines if you want them',
  comic: 'its own colours the way they are printed: light and shade with a hard edge, dots where they meet, strokes in the dark, a bright rim',
  ink: 'paper with lines on it',
  blueprint: 'light lines on a blue ground',
  xray: 'only its edges shine, and one sees what is inside',
  ramp: 'colours from one end to the other: heat, pressure, depth',
  dark: 'a black shape',
};

const stops = (colors: string[], count: number): Color[] => Array.from({ length: count }, (_, i) => new Color(colors[Math.min(i, colors.length - 1)] ?? '#888888'));
/** A colour somebody has chosen should look like it where the light falls on it. */
const FULL_LIGHT = 1.22;
const TONES = `#define FULL 1.22
  uniform vec3 tones[5]; uniform float toneCount;
  vec3 toned(float much) { float at = clamp(much, 0., 1.) * (toneCount - 1.); int low = int(floor(at)); vec3 a = tones[low], b = tones[min(low + 1, int(toneCount) - 1)]; return mix(a, b, smoothstep(.18, .82, fract(at))); }`;
/** How light a colour looks, with more room for the dark ones: most models are darker than they seem. */
const LIGHTNESS = `float lightOf(vec3 c) { return pow(clamp(dot(c, vec3(.2126, .7152, .0722)), 0., 1.), .42); }`;

/** The key lamp, where it stands on average, and its shadow: for paints that know only light and shade. */
const SHADED = `
  vec3 keyAt = normalize((viewMatrix * vec4(keyFrom, 0.)).xyz);
  float much = dot(normal, keyAt);
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow keyShadow = directionalLightShadows[0];
    float free = receiveShadow ? getShadow(directionalShadowMap[0], keyShadow.shadowMapSize, keyShadow.shadowIntensity, keyShadow.shadowBias, keyShadow.shadowRadius, vDirectionalShadowCoord[0]) : 1.;
  #else
    float free = 1.;
  #endif
  float litUp = smoothstep(.04, .1, much) * free;`;

/** Where the key lamp stands, for the whole studio, and the one that draws edges. */
export const keyFrom = { value: new Vector3(-0.5, 0.75, 0.45) };
export const rimFrom = { value: new Vector3(0.5, 0.4, -0.7) };
/** How many pixels high the picture is: dots and strokes are as large on every one. */
export const tall = { value: 1080 };
/** Light and shade for paints that know where the lamps are, and what colour. */
export const lampColors = { key: { value: new Color(1, 1, 1) }, rim: { value: new Color(1, 1, 1) } };

/** The light of what shines in the studio itself, a window, a lamp on a desk, apart from that of the big lamps. */
const LAMPS_APART = ShaderChunk.lights_fragment_begin.replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', 'vec3 nearLamps = reflectedLight.directDiffuse;\n#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');

const COMIC = `uniform vec3 keyFrom, rimFrom, keyColor, rimColor, dark; uniform float tall;
  float grid(vec2 p, float turn, float wide) { float c = cos(turn), s = sin(turn); vec2 q = mat2(c, -s, s, c) * p / wide; return length(fract(q) - .5); }`;
/** Whether the page shows through the studio: light that is added has to cover then. */
export const overPage = { value: false };

/** What something is made of, in a paint of its own. */
type Stuff = (name: string, color: string) => MeshPhysicalMaterial;

/** A material for a mesh in a paint. was: what it was made of before. null when the paint knows its maker's own. */
export function paintOf(paint: Paint, was: MeshStandardMaterial, touch: Touch, keep: Keep, stuffOf: Stuff, box: { low: number; high: number }): Material {
  const { name } = paint;
  const side = DoubleSide;
  const relief = { normalMap: was.normalMap ?? null, bumpMap: was.bumpMap ?? null };
  if (name === 'own') {
    const same = was.clone();
    const clear = ((same as unknown as MeshPhysicalMaterial).transmission ?? 0) > 0;
    Object.assign(same, { side: clear ? FrontSide : side, shadowSide: DoubleSide });
    return worked(same, touch, keep, undefined, 'own');
  }
  if (name === 'palette') {
    const same = new MeshPhysicalMaterial({ color: was.color, map: was.map, vertexColors: was.vertexColors, emissive: was.emissive, emissiveMap: was.emissiveMap, emissiveIntensity: Math.min(1, was.emissiveIntensity) * 0.5, normalMap: was.normalMap, normalScale: was.normalScale, alphaMap: was.alphaMap, alphaTest: was.alphaTest, transparent: was.transparent && was.opacity < 0.98, opacity: was.opacity, roughness: 0.62, specularIntensity: 0.3, metalness: 0, side });
    const own = { tones: { value: stops(paint.colors, 5) }, toneCount: { value: Math.max(2, Math.min(5, paint.colors.length)) }, wasMetal: { value: was.metalness } };
    return worked(same, touch, keep, (shader) => {
      Object.assign(shader.uniforms, own);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${TONES}\n${LIGHTNESS}\nuniform float wasMetal;`)
        // A coarser look at the texture: its scratches and letters would be noise in three colours.
        .replace('#include <map_fragment>', '#ifdef USE_MAP\ndiffuseColor *= texture2D(map, vMapUv, 2.5);\n#endif')
        .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ndiffuseColor.rgb = toned(lightOf(diffuseColor.rgb) * mix(1., .82, wasMetal)) * FULL;');
    }, 'palette');
  }
  if (name === 'clay') {
    const same = new MeshPhysicalMaterial({ color: new Color(paint.color || '#dcd8d0').multiplyScalar(FULL_LIGHT), roughness: 0.8, specularIntensity: 0.35, sheen: 0.12, sheenRoughness: 0.6, sheenColor: new Color(paint.color || '#dcd8d0').lerp(new Color('#ffffff'), 0.5), ...relief, side });
    return worked(same, touch, keep, undefined, 'clay');
  }
  if (name === 'flat' || name === 'ink' || name === 'blueprint' || name === 'dark') {
    // Paper has a light and a dark side too, only hardly.
    const fills = name === 'flat' ? (paint.colors.length ? paint.colors : [paint.color || '#c9d2e0']) : [paint.color || { ink: '#fbf8f1', blueprint: '#123a63', dark: '#0b0c10' }[name]];
    const shade = { flat: 0.62, ink: 0.9, blueprint: 0.9, dark: 1 }[name];
    const same = new MeshStandardMaterial({ color: fills.length > 1 ? was.color : fills[0], map: fills.length > 1 ? was.map : null, vertexColors: fills.length > 1 && was.vertexColors, alphaMap: was.alphaMap, alphaTest: was.alphaTest, roughness: 1, metalness: 0, side });
    const own = { tones: { value: stops(fills, 5) }, toneCount: { value: Math.min(5, fills.length) }, keyFrom, shade: { value: shade } };
    return worked(same, touch, keep, (shader) => {
      Object.assign(shader.uniforms, own);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${TONES}\n${LIGHTNESS}\nuniform vec3 keyFrom; uniform float shade;`)
        .replace('#include <map_fragment>', '#ifdef USE_MAP\ndiffuseColor *= texture2D(map, vMapUv, 3.);\n#endif')
        .replace('#include <opaque_fragment>', `${SHADED}
          vec3 fill = toneCount > 1.5 ? toned(lightOf(diffuseColor.rgb)) : tones[0];
          outgoingLight = fill * mix(vec3(shade * .94, shade * .96, shade * 1.06), vec3(1.), litUp);
          #include <opaque_fragment>`);
    }, 'flat');
  }
  if (name === 'comic') {
    // Print doesn't mirror anything, so this needs less work than what the rest is made of.
    const same = new MeshLambertMaterial({ color: was.color, map: was.map, vertexColors: was.vertexColors, emissive: was.emissive, emissiveMap: was.emissiveMap, emissiveIntensity: was.emissiveIntensity, alphaMap: was.alphaMap, alphaTest: was.alphaTest, transparent: was.transparent && was.opacity < 0.98, opacity: was.opacity, side });
    same.userData.glows = was.userData.glows;
    const own = { keyFrom, rimFrom, tall, keyColor: lampColors.key, rimColor: lampColors.rim, dark: { value: new Color(paint.color || '#23284a') } };
    return worked(same, touch, keep, (shader) => {
      Object.assign(shader.uniforms, own);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${COMIC}`)
        .replace('#include <lights_fragment_begin>', LAMPS_APART)
        .replace('#include <opaque_fragment>', `${SHADED}
          vec3 own = diffuseColor.rgb;
          vec2 spot = gl_FragCoord.xy * 1080. / tall;
          // The brush isn't even: a little lighter here, a little darker there, along the thing.
          float daub = speck(spotAt * grain * vec3(.5, .16, .5)) * .6 + speck(spotAt * grain * vec3(1.6, .5, 1.6)) * .4;
          float day = (much * .5 + .5) * mix(.45, 1., free) + (daub - .5) * .13;
          // Three tones: in the light, half way, in the dark. Where the light goes over into the next one there are dots.
          float dots = grid(spot, .42, 7.5);
          float high = smoothstep(-.07, .07, (day - .62) * 2.3 - (dots - .36)), low = smoothstep(-.06, .06, (day - .4) * 2.6 - (dots - .36));
          vec3 shade = own * mix(vec3(.3), dark * 1.5 + .06, .62);
          // Strokes of a pen in the dark, never quite the same length.
          float stroke = abs(fract((spot.x * .82 + spot.y * .57) / 11. + speck(spotAt * grain * .9) * .8) - .5) * 2.;
          shade *= 1. - .3 * smoothstep(.72, .9, stroke) * smoothstep(.62, .4, speck(spotAt * grain * .5 + 7.)) * (1. - low);
          vec3 half1 = mix(shade, own * keyColor, .64);
          vec3 tone = mix(mix(shade, half1, low), own * keyColor * 1.12, high);
          // In the light the paper has its dots too, hardly seen.
          tone *= 1. + .1 * high * smoothstep(.3, .22, grid(spot, .42, 7.5));
          vec3 eye = normalize(vViewPosition);
          float edge = 1. - clamp(dot(normal, eye), 0., 1.);
          float behind = dot(normal, normalize((viewMatrix * vec4(rimFrom, 0.)).xyz));
          // Only what is round has a rim: a floor seen from the side is no edge, and the corner of a board is too small for one.
          float turns = length(fwidth(normal)) * tall / 1080.;
          float rim = smoothstep(.56, .64, edge * (.62 + .6 * behind)) * smoothstep(-.1, .2, behind) * smoothstep(.0012, .005, turns) * (1. - smoothstep(.1, .22, turns));
          // What shines in the room itself falls on everything as it is, without steps.
          outgoingLight = tone + nearLamps * 1.5 + outgoingLight * .12 + rimColor * rim * (.18 + .82 * own) * .95 + totalEmissiveRadiance;
          #include <opaque_fragment>`);
    }, 'comic');
  }
  if (name === 'ramp') {
    const same = new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.6, specularIntensity: 0.3, metalness: 0, ...relief, side });
    const own = { tones: { value: stops(paint.colors, 5) }, toneCount: { value: Math.max(2, Math.min(5, paint.colors.length)) }, along: { value: new Vector3(Number(paint.axis === 'x'), Number(!/^[xz]$/.test(paint.axis)), Number(paint.axis === 'z')) }, ends: { value: new Vector3(box.low, box.high, 0) } };
    return worked(same, touch, keep, (shader) => {
      Object.assign(shader.uniforms, own);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${TONES}\nuniform vec3 along, ends;`)
        .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\ndiffuseColor.rgb = toned((dot(spotAt, along) - ends.x) / max(.0001, ends.y - ends.x));\ntotalEmissiveRadiance += diffuseColor.rgb * .35;');
    }, 'ramp');
  }
  if (name === 'xray') {
    return xray(new Color(paint.color || '#7fd4ff'), touch, keep);
  }
  const same = stuffOf(name, paint.color);
  Object.assign(same, { side: same.transmission > 0 ? FrontSide : side, shadowSide: DoubleSide, normalMap: relief.normalMap });
  return worked(same, touch, keep, undefined, name);
}

/** Only what one sees from the side shines. On a dark ground it is light, on a light one it is a tint. */
function xray(color: Color, touch: Touch, keep: Keep): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...touch, ...keep, color: { value: color }, strength: { value: 1 } },
    vertexShader: `#include <common>\n#include <skinning_pars_vertex>\n${SPOT_VERTEX} varying vec3 seenAt, standing;
      void main() {
        #include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>
        standing = transformedNormal; seenAt = -mvPosition.xyz; ${SPOT_PLACED}
      }`,
    fragmentShader: `#include <common>\n${SPOT_FRAGMENT} varying vec3 seenAt, standing; uniform vec3 color; uniform float strength;
      void main() {
        float near = leftOut();
        float edge = 1. - abs(dot(normalize(standing), normalize(seenAt)));
        float much = (.02 + .62 * pow(edge, 2.3)) * strength;
        gl_FragColor = vec4(lined(color * (1. + edge * .6), near), lineWide > 0. ? max(much, 1. - smoothstep(lineWide * .35, lineWide, near)) : much);
      }`,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneFactor,
    blendSrcAlpha: overPage.value ? OneFactor : ZeroFactor,
    blendDstAlpha: overPage.value ? OneMinusSrcAlphaFactor : OneFactor,
  });
}

// ---- lines -------------------------------------------------------------------------------------------------------------

/**
 * For drawn lines the things are seen once more: which way each spot faces, how far off it is, and with which pen it is
 * drawn. A line goes where one of these jumps. Taken for every picture that is added up, so lines are as smooth as all else.
 */
export function penOf(touch: Touch, keep: Keep, ink: string, thick: number, piece: number): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: '300 es',
    uniforms: { ...touch, ...keep, ink: { value: new Color(ink || '#000000') }, thick: { value: ink ? thick : 0 }, piece: { value: piece } },
    vertexShader: `#include <common>\n#include <skinning_pars_vertex>\n${SPOT_VERTEX} varying vec3 standing; varying float far;
      void main() {
        #include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>
        standing = transformedNormal; far = -mvPosition.z; ${SPOT_PLACED}
      }`,
    fragmentShader: `#include <common>\n${SPOT_FRAGMENT} varying vec3 standing; varying float far; uniform vec3 ink; uniform float thick, piece;
      layout(location = 0) out vec4 shape; layout(location = 1) out vec4 pen;
      void main() {
        leftOut();
        vec3 n = normalize(standing) * (gl_FrontFacing ? 1. : -1.);
        if (inside()) n = vec3(0., 0., 1.);
        shape = vec4(n.xy, inside() ? piece + .5 : piece, far);
        pen = vec4(ink, thick / 16.);
      }`,
    side: DoubleSide,
    blending: NoBlending,
  });
}

/** Draws the lines into a picture. */
export const DRAW_LINES = `precision highp float; in vec2 v; out vec4 result; uniform sampler2D one, shape, pen; uniform vec2 size; uniform float wobble, tick;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec4 c = texture(one, v);
    vec2 p = v;
    // A hand doesn't follow an edge exactly.
    if (wobble > 0.) p += (vec2(soft(v * size / size.y * 26. + tick * 7.3), soft(v * size / size.y * 26. - tick * 4.1 + 40.)) - .5) * wobble / size.y;
    float high = size.y / 1080.;
    float widest = 0.; vec3 color = vec3(0.); float nearest = 1e9;
    vec4 here = texture(shape, p);
    float mine = here.w > 0. ? here.w : 1e6;
    vec4 drawn[8]; vec4 pens[8];
    float most = texture(pen, p).a * 16.;
    for (int i = 0; i < 8; i++) { float turn = float(i) * .7854; most = max(most, texture(pen, p + vec2(cos(turn), sin(turn)) * 3. * high / size).a * 16.); }
    if (most < .1) { result = c; return; }
    float hit = 0.;
    for (int i = 0; i < 8; i++) {
      float turn = float(i) * .7854;
      vec2 q = p + vec2(cos(turn), sin(turn)) * most * .5 * high / size;
      vec4 there = texture(shape, q); vec4 with = texture(pen, q);
      float other = there.w > 0. ? there.w : 1e6;
      vec3 a = vec3(here.xy, sqrt(max(0., 1. - dot(here.xy, here.xy)))), b = vec3(there.xy, sqrt(max(0., 1. - dot(there.xy, there.xy))));
      float flatly = 1. + 5. * (1. - min(a.z, b.z));
      bool jump = abs(other - mine) > .02 * min(other, mine) * flatly;
      bool crease = min(here.w, there.w) > 0. && dot(a, b) < .62;
      bool part = min(here.w, there.w) > 0. && abs(here.z - there.z) > .25;
      if (jump || crease || part) hit = 1.;
      if (with.a > 0. && other < nearest) { nearest = other; color = with.rgb; }
    }
    vec4 own = texture(pen, p);
    if (own.a > 0. && mine <= nearest * 1.02) color = own.rgb;
    result = mix(c, vec4(color, 1.), hit);
  }`;

export { BackSide };
