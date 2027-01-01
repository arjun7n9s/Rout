// Rout's motion kit: small moves that are hard to get right from nothing. Every one adds to a GSAP timeline at a time you
// give, in seconds, and is the same on every render. Times are the scene's own. Read it, use it, change it.
//
// A scene starts with   const kit = window.kit(document);   so that '#root' and '.card' mean its own.
(() => {
  // Frames are drawn in any order, and GSAP winds back by putting back what it found. What it finds on a thing in a shown scene
  // is "visible", and something visible shines through a scene that is hidden. So things here are hidden, or as visible as
  // what they are in.
  gsap.registerPlugin({
    name: 'visibility',
    init(target, to, { vars }) {
      const plain = (value) => (value === 'visible' ? 'inherit' : value);
      const from = vars.startAt?.visibility;
      Object.assign(this, { style: target.style, from: plain(from ?? target.style.visibility), to: plain(to) });
      this._props.push('visibility');
    },
    // On the way from one to the other a thing is there, like in CSS.
    render: (ratio, { style, from, to }) => (style.visibility = ratio === 0 ? from : ratio === 1 ? to : 'inherit'),
  });

  // From "inset(0 100% 0 0)" to "inset(0 0 0 0)" GSAP writes "inset(0 45 0 0)" on the way. 45 without a unit means nothing, so
  // the browser keeps what was there, and a wipe is a jump. A zero gets the unit that the others have.
  const UNITS = { clipPath: '%', webkitClipPath: '%', filter: 'px', backdropFilter: 'px', boxShadow: 'px', textShadow: 'px', backgroundPosition: 'px', backgroundSize: 'px', borderRadius: 'px', inset: 'px', margin: 'px', padding: 'px', maskPosition: 'px', maskSize: 'px', objectPosition: 'px' };
  const measured = (value, unit) => {
    const inside = [];
    return value.replace(/([\w-]*)\(|\)|(?<![\w.%#-])0(?![\w.%])/g, (found, name) => {
      if (name !== undefined) inside.push(name);
      else if (found === ')') inside.pop();
      // Shares and colours have none.
      else if (!inside.length || /^(inset|polygon|circle|ellipse|rect|xywh|blur|drop-shadow)$/.test(inside[inside.length - 1])) return `0${unit}`;
      return found;
    });
  };
  const css = gsap.core.globals().CSSPlugin.prototype;
  const { init } = css;
  css.init = function (target, vars, tween, ...more) {
    for (const some of [vars, tween.vars.startAt]) {
      for (const name in some) if (UNITS[name] && typeof some[name] === 'string') some[name] = measured(some[name], UNITS[name]);
    }
    return init.call(this, target, vars, tween, ...more);
  };

  const dice = (seed) => () => {
    seed = (seed * 16807 + 11) % 2147483647;
    return seed / 2147483647;
  };
  const svg = (name, attributes = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    return node;
  };
  const px = (value) => Math.round(value * 10) / 10;
  // What was drawn ahead of a shot the film engine shows wherever it is, also in something hidden. Once everything is where it
  // belongs at this moment, the shot and the names in it say themselves that they are gone.
  const hideWith = (box, names = () => []) => queueMicrotask(() => {
    const gone = getComputedStyle(box).visibility === 'hidden';
    [box, ...names()].forEach((node) => node.toggleAttribute('data-gone', gone));
  });
  // Where an element sits inside another, before any animation moved it.
  const place = (node, inside) => {
    let [x, y, at] = [0, 0, node];
    while (at && at !== inside) {
      x += at.offsetLeft;
      y += at.offsetTop;
      at = at.offsetParent;
    }
    return { x, y, width: node.offsetWidth, height: node.offsetHeight };
  };
  // Where a part of a picture sits. The part is in percent of the whole picture: [x, y, width, height].
  const placeOf = (node, [x, y, width, height], inside) => {
    const box = place(node, inside);
    const name = node.id ? `#${node.id}` : node.tagName.toLowerCase();
    if (!box.width || !box.height) throw new Error(`kit: ${name} has no size yet. Give the picture a width and a height in its style.`);
    const [wide, high] = [node.naturalWidth || node.videoWidth || 0, node.naturalHeight || node.videoHeight || 0];
    let [left, top, w, h] = [0, 0, box.width, box.height];
    const { objectFit, objectPosition } = getComputedStyle(node);
    if (wide && high && /cover|contain/.test(objectFit)) {
      const scale = Math[objectFit === 'cover' ? 'max' : 'min'](box.width / wide, box.height / high);
      const [across, down] = objectPosition.split(' ').map((one) => (one.endsWith('%') ? parseFloat(one) / 100 : 0.5));
      [w, h] = [wide * scale, high * scale];
      [left, top] = [(box.width - w) * across, (box.height - h) * down];
    }
    return { x: box.x + left + (w * x) / 100, y: box.y + top + (h * y) / 100, width: (w * width) / 100, height: (h * height) / 100, picture: { x: box.x + left, y: box.y + top, width: w, height: h } };
  };

  /**
   * Has GSAP read an element's transform now. The first time it touches one it folds CSS translate, rotate and scale into its
   * own, wherever they are at that moment: what moves with those needs it done before.
   */
  const apart = (node) => (gsap.getProperty(node, 'x'), node);

  /**
   * A piece of the scene's own page that is a picture on something in the studio: an app, a map, a dial. It goes on a shelf,
   * where nobody sees it and everything in it goes on moving.
   */
  const shelves = new WeakMap();
  /** A whole room with a studio of its own in it: it may be the picture first, and turn out to be on a screen later. */
  const isRoom = (node) => Boolean(node.querySelector?.('.kit-stage')) && node.checkVisibility({ visibilityProperty: true });
  const shelfOf = (node, name) => {
    if (!shelves.has(node)) {
      let twin = null;
      if (isRoom(node)) {
        const { left, top, width, height, zIndex } = getComputedStyle(node);
        twin = Object.assign(document.createElement('canvas'), { className: 'kit-twin' });
        Object.assign(twin.style, { left, top, width, height, zIndex });
        node.before(twin);
      }
      const canvas = document.createElement('canvas');
      canvas.className = 'kit-shelf';
      canvas.setAttribute('layoutsubtree', '');
      const page = document.createElement('div');
      page.className = 'kit-page';
      (node.closest('[data-composition-id]') ?? document.body).append(canvas);
      canvas.append(page);
      page.append(document.createElement('div'));
      page.firstElementChild.append(node);
      shelves.set(node, { canvas, page, node, name, twin });
    }
    return shelves.get(node);
  };
  /** An SVG of the scene as a file of its own, in the colours it has here. whole: all of it, also what isn't drawn yet at this moment. */
  const fileOf = (node, whole = false) => {
    const copy = node.cloneNode(true);
    const [own, other] = [node, copy].map((one) => [one, ...one.querySelectorAll('*')]);
    own.forEach((one, i) => {
      const style = getComputedStyle(one);
      if (whole) other[i].removeAttribute('style');
      ['fill', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', ...(whole ? [] : ['opacity'])].forEach((name) => other[i].style.setProperty(name, style.getPropertyValue(name)));
    });
    const { width, height } = node.viewBox.baseVal;
    const fine = 1600 / Math.max(width, height, 1);
    Object.entries({ xmlns: 'http://www.w3.org/2000/svg', width: width * fine, height: height * fine }).forEach(([name, value]) => copy.setAttribute(name, value));
    ['id', 'class', 'hidden'].forEach((name) => copy.removeAttribute(name));
    copy.style.display = 'block';
    return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  };

  /** Noise as a picture: paper fibres, film grain. */
  const noise = (frequency, contrast, seed, size = 420) => `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="3" seed="${seed}" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${contrast} 0 0 0 ${-contrast * 0.42}"/></filter><rect width="${size}" height="${size}" filter="url(#n)"/></svg>`,
  )}")`;

  /**
   * What painted shots are looked at through: camera, light, focus, air and film, in one pass on the graphics card.
   * One canvas does it for every shot of the film.
   */
  const LENS = `#version 300 es
    precision highp float;
    in vec2 v;
    out vec4 result;
    uniform sampler2D now, base, far, lightA, lightB, front;
    uniform vec2 frame, fits, at, slide, smear, lit;
    uniform float zoom, turn, grow, time, focus, blur, light, warm, contrast, colour, black, haze, dust, glow, edge, grain, fringe, crisp, cut, near;
    uniform bool first, deep;
    uniform vec4 lamps[4];
    uniform vec3 tints[4];
    uniform vec4 beam, beamTint;

    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
    }
    float smoke(vec2 p) {
      float sum = 0., size = .5;
      for (int i = 0; i < 4; i++) { sum += noise(p) * size; p = p * 2.03 + 17.7; size *= .5; }
      return sum;
    }
    vec3 linear(vec3 c) { return c * (c * (c * .305306 + .682171) + .012523); }
    vec3 shown(vec3 c) { return max(1.055 * pow(max(c, 0.), vec3(.4166667)) - .055, 0.); }
    float grey(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }

    // The same shot, painted once more in another light. For the pose it was painted from that is the picture itself. For any
    // other pose only what the light does to the place is taken over, not the shapes.
    vec3 under(vec3 c, sampler2D other, vec2 uv, float soft, float much) {
      if (first) return mix(c, linear(textureLod(other, uv, soft).rgb), much);
      vec3 a = linear(textureLod(other, uv, 3.5).rgb) + .3 * linear(textureLod(other, uv, 5.5).rgb) + .1 * linear(textureLod(other, uv, 7.5).rgb);
      vec3 b = linear(textureLod(base, uv, 3.5).rgb) + .3 * linear(textureLod(base, uv, 5.5).rgb) + .1 * linear(textureLod(base, uv, 7.5).rgb);
      return c * mix(vec3(1.), clamp((a + .0004) / (b + .0004), 0., 4.), much);
    }
    vec3 lighted(vec3 c, vec2 uv, float soft) {
      if (lit.x > 0.) c = under(c, lightA, uv, soft, lit.x);
      if (lit.y > 0.) c = under(c, lightB, uv, soft, lit.y);
      return c;
    }
    vec3 look(vec2 uv, float soft) { return lighted(linear(textureLod(now, uv, soft).rgb), uv, soft); }

    // Sharper than the card's own enlarging: a picture is usually seen a bit bigger than it was painted.
    vec3 sharp(vec2 uv) {
      vec2 size = vec2(textureSize(now, 0)), p = uv * size, c = floor(p - .5) + .5, f = p - c;
      vec2 a = f * (-.5 + f * (1. - .5 * f)), b = 1. + f * f * (-2.5 + 1.5 * f), d = f * (.5 + f * (2. - 1.5 * f)), e = f * f * (-.5 + .5 * f);
      vec2 m = b + d, l = (c - 1.) / size, r = (c + 2.) / size, q = (c + d / m) / size;
      vec4 sum = vec4(textureLod(now, vec2(q.x, l.y), 0.).rgb, 1.) * m.x * a.y + vec4(textureLod(now, vec2(l.x, q.y), 0.).rgb, 1.) * a.x * m.y
        + vec4(textureLod(now, q, 0.).rgb, 1.) * m.x * m.y + vec4(textureLod(now, vec2(r.x, q.y), 0.).rgb, 1.) * e.x * m.y + vec4(textureLod(now, vec2(q.x, r.y), 0.).rgb, 1.) * m.x * e.y;
      vec3 seen = sum.rgb / sum.a;
      seen += (seen - textureLod(now, uv, 1.6).rgb) * crisp;
      return lighted(linear(clamp(seen, 0., 1.)), uv, 0.);
    }

    vec2 place(vec2 s) {
      vec2 p = (s - .5) * frame;
      float c = cos(turn), n = sin(turn);
      return at + mat2(c, -n, n, c) * p / frame * fits / zoom;
    }
    // Near things pass by faster than far ones.
    vec2 past(vec2 uv) {
      if (!deep || dot(slide, slide) == 0.) return uv;
      vec2 q = uv;
      for (int i = 0; i < 14; i++) q = mix(q, uv + slide * (textureLod(far, q, 0.).r - focus), .5);
      return q;
    }

    vec3 through(vec2 uv) {
      vec2 dot1 = fits / zoom / frame;
      // The shutter is open for half a frame: what goes fast is smeared along its way.
      vec2 way = smear + (v - .5) * frame * grow;
      if (length(way) > 1.6) {
        vec3 sum = vec3(0.);
        float start = hash(v * frame + time) - .5, soft = max(0., log2(length(way) / 18.));
        for (int i = 0; i < 18; i++) sum += look(uv + way * ((float(i) + .5 + start) / 18. - .5) * dot1, soft);
        return sum / 18.;
      }
      float reach = deep ? blur * abs(textureLod(far, uv, 0.).r - focus) * frame.y / 1080. : 0.;
      if (reach < .7) return sharp(uv);
      // An open iris: bright points become discs, and what is in focus doesn't bleed into what isn't.
      vec3 sum = vec3(0.);
      float all = 0.;
      for (int i = 0; i < 30; i++) {
        float k = float(i) + .5, a = k * 2.39996;
        vec2 q = uv + vec2(cos(a), sin(a)) * sqrt(k / 30.) * reach * dot1;
        float own = blur * abs(textureLod(far, q, 0.).r - focus) * frame.y / 1080.;
        vec3 c = look(q, log2(1. + reach * .2));
        float weight = mix(.12, 1., smoothstep(0., 1., own / reach)) * (1. + 6. * grey(c));
        sum += c * weight;
        all += weight;
      }
      return sum / all;
    }

    float motes(vec2 p, float size, float seed) {
      vec2 g = p * size + vec2(time * .05, -time * .09) * (1. + seed * .13), i = floor(g), f = fract(g) - .5;
      float h = hash(i + seed * 31.7);
      if (h < .7) return 0.;
      vec2 off = (vec2(hash(i + seed + 3.1), hash(i + seed + 9.7)) - .5) * .5 + .12 * vec2(sin(time * (.3 + h) + h * 40.), cos(time * (.2 + h) + h * 70.));
      float r = mix(.012, .05, hash(i + seed + 5.3));
      return smoothstep(r, r * .1, length(f - off)) * (.35 + .65 * abs(sin(time * (.5 + h) + h * 90.)));
    }

    void main() {
      vec2 uv = past(place(v));
      float wide = frame.x / frame.y, dist = deep ? textureLod(far, uv, 0.).r : .5;
      vec3 c = through(uv);
      if (fringe > 0.) {
        vec2 out1 = (v - .5) * dot(v - .5, v - .5) * 4. * fringe / frame * fits / zoom;
        c.r = look(uv - out1, .4).r;
        c.b = look(uv + out1, .4).b;
      }
      // Lamps shine on what is painted there, so they lie on the things and not over them.
      vec3 more = vec3(0.), air = vec3(0.);
      for (int i = 0; i < 4; i++) {
        if (lamps[i].w == 0.) continue;
        vec2 d = (lamps[i].xy - uv) / fits * vec2(wide, 1.);
        float fall = exp(-dot(d, d) / (lamps[i].z * lamps[i].z));
        more += tints[i] * lamps[i].w * fall;
        air += tints[i] * lamps[i].w * fall * fall * .012;
      }
      c = c * (light + more) + air;
      vec3 around = (look(uv, 6.) * .6 + look(uv, 7.5) * .8) * light + air * 6.;
      if (beamTint.a > 0.) {
        vec2 d = (uv - beam.xy) / fits * vec2(wide, 1.);
        float a = atan(d.y, d.x) - beam.z;
        a = atan(sin(a), cos(a));
        vec3 shaft = beamTint.rgb * beamTint.a * smoothstep(beam.w, beam.w * .3, abs(a)) * exp(-length(d) * 1.2) * (.45 + .75 * smoke(d * 3. + vec2(time * .05, -time * .03)));
        c += shaft * .3;
        around += shaft;
      }
      // Smoke and dust are only seen where there is light, so black stays black.
      if (haze > 0.) {
        vec2 p = uv / fits * vec2(wide, 1.);
        float n = smoke(p * 2.2 + vec2(-time * .035, time * .02) + smoke(p * 3. + time * .025) * .8);
        vec3 lifted = around * haze * smoothstep(.28, .8, n) * (deep ? 1.35 - textureLod(far, uv, 4.).r : .85);
        c += lifted * clamp(1. - c, 0., 1.);
      }
      if (dust > 0.) {
        vec2 p = uv / fits * vec2(wide, 1.);
        c += (around * 2.2 + .004) * dust * (motes(p, 9., 1.) + motes(p + slide * .4, 15., 2.) * .8 + motes(p + slide * .2, 24., 3.) * .6);
      }
      if (glow > 0.) {
        vec3 sum = vec3(0.);
        for (int i = 0; i < 4; i++) {
          float soft = 2.6 + float(i) * 1.2;
          vec2 s = exp2(soft) * .5 / vec2(textureSize(now, 0));
          vec3 t = (look(uv + s, soft) + look(uv - s, soft) + look(uv + vec2(s.x, -s.y), soft) + look(uv + vec2(-s.x, s.y), soft)) * .25;
          // Only what shines against its surroundings glows, a bright sky doesn't.
          sum += t * smoothstep(.08, .6, grey(t)) * clamp(1.6 - grey(around) * 3., .25, 1.) * (i == 3 ? vec3(1.3, .85, .7) : vec3(1.));
        }
        c += sum * glow * .55 * (light + more * .5) * clamp(1. - c * .8, 0., 1.);
      }
      c *= vec3(1. + .16 * warm, 1., 1. - .16 * warm);
      c = pow(max(c, 0.) / .18, vec3(contrast)) * .18;
      c = max(mix(vec3(grey(c)), c, colour), 0.);
      c = mix(c, .8 + .2 * tanh((c - .8) / .2), step(.8, c));
      c *= 1. - edge * .8 * smoothstep(.3, .84, length((v - .5) * vec2(1.12, 1.)));
      c = black + (1. - black) * shown(c);
      if (grain > 0.) {
        float beat = floor(time * 24.), size = frame.y / 1080., l = grey(c);
        float g = hash(floor(v * frame / (1.4 * size)) + vec2(beat * 37., beat * 17.)) + hash(floor(v * frame / (2.6 * size)) + vec2(beat * 11., beat * 53.)) - 1.;
        c += g * grain * .07 * (.25 + .75 * smoothstep(0., .3, l) * (1. - .6 * smoothstep(.7, 1., l)));
      }
      c += (hash(v * frame + time * 60.) - .5) / 255.;
      float mask = cut > 1.5 ? smoothstep(near - .035, near + .035, dist) : cut > .5 ? textureLod(front, uv, 0.).a : 1.;
      result = vec4(clamp(c, 0., 1.), 1.) * mask;
    }`;
  let glass = null;
  const lens = () => {
    if (glass) return glass;
    const face = document.createElement('canvas');
    const gl = face.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) return (glass = { gl });
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p;out vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, LENS]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`kit.shot: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const spots = new Map();
    const spot = (name) => {
      if (!spots.has(name)) spots.set(name, gl.getUniformLocation(program, name));
      return spots.get(name);
    };
    // Pictures stay on the card while there's room. A long film has more of them than that.
    const kept = new Map();
    const picture = (image) => {
      let texture = kept.get(image);
      kept.delete(image);
      if (!texture) {
        texture = gl.createTexture();
        gl.activeTexture(gl.TEXTURE15);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      }
      kept.set(image, texture);
      if (kept.size > 28) {
        const [oldest] = kept.keys();
        gl.deleteTexture(kept.get(oldest));
        kept.delete(oldest);
      }
      return texture;
    };
    glass = {
      gl,
      face,
      spot,
      picture,
      show(unit, name, image) {
        const texture = picture(image);
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(spot(name), unit);
      },
    };
    return glass;
  };

  /**
   * A whole layer that goes fast is smeared along its way, as by a shutter that's open for two thirds of a frame. Single
   * things get that from the film's own shutter (data-motion-blur on its root), which leaves out layers as big as the frame.
   */
  let smears = 0;
  /** A clip's own colours (kit.shots) stay while something else is done to it. */
  const tinted = (node, more) => [node.dataset.kitGrade, more].filter(Boolean).join(' ') || 'none';
  const smear = (tl, node, at, seconds, ease, dx, dy) => {
    const eased = gsap.parseEase(ease);
    const speed = (k) => Math.max(0, eased(Math.min(1, k + 0.012)) - eased(Math.max(0, k - 0.012))) / 0.024;
    const fastest = Math.max(...Array.from({ length: 49 }, (_, i) => speed(i / 48)));
    const way = Math.hypot(dx, dy);
    const wide = ((way * fastest) / seconds / 30) * 0.67;
    if (wide < 8) return;
    const soft = Math.min(130, wide * 0.29) / way;
    const id = `kit-smear-${++smears}`;
    const holder = svg('svg', { width: 0, height: 0, style: 'position:absolute' });
    const filter = svg('filter', { id, filterUnits: 'userSpaceOnUse', x: -20000, y: -20000, width: 60000, height: 60000, 'color-interpolation-filters': 'sRGB' });
    const blur = svg('feGaussianBlur', { stdDeviation: '0 0' });
    filter.append(blur);
    holder.append(filter);
    node.parentNode.append(holder);
    tl.set(node, { filter: tinted(node, `url(#${id})`) }, at);
    // It grows and goes with the speed, so at both ends there is none.
    tl.fromTo(blur, { attr: { stdDeviation: '0.01 0.01' } }, { attr: { stdDeviation: `${px(Math.abs(dx) * soft) + 0.01} ${px(Math.abs(dy) * soft) + 0.01}` }, duration: seconds, ease: (k) => speed(k) / fastest, immediateRender: false }, at);
    tl.set(node, { filter: tinted(node) }, at + seconds);
  };

  /** A see-through sheet over all of its parent. */
  const sheet = (style = '') => {
    const node = document.createElement('div');
    node.className = 'kit-sheet';
    node.style.cssText = style;
    node.setAttribute('data-layout-ignore', '');
    return node;
  };

  /** Puts a thing somewhere else in the page without a change in how it looks, however its style is addressed ('#shot > img'). */
  const LOOKS = 'position left top right bottom width height margin-left margin-top margin-right margin-bottom padding-left padding-top padding-right padding-bottom display overflow box-sizing z-index object-fit object-position opacity filter mix-blend-mode clip-path mask-image transform transform-origin translate rotate scale color background-color background-image background-size background-position background-repeat border-radius box-shadow font-family font-size font-weight font-style line-height letter-spacing text-align text-transform white-space'.split(' ');
  const moved = (node, move) => {
    const looks = [node, ...node.querySelectorAll('*')].slice(0, 60).map((part) => {
      const style = getComputedStyle(part);
      return [part, LOOKS.map((name) => [name, style.getPropertyValue(name)])];
    });
    move();
    for (const [part, was] of looks) {
      const style = getComputedStyle(part);
      was.forEach(([name, value]) => value && style.getPropertyValue(name) !== value && part.style.setProperty(name, value));
    }
    return node;
  };
  /** Puts a thing on a sheet of its own, where it stands: what is done to the sheet leaves the thing alone. */
  const wrapped = (node) => {
    const layer = sheet();
    const { zIndex } = getComputedStyle(node);
    if (zIndex !== 'auto') layer.style.zIndex = zIndex;
    node.before(layer);
    moved(node, () => layer.append(node));
    node.style.pointerEvents = 'auto';
    return layer;
  };

  /**
   * Copies of a thing that look like it at every moment. They're made once the scene has set everything up; call what this
   * returns whenever they are seen, and they take over what has changed, after everything else has moved. Paintings, studios
   * and videos are only there once.
   */
  const twins = (node, hosts) => {
    const pairs = [];
    queueMicrotask(() => {
      const parts = [node, ...node.querySelectorAll('*')];
      hosts.forEach((host) => {
        const twin = node.cloneNode(true);
        const copies = [twin, ...twin.querySelectorAll('*')];
        parts.forEach((part, i) => pairs.push([part, copies[i]]));
        host.prepend(twin);
      });
    });
    let waiting = false;
    return () => {
      if (waiting) return;
      waiting = true;
      queueMicrotask(() => {
        waiting = false;
        for (const [from, to] of pairs) {
          if (from.style && to.style.cssText !== from.style.cssText) to.style.cssText = from.style.cssText;
          if (!from.childElementCount && to.textContent !== from.textContent) to.textContent = from.textContent;
        }
      });
    };
  };

  /** Scales of colours, from dark to light: how light something is says which colour it gets. */
  const TONES = {
    ember: [[0, '#050203'], [0.22, '#3a0508'], [0.45, '#b3160f'], [0.66, '#ff6418'], [0.84, '#ffbf52'], [1, '#fff6dc']],
    gold: [[0, '#120702'], [0.35, '#7c3206'], [0.62, '#f08a1d'], [0.85, '#ffcf7d'], [1, '#fff3d8']],
    red: [[0, '#080002'], [0.4, '#8f0610'], [0.7, '#f0212b'], [0.9, '#ff8f86'], [1, '#ffeceb']],
    blue: [[0, '#040a16'], [0.4, '#17427f'], [0.7, '#5fa3e0'], [1, '#eef7ff']],
    ice: [[0, '#03060c'], [0.35, '#17384f'], [0.65, '#6fa7bd'], [0.85, '#cfe6ea'], [1, '#ffffff']],
    heat: [[0, '#05010f'], [0.16, '#1a0a6b'], [0.32, '#6a0fa0'], [0.47, '#c7186b'], [0.62, '#ff5a1c'], [0.8, '#ffc21f'], [1, '#fffbe0']],
    negative: [[0, '#f6f4ef'], [1, '#040404']],
    ghost: [[0, '#07090c'], [0.16, '#eef2f4'], [0.4, '#2a3138'], [0.62, '#07090c'], [0.85, '#cfd6da'], [1, '#ffffff']],
    mono: [[0, '#000000'], [1, '#ffffff']],
  };
  /** The same as three curves of 33 points. contrast 0 to 2, light -1 to 1. */
  const scaleOf = (tones, { contrast = 0.3, light = 0 } = {}) => {
    const named = typeof tones === 'string' ? TONES[tones] : tones.map((tone, i) => (Array.isArray(tone) ? tone : [i / Math.max(1, tones.length - 1), tone]));
    if (!named) throw new Error(`kit: there are no tones called ${tones}. There are ${Object.keys(TONES).join(', ')}, or give your own colours from dark to light.`);
    const stops = named.map(([at, colour]) => [at, gsap.utils.splitColor(colour).slice(0, 3).map((part) => part / 255)]);
    const harder = (x, much) => x + (x * x * (3 - 2 * x) - x) * Math.min(1, Math.max(0, much));
    const rows = Array.from({ length: 33 }, (_, i) => {
      const x = harder(harder((i / 32) ** (2 ** -light), contrast), contrast - 1);
      const found = stops.findIndex(([at], n) => n > 0 && at >= x - 1e-6);
      const next = found < 0 ? stops.length - 1 : found;
      const [[from, a], [to, b]] = [stops[next - 1], stops[next]];
      const share = Math.min(1, Math.max(0, (x - from) / Math.max(1e-6, to - from)));
      return a.map((part, c) => Math.round((part + (b[c] - part) * share) * 1000) / 1000);
    });
    return [0, 1, 2].map((c) => rows.map((row) => row[c]).join(' '));
  };

  /**
   * The studios of a film open one after the other, the one on screen first: thirty at once would keep everybody waiting
   * for all of them. While the film plays, only those open that are seen soon.
   */
  const line = (window.__kitLine ??= { waiting: [], busy: false, timer: 0 });
  const advance = () => {
    clearTimeout(line.timer);
    if (line.busy || !line.waiting.length) return;
    const needs = line.waiting.map(({ need }) => need());
    const soonest = Math.min(...needs);
    if (soonest > 5 && window.__player?.isPlaying?.()) {
      line.timer = setTimeout(advance, 400);
      return;
    }
    line.busy = true;
    line.waiting.splice(needs.indexOf(soonest), 1)[0].go();
  };
  const inTurn = (need) => new Promise((go) => {
    line.waiting.push({ need, go });
    clearTimeout(line.timer);
    line.timer = setTimeout(advance, 40);
  });
  const nextInTurn = () => {
    line.busy = false;
    clearTimeout(line.timer);
    // The page gets a breath in between, so that a click is heard.
    line.timer = setTimeout(advance, 30);
  };

  /**
   * Numbers that change over time, each with its own list of moves. What one is at a moment follows from the list alone, never
   * from the last frame. A move goes to a value, by one ('+=90'), or to so many times what it is ('*=0.9').
   */
  const from = (was, to) => {
    if (typeof to !== 'string') return to;
    const [, sign, much] = /^([+*-])=(-?[\d.]+)$/.exec(to);
    return sign === '*' ? was * Number(much) : was + Number(much) * (sign === '-' ? -1 : 1);
  };
  const numbers = (whose, starts, given = {}) => {
    const tracks = new Map();
    const number = (name, begin) => tracks.has(name) || tracks.set(name, { begin, keys: [] });
    const names = Object.keys(starts);
    const known = (name) => {
      if (!names.includes(name)) throw new Error(`${whose} has no ${name}. It has ${names.join(', ')}.`);
      return name;
    };
    Object.keys(given).forEach(known);
    names.forEach((name) => number(name, given[name] ?? starts[name]));
    const goal = (name, i) => {
      const { at, to } = tracks.get(name).keys[i];
      return typeof to === 'function' ? to() : typeof to === 'string' ? from(value(name, at, i), to) : to;
    };
    const value = (name, t, count = tracks.get(name).keys.length) => {
      const { begin, keys } = tracks.get(name);
      for (let i = count - 1; i >= 0; i--) {
        const { at, long, ease } = keys[i];
        if (t + 0.0001 < at) continue;
        const to = goal(name, i);
        if (t >= at + long) return to;
        const done = ease(Math.max(0, (t - at) / long));
        return value(name, at, i) * (1 - done) + to * done;
      }
      return begin;
    };
    const move = (name, at, to, { seconds: long = 0, ease = 'power2.inOut' } = {}) => {
      const { keys } = tracks.get(name);
      if (typeof to !== 'function' && !(typeof to === 'string' ? /^[+*-]=-?\d*\.?\d+$/.test(to) : Number.isFinite(to))) throw new Error(`${whose}: ${name} can't go to ${to}. It takes a number, or '+=10', '-=10', '*=0.9'.`);
      if (!Number.isFinite(at)) throw new Error(`${whose}: ${name} goes to ${to}, but at what time? It was given ${at}.`);
      keys.push({ at, to, long, ease: gsap.parseEase(ease) });
      keys.sort((a, b) => a.at - b.at);
      return at + long;
    };
    /** Comes from a value to what it is anyway. Until then it waits there, if nothing has moved it yet. */
    const arrive = (name, at, where, how) => {
      const { begin, keys } = tracks.get(name);
      const first = !keys.some((key) => key.at <= at);
      const back = first ? begin : value(name, at);
      move(name, first ? -1 : at, from(back, where));
      return move(name, at, back, how);
    };
    /** How far it goes while the shutter is open. A cut is no movement. */
    const speed = (name, t) => {
      const { keys } = tracks.get(name);
      const i = keys.findLastIndex((key) => t + 0.0001 >= key.at);
      if (i < 0 || t >= keys[i].at + keys[i].long) return 0;
      const { at, long, ease } = keys[i];
      const done = (when) => ease(Math.min(1, Math.max(0, (when - at) / long)));
      return (goal(name, i) - value(name, at, i)) * (done(t + 1 / 96) - done(t - 1 / 96));
    };
    return { names, number, known, value, move, arrive, speed };
  };

  /** A camera in somebody's hands: how it is turned (sideways, up, over) and where it has gone (sideways, up), in thousandths. */
  const read = new Map();
  const held = (how, t, seed = 0) => {
    if (!HELD[how]) throw new Error(`Nobody holds a camera like ${how}. It is ${Object.keys(HELD).join(', ')}.`);
    const [count, turned, gone, words] = HELD[how];
    if (!read.has(how)) {
      const letter = (i) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(words[i]);
      read.set(how, Float32Array.from({ length: words.length / 2 }, (_, i) => ((letter(i * 2) * 64 + letter(i * 2 + 1)) / 2047.5 - 1) * (i < count * 3 ? turned : gone)));
    }
    const rows = read.get(how);
    // Recorded at 24 pictures a second, and it goes round without a seam.
    const at = (t * 24 + seed * 37) % count;
    const [i, share] = [Math.floor(at), at % 1];
    return [0, 1, 2, 3, 4].map((row) => {
      const [a, b, c, d] = [-1, 0, 1, 2].map((k) => rows[row * count + ((i + k + count) % count)]);
      return b + 0.5 * share * (c - a + share * (2 * a - 5 * b + 4 * c - d + share * (3 * (b - c) + d - a)));
    });
  };

  const make = (page) => {
  /** Where a scene begins that isn't in the film yet: what it asks for first says it. */
  let aside = null;
  const all = (what) => {
    const found = typeof what === 'string' ? [...page.querySelectorAll(what)] : what?.nodeType ? [what] : [...(what ?? [])];
    if (!found.length) throw new Error(`kit: there is no ${typeof what === 'string' ? what : 'element'} in this scene`);
    return found;
  };
  const one = (what) => all(what)[0];
  /** How wide and how high the film is. */
  const shape = () => ['width', 'height'].map((side, i) => Number(page.querySelector('[data-composition-id][data-width]')?.dataset[side]) || [1920, 1080][i]);
  /** Where the filters of a scene are kept. */
  const keepFilter = (filter) => {
    const holder = svg('svg', { width: 0, height: 0, style: 'position:absolute' });
    holder.append(filter);
    (page.querySelector('[data-composition-id]') ?? document.body).append(holder);
    return filter;
  };
  /** A filter that gives a picture one scale of colours. Returns its address. */
  const toned = (tones, { contrast, light, much = 1 } = {}) => {
    const id = `kit-tone-${++smears}`;
    const filter = svg('filter', { id, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' });
    const map = svg('feComponentTransfer', { result: 'toned' });
    scaleOf(tones, { contrast, light }).forEach((values, c) => map.append(svg(`feFunc${'RGB'[c]}`, { type: 'table', tableValues: values })));
    filter.append(svg('feColorMatrix', { type: 'matrix', values: `${'.2126 .7152 .0722 0 0 '.repeat(3)}0 0 0 1 0` }), map);
    if (much < 1) filter.append(svg('feComposite', { in: 'toned', in2: 'SourceGraphic', operator: 'arithmetic', k1: 0, k2: much, k3: 1 - much, k4: 0 }));
    keepFilter(filter);
    return `url(#${id})`;
  };
  /** What an element's picture goes through anyway, from its style or from kit.tone. */
  const filterNow = (node) => {
    const own = node.dataset.kitGrade ?? getComputedStyle(node).filter;
    return own && own !== 'none' ? own : '';
  };
  const kit = {
    dice,
    noise,
    /** Where an element lies inside another, whatever moves it later: { x, y, width, height }. */
    place: (what, inside) => place(one(what), one(inside)),

    /**
     * Where a part of a picture lies inside an element: { x, y, width, height }. The part is in percent of the picture, as look
     * with words gives it: kit.part('#page img', [22.4, 45.3, 6.1, 1.1], '#world').
     */
    part: (what, part, inside) => placeOf(one(what), part, one(inside)),

    /** Cuts text into words or letters that can move on their own. Letters stay together as words, so lines still break. */
    split(what, by = 'words', { mask = false } = {}) {
      return all(what).flatMap((node) => {
        const parts = [];
        const cut = (parent) => {
          for (const child of [...parent.childNodes]) {
            if (child.nodeType === 1 && child.tagName !== 'BR') {
              cut(child);
            } else if (child.nodeType === 3 && child.textContent.trim()) {
              const holder = document.createDocumentFragment();
              for (const piece of child.textContent.split(/(\s+)/)) {
                if (!piece.trim()) {
                  if (piece) holder.append(' ');
                  continue;
                }
                const word = document.createElement('span');
                word.className = 'kit-w';
                if (by === 'letters') {
                  word.style.whiteSpace = 'nowrap';
                  for (const letter of piece) {
                    const span = document.createElement('span');
                    span.className = 'kit-l';
                    span.textContent = letter;
                    word.append(span);
                    parts.push(span);
                  }
                } else {
                  word.textContent = piece;
                  parts.push(word);
                }
                if (mask) {
                  const window = document.createElement('span');
                  window.className = 'kit-mask';
                  window.append(word);
                  holder.append(window);
                } else {
                  holder.append(word);
                }
              }
              child.replaceWith(holder);
            }
          }
        };
        cut(node);
        // What was said about the whole line (that it may be covered, or run out of the frame) is true for its parts.
        for (const { name, value } of node.attributes) if (name.startsWith('data-layout-')) parts.forEach((part) => part.setAttribute(name, value));
        return parts;
      });
    },

    /**
     * Type arrives. how: 'rise' out of a mask, 'blur' into focus, 'slam' down big, 'drop' from above with weight,
     * 'type' as on a keyboard, 'pop' one by one, 'slide' from the side, 'flip' on a hinge. Returns the end time.
     */
    enter(tl, what, at, how = 'rise', { by, each, seconds, from = 'start' } = {}) {
      const plans = {
        rise: { by: 'words', each: 0.055, seconds: 0.62, ease: 'expo.out', mask: true, start: { yPercent: 140, rotation: 4 }, end: { yPercent: 0, rotation: 0 } },
        blur: { by: 'words', each: 0.07, seconds: 0.2, ease: 'power3.out', start: { opacity: 0, filter: 'blur(9px)' }, end: { opacity: 1, filter: 'blur(0px)' } },
        slam: { by: 'words', each: 0.13, seconds: 0.24, ease: 'power4.in', start: { opacity: 0, scale: 2.6 }, end: { opacity: 1, scale: 1 } },
        drop: { by: 'letters', each: 0.028, seconds: 0.5, ease: 'back.out(1.5)', start: { opacity: 0, y: '-0.7em', rotation: -9 }, end: { opacity: 1, y: 0, rotation: 0 } },
        type: { by: 'letters', each: 0.042, seconds: 0.001, ease: 'none', start: { opacity: 0 }, end: { opacity: 1 } },
        pop: { by: 'words', each: 0.075, seconds: 0.34, ease: 'back.out(2.1)', start: { opacity: 0, scale: 0.4 }, end: { opacity: 1, scale: 1 } },
        slide: { by: 'words', each: 0.05, seconds: 0.6, ease: 'expo.out', start: { opacity: 0, x: '1.1em' }, end: { opacity: 1, x: 0 } },
        flip: { by: 'words', each: 0.07, seconds: 0.55, ease: 'power4.out', start: { opacity: 0, rotationX: -88, transformOrigin: '50% 100%', transformPerspective: 900 }, end: { opacity: 1, rotationX: 0 } },
      };
      const plan = plans[how] ?? plans.rise;
      const parts = by === 'whole' ? all(what) : kit.split(what, by ?? plan.by, { mask: plan.mask });
      const step = each ?? plan.each;
      const length = seconds ?? plan.seconds;
      // In one piece there is no mask to come out of.
      const hidden = by === 'whole' && plan.mask;
      tl.fromTo(parts, { ...plan.start, ...(hidden ? { opacity: 0, yPercent: 60 } : {}) }, { ...plan.end, ...(hidden ? { opacity: 1 } : {}), duration: length, ease: plan.ease, stagger: { each: step, from } }, at);
      return at + length + step * Math.max(0, parts.length - 1);
    },

    /** And leaves: quicker than it came, all in one move. how: 'blur', 'up', 'down', 'shrink', 'cut'. */
    leave(tl, what, at, how = 'blur', { seconds = 0.2, each = 0 } = {}) {
      const ends = { blur: { opacity: 0, filter: 'blur(9px)' }, up: { yPercent: -60, opacity: 0 }, down: { yPercent: 60, opacity: 0 }, shrink: { scale: 0.6, opacity: 0 }, cut: { opacity: 0 } };
      tl.to(all(what), { ...(ends[how] ?? ends.blur), duration: how === 'cut' ? 0.001 : seconds, ease: 'power2.in', stagger: each }, at);
      return at + seconds;
    },

    /** An object lands on the page like something put down by hand. */
    put(tl, what, at, { from = 'above', tilt = 0, seconds = 0.5, each = 0.09 } = {}) {
      const ways = { above: { y: -260, scale: 1.25 }, below: { y: 420, scale: 1 }, left: { x: -900, scale: 1 }, right: { x: 900, scale: 1 }, front: { scale: 1.9 } };
      const nodes = all(what);
      nodes.forEach((node, i) => {
        const lean = Array.isArray(tilt) ? (tilt[i] ?? 0) : tilt;
        tl.fromTo(node, { ...ways[from], rotation: lean + (from === 'left' ? -14 : from === 'right' ? 14 : 9) }, { x: 0, y: 0, scale: 1, rotation: lean, duration: seconds, ease: 'power4.out' }, at + i * each);
        tl.fromTo(node, { opacity: 0 }, { opacity: 1, duration: 0.05, ease: 'none' }, at + i * each);
      });
      return at + seconds + each * (nodes.length - 1);
    },

    /** Draws a line as a pen would. Works on any path, line or circle. */
    draw(tl, what, at, { seconds = 0.5, ease = 'power2.inOut', each = 0.12 } = {}) {
      all(what).forEach((path, i) => {
        path.setAttribute('pathLength', '100');
        path.style.strokeDasharray = '100 220';
        path.style.strokeDashoffset = '100.5';
        tl.fromTo(path, { strokeDashoffset: 100.5 }, { strokeDashoffset: 0, duration: seconds, ease, autoRound: false }, at + i * each);
        tl.fromTo(path, { opacity: 0 }, { opacity: 1, duration: 0.03, ease: 'none' }, at + i * each);
      });
      return at + seconds + each * Math.max(0, all(what).length - 1);
    },

    /**
     * A mark made by hand around an element: 'underline', 'circle', 'box', 'cross', 'strike', or 'arrow' (from: [dx, dy]
     * in pixels, where it starts, seen from the element's middle). Returns its paths: draw them with kit.draw.
     */
    ink(what, kind = 'underline', { color = 'currentColor', width = 8, seed = 3, from = [-320, 180], gap = 10, into } = {}) {
      const node = one(what);
      const home = into ? one(into) : node.offsetParent;
      const chance = dice(seed * 7919 + 1);
      const off = (by) => (chance() - 0.5) * 2 * by;
      const box = place(node, home);
      const [l, t, r, b] = [box.x - gap, box.y - gap, box.x + box.width + gap, box.y + box.height + gap];
      const [cx, cy, w, h] = [(l + r) / 2, (t + b) / 2, r - l, b - t];
      const sway = Math.min(16, h * 0.08);
      const lines = {
        underline: () => [`M ${px(l + off(6))} ${px(b + off(3))} Q ${px(cx)} ${px(b + sway * 0.9 + off(4))} ${px(r + off(8))} ${px(b - sway * 0.3 + off(4))}`],
        strike: () => [`M ${px(l - 6)} ${px(cy + off(8))} Q ${px(cx)} ${px(cy + off(sway))} ${px(r + 6)} ${px(cy + off(8))}`],
        cross: () => [`M ${px(l + off(6))} ${px(t + off(6))} L ${px(r + off(6))} ${px(b + off(6))}`, `M ${px(r + off(6))} ${px(t + off(6))} L ${px(l + off(6))} ${px(b + off(6))}`],
        box: () => [`M ${px(l + off(5))} ${px(t + off(5))} L ${px(r + off(5))} ${px(t + off(6))} L ${px(r + off(6))} ${px(b + off(5))} L ${px(l + off(6))} ${px(b + off(6))} L ${px(l - 3)} ${px(t - 9)}`],
        circle: () => {
          // Once round and a bit further, never quite the same way.
          const points = Array.from({ length: 17 }, (_, i) => {
            const turn = -2.2 + (i / 16) * (Math.PI * 2 + 0.55);
            const grow = 1.04 + (i / 16) * 0.07;
            return [cx + Math.cos(turn) * (w / 2) * 1.12 * grow + off(w * 0.008), cy + Math.sin(turn) * (h / 2) * 1.22 * grow + off(h * 0.02)];
          });
          return [points.reduce((path, [x, y], i) => {
            if (!i) return `M ${px(x)} ${px(y)}`;
            const [ax, ay] = points[Math.max(0, i - 2)];
            const [bx, by] = points[i - 1];
            const [dx, dy] = points[Math.min(16, i + 1)];
            return `${path} C ${px(bx + (x - ax) / 6)} ${px(by + (y - ay) / 6)} ${px(x - (dx - bx) / 6)} ${px(y - (dy - by) / 6)} ${px(x)} ${px(y)}`;
          }, '')];
        },
        arrow: () => {
          const [sx, sy] = [cx + from[0], cy + from[1]];
          const reach = Math.hypot(cx - sx, cy - sy) || 1;
          const [ux, uy] = [(cx - sx) / reach, (cy - sy) / reach];
          // It stops at the element's edge, not in its middle.
          const inside = Math.min(w / 2 / Math.max(0.001, Math.abs(ux)), h / 2 / Math.max(0.001, Math.abs(uy)));
          const [ex, ey] = [cx - ux * (inside + 14), cy - uy * (inside + 14)];
          const bend = reach * 0.22 * (chance() > 0.5 ? 1 : -1);
          const [mx, my] = [(sx + ex) / 2 - uy * bend, (sy + ey) / 2 + ux * bend];
          const angle = Math.atan2(ey - my, ex - mx);
          const head = 20 + width * 2.6;
          const tip = (turn) => `${px(ex - Math.cos(angle + turn) * head)} ${px(ey - Math.sin(angle + turn) * head)}`;
          return [`M ${px(sx)} ${px(sy)} Q ${px(mx)} ${px(my)} ${px(ex)} ${px(ey)}`, `M ${tip(0.55)} L ${px(ex)} ${px(ey)} L ${tip(-0.5)}`];
        },
      }[kind]();
      const drawing = svg('svg', { class: 'kit-ink', width: '1', height: '1', style: 'left:0;top:0' });
      const paths = lines.map((d) => svg('path', { d, stroke: color, 'stroke-width': width }));
      drawing.append(...paths);
      home.append(drawing);
      return paths;
    },

    /** A highlighter goes over words. The element becomes the thing it marks. */
    marker(tl, what, at, { color = '#ffe14a', seconds = 0.36, each = 0.16, seed = 5 } = {}) {
      all(what).forEach((node, i) => {
        const chance = dice(seed + i * 77);
        node.classList.add('kit-marked');
        const bar = document.createElement('span');
        bar.className = 'kit-marker';
        const edge = () => `${px(chance() * 12)}%`;
        bar.style.cssText = `background:${color};clip-path:polygon(0 ${edge()}, 34% ${px(chance() * 5)}%, 100% ${edge()}, 99.2% ${100 - chance() * 12}%, 61% ${100 - chance() * 5}%, 0.6% ${100 - chance() * 12}%)`;
        node.append(bar);
        tl.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: seconds, ease: 'power2.inOut' }, at + i * each);
      });
      return at + seconds;
    },

    /** Paper with torn edges, as a layer to put things on. tear: which sides, 'top right bottom left'. */
    paper(what, { color = '#f4eee1', tear = 'top bottom', rough = 9, seed = 11, texture } = {}) {
      const node = one(what);
      const chance = dice(seed * 131);
      const [w, h] = [node.offsetWidth, node.offsetHeight];
      const torn = new Set(tear.split(/\s+/));
      const side = (name, length, at) => {
        const steps = torn.has(name) ? Math.max(6, Math.round(length / 26)) : 1;
        let drift = 0;
        return Array.from({ length: steps }, (_, i) => {
          drift = drift * 0.6 + (chance() - 0.5) * rough;
          return at(((i + (torn.has(name) ? chance() * 0.7 : 0)) / steps) * length, torn.has(name) ? rough + drift + chance() * rough * 0.8 : 0);
        });
      };
      const points = [...side('top', w, (d, n) => [d, n]), ...side('right', h, (d, n) => [w - n, d]), ...side('bottom', w, (d, n) => [w - d, h - n]), ...side('left', h, (d, n) => [n, h - d])];
      const shape = (inset) => `polygon(${points.map(([x, y]) => {
        // The white core of torn paper shows along the tear.
        const [nx, ny] = [Math.sign(w / 2 - x) * (torn.has(x < w / 2 ? 'left' : 'right') && (x < rough * 3 || x > w - rough * 3) ? inset : 0), Math.sign(h / 2 - y) * (torn.has(y < h / 2 ? 'top' : 'bottom') && (y < rough * 3 || y > h - rough * 3) ? inset * (0.5 + chance()) : 0)];
        return `${px(x + nx)}px ${px(y + ny)}px`;
      }).join(',')})`;
      const inside = document.createElement('div');
      inside.className = 'inside';
      inside.append(...node.childNodes);
      const edge = document.createElement('div');
      edge.className = 'edge';
      edge.style.clipPath = shape(0);
      const sheet = document.createElement('div');
      sheet.className = 'sheet';
      sheet.style.clipPath = shape(rough * 0.55);
      sheet.style.backgroundColor = color;
      // Fibres, unless you bring a texture of your own (a light one: it darkens the paper).
      sheet.style.backgroundImage = texture ? `url(${texture})` : noise('.035 .5', 0.32, seed);
      sheet.style.backgroundSize = texture ? 'cover' : '420px';
      sheet.style.backgroundBlendMode = 'multiply';
      node.classList.add('kit-paper');
      node.append(edge, sheet, inside);
      return node;
    },

    /** Gives tape its cut ends. */
    tape(what, { seed = 2 } = {}) {
      all(what).forEach((node, i) => {
        const chance = dice(seed + i * 31);
        node.classList.add('kit-tape');
        const teeth = 7;
        const end = (x, dir) => Array.from({ length: teeth + 1 }, (_, n) => `calc(${x} ${dir > 0 ? '+' : '-'} ${px((n % 2 ? 3 : 0) + chance() * 3)}px) ${px(((dir > 0 ? teeth - n : n) / teeth) * 100)}%`);
        node.style.clipPath = `polygon(${[...end('100%', -1), ...end('0%', 1)].join(',')})`;
      });
    },

    /** Counts to a number. format: (value) => text. */
    count(tl, what, at, { from = 0, to = 100, seconds = 1.1, ease = 'power3.out', format = (value) => Math.round(value).toLocaleString('en-US') } = {}) {
      const node = one(what);
      const state = { value: from };
      node.textContent = format(from);
      tl.fromTo(state, { value: from }, { value: to, duration: seconds, ease, onUpdate: () => (node.textContent = format(state.value)) }, at);
      return at + seconds;
    },

    /**
     * A camera over a scene bigger than the frame. Put everything into one element, then move the camera, not the things.
     * cam.to(at, { x, y, zoom, turn, seconds, ease }): x and y are the point of the world to look at. cam.at(node, at, more)
     * looks at an element, or at a part of a picture (part: [x, y, width, height] in percent, fill: how much of the frame it
     * gets). cam.drift(at, seconds, by) never quite stands still. cam.shake(at, power). cam.hold(at, seconds)
     * has somebody hold it.
     */
    camera(tl, world, { width = shape()[0], height = shape()[1], x = width / 2, y = height / 2, zoom = 1, turn = 0 } = {}) {
      const node = one(world);
      node.dataset.kitWorld = '';
      // Like a camera on a head on a mount: the world slides underneath, the head turns and zooms, the mount shakes and drifts.
      // The timeline moves each of them itself, which is what gives a fast move its shutter blur.
      const [mount, head] = [document.createElement('div'), document.createElement('div')];
      mount.style.cssText = `position:absolute;left:${width / 2}px;top:${height / 2}px;width:0;height:0`;
      head.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0';
      node.before(mount);
      mount.append(head);
      head.append(node);
      Object.assign(node.style, { position: 'absolute', inset: 'auto', left: '0', top: '0', width: `${width}px`, height: `${height}px`, margin: '0' });
      gsap.set(node, { x: -x, y: -y });
      gsap.set(head, { scale: zoom, rotation: turn });
      const first = { x, y };
      const plan = { x, y, zoom };
      const far = [];
      const cam = {
        home: { x, y, zoom },
        /** Layers outside the world that move less the further away they are: data-depth 0 stands still, 1 moves with it. */
        behind(what) {
          far.push(...all(what).map((layer) => ({ layer, depth: Number(layer.dataset.depth ?? 0.3) })));
          return cam;
        },
        to(at, { seconds = 0.9, ease = 'expo.inOut', ...where }) {
          const next = { ...plan, ...where };
          const ratio = next.zoom / plan.zoom;
          const eased = gsap.parseEase(ease);
          // An even zoom grows by the same share every moment, and one towards something keeps that thing in its place.
          const zooms = Math.abs(Math.log(ratio)) > 0.12;
          const grown = (k) => ratio ** eased(k);
          const growing = zooms ? (k) => (grown(k) - 1) / (ratio - 1) : ease;
          const sliding = zooms ? (k) => (1 - 1 / grown(k)) / (1 - 1 / ratio) : ease;
          if ('x' in where || 'y' in where) {
            tl.to(node, { x: -next.x, y: -next.y, duration: seconds, ease: sliding }, at);
            smear(tl, node, at, seconds, sliding, next.x - plan.x, next.y - plan.y);
          }
          if ('zoom' in where || 'turn' in where) tl.to(head, { ...('zoom' in where ? { scale: next.zoom } : {}), ...('turn' in where ? { rotation: next.turn } : {}), duration: seconds, ease: growing }, at);
          for (const { layer, depth } of far) {
            const size = 1 + (next.zoom - 1) * depth;
            tl.to(layer, { x: -(next.x - first.x) * depth * size, y: -(next.y - first.y) * depth * size, scale: size, duration: seconds, ease: growing }, at);
          }
          Object.assign(plan, { x: next.x, y: next.y, zoom: next.zoom });
          return at + seconds;
        },
        at(what, at, { zoom: closer, part, fill = 0.72, ...more } = {}) {
          const thing = one(what);
          const box = part ? placeOf(thing, part, node) : place(thing, node);
          let fit = Math.min((width * fill) / box.width, (height * fill) / box.height);
          // No closer than its pixels last: twice their size still looks sharp in motion.
          if (part && thing.naturalWidth) fit = Math.min(fit, Math.max(1, (2 * thing.naturalWidth) / box.picture.width));
          return cam.to(at, { x: box.x + box.width / 2, y: box.y + box.height / 2, zoom: closer ?? fit, ...more });
        },
        drift(at, seconds, by = 0.03) {
          tl.to(mount, { scale: `+=${by}`, duration: seconds, ease: 'none' }, at);
          return at + seconds;
        },
        shake(at, power = 14, seconds = 0.42, seed = 9) {
          const chance = dice(seed * 17);
          const kicks = Math.max(3, Math.round(seconds * 24));
          const steps = Array.from({ length: kicks }, (_, i) => {
            const force = i === kicks - 1 ? 0 : power * (1 - i / kicks) ** 2;
            return { x: (chance() * 2 - 1) * force, y: (chance() * 2 - 1) * force, duration: seconds / kicks, ease: 'none' };
          });
          tl.to(mount, { keyframes: steps }, at);
          return at + seconds;
        },
        /** Somebody holds it for a while. power 1 is as still as anybody can, 3 is felt. how: 'still', 'walk', 'run', 'ride'. */
        hold(at, seconds, { power = 2, how = 'still' } = {}) {
          const state = { t: 0 };
          apart(mount);
          tl.fromTo(state, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: () => {
            const [aside, up, over] = held(how, state.t);
            const much = power * Math.max(0, Math.min(1, state.t / 0.5, (seconds - state.t) / 0.4));
            mount.style.translate = `${px((aside * much * height) / 480)}px ${px((up * much * height) / 480)}px`;
            mount.style.rotate = `${Math.round(((over * much * 180) / Math.PI / 1000) * 1000) / 1000}deg`;
          } }, at);
          return at + seconds;
        },
      };
      return cam;
    },

    /**
     * The camera of a good screen recording: it goes in shortly before something is clicked or typed, stays as long as it goes
     * on around there, moves over when the next thing is near in time, and steps back when nothing happens and at the end.
     *   kit.tour(tl, cam, '#take', [[1.1, 'click', [89, 5.1, 7.7, 4.1]], …], { start: 0 })
     * steps are what capture says about the recording: when, what, and which part of the picture in percent. start: when the
     * recording begins in this scene. rate: how fast it runs. near: how much of its width is seen from close up, in percent.
     */
    tour(tl, cam, what, steps, { start = 0, rate = 1, near = 44, seconds = 0.8, end } = {}) {
      const picture = one(what);
      const ratio = picture.offsetWidth / picture.offsetHeight / (shape()[0] / shape()[1]);
      const early = seconds * 0.95;
      const views = [];
      // What has opened is where things go on, until something is done outside of it.
      let room = null;
      steps.forEach(([when, how, own], i) => {
        const within = room && how !== 'shows' && own[0] + own[2] / 2 > room[0] && own[0] + own[2] / 2 < room[0] + room[2] && own[1] + own[3] / 2 > room[1] && own[1] + own[3] / 2 < room[1] + room[3];
        if (how === 'shows') room = own[2] < 80 ? own : null;
        else if (!within) room = null;
        const [x, y, width, height] = within ? room : own;
        const at = start + when / rate;
        const last = views.at(-1);
        const next = steps[i + 1] ? start + steps[i + 1][0] / rate : Infinity;
        const [middleX, middleY] = [x + width / 2, y + height / 2];
        const wide = Math.max(near, width * (how === 'shows' || within ? 1.12 : 1.5), (height * 1.12) / ratio);
        // What changed is worth a look when there is time for one before the next thing is done.
        if (how === 'shows' && next - early < at + 0.7) return;
        // Scrolling, and anything as large as the window, is seen from where the camera started.
        const whole = how === 'scroll' || wide > 84;
        const high = wide * ratio;
        const part = whole ? null : [Math.max(0, Math.min(100 - wide, middleX - wide / 2)), Math.max(0, Math.min(Math.max(0, 100 - high), middleY - high / 2)), wide, high];
        // Still in the picture: the camera has no reason to move.
        const inside = last && (whole ? !last.part : last.part && last.part[2] <= wide * 1.05 && [[middleX, 0], [middleY, 1]].every(([at, k]) => at > last.part[k] + last.part[k + 2] * 0.12 && at < last.part[k] + last.part[k + 2] * 0.88));
        if (inside && at - last.until < 3) {
          last.until = at;
        } else {
          views.push({ at, until: at, part, calm: how === 'shows' });
        }
      });
      const home = (at) => cam.to(at, { ...cam.home, seconds: seconds * 1.1, ease: 'power3.inOut' });
      views.forEach(({ at, until, part, calm }, i) => {
        // It is there when the thing is done. To what comes of it, it goes along.
        const go = Math.max(start, (views[i - 1]?.until ?? -9) + 0.2, at - (calm ? 0.1 : early));
        if (part) cam.at(picture, go, { part, fill: 1, seconds, ease: 'power3.inOut' });
        else if (i) home(go);
        const next = views[i + 1];
        // Long enough to see it, then back to the whole.
        const back = Math.max(go + seconds, until) + 1.2;
        if (part && (!next ? end === undefined || back + seconds <= end : next.part && next.at - early - back > seconds)) home(back);
      });
      return (views.at(-1)?.until ?? start) + 1.3 + seconds;
    },

    /** Layers slide by their distance: data-depth 0 is far away, 1 is right in front. */
    parallax(tl, what, at, seconds, { x = -160, y = 0, zoom = 0.06, ease = 'none' } = {}) {
      all(what).forEach((node) => {
        const depth = Number(node.dataset.depth ?? 0.5);
        tl.fromTo(node, { x: 0, y: 0, scale: 1 }, { x: x * depth, y: y * depth, scale: 1 + zoom * depth, duration: seconds, ease }, at);
      });
      return at + seconds;
    },

    /**
     * A painted shot, played like a take of a stop-motion film. In the page, one box with its pictures:
     *   <div id="desk" class="kit-shot"><img src="assets/desk.png"><img src="assets/desk-look.png"><img src="assets/desk-screen.png"><img src="assets/desk-depth.webp"></div>
     * The first picture is the shot. The others are its poses, its lights, how far away things are (-depth) and what stands
     * in front (-front), each called by its file's name.
     *   const desk = kit.shot(tl, '#desk', { zoom: 1.05, x: 44, y: 48 });
     *   desk.pose(1.2, 'desk-look')                              the actor has moved. Nothing is ever bent
     *   desk.pose(2, ['desk-half', 'desk-down'], { on: 3 })      one after the other, each for 3 frames of 24
     *   desk.to(0.4, { zoom: 1.3, x: 38, y: 44, seconds: 1.8 })  the camera, and every other number of the picture
     *   desk.light(0, 'desk-screen'), desk.light(1, 'desk-screen', 0, { seconds: 0.3 })   another light, on and off
     *   desk.lamp(2, 'spark', { x: 50, y: 72, size: 20, color: '#ffa04d', power: 4 })     a lamp of your own
     *   desk.beam(0, { x: 0, y: 0, angle: 30, wide: 16, color: '#ffd9a0', power: 0.5 })
     *   desk.flicker(0.5, 'desk-screen'), desk.shake(2.1, 16), desk.behind('#title')
     * hand: 1 is a camera held as still as anybody can, 3 one you notice. step: 'still', 'walk', 'run' or 'ride' says what whoever
     * holds it is doing. All four were recorded from real cameras.
     */
    shot(tl, what, start = {}) {
      const box = one(what);
      const called = (image) => (image.getAttribute('src') ?? '').split('/').pop().replace(/\.\w+$/, '');
      const images = new Map([...box.querySelectorAll('img')].map((image) => [called(image), image]));
      const first = images.keys().next().value;
      const far = images.get([...images.keys()].find((name) => name.endsWith('-depth')));
      const find = (name) => {
        if (!images.has(name)) throw new Error(`This shot has no picture called ${name}. It has ${[...images.keys()].join(', ')}.`);
        return name;
      };
      const seconds = Number(box.closest('[data-composition-id]')?.dataset.duration ?? 10);

      const { step = 'still', ...given } = start;
      const { names, number, known, move, value, speed } = numbers('A shot', { zoom: 1, x: 50, y: 50, turn: 0, slide: 0, rise: 0, hand: 0, focus: 0.6, blur: 0, light: 1, warm: 0, contrast: 1.05, colour: 1, black: 0, haze: 0.2, dust: 0.25, glow: 0.35, edge: 0.35, grain: 0.3, fringe: 0, crisp: 0.3 }, given);

      const poses = [{ at: -1, name: first }];
      const lights = [];
      const lamps = [];
      const kicks = [];
      let shaft = null;
      const light = (color) => gsap.utils.splitColor(color).slice(0, 3).map((part) => (part / 255) ** 2.2);
      // Developed already: for a finished film Rout draws the shot beforehand and puts the take in its place.
      const [taken, takenFront] = [box.querySelector(':scope > .kit-take'), box.querySelector(':scope > .kit-take.front')];
      const picture = document.createElement('canvas');
      if (!taken) box.append(picture);
      let over = null;
      const seed = [...first].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 997, 7);
      const clock = { t: 0 };

      const paint = () => {
        const { t } = clock;
        const pose = poses.findLast((one) => t + 0.0001 >= one.at).name;
        const image = images.get(pose);
        const { gl, face, spot, show, picture: upload } = lens();
        if (!gl) {
          images.forEach((one, name) => (one.style.visibility = name === pose ? 'inherit' : 'hidden'));
          return;
        }
        const on = lights.map((name) => ({ name, much: value(`light ${name}`, t) })).filter(({ much }) => much > 0.002).sort((a, b) => b.much - a.much).slice(0, 2);
        const needed = [image, images.get(first), ...(far ? [far] : []), ...on.map(({ name }) => images.get(name))];
        if (needed.some((one) => !one.complete || !one.naturalWidth)) return;
        const size = Math.max(1, Math.min(2, Math.round(devicePixelRatio)));
        const [width, height] = [Math.round(box.offsetWidth * size), Math.round(box.offsetHeight * size)];
        if (!width || !height) return;
        if (face.width < width || face.height < height) {
          face.width = Math.max(face.width, width);
          face.height = Math.max(face.height, height);
        }
        gl.viewport(0, 0, width, height);
        const [frameShape, shape] = [width / height, image.naturalWidth / image.naturalHeight];
        const fits = [Math.min(1, frameShape / shape), Math.min(1, shape / frameShape)];
        const now = (name) => value(name, t);
        const zoom = Math.max(1, now('zoom'));
        const inside = (at, i) => Math.min(1 - fits[i] / zoom / 2, Math.max(fits[i] / zoom / 2, at));
        const [vx, vy] = [speed('x', t) / 200, speed('y', t) / 200];
        const [x, y] = [now('x') / 100, now('y') / 100];
        const smear = [((inside(x + vx, 0) - inside(x - vx, 0)) / fits[0]) * zoom * width, ((inside(y + vy, 1) - inside(y - vy, 1)) / fits[1]) * zoom * height];
        // Looked at through a 50 mm lens, a thousandth of a turn is this many pixels.
        const hand = now('hand');
        const [aside, up, over] = hand ? held(step, t, seed) : [0, 0, 0];
        let [dx, dy] = [(aside * hand * height) / 480, (up * hand * height) / 480];
        for (const { at, power, long, chance } of kicks) {
          if (t < at || t >= at + long) continue;
          const [a, b] = chance[Math.min(chance.length - 1, Math.floor((t - at) * 24))];
          const force = power * size * (1 - (t - at) / long) ** 2;
          dx += a * force;
          dy += b * force;
        }
        show(0, 'now', image);
        show(1, 'base', images.get(first));
        show(2, 'far', far ?? image);
        show(3, 'lightA', images.get(on[0]?.name ?? first));
        show(4, 'lightB', images.get(on[1]?.name ?? first));
        const front = images.get(`${pose}-front`);
        show(5, 'front', front?.naturalWidth ? front : image);
        gl.uniform1i(spot('first'), pose === first ? 1 : 0);
        gl.uniform1i(spot('deep'), far ? 1 : 0);
        gl.uniform2f(spot('lit'), on[0]?.much ?? 0, on[1]?.much ?? 0);
        gl.uniform2f(spot('frame'), width, height);
        gl.uniform2f(spot('fits'), ...fits);
        gl.uniform2f(spot('at'), inside(x, 0) - (dx / width / zoom) * fits[0], inside(y, 1) - (dy / height / zoom) * fits[1]);
        gl.uniform2f(spot('slide'), (now('slide') / 100) * fits[0], (now('rise') / 100) * fits[1]);
        gl.uniform2f(spot('smear'), ...smear);
        gl.uniform1f(spot('grow'), speed('zoom', t) / zoom);
        gl.uniform1f(spot('zoom'), zoom);
        gl.uniform1f(spot('turn'), (now('turn') * Math.PI) / 180 + (over * hand) / 1000);
        gl.uniform1f(spot('time'), t + seed);
        for (const name of ['focus', 'blur', 'light', 'warm', 'contrast', 'colour', 'black', 'haze', 'dust', 'glow', 'edge', 'grain', 'fringe', 'crisp']) gl.uniform1f(spot(name), now(name));
        const [spots, colors] = [new Float32Array(16), new Float32Array(12)];
        lamps.slice(0, 4).forEach(({ name, color }, i) => {
          spots.set([now(`${name} x`) / 100, now(`${name} y`) / 100, now(`${name} size`) / 100, now(`${name} power`)], i * 4);
          colors.set(color, i * 3);
        });
        gl.uniform4fv(spot('lamps'), spots);
        gl.uniform3fv(spot('tints'), colors);
        gl.uniform4fv(spot('beam'), shaft ? [now('beam x') / 100, now('beam y') / 100, (now('beam angle') * Math.PI) / 180, (now('beam wide') * Math.PI) / 360] : [0, 0, 0, 0]);
        gl.uniform4fv(spot('beamTint'), shaft ? [...shaft, now('beam power')] : [0, 0, 0, 0]);
        const take = (canvas) => {
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          const pen = canvas.getContext('2d');
          pen.clearRect(0, 0, width, height);
          pen.drawImage(face, 0, face.height - height, width, height, 0, 0, width, height);
        };
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(spot('cut'), 0);
        take(picture);
        if (over) {
          gl.uniform1f(spot('cut'), front?.naturalWidth ? 1 : 2);
          gl.uniform1f(spot('near'), over.near);
          gl.clear(gl.COLOR_BUFFER_BIT);
          take(over.canvas);
        }
        // The next pose is on the card before it's needed.
        const next = images.get(poses.find((one) => one.at > t && one.at < t + 1)?.name);
        if (next?.complete && next.naturalWidth) upload(next);
      };
      // However often the shutter looks at the timeline between two frames, the shot is painted once for each.
      let waiting = false;
      const soon = () => {
        if (waiting) return;
        waiting = true;
        queueMicrotask(() => {
          waiting = false;
          paint();
        });
      };
      if (!taken) {
        images.forEach((image) => image.addEventListener('load', soon));
        soon();
      }
      tl.fromTo(clock, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: taken ? () => hideWith(box) : soon }, 0);

      const shot = {
        /** The actor is in another pose from here on. A list plays one after the other, each for `on` frames of 24. */
        pose(at, name, { on = 3 } = {}) {
          const run = [name].flat().map((one, i) => ({ at: at + (i * on) / 24, name: find(one) }));
          poses.push(...run);
          poses.sort((a, b) => a.at - b.at);
          return at + (run.length * on) / 24;
        },
        /** Any of the picture's numbers, from what it is to what you give. Without seconds it's a cut. */
        to(at, { seconds: long = 0, ease = 'power2.inOut', ...where }) {
          Object.entries(where).forEach(([name, to]) => move(known(name), at, to, { seconds: long, ease }));
          return at + long;
        },
        /** The shot in the light it was painted in once more: 1 is that light, 0 is the first one. */
        light(at, name, much = 1, how = {}) {
          if (!lights.includes(find(name))) lights.push(name);
          number(`light ${name}`, 0);
          return move(`light ${name}`, at, much, { ease: 'power1.inOut', ...how });
        },
        /** A lamp that wasn't there: x, y and size in percent of the picture. Give it power, move it, turn it off with power 0. */
        lamp(at, name, { color = '#ffb067', seconds: long = 0, ease, ...where } = {}) {
          if (!lamps.some((lamp) => lamp.name === name)) {
            lamps.push({ name, color: light(color) });
            Object.entries({ x: 50, y: 50, size: 30, power: 0 }).forEach(([part, begin]) => number(`${name} ${part}`, part === 'power' ? 0 : where[part] ?? begin));
          }
          Object.entries(where).forEach(([part, to]) => move(`${name} ${part}`, at, to, { seconds: long, ease }));
          return at + long;
        },
        /** A shaft of light through dusty air, from a point, at an angle in degrees (0 is to the right, 90 down). */
        beam(at, { color = '#ffd8a0', seconds: long = 0, ease, ...where } = {}) {
          if (!shaft) Object.entries({ x: 0, y: 0, angle: 40, wide: 18, power: 0 }).forEach(([part, begin]) => number(`beam ${part}`, part === 'power' ? 0 : where[part] ?? begin));
          shaft ??= light(color);
          Object.entries(where).forEach(([part, to]) => move(`beam ${part}`, at, to, { seconds: long, ease }));
          return at + long;
        },
        /** A bad contact: the light, a painted light or a lamp jumps between low and high and stays at end. */
        flicker(at, name = 'light', { seconds: long = 0.8, low = 0, high = 1, end = high, seed: from = 4 } = {}) {
          const chance = dice(from * 53 + 7);
          const which = lamps.some((lamp) => lamp.name === name) ? `${name} power` : names.includes(name) ? name : `light ${find(name)}`;
          if (which.startsWith('light ')) shot.light(at, name, low);
          for (let t = 0; t < long; t += (1 + Math.floor(chance() * 3)) / 24) move(which, at + t, low + (high - low) * (chance() < 0.5 ? chance() * 0.25 : 0.7 + chance() * 0.3));
          return move(which, at + long, end);
        },
        /** Something hit the table. power in pixels. */
        shake(at, power = 14, long = 0.4) {
          const chance = dice(Math.round(at * 100) + seed);
          kicks.push({ at, power, long, chance: Array.from({ length: Math.ceil(long * 24) + 1 }, () => [chance() * 2 - 1, chance() * 2 - 1]) });
          return at + long;
        },
        /** Puts an element between what is far and what is near: behind the actor. near: from which distance on things cover it. */
        behind(element, near = 0.5) {
          if (!over) {
            over = { canvas: takenFront ?? document.createElement('canvas'), near };
            if (!takenFront) box.append(over.canvas);
          }
          all(element).forEach((node) => box.insertBefore(node, over.canvas));
          return shot;
        },
      };
      return shot;
    },

    /**
     * A studio in three dimensions: models, panes with a picture on them, solid logos and words, with real light, shadows,
     * mirror images, focus and blur. Metres, seconds, degrees. In the page: <div id="studio" class="kit-shot kit-stage"></div>
     *   const studio = kit.stage(tl, '#studio', { look: 'dark', floor: 'gloss', turn: -25, tilt: 8, far: 5, y: 0.6 });
     *   const laptop = studio.model('assets/laptop.glb', { size: 2, ry: 10 });     as big as its longest side
     *   laptop.screen('screen', 'assets/app.webp');  laptop.screen(2, 'screen', 'assets/app.mp4', { from: 1.5 });
     *   laptop.part(['lid', 'screen'], { hinge: 'bottom front' }).from(0.2, { rx: 104, seconds: 1.2 });
     *   laptop.to(1, { ry: -10, seconds: 3 });  laptop.to(4, { apart: 0.8, seconds: 1 });
     *   const pane = studio.card('assets/pane.webp', { size: 0.8, x: 1.1, y: 0.2, z: 0.3, ry: -20, float: 1 });     flat: true lies down
     *   studio.card('assets/worker-cut.webp', { size: 1.7 })        what was cut out of a photo stands there as a figure: no pane, its own shadow, the light of the room
     *   studio.card('assets/app.webp', { part: [21, 16, 24, 8], … })                one button or answer out of a whole screen, in percent
     *   const app = studio.card('assets/app.webp', { size: 2.4, cuts: { ask: [21, 16, 24, 8], code: [49, 32, 34, 13] } });
     *   app.part('ask').to(0.8, { z: 0.6, scale: 1.4, ry: 12, seconds: 0.9 });     parts that come out of the screen; app.to(1, { apart: 0.8 }) all of them
     *   app.dim(0.8, { but: 'ask', to: 0.3, seconds: 0.5 });                       the rest of the page goes dark behind them. app.dim(3, { to: 1 }) brings it back
     *   app.lift(0.8, 'ask', { edge: '#f2b04a' });  app.lift(3, 'ask', { back: true });     both in one: one line comes out with light round it, the rest goes dark
     *   studio.line([app.part('ask').side('front right'), other.part('reply').side('front left')], …)     from one to the other, wherever they are
     *   const name = studio.solid('assets/logo.svg', { size: 3, stuff: 'chrome' });  studio.solid({ words: 'NIGHT', font: '900 Anton' }, …)
     *   name.from(0.3, { y: 2, rx: 90, seconds: 0.9, each: 0.06 });                piece by piece
     *   studio.to(0, { turn: 20, far: 3.4, seconds: 4 });   studio.see(2, pane, { fill: 0.8, turn: 15, seconds: 1.4 });
     *   studio.focus(2, pane, { seconds: 0.7 });            studio.pin('#label', laptop.part('screen'), { y: 0.4 });
     * look: 'soft' 'dark' 'lamp' 'sun' 'neon'. floor: 'matte' 'gloss' 'none'. back: a colour, or null for see-through.
     * The camera goes round x, y, z: turn, tilt, far, lens, roll, blur, hand. The light: key, rim, fill, warm, lamp (goes round),
     * wall (a lamp on the wall behind, in the colour of the screens or of tone: '#ff9a4d'), exposure, contrast, bloom, grain, edge. A thing: x, y, z, rx, ry, rz, scale, glow, apart, float.
     *
     * What a thing looks like. paint for the whole studio makes models from anywhere one family:
     *   kit.stage(tl, '#s', { paint: 'palette', colors: ['#13233f', '#3f6fb5', '#f2e6cf', '#ff7a45'], … })
     *   paints: own, palette, clay, flat, ink, blueprint, xray, ramp, dark, and gold, chrome, steel, copper, glass, frost, glow, matte, satin, gloss. lines: '#1b1d22' draws round it.
     *   heart.paint(2, 'xray', { color: '#7fd4ff', seconds: 1.2, along: 'up' });     a line runs over it and leaves the new one behind
     *   heart.paint(3, 'xray', { parts: ['case'] });                                only these parts
     * What can be done with it:
     *   heart.cut(2, { side: 'front', to: 0.5, seconds: 1, inside: '#ff6a3d' });    side: 'front right' takes a corner out. to: 0 closes it. whole: ['motor'] stays in one piece
     *   heart.shatter(3, { from: 'left', power: 1 });  heart.gather(4, { seconds: 0.8 });
     *   egg.become(3, chick, { seconds: 1.6, blocks: false });                      falls into grains, and they are the other one
     *   fan.play(0, 'Spin', { speed: 1, loop: true });                              a movement it came with
     *   studio.model(src, { pieces: 14 })                                           takes what is in one piece apart where nothing holds it: 'piece 1', …
     *   studio.model(src, { many: { rows: 6, cols: 10, gap: 0.4 } })                or { ring: 12, wide: 3 }, { heap: 80, wide: 4 }, [[x, y, z, turn, scale], …]
     *     .each(0.4, { y: 1.5, scale: 0, seconds: 0.5, gap: 0.02, order: 'centre' })  one after the other. .count(1, 60, { seconds: 2 })  .mark(3, [12, 31], '#ff4d4d', { seconds: 0.4 })
     * Things that need no model:
     *   const flow = studio.line([[0, 1, 0], [1, 1.4, 0], heart.part('aorta')], { color: '#ff5a5a', thick: 0.04, arrow: true, bend: 0.3, dots: 5 });
     *     flow.draw(1, { seconds: 0.8 });  flow.run(1.8, { speed: 0.6 });  flow.erase(4, { seconds: 0.5 });
     *     or a curve that follows a rule: studio.line((s, t) => [s * 4 - 2, 0.3 * Math.sin(9 * s - 6 * t), 0])      s runs from 0 to 1 along it
     *   studio.field({ as: 'dots', wide: 7, deep: 4, cols: 70, rows: 40, colors: [dark, light], high: (x, z, t) => 0.2 * Math.sin(3 * x - 4 * t), tint: (x, z, t) => 0.5 });   as: 'bars', 'sheet'. big: how large one is, aside: how far it goes sideways (air that is pressed together)
     *   const earth = studio.globe({ size: 2, as: 'dots', land: '#8fd0ff', sea: '#0b1a33' });  earth.face(1, 48, 2, { seconds: 1.5 });  earth.place(48, 2) for lines and labels
     * Names beside things: studio.label(2, heart.part('aorta'), 'Aorta', { side: 'right', far: 170, until: 5 });
     * A real place: sky: 'assets/x.hdr', skyTurn, skyShown, ground: 'assets/wood', tile: 2 (find kinds sky and ground). fog: 0 to 1, for depth in large scenes.
     */
    stage(tl, what, { look = 'soft', floor = 'matte', back, tone, lamps = null, step = 'still', paint: painted = 'own', colors: palette = [], lines = '', thick = 2.2, wobble = 0, sky = null, ground = null, tile = 2, ...given } = {}) {
      const box = one(what);
      const scene = box.closest('[data-composition-id]');
      const seconds = Number(scene?.dataset.duration ?? 10);
      const grounds = { soft: '#eceff3', dark: '#0b0c10', lamp: '#0d0a08', sun: '#e9b872', neon: '#08070d' };
      if (!grounds[look]) throw new Error(`There is no look called ${look}. It is ${Object.keys(grounds).join(', ')}.`);
      const day = look === 'soft' || look === 'sun';
      const camera = numbers('The studio', { turn: 0, tilt: 8, far: 5, x: 0, y: 0.6, z: 0, lens: 50, roll: 0, blur: 8, hand: 0, key: sky ? 0 : 1, rim: sky ? 0 : 1, fill: 1, wall: 0, warm: 0, lamp: 0, exposure: 1, contrast: 1.06, bloom: day ? 0 : 0.2, grain: 0.14, edge: day ? 0.1 : 0.35, fringe: 0, brush: 0, fog: 0, skyTurn: 0, skyShown: 1 }, given);
      const [things, focuses, pins, dusts] = [[], [], [], []];
      const radians = (degrees) => (degrees * Math.PI) / 180;
      const placing = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 };
      const soft = (x) => Math.min(1, Math.max(0, x)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, x)));
      let made = null;

      const poseOf = ({ own, index }, t) => {
        const { x, y, z, rx, ry, rz, scale, glow, float } = Object.fromEntries(own.names.map((name) => [name, own.value(name, t)]));
        const wave = (long, late) => Math.sin((t / long) * 2 * Math.PI + index * 1.9 + late) * float;
        return { x, y: y + wave(4.1, 0) * 0.025, z, rx: rx + wave(5.3, 1) * 0.8, ry: ry + wave(6.7, 2) * 1.6, rz: rz + wave(4.7, 3) * 0.6, scale, glow };
      };
      /** How much of a thing has gone into grains: it has become something else, or isn't what it will be yet. */
      const goneOf = (index, t) => {
        const mine = dusts.filter(({ from, to }) => from === index || to === index);
        if (!mine.length) return 0;
        const now = mine.findLast(({ at }) => t + 0.0001 >= at);
        if (!now) return mine[0].to === index ? 1 : 0;
        const share = Math.min(1, (t - now.at) / now.long);
        return now.from === index ? soft((share - 0.06) / 0.4) : 1 - soft((share - 0.56) / 0.4);
      };
      const brokenAt = ({ blows }, t) => {
        const blow = blows.findLast(({ at }) => t + 0.0001 >= at);
        if (!blow || blow.power === undefined) {
          const before = blow && blows[blows.indexOf(blow) - 1];
          // Everything flies back the way it came.
          const left = before && 1 - blow.ease(Math.min(1, (t - blow.at) / blow.long));
          return left ? { ...before, time: left * Math.min(before.most, blow.at - before.at) } : null;
        }
        return { ...blow, time: Math.min(blow.most, t - blow.at) };
      };
      const eachOf = ({ spots, arrivals, counts, own }, t) => {
        if (!spots || (!arrivals.length && !counts)) return null;
        const values = new Float32Array(spots.length * 5);
        for (let i = 0; i < spots.length; i++) values[i * 5 + 4] = 1;
        for (const { at, long, gap, ranks, ease, where, out } of arrivals) {
          ranks.forEach((rank, i) => {
            const done = ease(Math.min(1, Math.max(0, (t - at - rank * gap) / long)));
            const away = out ? done : 1 - done;
            if (!away) return;
            const k = i * 5;
            values[k] += (where.x ?? 0) * away;
            values[k + 1] += (where.y ?? 0) * away;
            values[k + 2] += (where.z ?? 0) * away;
            values[k + 3] += (where.ry ?? 0) * away;
            if (where.scale !== undefined) values[k + 4] *= 1 + (where.scale - 1) * away;
          });
        }
        if (counts) {
          const there = own.value('count', t);
          for (let i = 0; i < spots.length; i++) values[i * 5 + 4] *= soft(there - i);
        }
        return values;
      };
      /** Everything about one thing at a moment. */
      const nowOf = (thing, t) => {
        const { own, paints, cuts, surface, plays, marks, rule, route } = thing;
        const pose = poseOf(thing, t);
        const cut = cuts.findLast(({ at }) => t + 0.0001 >= at) ?? cuts[0];
        const playing = plays.findLast(({ at }) => t + 0.0001 >= at) ?? null;
        return {
          pose,
          apart: own.value('apart', t),
          parts: [...thing.parts.values()].map(({ names, hinge, own: part }) => ({ names, hinge, pose: Object.fromEntries(part.names.map((name) => [name, part.value(name, t)])) })),
          page: thing.spec.kind === 'card' ? own.value('page', t) : 1,
          screens: [...new Set(thing.screens.map(({ part }) => part))].map((part) => thing.screens.filter((shown) => shown.part === part)).map((shown) => shown.findLast(({ at }) => t + 0.0001 >= at) ?? shown[0]).map(({ part, src, at: from, start, speed }) => ({ part, src, time: start + Math.max(0, t - from) * speed })),
          hidden: thing.shown.length > 0 && !(thing.shown.findLast(({ at }) => t + 0.0001 >= at) ?? { on: !thing.shown[0].on }).on,
          paint: paints.filter(({ at }) => t + 0.0001 >= at).map(({ names, from, to, at, long, ease, along, line }) => ({ names, from, to, along, line, share: long ? ease(Math.min(1, (t - at) / long)) : 1 })),
          cut: cut ? { ...cut.how, much: surface.value('cut', t) } : null,
          burst: brokenAt(thing, t),
          gone: goneOf(thing.index, t),
          play: playing && { name: playing.name, loop: playing.loop, time: playing.from + Math.max(0, t - playing.at) * playing.speed },
          each: eachOf(thing, t),
          marks: marks.filter(({ at }) => t + 0.0001 >= at).map(({ which, color, at, long }) => ({ which, color, much: long ? soft((t - at) / long) : 1 })),
          way: route ? { points: route.points(t), from: own.value('gone', t), to: own.value('drawn', t), run: own.value('run', t), thick: own.value('thick', t), light: own.value('light', t) } : null,
          field: rule ? rule(t) : null,
          host: thing.spec.host ? t : null,
        };
      };
      /** Where the middle of a thing or a part is, or a place on it, wherever it has gone. */
      const middle = ({ thing, names, inside }, t) => made.spot(nowOf(thing, t), thing.index, names, inside);
      /** Where the camera is, and where it looks. */
      const eyeAt = (t) => {
        const now = Object.fromEntries(camera.names.map((name) => [name, camera.value(name, t)]));
        const [turn, tilt] = [radians(now.turn), radians(now.tilt)];
        return { now, turn, tilt, eye: [now.x + now.far * Math.sin(turn) * Math.cos(tilt), Math.max(0.03, now.y + now.far * Math.sin(tilt)), now.z + now.far * Math.cos(turn) * Math.cos(tilt)] };
      };
      const at = (t) => {
        const { now, turn, tilt, eye } = eyeAt(t);
        const aim = [now.x, now.y, now.z];
        if (now.hand) {
          // A hand turns the camera, and what it looks at slides away by how far off it is. It also moves it, a little.
          const [aside, up, over, dx, dy] = held(step, t, 3).map((much) => (much * now.hand) / 1000);
          const lens = 50 / now.lens;
          const [side, behind] = [[Math.cos(turn), Math.sin(turn)], [-Math.sin(turn) * Math.sin(tilt), Math.cos(turn) * Math.sin(tilt)]];
          aim[0] += side[0] * aside * lens * now.far + behind[0] * up * lens * now.far;
          aim[1] += up * lens * now.far * Math.cos(tilt);
          aim[2] += -side[1] * aside * lens * now.far - behind[1] * up * lens * now.far;
          [eye[0], eye[1], eye[2]] = [eye[0] + side[0] * dx, eye[1] + dy, eye[2] - side[1] * dx];
          now.roll += (over * 180) / Math.PI;
        }
        let sharp = aim;
        for (const { at: from, long, ease, on } of focuses) {
          if (t + 0.0001 < from) continue;
          const [goal, done] = [middle(on, t), long ? ease(Math.min(1, (t - from) / long)) : 1];
          sharp = sharp.map((value, i) => value + (goal[i] - value) * done);
        }
        const far = Math.hypot(...aim.map((value, i) => value - eye[i])) || 1;
        const focus = aim.reduce((sum, value, i) => sum + ((value - eye[i]) / far) * (sharp[i] - eye[i]), 0);
        return {
          camera: { x: eye[0], y: eye[1], z: eye[2], tx: aim[0], ty: aim[1], tz: aim[2], lens: now.lens, roll: now.roll, blur: now.blur, focus: Math.max(0.05, focus) },
          light: { key: now.key, rim: now.rim, fill: now.fill, wall: now.wall, warm: now.warm, turn: now.lamp, exposure: now.exposure, contrast: now.contrast, bloom: now.bloom, grain: now.grain, edge: now.edge, fringe: now.fringe, brush: now.brush, fog: now.fog, skyTurn: now.skyTurn, skyShown: now.skyShown },
          things: things.map((thing) => nowOf(thing, t)),
          dust: dusts.map(({ at: from, long }) => Math.min(1, Math.max(0, (t - from) / long))),
        };
      };

      const PAINTS = ['own', 'palette', 'clay', 'flat', 'comic', 'ink', 'blueprint', 'xray', 'ramp', 'dark', 'gold', 'chrome', 'steel', 'copper', 'glass', 'frost', 'glow', 'matte', 'satin', 'gloss'];
      const spreading = { up: [0, 1, 0], down: [0, -1, 0], right: [1, 0, 0], left: [-1, 0, 0], front: [0, 0, 1], back: [0, 0, -1] };
      /** A paint with everything it needs to know. */
      const dressed = (want, how = {}) => {
        const { name, ...own } = typeof want === 'string' ? { name: want } : want;
        if (!PAINTS.includes(name)) throw new Error(`There is no paint called ${name}. It is ${PAINTS.join(', ')}.`);
        const all = { ...own, ...how };
        const drawn = all.lines ?? (name === 'ink' ? lines || '#1b1d22' : name === 'blueprint' ? '#e8f3ff' : name === 'xray' ? '' : lines);
        return { name, color: all.color ?? '', colors: all.colors ?? palette, lines: drawn === true ? '#1b1d22' : drawn || '', thick: all.thick ?? thick, axis: all.axis ?? 'y' };
      };
      const sides = { left: [0, -0.5], right: [0, 0.5], bottom: [1, -0.5], top: [1, 0.5], back: [2, -0.5], front: [2, 0.5] };
      const sidesOf = (words) => words.split(/\s+/).filter(Boolean).map((side) => {
        if (!sides[side]) throw new Error(`A side is ${Object.keys(sides).join(', ')}, or two of them, not ${side}.`);
        return side;
      });
      /** Where each of many stands: in rows, in a ring, in a heap, or where somebody put them. */
      const spread = (many) => {
        if (Array.isArray(many)) return many.map(([x = 0, y = 0, z = 0, turn = 0, scale = 1]) => [x, y, z, turn, scale]);
        const { rows = 1, cols = 1, gap = 0.5, ring, heap, wide = 3, seed = 3, turned = heap ? 180 : 0 } = many;
        const chance = dice(seed * 131 + 7);
        const turn = () => (chance() * 2 - 1) * turned;
        if (ring) return Array.from({ length: ring }, (_, i) => [Math.sin((i / ring) * 2 * Math.PI) * (wide / 2), 0, Math.cos((i / ring) * 2 * Math.PI) * (wide / 2), (i / ring) * 360 + turn(), 1]);
        if (heap) {
          // A few tries for each, and the place that is furthest from the others: nobody stands on anybody's foot.
          const placed = [];
          for (let i = 0; i < heap; i++) {
            const tries = Array.from({ length: 14 }, () => [Math.sqrt(chance()) * (wide / 2), chance() * 2 * Math.PI]).map(([far, round]) => [far * Math.sin(round), far * Math.cos(round)]);
            const room = ([x, z]) => Math.min(...placed.map(([a, , b]) => Math.hypot(a - x, b - z)), 99);
            const [x, z] = tries.sort((a, b) => room(b) - room(a))[0];
            placed.push([x, 0, z, turn(), 0.85 + chance() * 0.3]);
          }
          return placed;
        }
        return Array.from({ length: rows * cols }, (_, i) => [((i % cols) - (cols - 1) / 2) * gap, 0, (Math.floor(i / cols) - (rows - 1) / 2) * gap, turn(), 1]);
      };
      const ORDERS = {
        row: (spots) => spots.map((_, i) => i),
        left: (spots) => spots.map(([x]) => x),
        right: (spots) => spots.map(([x]) => -x),
        front: (spots) => spots.map(([, , z]) => -z),
        back: (spots) => spots.map(([, , z]) => z),
        centre: (spots) => spots.map(([x, , z]) => Math.hypot(x, z)),
        random: (spots) => { const chance = dice(spots.length + 17); return spots.map(() => chance()); },
      };
      const ranked = (spots, order) => {
        if (!ORDERS[order]) throw new Error(`An order is ${Object.keys(ORDERS).join(', ')}, not ${order}.`);
        const keys = ORDERS[order](spots);
        const ranks = [];
        keys.map((key, i) => [key, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(([, i], rank) => (ranks[i] = rank));
        return ranks;
      };

      const add = (kind, name, spec, { size = 1, round = 0.025, thick: width = 0.012, gloss = 0.4, deep = 0.25, bevel = 0.025, stuff = 'satin', color = '', side = '', axis = '', set = [0, 0, 0], flat = false, part = null, cuts = null, paint = kind === 'model' || kind === 'host' || (kind === 'shape' && painted === 'comic') ? painted : 'own', pieces = 0, without = [], ground: kept = false, many = null, ...pose }, more = {}) => {
        const spots = many && spread(many);
        const own = numbers(name, { ...placing, glow: 1, apart: 0, float: 0, ...(kind === 'card' ? { page: 1 } : {}), ...(spots ? { count: spots.length } : {}), ...more.starts }, pose);
        const thing = {
          index: things.length, own, name, parts: new Map(), screens: [], shown: [], paints: [], cuts: [], blows: [], plays: [], marks: [], arrivals: [], counts: false, spots,
          surface: numbers(name, { cut: 0 }), rule: more.rule, route: more.route, out: [],
          spec: { kind, src: '', words: '', font: '', ...spec, size, round, thick: width, gloss, deep, bevel, stuff, color, side, axis, set, flat, part, cuts, paints: [dressed(paint)], pieces, without: [without].flat(), ground: kept, many: spots, shards: 0, whole: [], edges: {} },
        };
        things.push(thing);
        const pieceCount = spec.words ? spec.words.replace(/\s/g, '').length : 40;
        /** What can be done with a thing, and with each of its parts. */
        const moves = (track, names) => ({
          on: { thing, names },
          /** One of its sides, or a corner, for a line or a label: app.part('ask').side('front right'). */
          side: (where) => (sidesOf(where), { on: { thing, names, inside: where } }),
          to(when, { seconds: long = 0, ease = 'power2.inOut', ...where }) {
            Object.entries(where).forEach(([one, to]) => track.move(track.known(one), when, to, { seconds: long, ease }));
            return when + long;
          },
          from(when, { seconds: long = 0.9, ease = 'expo.out', each = 0, ...where }) {
            if (each && !names.length) return Math.max(...Array.from({ length: pieceCount }, (_, i) => handle.part(String(i + 1)).from(when + i * each, { seconds: long, ease, ...where })));
            Object.entries(where).forEach(([one, from]) => track.arrive(track.known(one), when, from, { seconds: long, ease }));
            return when + long;
          },
          /** Another paint. A line runs over it and leaves it behind; without seconds it is there at once. */
          paint(when, want, { seconds: long = 0, ease = 'power1.inOut', along = 'up', line = '#ffffff', parts = names, ...how } = {}) {
            if (!spreading[along]) throw new Error(`A paint spreads ${Object.keys(spreading).join(', ')}, not ${along}.`);
            const paint = dressed(want, how);
            const known = thing.spec.paints.findIndex((one) => JSON.stringify(one) === JSON.stringify(paint));
            const to = known < 0 ? thing.spec.paints.push(paint) - 1 : known;
            thing.paints.push({ at: when, long, ease: gsap.parseEase(ease), names: [parts].flat(), along: spreading[along], line: long ? line : '', to, from: 0 });
            thing.paints.sort((a, b) => a.at - b.at);
            // What each of them covers is what was there before, on the same parts or on all of it.
            thing.paints.forEach((one, i) => (one.from = thing.paints.slice(0, i).findLast(({ names: others }) => !others.length || others.some((other) => one.names.includes(other)))?.to ?? 0));
            return when + long;
          },
        });
        const handle = {
          ...moves(own, []),
          /**
           * One of its parts by name, or several that move as one. They turn round their middle, or round a hinge at their edge:
           * laptop.part(['lid', 'screen'], { hinge: 'bottom front' }). A hand of a clock turns round a place inside its box, -0.5 to 0.5 each way:
           * hinge: [0, -0.33, 0]. The letters of words and the pieces of a logo are '1', '2', …
           */
          part(which, { hinge = '' } = {}) {
            const names = [which].flat();
            const key = `${names.join(', ')} ${hinge}`;
            if (!thing.parts.has(key)) {
              const place = Array.isArray(hinge) ? [...hinge] : [0, 0, 0];
              for (const side of Array.isArray(hinge) ? [] : sidesOf(hinge)) place[sides[side][0]] = sides[side][1];
              thing.parts.set(key, { names, hinge: place, own: numbers(`${name}, ${names.join(' and ')}`, { ...placing, glow: 1, edge: 0 }) });
            }
            const { own: track, names: kept } = thing.parts.get(key);
            return moves(track, kept);
          },
          /** A picture or a film on one of its parts, or '#map', a piece of this scene's page that goes on moving there. from: where the film starts, speed: how fast it runs. */
          screen(...how) {
            const when = typeof how[0] === 'number' ? how.shift() : 0;
            const part = kind === 'card' ? 'card' : how.shift();
            const [src, { from = 0, speed = 1 } = {}] = how;
            thing.screens.push({ part, src, at: when, start: from, speed, shelf: /^#/.test(src) ? laid(src) : null });
            thing.screens.sort((a, b) => a.at - b.at);
            return handle;
          },
          /** The page goes dark behind what has come out of it: app.dim(1, { but: 'ask' }). With to: 1 its light is back. */
          dim(when, { to = 0.3, but = null, seconds: long = 0.5, ease = 'power2.inOut' } = {}) {
            if (kind !== 'card') throw new Error(`${name} is no page, so there is nothing behind its parts to go dark. Use glow.`);
            own.move('page', when, to, { seconds: long, ease });
            const stay = but === null ? null : [but].flat();
            stay?.filter((one) => !cuts?.[one]).forEach((one) => {
              throw new Error(`There is no ${one} in cuts. There is ${Object.keys(cuts ?? {}).join(', ') || 'nothing'}.`);
            });
            Object.keys(cuts ?? {}).forEach((one) => handle.part(one).to(when, { glow: stay && !stay.includes(one) ? to : 1, seconds: long, ease }));
            return when + long;
          },
          /**
           * One line, one button, one answer comes out of the page, and the rest goes dark: app.lift(1, 'ask', { edge: '#f2b04a' }).
           * edge: a line of light round it. What is out already stays bright. app.lift(4, 'ask', { back: true }) lays it back.
           */
          lift(when, which, { back = false, z = size * 0.09, scale = 1.25, edge = '', dim = 0.3, seconds: long = back ? 0.35 : 0.45, ease = back ? 'power2.inOut' : 'back.out(1.4)', ...where } = {}) {
            const names = [which].flat();
            names.filter((one) => !cuts?.[one]).forEach((one) => {
              throw new Error(`There is no ${one} in cuts of ${name}. There is ${Object.keys(cuts ?? {}).join(', ') || 'nothing'}.`);
            });
            thing.out = [...thing.out.filter((one) => !names.includes(one)), ...(back ? [] : names)];
            names.forEach((one) => {
              if (edge) thing.spec.edges[one] = edge;
              const part = handle.part(one);
              part.to(when, { ...(back ? placing : { z, scale, ...where }), seconds: long, ease });
              if (thing.spec.edges[one]) part.to(when, { edge: back ? 0 : 1, seconds: back ? long : 0.14, ease: 'power2.out' });
            });
            return handle.dim(when, { but: thing.out, to: thing.out.length ? dim : 1, seconds: long });
          },
          show: (when, on = true) => (thing.shown.push({ at: when, on }), thing.shown.sort((a, b) => a.at - b.at), when),
          hide: (when) => handle.show(when, false),
          /** A place on it, in its own metres from its foot: for labels, lines and the camera. It goes wherever the thing goes. */
          spot: (x, y, z) => ({ on: { thing, names: [], inside: [x, y, z] } }),
          /**
           * Cuts it open from a side, as far as you say: 0.5 is to its middle. What one sees inside is flat in one colour, or with full: false what is really there.
           * whole: ['chip', 'motor'] are parts no cut goes through, like in a drawing of a machine.
           */
          cut(when, { side, to = 0.5, seconds: long = 0, ease = 'power2.inOut', inside, full, whole = [] } = {}) {
            thing.spec.whole = [...new Set([...thing.spec.whole, ...[whole].flat()])];
            const before = thing.cuts.findLast(({ at: then }) => then <= when)?.how ?? { sides: ['front'], color: '#ff6a3d', full: true };
            thing.cuts.push({ at: when, how: { sides: side ? sidesOf(side) : before.sides, color: inside ?? before.color, full: full ?? before.full } });
            thing.cuts.sort((a, b) => a.at - b.at);
            thing.surface.move('cut', when, to, { seconds: long, ease });
            return when + long;
          },
          /** Breaks it. from: where the blow comes from, a side, two sides or a place in the box round it, -0.5 to 0.5 each way. stays: parts that don't break. */
          shatter(when, { from = 'front', power = 1, shards = 70, seconds: most = 99, stays = [] } = {}) {
            thing.spec.stays = [stays].flat();
            const place = [0, 0, 0];
            if (typeof from === 'string') sidesOf(from).forEach((side) => (place[sides[side][0]] = sides[side][1]));
            thing.spec.shards = Math.max(thing.spec.shards, Math.min(240, shards));
            thing.blows.push({ at: when, from: typeof from === 'string' ? place : from, power, most });
            thing.blows.sort((a, b) => a.at - b.at);
            return when;
          },
          /** All pieces fly back to where they were. */
          gather(when, { seconds: long = 0.9, ease = 'power2.inOut' } = {}) {
            thing.blows.push({ at: when, long, ease: gsap.parseEase(ease) });
            thing.blows.sort((a, b) => a.at - b.at);
            return when + long;
          },
          /** It falls into grains, and they are another thing. Both stand where you put them; the other one isn't there before. */
          become(when, other, { seconds: long = 1.5, grain, grains = 9000, blocks = false, lift = 0.35 } = {}) {
            const most = Math.max(thing.spec.size, other.on.thing.spec.size);
            dusts.push({ at: when, long, from: thing.index, to: other.on.thing.index, grain: grain ?? most * (blocks ? 0.02 : 0.013), blocks, lift: lift * most, count: Math.min(24000, grains) });
            dusts.sort((a, b) => a.at - b.at);
            return when + long;
          },
          /** A movement the model came with. Without a name it is its first. */
          play(when = 0, which = '', { speed = 1, loop = true, from = 0 } = {}) {
            thing.plays.push({ at: when, name: which, speed, loop, from });
            thing.plays.sort((a, b) => a.at - b.at);
            return when;
          },
          /** Of many: each comes from there to its place, one after the other. out: true, and they go there. */
          each(when, { seconds: long = 0.6, gap = 0.02, order = 'row', ease = 'back.out(1.4)', out = false, ...where }) {
            if (!spots) throw new Error(`${name} is there only once. Give it many: { rows, cols, gap }.`);
            thing.arrivals.push({ at: when, long, gap, ranks: ranked(spots, order), ease: gsap.parseEase(ease), where, out });
            return when + long + gap * (spots.length - 1);
          },
          /** Of many: so many are there. The first count is how many there are until then. */
          count(when, to, { seconds: long = 0, ease = 'power1.inOut', from } = {}) {
            if (!spots) throw new Error(`${name} is there only once. Give it many: { rows, cols, gap }.`);
            if (from !== undefined || !thing.counts) own.move('count', -1, from ?? 0);
            thing.counts = true;
            own.move('count', when, to, { seconds: long, ease });
            return when + long;
          },
          /** Of many: some get another colour. which: their numbers, or how many of them, spread about. */
          mark(when, which, color, { seconds: long = 0.3 } = {}) {
            if (!spots) throw new Error(`${name} is there only once. Give it many: { rows, cols, gap }.`);
            const chosen = Array.isArray(which) ? which : ranked(spots, 'random').flatMap((rank, i) => (rank < which ? [i] : []));
            thing.marks.push({ at: when, which: chosen, color, long });
            thing.marks.sort((a, b) => a.at - b.at);
            return when + long;
          },
        };
        return handle;
      };
      const called = (src) => src.split('/').pop();
      /** Something of the page that lies on a thing. In a take it is a part of the picture already, and only has to go. */
      const laid = (src) => {
        if (!taken) return shelfOf(one(src), src);
        if (!isRoom(one(src))) one(src).style.display = 'none';
        return null;
      };
      /** How wide, high and deep the simple things are when nobody says, for a longest side of one. */
      const SHAPES = {
        ball: [1, 1, 1], box: [1, 1, 1], can: [0.7, 1, 0.7], pill: [0.4, 1, 0.4], cone: [0.8, 1, 0.8], plate: [1, 0.08, 1], coin: [1, 1, 0.1], ring: [1, 1, 0.14],
        pipe: [0.5, 1, 0.5], dome: [0.72, 1, 0.72], person: [0.42, 1, 0.3], key: [1, 0.52, 1], arrow: [1, 0.5, 0.16], drop: [0.68, 1, 0.68],
        clock: [1, 1, 0.12], tablet: [0.76, 1, 0.03], monitor: [1, 0.74, 0.24],
        room: [1, 0.43, 0.72], sofa: [1, 0.42, 0.46], desk: [1, 0.53, 0.5], table: [1, 0.53, 0.55], chair: [0.52, 1, 0.56], stool: [0.6, 1, 0.6], lamp: [0.62, 1, 0.3],
        board: [1, 0.92, 0.32], rug: [1, 0.006, 0.66], shelf: [0.62, 1, 0.16], crate: [1, 0.9, 0.9], plant: [0.72, 1, 0.72], tv: [1, 0.86, 0.5], frame: [1, 0.72, 0.03],
      };
      /** Furniture is as large as furniture is, when nobody says. */
      const SIZES = { room: 7, sofa: 2.05, desk: 1.4, table: 1.4, chair: 0.9, stool: 0.55, lamp: 0.52, board: 1.95, rug: 2.8, shelf: 1.9, crate: 0.5, plant: 0.9, tv: 0.9, frame: 0.7 };
      /** How high one sits there, as a share of how high it is. */
      const SEATS = { sofa: 0.56, chair: 0.55, stool: 1, crate: 1, table: 1, desk: 1 };
      /** How far the hands of a clock reach from its middle, and behind it, as a share of how wide it is. */
      const HANDS = { hour: [0.24, 0.05], minute: [0.37, 0.06], second: [0.4, 0.1] };
      const DEVICES = {
        // It was built lying down, and is shown standing.
        phone: (how) => studio.model('assets/vendor/phone.glb', { size: 1.6, paint: 'own', set: [90, 0, 0], ...how }),
        laptop: (how) => studio.model('assets/vendor/laptop.glb', { size: 2, paint: 'own', ...how }),
        tablet: (how) => studio.shape('tablet', { size: 1.6, color: '#16181d', ...how }),
        monitor: (how) => studio.shape('monitor', { size: 2, color: '#16181d', ...how }),
      };

      /** What somebody can be asked to do. acts is where it is written down. */
      const actor = (acts, seat, own, tall) => {
        const goal = (to) => (!to ? null : Array.isArray(to) ? () => to : (t) => middle(to.on, t));
        const act = (when, what, more) => (acts.push({ at: when, do: what, ...more }), when + (more.seconds ?? 0));
        return {
          /** A pose, there on the moment you name. Each stays until the next. */
          pose(when, name, { to = null, hand = '', seconds: long } = {}) {
            if (['point', 'grab', 'foot'].includes(name) && !to) throw new Error(`${name} needs to: a thing, a part, a place. host.pose(2, '${name}', { to: board }).`);
            return act(when, 'pose', { name, to: goal(to), hand, seconds: long });
          },
          face: (when, name, { seconds: long } = {}) => act(when, 'face', { name, seconds: long }),
          /** He looks at it, and with nothing named at you. */
          looks: (when, to = null, { seconds: long } = {}) => act(when, 'look', { to: goal(to), seconds: long }),
          sits: (when, high = 0.44, name = 'sit', { seconds: long = 0.2 } = {}) => act(when, 'stand', { name, seat: seat(high), seconds: long }),
          stands: (when, name = 'stand', { seconds: long = 0.2 } = {}) => act(when, 'stand', { name, seat: 0, seconds: long }),
          /** He walks there, step by step, and his feet don't slide: sam.walks(0, { x: 0.6 }). Put him outside the picture, and he comes in. */
          walks(when, { x, z, steps, seconds: long } = {}) {
            const [fromX, fromZ] = [own.value('x', when), own.value('z', when)];
            const [toX, toZ] = [x ?? fromX, z ?? fromZ];
            const count = steps ?? Math.max(1, Math.round(Math.hypot(toX - fromX, toZ - fromZ) / (tall * 0.36)));
            const time = long ?? count * 0.3;
            own.move('x', when, toX, { seconds: time, ease: 'none' });
            own.move('z', when, toZ, { seconds: time, ease: 'none' });
            return act(when, 'walk', { seconds: time, steps: count, path: (t) => ['x', 'y', 'z'].map((name) => own.value(name, t)) });
          },
          /**
           * He talks with his hands to what is said: a pose on words that mean one, and on those that count, each held until the next.
           * about: what he points at when it says "this" or "here". lively: 0 is calm, 1 can't sit still. words: [['When', 0.1, 0.3], …] for as long as nobody speaks in the film.
           */
          talks({ from = 0, to: until = seconds, about = null, lively = 0.6, seed = 1, words = null } = {}) {
            const heard = window.__said?.words?.length || !words ? kit.said() : words;
            return act(from, 'talk', { words: heard, until, to: goal(about), lively, seed });
          },
        };
      };

      const studio = {
        model: (src, how = {}) => add('model', called(src), { src }, how),
        card: (src, { from = 0, speed = 1, ...how } = {}) => add('card', called(src), { src }, how).screen(src, { from, speed }),
        /** '#pin' is an SVG of this scene, made solid. */
        solid(from, how = {}) {
          if (typeof from !== 'string') return add('solid', `"${from.words}"`, { words: from.words, font: from.font ?? '800 Inter' }, how);
          if (!/^#/.test(from)) return add('solid', called(from), { src: from }, how);
          const node = one(from);
          if (!node.viewBox?.baseVal?.width) throw new Error(`${from} can't be made solid: it has to be an <svg> with a viewBox.`);
          const src = fileOf(node);
          node.style.display = 'none';
          return add('solid', from, { src }, how);
        },
        /**
         * Something with a screen, there at once: phone, tablet, laptop, monitor. screen is a picture, a film, or '#app', a piece of this scene's page.
         *   const phone = studio.device('phone', { size: 1.8, screen: '#app' });  phone.part('screen') for the camera and labels
         */
        device(name, { screen = '', from = 0, speed = 1, ...how } = {}) {
          if (!DEVICES[name]) throw new Error(`There is no device called ${name}. It is ${Object.keys(DEVICES).join(', ')}.`);
          const handle = DEVICES[name](how);
          return screen ? handle.screen('screen', screen, { from, speed }) : handle;
        },
        /**
         * A clock whose hands know where they turn. time: '10:10:00'. tell(at, '10:25:30', { seconds: 2 }) turns them on to a time.
         * hand('second').to(1, { rz: '-=6', seconds: 0.1 }) is one tick. face, ink and accent are the colours of the dial, the hands and the thin one.
         */
        clock({ size = 1, time = '10:10:00', color = '#20242c', face = '#f6f3ec', ink = '#15171c', accent = '#ff5a36', ...how } = {}) {
          const turns = (text) => {
            const [hours = 0, minutes = 0, rest = 0] = String(text).split(':').map(Number);
            const all = hours * 3600 + minutes * 60 + rest;
            return { hour: all / 120, minute: all / 10, second: all * 6 };
          };
          const handle = studio.shape('clock', { size, color, words: [face, accent].join(' '), ink, ...how });
          const hand = (name) => {
            if (!HANDS[name]) throw new Error(`A clock has the hands ${Object.keys(HANDS).join(', ')}.`);
            const [long, back] = HANDS[name];
            return handle.part(name, { hinge: [0, -(long - back) / 2 / (long + back), 0] });
          };
          const tell = (when, to, { seconds: long = 0, ease = 'power2.inOut' } = {}) => {
            Object.entries(turns(to)).forEach(([name, angle]) => hand(name).to(when, { rz: -angle, seconds: long, ease }));
            return when + long;
          };
          tell(0, time);
          return Object.assign(handle, { hand, tell });
        },
        /**
         * Somebody who tells it: a drawn figure with big hands, eyes and no mouth, built here. size is how tall he is. Left and right are those of the picture.
         *   const sam = studio.host({ size: 1.7, x: 0.3, hair: 'curls', top: 'hood', extras: ['glasses'], colors: { top: '#e8563a', hair: '#2b2320' }, sits: sofa });
         *   sam.talks();                                    he acts to every word that is spoken in this scene, all by himself
         *   sam.pose(said('tiny'), 'small');                what you ask for goes before that. hand: 'left', seconds: 0.4 for a slow one
         *   sam.pose(said('here'), 'point', { to: board });  sam.pose(2, 'grab', { to: board.side('right') }): his arm gets as long as it has to
         *   sam.face(3, 'sad');  sam.looks(4, board);  sam.looks(5) is back at you;  sam.sits(6, 0.44, 'cross');  sam.stands(7);  sam.walks(8, { x: -1 })
         * hair: curls, tufts, short, bob, long, bun, puffs, cap, beanie, none. top: tee, long, hood. extras: glasses, headphones, headband, scarf, backpack.
         * colors: skin, hair, top, sleeve, legs, shoe, sole, accent, eyes. His parts: head, chest, left hand, right hand, left foot, right foot.
         */
        host({ size = 1.7, hair = 'curls', top = 'tee', extras = [], mouth = false, colors: wears = {}, sits = null, ...how } = {}) {
          const KNOWN = { hair: ['curls', 'tufts', 'short', 'bob', 'long', 'bun', 'puffs', 'cap', 'beanie', 'none'], top: ['tee', 'long', 'hood'], extras: ['glasses', 'headphones', 'headband', 'scarf', 'backpack'], colors: ['skin', 'hair', 'top', 'sleeve', 'legs', 'shoe', 'sole', 'accent', 'eyes'] };
          Object.entries({ hair: [hair], top: [top], extras, colors: Object.keys(wears) }).forEach(([what, ones]) => ones.filter((one) => !KNOWN[what].includes(one)).forEach((one) => {
            throw new Error(`A host has no ${what} called ${one}. There is ${KNOWN[what].join(', ')}.`);
          }));
          const acts = [];
          // On a sofa he sits where one sits on it, and looks where it looks. x and z move him from there.
          let high = sits;
          if (sits?.on) {
            const { own, spec } = sits.on.thing;
            const share = SEATS[spec.shape?.name];
            if (!share) throw new Error(`Nobody can sit on ${sits.on.thing.name}. One sits on ${Object.keys(SEATS).join(', ')}, or at a height in metres: sits: 0.45.`);
            const [px, pz, turn] = ['x', 'z', 'ry'].map((name) => own.value(name, 0));
            const [dx, dz] = [how.x ?? 0, (how.z ?? 0) + spec.shape.deep * (spec.shape.name === 'sofa' ? 0.16 : 0.05)];
            const [sin, cos] = [Math.sin(radians(turn)), Math.cos(radians(turn))];
            Object.assign(how, { x: px + dx * cos + dz * sin, z: pz - dx * sin + dz * cos, ry: turn + (how.ry ?? 0) });
            high = own.value('y', 0) + share * spec.shape.high;
          }
          const handle = add('host', 'The host', { host: { hair, top, extras, mouth, colors: wears, acts, you: (t) => eyeAt(t).eye } }, { size, ...how });
          const seat = (high) => Number(high) / size;
          if (sits !== null) acts.push({ at: -1, do: 'stand', name: 'sit', seat: seat(high) });
          return Object.assign(handle, actor(acts, seat, handle.on.thing.own, size));
        },
        /**
         * A thing wakes up: it gets arms, legs, eyes and a mouth, and acts like a host does, with the same poses, faces and talks(). Before that it is only what it was.
         *   const cell = studio.shape('can', { size: 0.6, color: '#3a8f5c' });
         *   const bob = studio.alive(cell, { x: 1, wakes: said('battery') });  bob.pose(3, 'cheer')
         * Where it stands is said here, with x, z and ry: the thing itself stays at 0. legs: how long they are, as a share of its height. face: how high its face is on it, big: how large.
         * colors: limb, glove, shoe, eyes. A logo made solid, a model, a ball, a phone: whatever stands upright and has a front.
         */
        alive(what, { wakes = 0, legs = 0.42, arms = true, face = 0.6, big = 1, colors: wears = {}, ...how } = {}) {
          const thing = what?.on?.thing;
          if (!thing || ['host', 'line', 'field', 'globe'].includes(thing.spec.kind)) throw new Error('What should wake up? studio.alive(thing) takes a shape, a model, a card or something solid of this studio.');
          const acts = [];
          const handle = add('host', `${thing.name}, awake`, { host: {}, creature: { legs, arms, wakes, face, big, colors: wears, acts, you: (t) => eyeAt(t).eye }, rides: thing.index }, { size: thing.spec.size * (1 + legs), ...how });
          return Object.assign(handle, actor(acts, () => {
            throw new Error(`${thing.name} can't sit down. It stands and walks.`);
          }, handle.on.thing.own, thing.spec.size * (1 + legs)));
        },
        /**
         * A simple thing that is there at once: ball, box, can, pill, cone, plate, coin, ring, pipe, dome, person, key, arrow, drop. size is its longest side, or give
         * wide, high and deep in metres. edge: how round its edges are, wall: how thick a ring or a pipe is. words stand on a key, a coin or a box, in the colour ink.
         * A place to be in, as large as such things are: room, sofa, desk, table, chair, stool, lamp, board, rug, shelf, crate, plant, tv, frame. shades: their colours, the main one first.
         *   studio.shape('room', { walls: 'wood', floor: 'wood', roof: 'slant', window: 'right' })      walls: wood, plain, brick, tiles. roof: slant, flat, none. It is open in front: floor: 'none' for the studio
         *   studio.shape('tv', { x: -1 }).screen('screen', '#show');  studio.shape('frame').screen('picture', 'assets/x.webp')
         */
        shape(name, { size, wide, high, deep, edge = null, wall = null, words = '', font = '700 Inter', ink = '#15171c', shades = null, walls, floor: ground, roof, window: pane, ...how } = {}) {
          const like = SHAPES[name];
          if (!like) throw new Error(`There is no shape called ${name}. It is ${Object.keys(SHAPES).join(', ')}.`);
          const given = [wide, high, deep];
          const known = given.filter((one) => one !== undefined);
          if (!known.length) size ??= SIZES[name];
          // A beam is as deep as it is high. Everything else keeps its shape.
          const rest = name === 'box' && known.length ? () => Math.min(...known) : (i) => like[i] * (size ?? (known.length ? Math.max(...given.map((one, k) => (one === undefined ? 0 : one / like[k]))) : 1));
          const [w, h, d] = given.map((one, i) => one ?? rest(i));
          const having = Object.fromEntries(Object.entries({ walls, floor: ground, roof, window: pane }).filter(([, value]) => value !== undefined));
          return add('shape', `The ${name}`, { shape: { name, wide: w, high: h, deep: d, round: edge, thick: wall, words: String(words), font, ink, colors: shades ?? [how.color].filter(Boolean), with: having } }, { size: Math.max(w, h, d), ...how });
        },
        /**
         * A blackboard, and somebody who draws on it: each drawing is an <svg> or any other piece of this scene's page, in strokes of chalk.
         *   const board = studio.board({ x: -1, ry: 14 });
         *   board.draw(said('satellite'), '#satellite');             there at once, on the word, and what was there before is gone
         *   board.draw(4, '#orbit', { seconds: 0.5, add: true });    drawn stroke by stroke, beside what is there.  board.wipe(6)
         */
        board({ wide = SIZES.board, high, deep, shades = null, chalk = '#f2efe4', ...how } = {}) {
          const handle = studio.shape('board', { wide, high, deep, shades, ...how });
          const { wide: w, high: h } = handle.on.thing.spec.shape;
          const slate = document.createElement('div');
          slate.className = 'kit-slate';
          slate.id = `slate-${things.length}-${Math.round(w * 100)}`;
          Object.assign(slate.style, { width: '1500px', height: `${Math.round((1500 * h * 0.56) / (w * 0.9))}px`, color: chalk, backgroundColor: shades?.[1] ?? '#1d3a2c' });
          // It has been wiped many times with a dry sponge, in bows, and the lamp falls on it from above.
          const chance = dice(things.length * 41 + 5);
          const bows = Array.from({ length: 26 }, () => {
            const [x, y, far, turn] = [chance() * 1500, 120 + chance() * 900, 160 + chance() * 320, -2.6 + chance() * 1.1];
            const [from, to] = [turn, turn + 0.7 + chance() * 1.1].map((a) => `${px(x + Math.cos(a) * far)} ${px(y + Math.sin(a) * far * 0.7)}`);
            return `<path d="M${from} A${px(far)} ${px(far * 0.7)} 0 0 1 ${to}" stroke-width="${px(26 + chance() * 60)}" opacity="${px(0.03 + chance() * 0.07)}"/>`;
          });
          const dust = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 900" preserveAspectRatio="none"><filter id="s" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".022 .05" numOctaves="3" seed="6"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -3.2 2.3" result="n"/><feGaussianBlur in="SourceGraphic" stdDeviation="5"/><feComposite in2="n" operator="in"/></filter><g fill="none" stroke="#e9f2ea" stroke-linecap="round" filter="url(#s)">${bows.join('')}</g></svg>`)}")`;
          slate.style.backgroundImage = `radial-gradient(ellipse at 44% 16%, rgba(255,255,255,.17), rgba(255,255,255,.02) 52%, rgba(0,0,0,.4) 100%), ${dust}, ${noise('.7', 0.5, 9)}`;
          slate.style.backgroundSize = '100% 100%, 100% 100%, 420px 420px';
          (scene ?? box).append(slate);
          // Chalk slips where the slate is rough, and leaves holes.
          const holes = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".16 .2" numOctaves="3" seed="8" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -7.5 5.05"/></filter><rect width="420" height="420" filter="url(#n)"/></svg>')}")`;
          /** A line as a hand draws it: never quite straight, and gone over once more where it wasn't good enough. */
          const byHand = (shape, seed) => {
            const d = shape.getAttribute('d') ?? '';
            if (/m/.test(d) || !shape.getTotalLength) return;
            const chance = dice(seed * 97 + 11);
            const drawn1 = (/M/.test(d) ? d.match(/M[^M]*/g) : ['']).map((piece) => {
              const one = piece ? svg('path', { d: piece }) : shape;
              const long = one.getTotalLength();
              const count = Math.max(2, Math.round(long / 16));
              const [a, b, wide, slow] = [chance() * 9, chance() * 9, 1.5 + chance() * 1.3, 0.021 + chance() * 0.012];
              const spots = Array.from({ length: count + 1 }, (_, i) => {
                const far = (i / count) * long;
                const { x, y } = one.getPointAtLength(far);
                return [x + (Math.sin(far * slow + a) + Math.sin(far * slow * 2.7 + b) * 0.5) * wide + (chance() - 0.5) * 1.3, y + (Math.cos(far * slow * 1.2 + b) + Math.sin(far * slow * 3.1 + a) * 0.5) * wide + (chance() - 0.5) * 1.3];
              });
              return spots.map(([x, y], i) => `${i ? 'L' : 'M'}${px(x)} ${px(y)}`).join('');
            });
            const made = svg('path', { d: drawn1.join('') });
            for (const { name, value } of shape.attributes) if (!/^(d|x|y|width|height|rx|ry|r|cx|cy|x1|y1|x2|y2|points|id)$/.test(name)) made.setAttribute(name, value);
            if (shape.id) made.id = shape.id;
            shape.replaceWith(made);
          };
          handle.screen('slate', `#${slate.id}`);
          let drawn = [];
          const wipe = (when) => {
            drawn.forEach((node) => tl.set(node, { autoAlpha: 0 }, when));
            drawn = [];
            return when;
          };
          return Object.assign(handle, {
            wipe,
            /**
             * A drawing comes off the board: the same lines at the same place, but solid now, and the slate is empty there. What you get is a thing like any other:
             *   const phone = board.lift(2, '#phone');  phone.to(2.1, { z: '+=0.5', ry: 20, seconds: 0.6 });  phone.become(2.9, studio.device('phone', …))
             */
            lift(when, what, { stuff = 'matte', deep: thickness = 0.04, ...more } = {}) {
              const node = one(what);
              if (node.parentElement !== slate) throw new Error(`${what} isn't on this board. Draw it first: board.draw(1, '${what}').`);
              const strokes = [...node.querySelectorAll('path, line, polyline, polygon, circle, ellipse, rect, text')];
              const edges = strokes.map((stroke) => {
                const { x, y, width, height } = stroke.getBBox();
                const half = (Number.parseFloat(getComputedStyle(stroke).strokeWidth) || 0) / 2;
                return [x - half, y - half, x + width + half, y + height + half];
              });
              const [l, t] = [0, 1].map((k) => Math.min(...edges.map((edge) => edge[k])));
              const [r, b] = [2, 3].map((k) => Math.max(...edges.map((edge) => edge[k])));
              const view = node.viewBox.baseVal;
              const tall = Number.parseFloat(slate.style.height);
              const fit = Math.min((1500 * 0.88) / view.width, (tall * 0.9) / view.height);
              const metre = (w * 0.9) / 1500;
              // Where the middle of its lines is on the slate, and where the slate is in the studio.
              const [across, up] = [((l + r) / 2 - view.x - view.width / 2) * fit * metre, -((t + b) / 2 - view.y - view.height / 2) * fit * metre];
              const { own } = handle.on.thing;
              const [bx, by, bz, turn] = ['x', 'y', 'z', 'ry'].map((name) => own.value(name, when));
              const [sin, cos] = [Math.sin(radians(turn)), Math.cos(radians(turn))];
              const off = 0.03 - up * 0.07;
              const high = (b - t) * fit * metre;
              const src = fileOf(node, true);
              const solid = add('solid', what, { src }, { size: (r - l) * fit * metre, stuff, side: '#cbc6b6', deep: thickness, bevel: 0.002, x: bx + across * cos + off * sin, y: by + h - (w * 0.055) - (h * 0.56) / 2 + up - high / 2, z: bz - across * sin + off * cos, ry: turn, rx: -4, ...more });
              solid.show(when);
              tl.set(node, { autoAlpha: 0 }, when);
              drawn = drawn.filter((other) => other !== node);
              return solid;
            },
            draw(when, what, { seconds: long = 0, each = 0.06, add: beside = false, ease = 'power1.inOut' } = {}) {
              if (!beside) wipe(when);
              const nodes = all(what);
              nodes.forEach((node) => {
                node.removeAttribute('hidden');
                node.classList.add('kit-chalk');
                // Something else in the scene may have said where it goes: here it goes on the board.
                Object.assign(node.style, { display: 'block', position: 'absolute', inset: '5% 6%', width: '88%', height: '90%', margin: '0', maskImage: holes, maskSize: '420px' });
                slate.append(node);
                [...node.querySelectorAll('path, line, polyline, polygon, circle, ellipse, rect')].filter((one) => getComputedStyle(one).stroke !== 'none').forEach((one, i) => byHand(one, i + 1));
                tl.fromTo(node, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001, immediateRender: true }, when);
              });
              drawn.push(...nodes);
              if (!long) return when;
              const strokes = nodes.flatMap((node) => [...node.querySelectorAll('path, line, polyline, polygon, circle, ellipse, rect')].filter((one) => getComputedStyle(one).stroke !== 'none'));
              return strokes.length ? kit.draw(tl, strokes, when, { seconds: long, each, ease }) ?? when + long : when;
            },
          });
        },
        /** A line through points, each a place or a thing, a part, a spot on it, or a curve by a rule (s, t) => [x, y, z]. It isn't there until it is drawn. */
        line(points, { color = '#ffffff', thick: wide = 0.03, arrow = false, glow = day ? 0 : 1, dots = 0, ring = false, bend = 0, fine = 100 } = {}) {
          const route = {
            points: (t) => {
              if (typeof points === 'function') return Array.from({ length: fine }, (_, i) => points(i / (ring ? fine : fine - 1), t));
              const all = points.map((point) => (Array.isArray(point) ? point : middle(point.on, t)));
              if (!bend || all.length !== 2) return all;
              // From one to the other in an arc, as high as a share of the way.
              const [[ax, ay, az], [bx, by, bz]] = all;
              const high = Math.hypot(bx - ax, by - ay, bz - az) * bend;
              return [0, 0.25, 0.5, 0.75, 1].map((s) => [ax + (bx - ax) * s, ay + (by - ay) * s + high * 4 * s * (1 - s), az + (bz - az) * s]);
            },
          };
          const handle = add('line', 'A line', { line: { color, thick: wide, arrow, glow, dots, ring } }, {}, { route, starts: { drawn: 0, gone: 0, run: 0, thick: wide, light: 1 } });
          const { own } = handle.on.thing;
          return {
            on: handle.on,
            to: handle.to,
            /** Draws it, from its start to its end or to a share of it. */
            draw: (when, { seconds: long = 0.8, ease = 'power2.inOut', to = 1 } = {}) => own.move('drawn', when, to, { seconds: long, ease }),
            /** It goes after itself, from its start. */
            erase: (when, { seconds: long = 0.5, ease = 'power2.in' } = {}) => own.move('gone', when, 1, { seconds: long, ease }),
            /** What runs along it, its dots, sets off. speed: how often a second all the way. */
            run: (when, { speed = 0.5, seconds: long = 60 } = {}) => own.move('run', when, `+=${speed * long}`, { seconds: long, ease: 'none' }),
          };
        },
        /** Dots, bars or a cloth that follow a rule. high(x, z, t) is how high one is, tint(x, z, t) which colour it has from 0 to 1, big(x, z, t) how big it is. */
        field({ as = 'dots', wide = 6, deep = 4, cols = 60, rows = 40, fill = 0.55, colors = palette, glow = day ? 0.1 : 0.8, high = () => 0, tint = () => 0.5, big = null, aside = null, ...pose } = {}) {
          const [count, highs, tints, bigs, sides] = [cols * rows, new Float32Array(cols * rows), new Float32Array(cols * rows), big && new Float32Array(cols * rows), aside && new Float32Array(cols * rows)];
          const places = Array.from({ length: count }, (_, i) => [-wide / 2 + ((i % cols) * wide) / Math.max(1, cols - 1), -deep / 2 + (Math.floor(i / cols) * deep) / Math.max(1, rows - 1)]);
          const rule = (t) => {
            places.forEach(([x, z], i) => {
              highs[i] = high(x, z, t);
              tints[i] = tint(x, z, t);
              if (bigs) bigs[i] = big(x, z, t);
              if (sides) sides[i] = aside(x, z, t);
            });
            return { high: highs, tint: tints, size: bigs, aside: sides };
          };
          return add('field', 'The field', { field: { as, wide, deep, cols, rows, fill, colors, glow } }, { size: Math.max(wide, deep), ...pose }, { rule });
        },
        /** The earth. as: 'dots' or 'land'. face turns a place to the front, place is a spot on it for lines, labels and the camera. */
        globe({ size = 2, as = 'dots', land = '#8fd0ff', sea = '#0b1a33', glow = day ? 0 : 0.5, ...pose } = {}) {
          const handle = add('globe', 'The globe', { globe: { size, as, land, sea, glow } }, { size, ...pose });
          const earth = handle.part('earth');
          return {
            ...handle,
            face(when, lat, lon, { seconds: long = 1.4, ease = 'power2.inOut' } = {}) {
              earth.to(when, { ry: -lon, seconds: long, ease });
              handle.to(when, { rx: lat, seconds: long, ease });
              return when + long;
            },
            spin: (when, { seconds: long = 20, turns = 0.5 } = {}) => earth.to(when, { ry: `+=${360 * turns}`, seconds: long, ease: 'none' }),
            place(lat, lon, up = 0) {
              const [a, o, far] = [radians(lat), radians(lon), (size / 2) * (1 + up)];
              return { on: { thing: handle.on.thing, names: ['earth'], inside: [far * Math.cos(a) * Math.sin(o), size / 2 + far * Math.sin(a), far * Math.cos(a) * Math.cos(o)] } };
            },
          };
        },
        /** The camera and the light, from what they are to what you give. Without seconds it's a cut. */
        to(when, { seconds: long = 0, ease = 'power2.inOut', ...where }) {
          Object.entries(where).forEach(([name, to]) => camera.move(camera.known(name), when, to, { seconds: long, ease }));
          return when + long;
        },
        /** Looks at a thing or a part so that it fills that share of the frame, from wherever you say. */
        see(when, { on }, { fill = 0.7, seconds: long = 0, ease = 'power2.inOut', ...where } = {}) {
          const end = when + long;
          const [wide, high] = [box.offsetWidth || 1920, box.offsetHeight || 1080];
          ['x', 'y', 'z'].forEach((name, i) => camera.move(name, when, () => middle(on, end)[i], { seconds: long, ease }));
          camera.move('far', when, () => {
            // A spot has no size: it is seen as if it were a tenth of its thing.
            const { size } = on.inside ? { size: made.box(on.thing.index, []).size.map((one) => one * 0.1) } : made.box(on.thing.index, on.names);
            const scale = on.thing.own.value('scale', end);
            const lens = camera.value('lens', end) / 24;
            return Math.max((Math.max(size[0], size[2] * 0.8) * lens * high) / wide, size[1] * lens) * (scale / fill) + (size[2] / 2) * scale;
          }, { seconds: long, ease });
          return studio.to(when, { seconds: long, ease, ...where });
        },
        /** From here on this is sharp. It stays so when it moves. */
        focus(when, { on }, { seconds: long = 0, ease = 'power2.inOut' } = {}) {
          focuses.push({ at: when, long, ease: gsap.parseEase(ease), on });
          focuses.sort((a, b) => a.at - b.at);
          return when + long;
        },
        /** An element of the page sticks to a thing or a part. x, y, z in metres from there, dx and dy in pixels. near: 1 grows with it. */
        pin(label, { on }, { x = 0, y = 0, z = 0, dx = 0, dy = 0, near = 0 } = {}) {
          const nodes = all(label);
          nodes.forEach((node) => Object.assign(apart(node).style, { position: 'absolute', left: '0', top: '0', right: 'auto', bottom: 'auto', margin: '0' }));
          pins.push({ nodes, on, point: [x, y, z], dx, dy, near });
          return nodes;
        },
        /**
         * The name of a thing or a part beside it: a dot on it, a line, the word. side: left, right, top, bottom or two of them.
         * far is how long the line is in pixels, until when it goes again, note a smaller line under the name.
         */
        label(when, { on }, words, { side = 'right', far = 150, until, note = '', color = '', size = 30, x = 0, y = 0, z = 0 } = {}) {
          const wanted = sidesOf(side);
          const across = wanted.includes('left') ? -1 : wanted.includes('right') ? 1 : 0;
          const up = wanted.includes('top') ? -1 : wanted.includes('bottom') ? 1 : 0;
          // Slanted from the thing, then level to the word. Straight up or down there is no level part.
          const [dx, dy] = across ? [across * far * (up ? 0.6 : 0.62), far * (up || -0.34) * (up ? 0.72 : 1)] : [0, up * far];
          const node = document.createElement('div');
          node.className = `kit-label ${day ? 'by-day' : 'by-night'} ${across < 0 ? 'left' : across ? 'right' : up < 0 ? 'over' : 'under'}`;
          Object.assign(node.style, { fontSize: `${size}px`, ...(color ? { color } : {}) });
          const long = Math.hypot(dx, dy);
          const level = across ? far * 0.38 : 0;
          node.innerHTML = `<i class="dot"></i><i class="slant" style="width:${px(long)}px;rotate:${px((Math.atan2(dy, dx) * 180) / Math.PI)}deg"></i><i class="level" style="left:${px(dx)}px;top:${px(dy)}px;width:${px(level)}px"></i><span style="${across < 0 ? 'right' : 'left'}:${px(Math.abs(dx) + Math.abs(across) * (level + 10))}px;top:${px(dy)}px"><b></b><small></small></span>`;
          const [name, small] = [node.querySelector('b'), node.querySelector('small')];
          name.textContent = words;
          small.textContent = note;
          if (!note) small.remove();
          (scene ?? box).append(node);
          studio.pin(node, { on }, { x, y, z });
          node.dataset.pinned = '';
          const [dot, slant, flat, text] = [...node.children];
          tl.fromTo(node, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.01 }, when)
            .fromTo(dot, { scale: 0 }, { scale: 1, duration: 0.28, ease: 'back.out(2.4)' }, when)
            .fromTo(slant, { scaleX: 0 }, { scaleX: 1, duration: 0.2, ease: 'power2.in' }, when + 0.06)
            .fromTo(flat, { scaleX: 0 }, { scaleX: 1, duration: 0.14, ease: 'power2.out' }, when + 0.26)
            .fromTo(text, { opacity: 0, x: across * -14, y: across ? 0 : up * -14 }, { opacity: 1, x: 0, y: 0, duration: 0.3, ease: 'power3.out' }, when + (across ? 0.3 : 0.2));
          if (until !== undefined) tl.fromTo(node, { autoAlpha: 1 }, { autoAlpha: 0, duration: 0.18, ease: 'power1.in', immediateRender: false }, until - 0.18);
          return node;
        },
      };

      const clock = { t: 0 };
      // Developed already: then this is a take, and where labels stick was written down with it.
      const [taken, written] = [box.querySelector(':scope > .kit-take'), box.querySelector(':scope > .kit-pins')];
      const paths = written ? { fps: Number(written.dataset.fps), spots: JSON.parse(written.dataset.spots) } : null;
      const stick = (spots) => pins.forEach(({ nodes, dx, dy, near }, i) => {
        const [x, y, far, seen] = spots[i];
        for (const node of nodes) {
          const middled = node.dataset.pinned === undefined ? ' - 50%' : '';
          node.style.translate = seen ? `calc(${px(x * box.offsetWidth + dx)}px${middled}) calc(${px(y * box.offsetHeight + dy)}px${middled})` : '-9999px 0';
          if (near) node.style.scale = String(Math.round((far || 1) ** -near * 1000) / 1000);
        }
      });
      const pinned = () => pins.flatMap(({ nodes }) => nodes);
      if (taken) {
        const follow = () => {
          hideWith(box, pinned);
          if (!paths || !pins.length) return;
          const n = Math.min(paths.spots.length - 1, Math.max(0, clock.t * paths.fps));
          const [a, b] = [paths.spots[Math.floor(n)], paths.spots[Math.ceil(n)]];
          stick(a.map((spot, i) => spot.map((value, k) => (k === 3 ? value : value + (b[i][k] - value) * (n % 1)))));
        };
        tl.fromTo(clock, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: follow }, 0);
        queueMicrotask(follow);
        return studio;
      }

      const picture = document.createElement('canvas');
      if (back === null) picture.dataset.clear = '';
      box.append(picture);
      const starts = new Map();
      const spots = () => pins.map(({ on, point }) => {
        const { x, y, far, seen } = made.where(clock.t, box.offsetWidth / box.offsetHeight, on.thing.index, on.names, point, on.inside);
        // How much further away it is than at first.
        if (!starts.has(on)) starts.set(on, far);
        return [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5, Math.round((far / starts.get(on)) * 1e4) / 1e4, seen ? 1 : 0];
      });
      const paint = (pictures) => {
        const size = Math.max(1, Math.min(2, Math.round(devicePixelRatio)));
        const [width, height] = [Math.round(box.offsetWidth * size), Math.round(box.offsetHeight * size)];
        if (!width || !height) return;
        made.draw(picture, clock.t, width, height, pictures, 1 / 48);
        stick(spots());
        hideWith(box, pinned);
      };
      const shown = () => box.checkVisibility({ visibilityProperty: true });
      /** How many pictures fit between two frames on this computer. */
      const measured = () => {
        paint(4);
        const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
        const drawn = () => (dot.drawImage(picture, 0, 0, 1, 1), dot.getImageData(0, 0, 1, 1), performance.now());
        const began = drawn();
        paint(8);
        return Math.max(1, Math.min(12, Math.floor((9 * 8) / Math.max(1, drawn() - began))));
      };
      // While it plays there is time for a few pictures. When it stands still, for all of them. What nobody sees isn't drawn.
      let [few, waiting, resting, winding] = [0, false, 0, false];
      const wind = () => {
        if (winding) return;
        winding = true;
        made.ready(clock.t).then((moved) => {
          winding = false;
          if (moved) soon();
        });
      };
      const soon = () => {
        if (!made || window.__kitPictures) return;
        clearTimeout(resting);
        if (!waiting) {
          waiting = true;
          queueMicrotask(async () => {
            // A page on a screen comes first: the browser paints it with its next frame, and then one drawing has both.
            const pages = shown() && made.stale();
            if (pages) await made.ready(clock.t);
            waiting = false;
            if (!shown()) return;
            if (few) paint(few);
            else few = measured();
            if (!pages) wind();
          });
        }
        resting = setTimeout(() => {
          if (!shown()) return;
          paint(14);
          resting = setTimeout(() => shown() && paint(48), 60);
        }, 140);
      };
      /** How soon it will be seen, in seconds of the film. What was seen already can wait. */
      const need = () => {
        if (shown()) return -1;
        let from = 0;
        for (let node = box; node; node = node.parentElement) from += Number(node.dataset.start) || 0;
        const now = window.__player?.getTime?.() ?? 0;
        return now < from ? from - now : 1000 + now - from;
      };
      const ready = (async () => {
        // Whatever the scene still has to say about the studio, it has said once its script is through.
        await null;
        if (!window.__kitPictures) await inTurn(need);
        const { open } = await import(new URL('assets/vendor/stage.js', document.baseURI).href);
        const pictures = things.flatMap(({ screens }, thing) => screens.map(({ part, src, shelf }) => ({ thing, part, src, shelf })));
        const dust = dusts.map(({ from, to, grain, blocks, lift, count }) => ({ from, to, grain, blocks, lift, count }));
        const opened = await open({ things: things.map(({ spec }) => spec), pictures, look, floor, back: back === undefined ? grounds[look] : back, tone, lamps, sky, ground: ground && { folder: ground, tile }, dust, wobble, at });
        // Parts go by the name they have here, whichever name their maker gave them.
        things.forEach(({ name, parts, screens, paints, plays, spec }, i) => {
          const known = (part) => {
            const own = opened.called(i, part);
            if (own === null && !/^\d+$/.test(part)) throw new Error(`${name} has no part called ${part}. It has ${opened.parts[i].slice(0, 60).join(', ') || 'none: it is in one piece. pieces: 12 takes it apart where nothing holds it together'}.`);
            return own ?? part;
          };
          parts.forEach((part) => part.names.splice(0, 99, ...part.names.map(known)));
          paints.forEach((one) => (one.names = one.names.map(known)));
          if (spec.kind === 'model') screens.forEach((one) => (one.part = known(one.part)));
          for (const { name: which } of plays) {
            if (!opened.clips[i].length) throw new Error(`${name} has no movements of its own.`);
            if (which && !opened.clips[i].some((clip) => clip.name === which)) throw new Error(`${name} can't do "${which}". It can do ${opened.clips[i].map((clip) => `"${clip.name}" (${Math.round(clip.seconds * 10) / 10} s)`).join(', ')}.`);
          }
        });
        made = opened;
        soon();
      })();
      ready.finally(nextInTurn).catch(() => undefined);
      // Rout's darkroom waits for these, and has each frame drawn in full.
      (window.__kitStages ??= []).push({ box, ready, settle: async () => {
        await made.ready(clock.t);
        // What nobody sees at the moment is drawn all the same, hardly: the cut to it may come a frame early.
        paint(shown() ? window.__kitPictures : Math.min(3, window.__kitPictures));
        return spots();
      }, cover: () => (Number(getComputedStyle(box).opacity) > 0.05 && shown() ? made.cover(clock.t, box.offsetWidth / box.offsetHeight) : null) });
      ready.catch((error) => console.error(error.message));
      tl.fromTo(clock, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: soon }, 0);
      return studio;
    },

    /**
     * Dust in empty space, at three distances. Put it behind the world and give it to the camera:
     * cam.behind(kit.stars('#scene')). There is enough of it for a long way in every direction.
     */
    stars(host, { seed = 4, count = 60, color = '#ffffff', size = 1 } = {}) {
      const chance = dice(seed * 57 + 3);
      // Three tiles of different sizes, so nobody sees them repeat.
      return [[0.16, 0.8, 0.5, 1370], [0.34, 1.5, 0.75, 1610], [0.62, 2.8, 0.9, 1890]].map(([depth, radius, light, tile], i) => {
        const dots = Array.from({ length: Math.round((count * (tile / 1370) ** 2) / (i * 1.6 + 1)) }, () => {
          const soft = i === 2 && chance() > 0.5;
          return `<circle cx="${px(chance() * tile)}" cy="${px(chance() * tile)}" r="${px(radius * size * (0.6 + chance() * 0.9))}" fill="${color}" opacity="${px(light * (0.35 + chance() * 0.65) * (soft ? 0.5 : 1))}"${soft ? ' filter="url(#s)"' : ''}/>`;
        });
        const layer = document.createElement('div');
        layer.className = 'kit-stars';
        layer.dataset.depth = depth;
        layer.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${tile}" height="${tile}"><filter id="s" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="2.4"/></filter>${dots.join('')}</svg>`)}")`;
        layer.style.backgroundSize = `${tile}px`;
        one(host).prepend(layer);
        return layer;
      });
    },

    /**
     * Big type cast in metal: a graded face, a thin bright edge, a dark side that gives it weight, light behind it.
     * Returns its words, each one a block to throw in: kit.enter(tl, kit.chrome('#t'), 1.2, 'slam', { by: 'whole' }).
     */
    chrome(what, { face = '#fdfdff 0%, #aeb4bf 34%, #4a4f59 52%, #878d99 58%, #e8ebf1 100%', edge = '#f3f5f9', side = '#15171c', deep = 0.07, glow = '', line = 0.018 } = {}) {
      return kit.split(what, 'words').map((word) => {
        const text = word.textContent;
        word.textContent = '';
        word.classList.add('kit-chrome');
        const copy = (name, hidden) => {
          const span = document.createElement('span');
          span.className = name;
          span.textContent = text;
          if (hidden) {
            span.setAttribute('aria-hidden', 'true');
            span.setAttribute('data-layout-ignore', '');
          }
          word.append(span);
          return span;
        };
        const back = copy('back', true);
        const steps = 9;
        const thick = Array.from({ length: steps }, (_, i) => `${px(((i + 1) / steps) * deep * 40) / 100}em ${px(((i + 1) / steps) * deep * 100) / 100}em 0 ${side}`);
        back.style.color = side;
        back.style.webkitTextStroke = `${line * 3}em ${side}`;
        back.style.textShadow = thick.join(',');
        if (glow) {
          const light = copy('light', true);
          light.style.color = glow;
          word.prepend(light);
        }
        const rim = copy('rim', true);
        rim.style.color = edge;
        rim.style.webkitTextStroke = `${line * 2}em ${edge}`;
        const front = copy('face', false);
        front.style.backgroundImage = `linear-gradient(180deg, ${face})`;
        return word;
      });
    },

    /** Light glides over chrome or any type with a graded face. */
    shine(tl, what, at, { seconds = 0.7, color = '#ffffff' } = {}) {
      const faces = all(what).flatMap((node) => (node.querySelector?.('.face') ? [...node.querySelectorAll('.face')] : [node]));
      faces.forEach((node, i) => {
        const sweep = document.createElement('span');
        sweep.className = 'kit-shine';
        sweep.textContent = node.textContent;
        sweep.setAttribute('aria-hidden', 'true');
        sweep.setAttribute('data-layout-ignore', '');
        sweep.style.backgroundImage = `linear-gradient(105deg, transparent 42%, ${color} 50%, transparent 58%)`;
        node.after(sweep);
        tl.fromTo(sweep, { backgroundPosition: '130% 0' }, { backgroundPosition: '-60% 0', duration: seconds, ease: 'power1.inOut' }, at + i * 0.05);
      });
      return at + seconds;
    },

    /** Words that run round in a circle, as often as they fit. Turn what it returns: tl.fromTo(ring, { rotation: 0 }, { rotation: -70, … }). */
    ring(host, words, { x = 960, y = 540, radius = 340, className = 'kit-neon', gap = 0.55 } = {}) {
      const home = one(host);
      const ring = document.createElement('div');
      ring.className = `kit-ring ${className}`;
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      home.append(ring);
      const probe = document.createElement('span');
      ring.append(probe);
      const width = (text) => {
        probe.textContent = text;
        return probe.offsetWidth;
      };
      const letters = [...words].map((letter, i) => ({ letter: letter === ' ' ? '' : letter, wide: letter === ' ' ? width('n') * 0.6 : width(words.slice(0, i + 1)) - width(words.slice(0, i)) || width(letter) }));
      const space = width('n') * gap * 2;
      probe.remove();
      const phrase = letters.reduce((sum, { wide }) => sum + wide, 0) + space;
      const times = Math.max(1, Math.round((Math.PI * 2 * radius) / phrase));
      const stretch = (Math.PI * 2) / (times * phrase);
      for (let n = 0; n < times; n++) {
        let along = n * phrase;
        for (const { letter, wide } of letters) {
          if (letter) {
            const span = document.createElement('span');
            span.textContent = letter;
            span.style.transform = `translate(-50%, -50%) rotate(${px(((along + wide / 2) * stretch * 180) / Math.PI)}deg) translateY(${-radius}px)`;
            ring.append(span);
          }
          along += wide;
        }
      }
      return ring;
    },

    /** Something bursts behind a thing: 'splash' of ink, 'star' as in a comic, 'rays' of speed. Pop it in with a hard hit. */
    burst(host, kind = 'splash', { x = 960, y = 540, size = 900, color = '#c8141c', seed = 6, points = kind === 'rays' ? 34 : 17 } = {}) {
      const chance = dice(seed * 311);
      const drawing = svg('svg', { class: 'kit-burst', viewBox: '-500 -500 1000 1000', width: size, height: size, style: `left:${px(x - size / 2)}px;top:${px(y - size / 2)}px` });
      const spot = (turn, far) => [px(Math.cos(turn) * far), px(Math.sin(turn) * far)];
      let d = '';
      if (kind === 'rays') {
        for (let i = 0; i < points; i++) {
          const turn = ((i + chance() * 0.7) / points) * Math.PI * 2;
          const wide = 0.018 + chance() * 0.045;
          const near = 210 + chance() * 130;
          d += `M ${spot(turn, near).join(' ')} L ${spot(turn - wide, 760).join(' ')} L ${spot(turn + wide, 760).join(' ')} Z `;
        }
      } else if (kind === 'star') {
        d = `${Array.from({ length: points * 2 }, (_, i) => `${i ? 'L' : 'M'} ${spot((i / (points * 2)) * Math.PI * 2, i % 2 ? 250 + chance() * 40 : 400 + chance() * 90).join(' ')}`).join(' ')} Z`;
      } else {
        // A round blot with arms that end in drops.
        const arms = Array.from({ length: points }, (_, i) => ({ turn: ((i + chance() * 0.6) / points) * Math.PI * 2, far: 300 + chance() ** 2 * 190, wide: 0.05 + chance() * 0.07 }));
        d = `M ${spot(arms[0].turn - 0.16, 232).join(' ')} `;
        arms.forEach(({ turn, far, wide }, i) => {
          const next = arms[(i + 1) % points];
          const reach = next.turn + (i === points - 1 ? Math.PI * 2 : 0);
          d += `C ${spot(turn - wide * 0.9, 262).join(' ')} ${spot(turn - wide * 0.5, far * 0.8).join(' ')} ${spot(turn - wide * 0.62, far - 8).join(' ')} A ${px(far * wide * 0.72)} ${px(far * wide * 0.72)} 0 1 1 ${spot(turn + wide * 0.62, far - 8).join(' ')} C ${spot(turn + wide * 0.5, far * 0.8).join(' ')} ${spot(turn + wide * 0.9, 262).join(' ')} ${spot((turn + reach) / 2, 226 + chance() * 22).join(' ')} `;
        });
        d += 'Z';
        for (let i = 0; i < 9; i++) {
          const [cx, cy] = spot(chance() * Math.PI * 2, 400 + chance() * 80);
          const r = px(4 + chance() ** 2 * 17);
          d += ` M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`;
        }
      }
      drawing.append(svg('path', { d, fill: color }));
      one(host).append(drawing);
      return drawing;
    },

    /** The ground something lies on. kind: 'cork', 'chalk', 'desk', 'concrete', 'blueprint'. */
    board(what, kind = 'cork', { seed = 7 } = {}) {
      const grounds = {
        cork: ['#c98d5e', noise('.42', 1.5, seed), noise('.09', 0.7, seed + 1)],
        chalk: ['#22302b', noise('.012 .02', 0.8, seed), noise('.7', 0.35, seed + 1)],
        desk: ['#8a5a36', noise('.004 .16', 1.3, seed), noise('.012 .5', 0.7, seed + 1)],
        concrete: ['#8d8f92', noise('.02', 0.6, seed), noise('.8', 0.55, seed + 1)],
        blueprint: ['#123c7c', 'linear-gradient(rgba(255,255,255,.16) 2px, transparent 2px)', 'linear-gradient(90deg, rgba(255,255,255,.16) 2px, transparent 2px)'],
      };
      const [color, first, second] = grounds[kind] ?? grounds.cork;
      all(what).forEach((node) => {
        node.style.backgroundColor = color;
        node.style.backgroundImage = `${first}, ${second}`;
        node.style.backgroundSize = kind === 'blueprint' ? '80px 80px' : '420px, 840px';
        node.style.backgroundBlendMode = 'multiply';
      });
      return all(what);
    },

    /** Pins a picture to the board. */
    pin(what, { color = '#d81f2a', size = 78 } = {}) {
      return all(what).map((node, i) => {
        const id = `kit-pin-${i}-${Math.round(size)}-${color.replace(/\W/g, '')}`;
        const drawing = svg('svg', { class: 'kit-pin', viewBox: '0 0 80 100', width: size, height: size * 1.25 });
        drawing.innerHTML = `<defs><radialGradient id="${id}" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".22" stop-color="${color}"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient></defs>
          <ellipse cx="50" cy="83" rx="20" ry="7" fill="rgba(0,0,0,.34)"/><path d="M39 56 L42 86 L45 56 Z" fill="#c9ced6"/>
          <g fill="${color}"><ellipse cx="42" cy="57" rx="21" ry="8"/><path d="M29 28 L25 54 Q42 63 59 54 L55 28 Z"/><ellipse cx="42" cy="25" rx="24" ry="12"/></g>
          <g fill="url(#${id})"><path d="M29 28 L25 54 Q42 63 59 54 L55 28 Z"/><ellipse cx="42" cy="25" rx="24" ry="12"/></g>`;
        node.append(drawing);
        return drawing;
      });
    },

    /** A floor that runs to the horizon: 'checker' or 'grid'. Returns the plane: move its backgroundPosition to travel over it. */
    floor(host, kind = 'checker', { horizon = 0.56, tile = 220, colors = ['#e9e9ee', '#0a0a0d'], line = '#3b7dff', height = shape()[1] } = {}) {
      const stage = document.createElement('div');
      stage.className = 'kit-floor';
      stage.style.top = `${horizon * 100}%`;
      stage.style.height = `${(1 - horizon) * height}px`;
      const plane = document.createElement('div');
      plane.style.backgroundSize = `${tile}px ${tile}px`;
      plane.style.backgroundImage = kind === 'grid'
        ? `linear-gradient(${line} 5px, transparent 5px), linear-gradient(90deg, ${line} 5px, transparent 5px)`
        : `conic-gradient(${colors[0]} 25%, ${colors[1]} 0 50%, ${colors[0]} 0 75%, ${colors[1]} 0)`;
      stage.append(plane);
      one(host).append(stage);
      return plane;
    },

    /**
     * When something is said, in the scene's seconds: kit.said('armored doors') is the moment these words begin. end: true is
     * when they are over, nth: 2 the second time. What hangs on words stays on them when the voice is recorded anew or the
     * scene moves:   const at = kit.said;   heart.cut(at('cut it open'), { to: 0.5, seconds: 0.8 });
     * kit.said() is every word of the scene, [['When', 0.1, 0.3], …], for kit.captions and kit.speak.
     */
    said(what, { nth = 1, end = false } = {}) {
      const { words = [], scenes = {} } = window.__said ?? {};
      if (!words.length) throw new Error('Nobody speaks in this film yet. Make the voice first and put it on the timeline: then kit.said knows when each word comes.');
      const root = page.querySelector('[data-composition-id]');
      const id = root?.dataset.compositionId;
      const seconds = Number(root?.dataset.duration ?? 10);
      const plain = (text) => text.toLowerCase().normalize('NFKD').replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
      const all = words.flatMap(([text, start, stop]) => plain(text).map((word) => ({ word, start, stop })));
      const find = (text) => {
        const wanted = plain(text);
        return wanted.length ? all.flatMap((_, i) => (wanted.every((word, k) => all[i + k]?.word === word) ? [{ start: all[i].start, stop: all[i + wanted.length - 1].stop }] : [])) : [];
      };
      const found = what === undefined ? [] : find(what);
      // A scene that isn't in the film yet begins a little before the first thing it asks for.
      if (!scenes[id] && id !== 'main' && aside === null && found[0]) aside = found[nth - 1]?.start - 0.4;
      const [from, long] = scenes[id] ?? (id === 'main' ? [0, Infinity] : [aside ?? words[0][1], seconds]);
      const here = words.filter(([, start]) => start >= from - 0.05 && start < from + long);
      const local = (time) => Math.round((time - from) * 1000) / 1000;
      if (what === undefined) return here.map(([text, start, stop]) => [text, local(start), local(stop)]);
      const inside = found.filter(({ start }) => start >= from - 0.6 && start < from + long + 0.3);
      const one = inside[nth - 1];
      if (!one) {
        const heard = here.map(([text]) => text).join(' ');
        const where = found.length ? `It is said at ${found.map(({ start }) => `${Math.round(start * 100) / 100} s`).slice(0, 3).join(', ')}, and this scene runs from ${from} to ${Math.round((from + long) * 100) / 100} s.` : '';
        throw new Error(`“${what}” isn't said ${nth > 1 ? `${nth} times ` : ''}in this scene. ${where} One hears: “${heard.slice(0, 400)}”`);
      }
      return local(end ? one.stop : one.start);
    },

    /**
     * Words come in on the moment they're spoken. times: the start of every word of the element, in the scene's seconds
     * (speak and listen give them). how: like enter. Returns the words.
     */
    say(tl, what, times, how = 'pop') {
      const words = kit.split(what, 'words');
      words.forEach((word, i) => kit.enter(tl, word, times[Math.min(i, times.length - 1)], how, { by: 'whole' }));
      return words;
    },

    /**
     * Captions for a voice. words: [['Water', 0.12], ['has', 0.48], …] in the scene's seconds (a third number is the
     * word's end). A few at a time, the spoken one marked. Style them with CSS: .kit-caption and .kit-caption .now.
     */
    captions(tl, host, words, { max = 4, gap = 0.6, until = 0, upper = false } = {}) {
      const groups = [];
      words.forEach(([text, start, end], i) => {
        const next = words[i + 1]?.[1];
        const word = { text: upper ? text.toUpperCase() : text, start, end: end ?? Math.min(next ?? start + 0.5, start + 0.7) };
        const last = groups.at(-1);
        const before = last?.at(-1);
        if (!last || last.length >= max || word.start - before.end > gap || /[.!?;:]$/.test(before.text)) groups.push([word]);
        else last.push(word);
      });
      return groups.map((group, n) => {
        const line = document.createElement('div');
        line.className = 'kit-caption';
        const out = Math.min(groups[n + 1]?.[0].start ?? Infinity, group.at(-1).end + 0.35, until || Infinity);
        group.forEach((word, i) => {
          const span = document.createElement('span');
          span.className = 'word';
          span.textContent = word.text;
          const mark = document.createElement('span');
          mark.className = 'now';
          mark.textContent = word.text;
          mark.setAttribute('aria-hidden', 'true');
          mark.setAttribute('data-layout-ignore', '');
          span.append(mark);
          line.append(span, ' ');
          const off = group[i + 1]?.start ?? out;
          tl.fromTo(mark, { opacity: 0 }, { opacity: 1, duration: 0.001, ease: 'none' }, word.start);
          tl.to(mark, { opacity: 0, duration: 0.001, ease: 'none' }, off - 0.002);
          tl.fromTo(span, { scale: 1 }, { scale: 1.1, duration: 0.07, ease: 'power2.out' }, word.start);
          tl.to(span, { scale: 1, duration: 0.14, ease: 'power2.out' }, word.start + 0.07);
        });
        one(host).append(line);
        tl.fromTo(line, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001, ease: 'none' }, group[0].start);
        tl.to(line, { autoAlpha: 0, duration: 0.001, ease: 'none' }, out - 0.001);
        return line;
      });
    },

    /** A nudge on a beat, a word, a hit. at can be a list of moments. */
    bump(tl, what, at, { by = 0.07, seconds = 0.3 } = {}) {
      for (const time of [at].flat()) {
        tl.fromTo(all(what), { scale: 1 }, { scale: 1 + by, duration: seconds * 0.25, ease: 'power3.out', immediateRender: false }, time);
        tl.to(all(what), { scale: 1, duration: seconds * 0.75, ease: 'power2.out' }, time + seconds * 0.25);
      }
      return Math.max(...[at].flat()) + seconds;
    },

    /** Something that lives keeps moving a little: a cutout person, an object in space. Not for type. */
    sway(tl, what, at, seconds, { turn = 1.6, y = 9, every = 2.6, seed = 3 } = {}) {
      const chance = dice(seed * 23);
      all(what).forEach((node) => {
        // On its own properties, so whatever else moves the thing isn't disturbed.
        apart(node);
        const [late, long] = [chance() * Math.PI * 2, every * (0.85 + chance() * 0.3)];
        const state = { t: 0 };
        tl.fromTo(state, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: () => {
          const wave = (state.t / long) * Math.PI * 2;
          const grow = Math.min(1, state.t / 0.6, (seconds - state.t) / 0.4);
          node.style.translate = `0 ${px(Math.sin(wave + late) * y * grow)}px`;
          node.style.rotate = `${Math.round(Math.sin(wave * 0.8 + late * 1.7) * turn * grow * 100) / 100}deg`;
        } }, at);
      });
      return at + seconds;
    },

    /**
     * Plays at fewer pictures a second, like paper moved by hand. Put the moves on what it returns, not on the timeline:
     * const hand = kit.frames(tl, 12); kit.put(hand, '.scrap', 0.4). The camera and type stay on the timeline itself.
     */
    frames(tl, rate = 12, at = 0) {
      const own = gsap.timeline({ paused: true });
      const seconds = Number(page.querySelector('[data-composition-id]')?.dataset.duration ?? 10) - at;
      const count = Math.max(1, Math.round(seconds * rate));
      tl.fromTo(own, { time: 0 }, { time: seconds, duration: seconds, ease: `steps(${count})`, onUpdate: () => own.time(own.time()) }, at);
      return own;
    },

    /**
     * Edges as if cut or drawn by hand, a little different every few frames. rough in pixels, rate in changes a second (0: it
     * stays as it is), grain: how fine. For paper, ink lines, cutouts. Not for small type.
     */
    boil(tl, what, { rough = 5, rate = 6, grain = 0.03, seed = 3 } = {}) {
      const id = `kit-boil-${++smears}`;
      const holder = svg('svg', { width: 0, height: 0, style: 'position:absolute' });
      const filter = svg('filter', { id, x: '-8%', y: '-8%', width: '116%', height: '116%', 'color-interpolation-filters': 'sRGB' });
      const waves = svg('feTurbulence', { type: 'fractalNoise', baseFrequency: grain, numOctaves: 2, seed, result: 'n' });
      filter.append(waves, svg('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: rough * 2, xChannelSelector: 'R', yChannelSelector: 'G' }));
      holder.append(filter);
      const nodes = all(what);
      nodes[0].parentNode.append(holder);
      nodes.forEach((node) => (node.style.filter = [`url(#${id})`, node.style.filter].filter(Boolean).join(' ')));
      if (rate) {
        const seconds = Number(page.querySelector('[data-composition-id]')?.dataset.duration ?? 10);
        for (let i = 1; i < seconds * rate; i++) tl.set(waves, { attr: { seed: seed + (i % 5) } }, i / rate);
      }
    },

    /** The picture breaks for a moment: bands slip sideways and the colours come apart. On a hit, 0.2 to 0.4 s, seldom. */
    glitch(tl, what, at, { seconds = 0.3, power = 1, seed = 8 } = {}) {
      const chance = dice(seed * 131 + 5);
      const id = `kit-glitch-${++smears}`;
      const holder = svg('svg', { width: 0, height: 0, style: 'position:absolute' });
      const filter = svg('filter', { id, x: '-12%', y: '0%', width: '124%', height: '100%', 'color-interpolation-filters': 'sRGB' });
      const bands = svg('feTurbulence', { type: 'turbulence', baseFrequency: '0 0.011', numOctaves: 1, seed, result: 'n' });
      const cut = svg('feComponentTransfer', { in: 'n', result: 's' });
      cut.append(svg('feFuncR', { type: 'discrete', tableValues: '0.5 0.5 0.18 0.5 0.82 0.5 0.3 0.5' }), svg('feFuncG', { type: 'linear', slope: 0, intercept: 0.5 }), svg('feFuncA', { type: 'linear', slope: 0, intercept: 1 }));
      const slip = svg('feDisplacementMap', { in: 'SourceGraphic', in2: 's', scale: 0, xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' });
      const [left, right] = [svg('feOffset', { in: 'r', dx: 0, dy: 0, result: 'r2' }), svg('feOffset', { in: 'c', dx: 0, dy: 0, result: 'c2' })];
      filter.append(
        bands, cut, slip,
        svg('feColorMatrix', { in: 'd', values: '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0', result: 'r' }), left,
        svg('feColorMatrix', { in: 'd', values: '0 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0', result: 'c' }), right,
        svg('feBlend', { in: 'r2', in2: 'c2', mode: 'screen' }),
      );
      holder.append(filter);
      const nodes = all(what);
      nodes[0].parentNode.append(holder);
      nodes.forEach((node) => tl.set(node, { filter: tinted(node, `url(#${id})`) }, at));
      const steps = Math.max(3, Math.round(seconds * 15));
      for (let i = 0; i < steps; i++) {
        const force = power * (i === 0 ? 1 : 0.35 + chance() * 0.75) * (1 - (i / steps) * 0.5);
        const time = at + (i * seconds) / steps;
        tl.set(bands, { attr: { seed: Math.round(chance() * 90), baseFrequency: `0 ${(0.006 + chance() * 0.02).toFixed(4)}` } }, time);
        tl.set(slip, { attr: { scale: Math.round(260 * force) } }, time);
        tl.set(left, { attr: { dx: Math.round(-16 * force) } }, time);
        tl.set(right, { attr: { dx: Math.round(14 * force) } }, time);
      }
      nodes.forEach((node) => tl.set(node, { filter: tinted(node) }, at + seconds));
      return at + seconds;
    },

    /**
     * Takes a part out of a screenshot and holds it up: a button, an answer, a card. The part is in percent of the picture
     * ([x, y, width, height], look with words says it), and x, y, width say where its middle goes and how wide it gets, in the
     * pixels of the world the picture is in. What stays behind gets darker and out of focus. The picture stands still and
     * straight then. lean: [2, -12] turns it in space. Returns the piece: piece.back(at) lays it back, piece.move(at, { x, y,
     * width, lean }) takes it on.
     *   const answer = kit.lift(tl, '#app img', [22, 30, 24, 12], 1.5, { x: 960, y: 520, width: 1300 });
     */
    lift(tl, what, part, at, { x, y, width, seconds = 0.75, ease = 'expo.out', round = 20, dim = 0.6, blur = 6, lean = [0, 0], behind } = {}) {
      const picture = one(what);
      const world = picture.closest('[data-kit-world]') ?? picture.closest('[data-composition-id]') ?? picture.offsetParent;
      const from = placeOf(picture, part, world);
      const grown = (width ?? Math.min(from.width * 2.4, world.offsetWidth * 0.78)) / from.width;
      const middle = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
      // Laid out as large as it gets, so that it's sharp there, and small where it lies.
      const [wide, high] = [from.width * grown, from.height * grown];
      const piece = document.createElement('div');
      piece.className = 'kit-lift';
      Object.assign(piece.style, { left: `${px(middle.x - wide / 2)}px`, top: `${px(middle.y - high / 2)}px`, width: `${px(wide)}px`, height: `${px(high)}px`, borderRadius: `${round}px` });
      const shade = document.createElement('i');
      const cut = document.createElement('div');
      const copy = picture.cloneNode(false);
      copy.removeAttribute('id');
      copy.removeAttribute('class');
      // It is meant to reach over its frame.
      for (const node of [piece, shade, cut, copy]) node.setAttribute('data-layout-ignore', '');
      copy.style.cssText = `left:${px((from.picture.x - from.x) * grown)}px;top:${px((from.picture.y - from.y) * grown)}px;width:${px(from.picture.width * grown)}px;height:${px(from.picture.height * grown)}px`;
      cut.append(copy);
      piece.append(shade, cut);
      world.append(piece);
      const rest = one(behind ?? picture.closest('.kit-window') ?? picture);
      const there = { x: (x ?? middle.x) - middle.x, y: (y ?? middle.y) - middle.y };
      const flat = { scale: 1 / grown, x: 0, y: 0, rotationX: 0, rotationY: 0, transformPerspective: 1600 };
      tl.set(piece, { opacity: 1 }, at);
      tl.fromTo(piece, flat, { ...flat, scale: 1, ...there, rotationX: lean[0], rotationY: lean[1], duration: seconds, ease }, at);
      tl.fromTo(shade, { opacity: 0 }, { opacity: 1, duration: seconds * 0.6, ease: 'power2.out' }, at);
      if (dim && !rest.kitDim) {
        rest.kitDim = true;
        tl.fromTo(rest, { filter: 'brightness(1) blur(0px)' }, { filter: `brightness(${1 - dim}) blur(${blur}px)`, duration: seconds * 0.7, ease: 'power2.out' }, at);
      }
      piece.move = (when, { x: nextX, y: nextY, width: next, lean: turned, seconds: long = 0.7, ease: how = 'expo.inOut' } = {}) => {
        tl.to(piece, { ...(nextX === undefined ? {} : { x: nextX - middle.x }), ...(nextY === undefined ? {} : { y: nextY - middle.y }), ...(next ? { scale: next / wide } : {}), ...(turned ? { rotationX: turned[0], rotationY: turned[1] } : {}), duration: long, ease: how }, when);
        return when + long;
      };
      piece.back = (when, { seconds: long = 0.5, light = true } = {}) => {
        tl.to(piece, { ...flat, duration: long, ease: 'power3.inOut' }, when);
        tl.to(shade, { opacity: 0, duration: long, ease: 'power2.in' }, when);
        tl.set(piece, { opacity: 0 }, when + long);
        if (light && dim) {
          rest.kitDim = false;
          tl.to(rest, { filter: 'brightness(1) blur(0px)', duration: long, ease: 'power2.inOut' }, when);
        }
        return when + long;
      };
      return piece;
    },

    /** A step closer on footage or a photo, on a word or a cut: how: 'cut' jumps, 'push' glides, 'snap' does it fast. */
    punch(tl, what, at, { zoom = 1.2, x = 50, y = 42, how = 'snap', seconds } = {}) {
      const time = seconds ?? { cut: 0.001, snap: 0.22, push: 1.6 }[how];
      tl.to(all(what), { scale: zoom, transformOrigin: `${x}% ${y}%`, duration: time, ease: how === 'push' ? 'sine.inOut' : 'power4.out' }, at);
      return at + time;
    },

    /**
     * A mouse pointer that moves like a hand does and clicks. const mouse = kit.cursor(tl, '#scene', { x: 1500, y: 980 });
     * mouse.to(0.4, 820, 460); mouse.over(0.4, '#page img', [22.4, 45.3, 6.1, 1.1]); mouse.click(1.1, '#button'). over goes to
     * the middle of a thing, or of a part of a picture. Each returns its end time.
     */
    cursor(tl, host, { x = 1700, y = 1000, size = 62, color = '#fff' } = {}) {
      const node = document.createElement('div');
      node.className = 'kit-cursor';
      node.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24"><path d="M5 2.6 L5 19.4 L9.6 15.2 L12.5 21.6 L15.4 20.3 L12.6 14.1 L18.7 13.7 Z" fill="${color}" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
      one(host).append(node);
      const now = { x, y, press: 1 };
      let [atX, atY] = [x, y];
      const set = () => (node.style.transform = `translate(${px(now.x - size * 0.21)}px, ${px(now.y - size * 0.11)}px) scale(${now.press})`);
      set();
      tl.fromTo(now, { x, y }, { x, y, duration: 0.001, onUpdate: set }, 0);
      const mouse = {
        node,
        to(at, toX, toY, seconds) {
          const [fromX, fromY] = [atX, atY];
          const way = Math.hypot(toX - fromX, toY - fromY);
          const time = seconds ?? Math.min(0.9, 0.28 + way / 2600);
          const bend = way * 0.09 * (toX > fromX ? 1 : -1);
          const run = { t: 0 };
          tl.to(run, { t: 1, duration: time, ease: 'power3.inOut', onUpdate: () => {
            const arc = Math.sin(run.t * Math.PI) * bend;
            now.x = fromX + (toX - fromX) * run.t + ((toY - fromY) / (way || 1)) * arc;
            now.y = fromY + (toY - fromY) * run.t - ((toX - fromX) / (way || 1)) * arc;
            set();
          } }, at);
          [atX, atY] = [toX, toY];
          return at + time;
        },
        over(at, what, part, seconds) {
          const box = part ? placeOf(one(what), part, one(host)) : place(one(what), one(host));
          return mouse.to(at, box.x + box.width / 2, box.y + box.height / 2, seconds);
        },
        /**
         * Goes where somebody's pointer went over a recording, without its shaking, and presses where it was pressed. path: seconds,
         * then percent of the picture from the left and from the top, and a 1 where it was pressed. start: when the recording
         * begins in this scene. rate: how fast it runs. looks: when it became what, [[0, 'arrow'], [1.2, 'hand'], [3, 'text']].
         */
        trace(what, path, { start = 0, rate = 1, looks = [] } = {}) {
          const box = place(one(what), one(host));
          const points = path.map(([t, across, down]) => [start + t / rate, box.x + (across / 100) * box.width, box.y + (down / 100) * box.height]);
          // A curve through all points that never swings past one: it's level where the hand turned round or rested.
          const slopes = [1, 2].map((k) => {
            const between = points.slice(1).map((point, i) => (point[k] - points[i][k]) / Math.max(0.001, point[0] - points[i][0]));
            return points.map((_, i) => {
              const [before, after] = [between[i - 1], between[i]];
              if (before === undefined || after === undefined || before * after <= 0) return 0;
              return (2 * before * after) / (before + after);
            });
          });
          const run = { t: 0 };
          const last = points.at(-1)[0];
          const follow = () => {
            const i = Math.max(0, Math.min(points.length - 2, points.findLastIndex(([t]) => t <= run.t)));
            const [from, to] = [points[i], points[i + 1] ?? points[i]];
            const long = Math.max(0.001, to[0] - from[0]);
            const u = Math.max(0, Math.min(1, (run.t - from[0]) / long));
            const [x, y] = [1, 2].map((k) => {
              const [a, b] = [slopes[k - 1][i] * long, (slopes[k - 1][i + 1] ?? 0) * long];
              return (2 * u ** 3 - 3 * u ** 2 + 1) * from[k] + (u ** 3 - 2 * u ** 2 + u) * a + (3 * u ** 2 - 2 * u ** 3) * to[k] + (u ** 3 - u ** 2) * b;
            });
            Object.assign(now, { x, y });
            set();
          };
          tl.fromTo(run, { t: 0 }, { t: last, duration: Math.max(0.001, last), ease: 'none', onUpdate: follow }, 0);
          path.forEach(([t, , , pressed]) => pressed && mouse.click(start + t / rate));
          if (looks.length > 1) {
            // Each of them points with another spot of itself.
            const faces = {
              hand: [-3, 0.6, `<path d="M6 13.9V4a2 2 0 0 1 4 0v5a2 2 0 0 1 4 0v.6a2 2 0 0 1 4 .4v1a2 2 0 0 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82Z" fill="${color}" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 13V9M14 13V9.6M18 13.4V10" stroke="#111" stroke-width="1" stroke-linecap="round"/>`],
              text: [-7, -9.4, ['#fff" stroke-width="3.6', '#111" stroke-width="1.7'].map((ink) => `<path d="M9 3.6c1.8 0 3 .5 3 1.9 0-1.4 1.2-1.9 3-1.9M9 20.4c1.8 0 3-.5 3-1.9 0 1.4 1.2 1.9 3 1.9M12 5.5v13" fill="none" stroke="${ink}" stroke-linecap="round"/>`).join('')],
            };
            const drawn = { arrow: node.firstElementChild };
            for (const [name, [left, top, inside]] of Object.entries(faces)) {
              if (!looks.some(([, look]) => look === name)) continue;
              node.insertAdjacentHTML('beforeend', `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="position:absolute;left:${px((left * size) / 24)}px;top:${px((top * size) / 24)}px">${inside}</svg>`);
              drawn[name] = node.lastElementChild;
            }
            looks.forEach(([t, look], i) => Object.entries(drawn).forEach(([name, face]) => {
              if (!i) face.style.opacity = name === look ? 1 : 0;
              tl.set(face, { opacity: name === look ? 1 : 0 }, i ? start + t / rate : 0);
            }));
          }
          [atX, atY] = [points.at(-1)[1], points.at(-1)[2]];
          Object.assign(now, { x: points[0][1], y: points[0][2] });
          set();
          return last;
        },
        click(at, what) {
          tl.to(now, { press: 0.82, duration: 0.07, ease: 'power2.out', onUpdate: set }, at);
          tl.to(now, { press: 1, duration: 0.16, ease: 'back.out(2)', onUpdate: set }, at + 0.07);
          if (what) {
            tl.to(all(what), { scale: 0.95, duration: 0.07, ease: 'power2.out' }, at);
            tl.to(all(what), { scale: 1, duration: 0.2, ease: 'back.out(2.4)' }, at + 0.07);
          }
          return at + 0.23;
        },
      };
      return mouse;
    },

    /**
     * Sticks something to a thing in a video, along the path the track tool found: kit.follow(tl, '#label', 'car', { on: '#clip' }).
     * on: the <video> it moves in. x and y put it beside the thing, in pixels. near: how much it grows when the thing comes
     * closer (0 not at all, 1 as much as the thing: for something that lies on it). turn: it turns with it.
     */
    follow(tl, what, name, { on = 'video', x = 0, y = 0, near = 0.3, turn = false } = {}) {
      const track = window.routTracks?.[name];
      if (!track) throw new Error(`There is no track called ${name}. The track tool makes it.`);
      const clip = one(on);
      const home = all(what)[0].offsetParent ?? page.querySelector('[data-composition-id]');
      const box = place(clip, home);
      const [width, height] = track.shape;
      const fit = getComputedStyle(clip).objectFit;
      const scale = (fit === 'cover' ? Math.max : Math.min)(box.width / width, box.height / height);
      const [wide, high] = fit === 'fill' ? [box.width, box.height] : [width * scale, height * scale];
      const [left, top] = [box.x + (box.width - wide) / 2, box.y + (box.height - high) / 2];
      const start = Number(clip.dataset.start ?? 0);
      const rate = Number(clip.dataset.playbackRate ?? 1);
      const seconds = Number(clip.dataset.duration ?? page.querySelector('[data-composition-id]').dataset.duration - start);
      const source = (n) => Number(clip.dataset.mediaStart ?? 0) + (n / 30) * rate;
      // Read between its pictures, so that slow motion doesn't step.
      const read = (row, n) => {
        const at = Math.min(row.length - 1.001, Math.max(0, (source(n) - track.from) * track.fps));
        const i = Math.floor(at);
        return row[i] + (row[i + 1] - row[i]) * (at - i);
      };
      const frames = Array.from({ length: Math.max(2, Math.round(seconds * 30) + 1) }, (_, n) => n);
      const keys = {
        x: frames.map((n) => px(left + (read(track.x, n) / 100) * wide + x)),
        y: frames.map((n) => px(top + (read(track.y, n) / 100) * high + y)),
        scale: frames.map((n) => Math.round(read(track.size, n) ** near * 1000) / 1000),
        ...(turn ? { rotation: frames.map((n) => px(read(track.turn, n))) } : {}),
      };
      for (const node of all(what)) {
        Object.assign(node.style, { left: '0', top: '0', right: 'auto', bottom: 'auto', margin: '0' });
        gsap.set(node, { xPercent: -50, yPercent: -50, x: keys.x[0], y: keys.y[0], scale: keys.scale[0] });
        tl.to(node, { keyframes: { ...keys, easeEach: 'none' }, duration: seconds, ease: 'none' }, start);
        // Where the thing isn't to be seen, nothing sticks to it.
        for (const [from, to] of track.lost) {
          const [a, b] = [start + (from - source(0)) / rate, start + (to - source(0)) / rate];
          if (b > start && a < start + seconds) tl.set(node, { visibility: 'hidden' }, Math.max(start, a)).set(node, { visibility: 'visible' }, b + 0.03);
        }
      }
      return start + seconds;
    },

    /** Puts a screenshot or anything else into a browser window. */
    window(what, { url = '', dark = false } = {}) {
      const node = one(what);
      node.classList.add('kit-window');
      node.classList.toggle('dark', dark);
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.innerHTML = '<i></i><i></i><i></i>';
      const address = document.createElement('span');
      address.textContent = url;
      bar.append(address);
      node.prepend(bar);
      return node;
    },

    /** Film grain that changes twelve times a second. Put it last, over everything. */
    grain(tl, root, seconds, { amount = 0.22, seed = 21 } = {}) {
      const chance = dice(seed);
      const node = document.createElement('div');
      node.className = 'kit-grain';
      node.style.opacity = amount;
      const film = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".82" numOctaves="2" seed="${seed}" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="420" height="420" filter="url(#n)"/></svg>`;
      node.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(film)}")`;
      one(root).append(node);
      const spots = Array.from({ length: Math.ceil(seconds * 12) + 1 }, () => `${Math.round(chance() * 420)}px ${Math.round(chance() * 420)}px`);
      const state = { n: 0 };
      tl.fromTo(state, { n: 0 }, { n: spots.length - 1, duration: seconds, ease: 'none', onUpdate: () => (node.style.backgroundPosition = spots[Math.round(state.n)]) }, 0);
      return node;
    },

    /**
     * Everything in it gets one scale of colours, by how light it is: kit.tone('#clip', 'ember'). Pictures of any kind belong
     * together after that. By name: ember, gold, red, blue, ice, heat, negative, ghost, mono, or your own from dark to light:
     * ['#050304', '#8c1010', '#ff6a1f', '#fff1c4']. contrast: how much harder first, 0 to 2. light: -1 to 1. much: 0 to 1.
     */
    tone(what, tones = 'ember', { contrast = 0.3, light = 0, much = 1 } = {}) {
      const filter = toned(tones, { contrast, light, much });
      all(what).forEach((node) => {
        node.dataset.kitGrade = filter;
        node.style.filter = filter;
      });
      return filter;
    },

    /**
     * For two pictures it's its own negative, burnt out, or a drawing of itself: a beat for the eye. how: 'negative', 'burn',
     * 'ghost', or tones as kit.tone has them. at can be a list. Not more than three in a second: it hurts.
     */
    flash(tl, what, at, how = 'negative', { frames = 2 } = {}) {
      const other = how === 'burn' ? 'brightness(2.1) contrast(1.5) sepia(.35)' : toned(how, { contrast: 0.8 });
      const times = [at].flat();
      all(what).forEach((node) => {
        const own = filterNow(node);
        times.forEach((when) => {
          tl.set(node, { filter: `${own} ${other}`.trim() }, when);
          tl.set(node, { filter: own || 'none' }, when + frames / 30);
        });
      });
      return times.at(-1) + frames / 30;
    },

    /**
     * Something arrives block by block, and each block is something else for a moment before it is the picture. first:
     * 'negative', 'burn', 'white', or a list of colours that turn over. from: 'random', 'left', 'right', 'up', 'down' or a
     * point [x, y] in percent it spreads from. out: it goes the same way. Works on photos, footage and whole layers.
     */
    tiles(tl, what, at, { columns = 5, rows = 3, seconds = 0.5, from = 'random', first = 'negative', hold = 0.1, out = false, seed = 5 } = {}) {
      const node = one(what);
      const chance = dice(seed * 71 + 9);
      const [wide, high] = [node.offsetWidth || shape()[0], node.offsetHeight || shape()[1]];
      // Some of them are two or four in one: a plain grid looks like a spreadsheet.
      const taken = new Set();
      const blocks = [];
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          if (taken.has(`${column},${row}`)) continue;
          const free = (c, r) => c < columns && r < rows && !taken.has(`${c},${r}`);
          const across = chance() < 0.4 && free(column + 1, row) ? 2 : 1;
          const down = chance() < 0.3 && free(column, row + 1) && (across === 1 || free(column + 1, row + 1)) ? 2 : 1;
          for (let c = 0; c < across; c++) for (let r = 0; r < down; r++) taken.add(`${column + c},${row + r}`);
          const [left, top] = [Math.round((column * wide) / columns), Math.round((row * high) / rows)];
          const [right, bottom] = [Math.round(((column + across) * wide) / columns), Math.round(((row + down) * high) / rows)];
          const [x, y] = [(left + right) / 2 / wide, (top + bottom) / 2 / high];
          const far = Array.isArray(from) ? Math.hypot(x - from[0] / 100, y - from[1] / 100) : { left: x, right: 1 - x, up: 1 - y, down: y }[from];
          blocks.push({ left, top, right, bottom, turn: far === undefined ? chance() : far + chance() * 0.22 });
        }
      }
      blocks.sort((a, b) => a.turn - b.turn).forEach((block, i) => (block.at = (i / Math.max(1, blocks.length - 1)) * Math.max(0, seconds - hold)));
      const over = sheet(`inset:auto;left:${node.offsetLeft}px;top:${node.offsetTop}px;width:${wide}px;height:${high}px;z-index:${getComputedStyle(node).zIndex}`);
      over.dataset.motionBlur = 'off';
      const faces = { negative: 'backdrop-filter:invert(1) grayscale(1) contrast(1.4)', burn: 'backdrop-filter:brightness(2.4) contrast(1.6)', white: 'background:#fff' };
      blocks.forEach(({ left, top, right, bottom, at: late }) => {
        const face = document.createElement('i');
        face.style.cssText = `position:absolute;opacity:0;left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px;${Array.isArray(first) ? `background:${first[Math.floor(chance() * first.length)]}` : (faces[first] ?? faces.negative)}`;
        over.append(face);
        tl.set(face, { opacity: 1 }, at + late);
        tl.set(face, { opacity: 0 }, at + late + hold);
      });
      node.after(over);
      const cut = (t) => {
        const open = blocks.filter((block) => (out ? t < block.at + hold : t >= block.at));
        return `path('${open.map(({ left, top, right, bottom }) => `M${left} ${top}H${right + 0.5}V${bottom + 0.5}H${left}Z`).join('') || 'M0 0Z'}')`;
      };
      const run = { t: 0 };
      if (!out) tl.fromTo(node, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001, ease: 'none' }, at);
      tl.fromTo(run, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: () => {
        const whole = out ? run.t <= 0 : run.t >= seconds;
        node.style.clipPath = whole ? 'none' : cut(run.t);
        ['transform', 'transformOrigin', 'translate', 'rotate', 'scale'].forEach((name) => (over.style[name] = node.style[name]));
      } }, at);
      if (out) tl.to(node, { autoAlpha: 0, duration: 0.001 }, at + seconds);
      return at + seconds;
    },

    /**
     * Small words and a big one, on the voice. The small ones line up as they're spoken, the one that counts comes up under
     * them, more than four times their size, and what follows tucks in below. Give it thoughts, each a list of words with
     * their times: kit.speak(tl, '#talk', [[['you', 0.1], ['already', 0.3], ['know', 0.5, 'big'], ['that', 0.8]], [['so', 1.4]]]);
     * one flat list is cut into thoughts at pauses and full stops. 'big' stands with the small ones, 'alone' wipes them out
     * first. x, y: where, in percent of the host. align: 'centre', 'left', 'right'. mode 'light': the whole line is there and
     * lights up word by word. Font and colour are the host's.
     */
    speak(tl, host, said, { x = 50, y = 50, align = 'centre', size = 46, big = 4.4, width = 88, gap = 0.7, until, rise = 22, mode = 'build', dim = 0.38 } = {}) {
      const box = one(host);
      const seconds = Number(page.querySelector('[data-composition-id]')?.dataset.duration ?? 10);
      const given = Array.isArray(said[0]?.[0]) ? said : said.reduce((list, word) => {
        const now = list.at(-1);
        const key = now ? now.findIndex((other) => other[2]) : -1;
        const full = key >= 0 && (word[2] || now.length - key > 3);
        if (!now || word[1] - now.at(-1)[1] > gap || /[.!?,;:]$/.test(now.at(-1)[0]) || full) list.push([word]);
        else now.push(word);
        return list;
      }, []);
      const land = gsap.parseEase('power3.out');
      const come = gsap.parseEase('expo.out');
      const thoughts = given.map((words, i) => {
        const group = sheet();
        group.classList.add('kit-said');
        const parts = words.map(([text, at, mark]) => {
          const node = document.createElement('span');
          const inner = document.createElement('b');
          inner.textContent = text;
          node.className = mark ? 'big' : '';
          node.append(inner);
          group.append(node);
          return { node, inner, at, mark };
        });
        box.append(group);
        return { group, parts, start: parts[0].at, end: given[i + 1]?.[0][1] ?? until ?? seconds };
      });
      // Where every word stands once n of them are there.
      const measure = () => thoughts.forEach((thought) => {
        const room = (box.offsetWidth * width) / 100;
        for (const part of thought.parts) {
          part.size = part.mark ? size * big : size;
          part.node.style.fontSize = `${part.size}px`;
          part.wide = part.inner.offsetWidth;
          if (part.wide > room) {
            part.size *= room / part.wide;
            part.node.style.fontSize = `${part.size}px`;
            part.wide = part.inner.offsetWidth;
          }
        }
        const places = (n) => {
          const shown = thought.parts.slice(0, n);
          const key = shown.findIndex((part) => part.mark);
          const lines = (list) => {
            const rows = [];
            for (const part of list) {
              const row = rows.at(-1);
              const step = part.size * 0.26;
              if (!row || row.wide + step + part.wide > room) rows.push({ parts: [part], wide: part.wide, step });
              else {
                row.parts.push(part);
                row.wide += step + part.wide;
              }
            }
            return rows;
          };
          const spots = new Map();
          const put = (row, middle) => {
            let left = align === 'left' ? 0 : align === 'right' ? -row.wide : -row.wide / 2;
            for (const part of row.parts) {
              spots.set(part, [left, middle - part.size / 2]);
              left += part.wide + row.step;
            }
          };
          const line = size * 1.12;
          if (key < 0) {
            const rows = lines(shown);
            rows.forEach((row, i) => put(row, (i - (rows.length - 1) / 2) * line));
          } else {
            const [before, after] = [lines(shown.slice(0, key)), lines(shown.slice(key + 1))];
            const half = shown[key].size * 0.4;
            put({ parts: [shown[key]], wide: shown[key].wide, step: 0 }, 0);
            before.forEach((row, i) => put(row, -half - size * 0.42 - (before.length - 1 - i) * line));
            after.forEach((row, i) => put(row, half + size * 0.62 + i * line));
          }
          return spots;
        };
        thought.places = thought.parts.map((_, i) => places(i + 1));
      });
      let measured = false;
      const run = { t: 0 };
      const paint = () => {
        const { t } = run;
        if (!measured) {
          measure();
          measured = document.fonts?.status !== 'loading';
        }
        const [left, top] = [(box.offsetWidth * x) / 100, (box.offsetHeight * y) / 100];
        for (const { group, parts, places, start, end } of thoughts) {
          const on = t >= start - 0.001 && t < end - 0.001;
          group.style.visibility = on ? 'inherit' : 'hidden';
          if (!on) continue;
          const share = Math.min(1, (t - start) / Math.max(0.3, end - start));
          group.style.transform = `translate(${px(left)}px, ${px(top + rise * (0.5 - share))}px)`;
          const key = parts.find((part) => part.mark === 'alone');
          parts.forEach((part, i) => {
            const light = mode === 'light';
            const there = light || t >= part.at - 0.001;
            const wiped = key && part !== key && part.at < key.at && t >= key.at - 0.1;
            let [a, b] = places[light ? parts.length - 1 : i].get(part);
            // Whoever comes later pushes the others along, and keeps its distance while they make room.
            if (!light) {
              const last = parts[i - 1];
              if (last && !part.mark && !last.mark) {
                const [from, to] = [places[i - 1].get(last), places[i].get(last)];
                if (from[1] === to[1]) a += (from[0] - to[0]) * 1.5 * (1 - land(Math.min(1, Math.max(0, (t - part.at) / 0.24))));
              }
              for (let n = i + 1; n < parts.length && t > parts[n].at; n++) {
                const [from, to] = [places[n - 1].get(part), places[n].get(part)];
                const done = land(Math.min(1, (t - parts[n].at) / 0.24));
                a += (to[0] - from[0]) * done;
                b += (to[1] - from[1]) * done;
              }
            }
            part.node.style.transform = `translate(${px(a)}px, ${px(b)}px)`;
            const next = parts[i + 1]?.at ?? end;
            part.node.style.opacity = !there || (wiped && t >= key.at - 0.001) ? 0 : light && !(t >= part.at - 0.001 && t < next) ? dim : 1;
            part.node.classList.toggle('bar', Boolean(wiped));
            const age = t - part.at;
            part.inner.style.transform = light ? '' : part.mark ? `translateY(${px(112 * (1 - come(Math.min(1, Math.max(0, age / 0.42)))))}%)` : `translateY(${px(38 * (1 - land(Math.min(1, Math.max(0, age / 0.16)))))}%)`;
          });
        }
      };
      tl.fromTo(run, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: paint }, 0);
      paint();
      document.fonts?.ready.then(() => {
        measured = false;
        paint();
      });
      return thoughts.at(-1).end;
    },

    /** One word or line, exactly as wide and as high as a box, its letters from edge to edge. Lies at x, y of its parent. */
    fit(what, { x = 0, y = 0, width = shape()[0] - x * 2, height = shape()[1] - y * 2 } = {}) {
      all(what).forEach((node) => {
        const inner = document.createElement('span');
        inner.append(...node.childNodes);
        node.append(inner);
        node.classList.add('kit-fit');
        node.style.cssText += `;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
        const pen = document.createElement('canvas').getContext('2d');
        const lay = () => {
          const { fontStyle, fontWeight, fontFamily, letterSpacing, fontSize, textTransform } = getComputedStyle(node);
          pen.font = `${fontStyle} ${fontWeight} 200px ${fontFamily}`;
          pen.letterSpacing = letterSpacing === 'normal' ? '0px' : `${(parseFloat(letterSpacing) / parseFloat(fontSize)) * 200}px`;
          const words = textTransform === 'uppercase' ? inner.textContent.toUpperCase() : inner.textContent;
          const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down, fontBoundingBoxAscent: tall, fontBoundingBoxDescent: deep } = pen.measureText(words);
          const base = 100 + (tall - deep) / 2;
          const [wide, high] = [width / Math.max(1, left + right), height / Math.max(1, up + down)];
          inner.style.transform = `scale(${wide.toFixed(5)}, ${high.toFixed(5)}) translate(${px(left)}px, ${px(up - base)}px)`;
        };
        lay();
        document.fonts?.ready.then(lay);
      });
      return one(what);
    },

    /**
     * Lays something flat onto a surface in a picture: words on a wall or a table, a film on a screen, a poster on a door. The
     * corners of the surface are in percent of the picture, from the top left one clockwise. how: 'plain', 'lighter' and
     * 'darker' (the surface itself, painted: its texture and its light stay), 'shines' (a sign, a projector).
     * kit.onto('#words', '#room', [[8, 62], [58, 60], [74, 96], [2, 98]], 'lighter', { much: 0.7, soft: 1.5 })
     * What it returns can be moved on the surface. What stands in front of the surface comes later in the scene, as a cutout.
     */
    onto(what, picture, corners, how = 'plain', { much = { lighter: 0.62, darker: 0.85, shines: 1 }[how] ?? 1, soft = 0, glow } = {}) {
      const [node, base] = [one(what), one(picture)];
      const [wide, high] = [node.offsetWidth, node.offsetHeight];
      const plane = sheet(`inset:auto;left:0;top:0;width:${wide}px;height:${high}px;transform-origin:0 0`);
      const layer = sheet({ lighter: 'mix-blend-mode:color-dodge', darker: 'mix-blend-mode:multiply', shines: 'mix-blend-mode:screen' }[how] ?? '');
      layer.style.filter = [how === 'lighter' ? `brightness(${much})` : '', soft ? `blur(${soft}px)` : '', how === 'shines' ? `drop-shadow(0 0 ${glow ?? 6}px currentColor) drop-shadow(0 0 ${(glow ?? 6) * 5}px currentColor)` : ''].filter(Boolean).join(' ');
      layer.style.color = getComputedStyle(node).color;
      if (how !== 'lighter') layer.style.opacity = much;
      const lay = () => {
        const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners.map(([x, y]) => placeOf(base, [x, y, 0, 0], base.offsetParent)).map(({ x, y }) => [x, y]);
        // The one way to look at a flat thing from the side in which all four corners land where they should.
        const [ax, bx, cx, ay, by, cy] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3, y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
        const all = ax * by - bx * ay || 1e-6;
        const [g, h] = [(cx * by - bx * cy) / all, (ax * cy - cx * ay) / all];
        const rows = [(x1 - x0 + g * x1) / wide, (y1 - y0 + g * y1) / wide, 0, g / wide, (x3 - x0 + h * x3) / high, (y3 - y0 + h * y3) / high, 0, h / high, 0, 0, 1, 0, x0, y0, 0, 1];
        plane.style.transform = `matrix3d(${rows.map((value) => Number(value.toFixed(9))).join(',')})`;
      };
      base.after(layer);
      layer.append(plane);
      moved(node, () => plane.append(node));
      Object.assign(node.style, { position: 'absolute', inset: 'auto', left: '0', top: '0', margin: '0' });
      lay();
      if (base.tagName === 'IMG' && !base.complete) base.addEventListener('load', lay, { once: true });
      return node;
    },

    /**
     * Heat that comes off a thing in waves of colour: big type, a cutout, a silhouette. Tones as in kit.tone, size in pixels.
     * const heat = kit.aura(tl, '#hand', 0.4, { size: 70 }); heat.to(2, { size: 160, much: 0.4, seconds: 1 });
     */
    aura(tl, what, at = 0, { size = 60, tones = 'ember', hot = 1.7, seconds = 0.6, much = 1, bands = false } = {}) {
      const id = `kit-aura-${++smears}`;
      const nodes = all(what);
      const [wide, high] = [Math.max(...nodes.map((node) => node.offsetWidth || 1)), Math.max(...nodes.map((node) => node.offsetHeight || 1))];
      const room = [(size * 7) / wide, (size * 7) / high];
      const filter = svg('filter', { id, x: -room[0], y: -room[1], width: 1 + room[0] * 2, height: 1 + room[1] * 2, 'color-interpolation-filters': 'sRGB' });
      const blurs = [0.3, 0.95, 2.3].map((share, i) => ({ share, node: svg('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: 0.01, result: `b${i}` }) }));
      const map = svg('feComponentTransfer', { result: 'heat' });
      const rows = scaleOf(tones, { contrast: 0 }).map((values) => values.split(' '));
      rows.forEach((values, c) => map.append(svg(`feFunc${'RGB'[c]}`, bands ? { type: 'discrete', tableValues: [0, 5, 10, 14, 18, 23, 28, 32].map((i) => values[i]).join(' ') } : { type: 'table', tableValues: values.join(' ') })));
      const thick = svg('feFuncA', { type: 'table', tableValues: '0 .5 .82 .96 1 1 1' });
      map.append(thick);
      filter.append(
        ...blurs.map(({ node }) => node),
        svg('feComposite', { in: 'b0', in2: 'b1', operator: 'arithmetic', k1: 0, k2: 0.3 * hot, k3: 0.36 * hot, k4: 0, result: 's' }),
        svg('feComposite', { in: 's', in2: 'b2', operator: 'arithmetic', k1: 0, k2: 1, k3: 0.4 * hot, k4: 0, result: 'sum' }),
        svg('feColorMatrix', { in: 'sum', type: 'matrix', values: '0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0' }),
        map,
      );
      const fade = svg('feComponentTransfer', { in: 'heat', result: 'faded' });
      const strength = svg('feFuncA', { type: 'linear', slope: 0, intercept: 0 });
      fade.append(strength);
      const merge = svg('feMerge');
      merge.append(svg('feMergeNode', { in: 'faded' }), svg('feMergeNode', { in: 'SourceGraphic' }));
      filter.append(fade, merge);
      keepFilter(filter);
      nodes.forEach((node) => (node.style.filter = `${filterNow(node)} url(#${id})`.trim()));
      const heat = {
        to(when, { size: next, much: share, seconds: long = 0.6, ease = 'power2.out' } = {}) {
          if (next !== undefined) blurs.forEach(({ share: part, node }) => tl.to(node, { attr: { stdDeviation: Math.max(0.01, next * part) }, duration: long, ease }, when));
          if (share !== undefined) tl.to(strength, { attr: { slope: share }, duration: long, ease }, when);
          return when + long;
        },
      };
      heat.to(at, { size, much, seconds });
      return heat;
    },

    /**
     * The pixels along one line of a thing are pulled out to the edge of the frame. side: where to. line: which, in percent of
     * the thing (its edge if not given). to: how far, in pixels. It runs out again after hold. For pictures, cutouts, type and
     * footage.
     */
    stretch(tl, what, at, { side = 'right', line = { right: 99.4, down: 99.4 }[side] ?? 0.6, to, seconds = 0.26, hold = 0.2, back = 0.3 } = {}) {
      const node = one(what);
      const home = node.offsetParent;
      const [box, [wide, high]] = [place(node, home), home.clientWidth ? [home.clientWidth, home.clientHeight] : shape()];
      const [across, forward] = [side === 'left' || side === 'right', side === 'right' || side === 'down'];
      const start = Math.round(across ? box.x + (box.width * line) / 100 : box.y + (box.height * line) / 100);
      const long = Math.ceil(to ?? (forward ? (across ? wide : high) - start : start));
      const id = `kit-stretch-${++smears}`;
      const filter = svg('filter', { id, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', x: 0, y: 0, width: wide, height: high, 'color-interpolation-filters': 'sRGB' });
      // One row of its pixels, laid next to itself again and again.
      const row = svg('feOffset', { in: 'SourceGraphic', dx: 0, dy: 0, result: 'row', ...(across ? { x: start, y: 0, width: 1, height: high } : { x: 0, y: start, width: wide, height: 1 }) });
      const reach = (near, away) => {
        const [first, size] = [forward ? start + long * near : start - long * away, Math.max(0.01, long * (away - near))];
        return across ? { x: first, y: 0, width: size, height: high } : { x: 0, y: first, width: wide, height: size };
      };
      const strip = svg('feTile', { in: 'row', result: 'strip', ...reach(0, 0) });
      const merge = svg('feMerge');
      merge.append(svg('feMergeNode', { in: 'SourceGraphic' }), svg('feMergeNode', { in: 'strip' }));
      filter.append(row, strip, merge);
      keepFilter(filter);
      const layer = wrapped(node);
      const run = { out: 0, gone: 0 };
      const set = () => Object.entries(reach(run.gone, run.out)).forEach(([name, value]) => strip.setAttribute(name, px(value)));
      const end = at + seconds + hold + back;
      tl.set(layer, { filter: `url(#${id})` }, at);
      tl.fromTo(run, { out: 0 }, { out: 1, duration: seconds, ease: 'expo.out', onUpdate: set }, at);
      if (back) {
        tl.fromTo(run, { gone: 0 }, { gone: 1, duration: back, ease: 'power3.in', onUpdate: set }, at + seconds + hold);
        tl.set(layer, { filter: 'none' }, end);
      }
      return end;
    },

    /**
     * More of the same: copies in a line (dx, dy, and each scale, turn and fade of the one before), or in a ring around where it
     * stands (ring: how far, in pixels; lean: they turn with it). Set the thing up first. Returns all of them, the real one
     * first, to come and go one after the other: tl.fromTo(kit.many('#bird', 9, { dx: 130, dy: -22, scale: 0.92 }), …stagger).
     */
    many(what, count, { dx = 0, dy = 0, scale = 1, turn = 0, fade = 1, ring = 0, from = 0, lean = true } = {}) {
      const node = one(what);
      const box = place(node, node.offsetParent);
      const group = sheet();
      node.before(group);
      moved(node, () => group.append(node));
      const holders = Array.from({ length: count }, (_, i) => {
        const angle = ((from - 90 + (360 * i) / count) * Math.PI) / 180;
        const [x, y, tilt] = ring ? [Math.cos(angle) * ring, Math.sin(angle) * ring, lean ? from + (360 * i) / count : 0] : [dx * i, dy * i, turn * i];
        const own = sheet(`transform-origin:${px(box.x + box.width / 2)}px ${px(box.y + box.height / 2)}px;transform:translate(${px(x)}px, ${px(y)}px) rotate(${px(tilt)}deg) scale(${(scale ** i).toFixed(4)});opacity:${(fade ** i).toFixed(4)}`);
        own.append(i ? node.cloneNode(true) : node);
        return own;
      });
      group.append(...[...holders].reverse());
      return holders.map((own) => own.firstElementChild);
    },

    /**
     * A picture folded into itself like in a kaleidoscope, around x, y in percent of it. parts: how many wedges, an even number.
     * Returns the pictures in them: turn or move all of them together and the pattern flows.
     */
    mirror(what, { parts = 8, x = 50, y = 50 } = {}) {
      const node = one(what);
      const box = place(node, node.offsetParent);
      const [cx, cy] = [box.x + (box.width * x) / 100, box.y + (box.height * y) / 100];
      const [turn, reach] = [360 / parts, Math.hypot(...shape()) * 1.1];
      const corner = (degrees) => `${px(cx + Math.cos((degrees * Math.PI) / 180) * reach)}px ${px(cy + Math.sin((degrees * Math.PI) / 180) * reach)}px`;
      const group = sheet();
      node.before(group);
      moved(node, () => group.append(node));
      const copies = Array.from({ length: parts }, (_, i) => (i ? node.cloneNode(true) : node));
      copies.forEach((copy, i) => {
        // A hair more than its share, so that no seam shows.
        const own = sheet(`transform-origin:${px(cx)}px ${px(cy)}px;transform:rotate(${px(turn * i)}deg) scaleY(${i % 2 ? -1 : 1});clip-path:polygon(${px(cx)}px ${px(cy)}px, ${corner(-turn / 2 - 0.12)}, ${corner(turn / 2 + 0.12)})`);
        own.append(copy);
        group.append(own);
      });
      return copies;
    },

    /**
     * It breaks where it's hit (x, y in percent of it): cracks run out for a moment, then the pieces fly and fall. power: how
     * far. For pictures, type, panels, a whole layer. Photos in kit.shot, studios and videos can't be cut up: use a still.
     */
    shatter(tl, what, at, { pieces = 30, x = 50, y = 45, power = 1, seconds = 1.25, crack = 0.12, line = '#fff', seed = 9 } = {}) {
      const node = one(what);
      const box = place(node, node.offsetParent);
      const chance = dice(seed * 97 + 1);
      const hit = [box.x + (box.width * x) / 100, box.y + (box.height * y) / 100];
      const reach = Math.max(Math.hypot(hit[0] - box.x, hit[1] - box.y), Math.hypot(box.x + box.width - hit[0], hit[1] - box.y), Math.hypot(hit[0] - box.x, box.y + box.height - hit[1]), Math.hypot(box.x + box.width - hit[0], box.y + box.height - hit[1]));
      // Splinters where it was hit, large pieces further out.
      const seeds = Array.from({ length: pieces }, (_, i) => {
        const [far, angle] = [((i + 0.6) / pieces) ** 1.25 * reach, i * 2.399963 + chance() * 0.7];
        const inside = (value, low, size) => Math.min(low + size * (0.99 - chance() * 0.05), Math.max(low + size * (0.01 + chance() * 0.05), value));
        return [inside(hit[0] + Math.cos(angle) * far, box.x, box.width), inside(hit[1] + Math.sin(angle) * far, box.y, box.height)];
      });
      const cells = seeds.map((own, i) => {
        let outline = [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]];
        seeds.forEach((other, j) => {
          if (i === j) return;
          const [mx, my, nx, ny] = [(own[0] + other[0]) / 2, (own[1] + other[1]) / 2, other[0] - own[0], other[1] - own[1]];
          const beyond = ([a, b]) => (a - mx) * nx + (b - my) * ny;
          outline = outline.flatMap((point, k) => {
            const next = outline[(k + 1) % outline.length];
            const [a, b] = [beyond(point), beyond(next)];
            const met = a * b < 0 ? [[point[0] + ((next[0] - point[0]) * a) / (a - b), point[1] + ((next[1] - point[1]) * a) / (a - b)]] : [];
            return a <= 0 ? [point, ...met] : met;
          });
        });
        return outline;
      }).filter((outline) => outline.length > 2);

      const whole = wrapped(node);
      const broken = sheet('visibility:hidden;perspective:1600px');
      whole.after(broken);
      const holders = cells.map((outline) => {
        const [cx, cy] = [0, 1].map((k) => outline.reduce((sum, point) => sum + point[k], 0) / outline.length);
        const piece = sheet(`transform-origin:${px(cx)}px ${px(cy)}px;filter:drop-shadow(0 1px 0 rgba(255,255,255,.35)) drop-shadow(0 16px 18px rgba(0,0,0,.35))`);
        const inner = sheet(`clip-path:polygon(${outline.map(([a, b]) => `${px(a)}px ${px(b)}px`).join(', ')})`);
        piece.append(inner);
        broken.append(piece);
        const [away, near] = [[cx - hit[0], cy - hit[1]], 1 - Math.min(1, Math.hypot(cx - hit[0], cy - hit[1]) / reach)];
        const push = power * (0.35 + near * 1.5 + chance() * 0.4);
        const lift = -power * (90 + 260 * near) * (0.4 + chance());
        const [out, fall] = [seconds * 0.34, seconds * 0.66];
        tl.fromTo(piece, { x: 0 }, { x: away[0] * push + (chance() - 0.5) * 120 * power, duration: seconds, ease: 'power2.out' }, at);
        tl.fromTo(piece, { y: 0 }, { y: away[1] * push * 0.5 + lift, duration: out, ease: 'power2.out' }, at);
        tl.to(piece, { y: shape()[1] * (1.05 + chance() * 0.5), duration: fall, ease: 'power2.in' }, at + out);
        tl.fromTo(piece, { rotation: 0, rotationX: 0, rotationY: 0 }, { rotation: (chance() - 0.5) * 150 * power, rotationX: (chance() - 0.5) * 260 * power, rotationY: (chance() - 0.5) * 220 * power, duration: seconds, ease: 'power1.out' }, at);
        return inner;
      });
      const same = twins(node, holders);
      const cracks = svg('svg', { class: 'kit-ink', width: 1, height: 1, style: 'left:0;top:0;opacity:0' });
      cracks.append(svg('path', { d: cells.map((outline) => `M${outline.map(([a, b]) => `${px(a)} ${px(b)}`).join('L')}Z`).join(''), stroke: line, 'stroke-width': 2.4 }));
      const lines = sheet();
      lines.append(cracks);
      broken.after(lines);
      if (crack) {
        tl.set(cracks, { opacity: 0.9 }, at - crack);
        tl.fromTo(lines, { clipPath: `circle(0px at ${px(hit[0])}px ${px(hit[1])}px)` }, { clipPath: `circle(${Math.ceil(reach)}px at ${px(hit[0])}px ${px(hit[1])}px)`, duration: crack, ease: 'power2.out' }, at - crack);
        tl.set(cracks, { opacity: 0 }, at);
      }
      const run = { k: 0 };
      tl.fromTo(run, { k: 0 }, { k: 1, duration: seconds, ease: 'none', onUpdate: () => {
        const going = run.k > 0 && run.k < 1;
        if (going) same();
        broken.style.visibility = going ? 'inherit' : 'hidden';
        // The sheet goes, not the thing on it: its pieces look the way it does.
        whole.style.opacity = run.k > 0 ? 0 : 1;
      } }, at);
      return at + seconds;
    },

    /**
     * One part of a picture stays, and everything else steps back: darker, greyer, out of focus. how 'negative': the part is
     * inside out as well. part: [x, y, width, height] in percent of the picture. const one = kit.only(tl, '#herd', [55, 22, 18,
     * 50], 0.6); one.to(1.4, [20, 30, 16, 44]); one.back(2.6).
     */
    only(tl, what, part, at, { how = 'plain', dim = 0.5, blur = 8, seconds = 0.4, line = 0, color = '#fff' } = {}) {
      const node = one(what);
      const home = node.offsetParent;
      const spot = (where) => {
        const { x, y, width, height } = placeOf(node, where, home);
        return { x, y, w: width, h: height };
      };
      const [wide, high] = home.clientWidth ? [home.clientWidth, home.clientHeight] : [node.offsetWidth, node.offsetHeight];
      const [veil, pane] = [sheet(`inset:auto;left:0;top:0;width:${wide}px;height:${high}px;opacity:0;backdrop-filter:brightness(${1 - dim}) saturate(.35) blur(${blur}px)`), sheet(`inset:auto;opacity:0;${how === 'negative' ? 'backdrop-filter:invert(1) grayscale(1) contrast(1.45);' : ''}${line ? `outline:${line}px solid ${color}` : ''}`)];
      node.after(veil, pane);
      const now = { ...spot(part), open: 0 };
      const set = () => {
        const { x, y, w, h, open } = now;
        const [tall, top] = [h * open, y + (h * (1 - open)) / 2];
        veil.style.clipPath = `path(evenodd, 'M0 0H${wide}V${high}H0ZM${px(x)} ${px(top)}V${px(top + tall)}H${px(x + w)}V${px(top)}Z')`;
        Object.entries({ left: x, top, width: w, height: tall }).forEach(([name, value]) => (pane.style[name] = `${px(value)}px`));
      };
      set();
      tl.set(pane, { opacity: 1 }, at);
      tl.fromTo(now, { open: 0 }, { open: 1, duration: seconds, ease: 'expo.out', onUpdate: set }, at);
      tl.fromTo(veil, { opacity: 0 }, { opacity: 1, duration: seconds, ease: 'power2.out' }, at);
      return {
        to: (when, next, { seconds: long = 0.5, ease = 'expo.inOut' } = {}) => {
          tl.to(now, { ...spot(next), duration: long, ease, onUpdate: set }, when);
          return when + long;
        },
        back: (when, { seconds: long = 0.35 } = {}) => {
          tl.to(now, { open: 0, duration: long, ease: 'power3.in', onUpdate: set }, when);
          tl.to(veil, { opacity: 0, duration: long, ease: 'power2.in' }, when);
          tl.set(pane, { opacity: 0 }, when + long);
          return when + long;
        },
      };
    },

    /**
     * From one layer to the next. how: 'whip' (dir: left, right, up, down), 'zoom' through a point, 'flash', 'iris' from a point,
     * 'push', 'blot' (ink spreads), 'burn' (light eats the film), 'panels', 'glitch', 'slash' (a blade goes through x, y at the
     * angle turn, and the picture falls apart in two halves), 'blocks' (kit.tiles: columns, rows, first), 'column' (everything in it
     * is inside out), 'negative' (one beat), and the quiet ones: 'dissolve', 'dip' (through black), 'focus' (out of one, into the next).
     * far: how far each of the two has to go to be out of the picture, when that isn't its width (kit.shots knows).
     */
    cut(tl, out, into, at, how = 'whip', { dir = 'left', width = shape()[0], height = shape()[1], x = width / 2, y = height / 2, color = '#fff', seconds, turn = -24, far, columns, rows, first } = {}) {
      const [a, b] = [one(out), one(into)];
      const side = dir === 'left' || dir === 'right';
      const sign = dir === 'left' || dir === 'up' ? -1 : 1;
      const axis = side ? 'x' : 'y';
      const reach = (side ? width : height) * sign;
      const gone = far ?? [Math.abs(reach), Math.abs(reach)];
      const show = (when) => {
        tl.fromTo(b, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001, ease: 'none' }, when);
        return when;
      };
      if (how === 'whip') {
        // Both worlds hang side by side and the camera swings past the seam, fastest in the middle.
        const time = seconds ?? 0.36;
        tl.to(a, { [axis]: sign * gone[0], duration: time, ease: 'power4.inOut' }, at);
        tl.fromTo(b, { [axis]: -sign * gone[1] }, { [axis]: 0, duration: time, ease: 'power4.inOut' }, show(at));
        [a, b].forEach((layer, i) => smear(tl, layer, at, time, 'power4.inOut', side ? gone[i] : 0, side ? 0 : gone[i]));
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'zoom') {
        const time = seconds ?? 0.5;
        tl.fromTo(a, { transformOrigin: `${x}px ${y}px`, filter: tinted(a, 'blur(0px)') }, { scale: 3.4, filter: tinted(a, 'blur(14px)'), duration: time / 2, ease: 'power3.in', immediateRender: false }, at);
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time / 2);
        // The next world is a little too close when it appears, and settles. Coming in small would show its edges.
        tl.fromTo(b, { scale: 1.32, filter: tinted(b, 'blur(14px)') }, { scale: 1, filter: tinted(b, 'blur(0px)'), duration: time * 0.9, ease: 'expo.out' }, show(at + time / 2));
        return at + time;
      }
      if (how === 'iris') {
        const time = seconds ?? 0.5;
        const far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
        tl.fromTo(b, { clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${Math.ceil(far)}px at ${x}px ${y}px)`, duration: time, ease: 'power3.inOut' }, show(at));
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'push') {
        const time = seconds ?? 0.55;
        tl.to(a, { [axis]: sign * gone[0], duration: time, ease: 'expo.inOut' }, at);
        tl.fromTo(b, { [axis]: -sign * gone[1] }, { [axis]: 0, duration: time, ease: 'expo.inOut' }, show(at));
        [a, b].forEach((layer, i) => smear(tl, layer, at, time, 'expo.inOut', side ? gone[i] : 0, side ? 0 : gone[i]));
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'blot') {
        // Spots of ink grow into each other. The colour runs a little ahead of the picture.
        const time = seconds ?? 0.7;
        const chance = dice(Math.round(x + y) + 3);
        const reach = Math.hypot(width, height);
        const points = 72;
        // Wet edges: a few slow waves and some fine ones, never a spike.
        const wet = () => {
          const [a, b, c, d] = [chance() * 6.3, chance() * 6.3, chance() * 6.3, chance() * 6.3];
          return Array.from({ length: points }, (_, i) => {
            const turn = (i / points) * Math.PI * 2;
            return 0.95 + 0.1 * Math.sin(turn * 2 + a) + 0.07 * Math.sin(turn * 5 + b) + 0.045 * Math.sin(turn * 9 + c) + 0.028 * Math.sin(turn * 17 + d);
          });
        };
        const spots = Array.from({ length: 8 }, (_, i) => ({ x: i ? chance() * width : x, y: i ? chance() * height : y, late: i ? chance() * 0.45 : 0, size: i ? 0.35 + chance() * 0.4 : 1.1, edge: wet() }));
        const shape = (k, more) => `path('${spots.map((spot) => {
          const grown = Math.max(0, (k - spot.late) / (1 - spot.late)) ** 1.5 * spot.size * reach * more;
          return spot.edge.map((edge, i) => `${i ? 'L' : 'M'}${px(spot.x + Math.cos((i / points) * Math.PI * 2) * grown * edge)} ${px(spot.y + Math.sin((i / points) * Math.PI * 2) * grown * edge)}`).join('') + 'Z';
        }).join('')}')`;
        const ink = document.createElement('div');
        ink.style.cssText = `position:absolute;inset:0;background:${color === '#fff' ? '#0c0a08' : color};pointer-events:none`;
        b.before(ink);
        const run = { k: 0 };
        tl.fromTo(run, { k: 0 }, { k: 1, duration: time, ease: 'power1.in', onUpdate: () => {
          b.style.clipPath = run.k >= 1 ? 'none' : shape(run.k, 1);
          ink.style.clipPath = shape(run.k, 1.12);
        } }, show(at));
        tl.fromTo(ink, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001 }, at);
        tl.to([a, ink], { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'burn') {
        // Light comes in from one side as if the film ran out, and the cut sits under its brightest frame.
        const time = seconds ?? 0.66;
        const fire = document.createElement('div');
        fire.style.cssText = 'position:absolute;inset:-10%;pointer-events:none;mix-blend-mode:screen;filter:blur(30px)';
        fire.dataset.motionBlur = 'off';
        fire.innerHTML = [['#e8260a', 120, 46, 14], ['#ff6a12', 96, 30, 20], ['#ff6a12', 70, 82, 26], ['#ffc163', 62, 44, 32], ['#fff4dc', 38, 52, 42]].map(([tone, size, top, left]) => `<i style="position:absolute;left:${left}%;top:${top - size * 0.8}%;width:${size}%;height:${size * 1.6}%;border-radius:50%;background:radial-gradient(closest-side, ${tone}, ${tone}cc 38%, ${tone}00)"></i>`).join('');
        b.parentNode.append(fire);
        const cut = time * 0.45;
        tl.fromTo(fire, { xPercent: sign * -62, scale: 0.9 }, { xPercent: sign * -14, scale: 1.25, duration: cut, ease: 'power1.in' }, at);
        tl.fromTo(fire, { opacity: 0 }, { opacity: 1, duration: cut * 0.55, ease: 'power1.out' }, at);
        const peak = document.createElement('div');
        peak.style.cssText = 'position:absolute;inset:0;background:#ffedc9;pointer-events:none';
        fire.after(peak);
        tl.fromTo(peak, { opacity: 0 }, { opacity: 0.92, duration: time * 0.12, ease: 'power2.in' }, at + cut - time * 0.12);
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, show(at + cut));
        tl.to(peak, { opacity: 0, duration: time * 0.22, ease: 'power2.out' }, at + cut + 0.03);
        tl.to(fire, { xPercent: sign * 58, scale: 1.5, duration: time - cut, ease: 'power1.out' }, at + cut);
        tl.to(fire, { opacity: 0, duration: time - cut, ease: 'power2.in' }, at + cut);
        return at + time;
      }
      if (how === 'panels') {
        // The next picture closes over the last one in strips, one after the other.
        const time = seconds ?? 0.62;
        const count = 5;
        const run = { k: 0 };
        const land = gsap.parseEase('power4.out');
        const bars = (k) => `path('${Array.from({ length: count }, (_, i) => {
          const own = land(Math.min(1, Math.max(0, k * 1.5 - (sign < 0 ? i : count - 1 - i) * (0.5 / (count - 1)))));
          const [from, to] = [((side ? width : height) * i) / count, ((side ? width : height) * (i + 1)) / count + 1];
          // Neighbours come from opposite ends.
          const [near, far] = i % 2 ? [0, own] : [1 - own, 1];
          return side ? `M${px(from)} ${px(near * height)}H${px(to)}V${px(far * height)}H${px(from)}Z` : `M${px(near * width)} ${px(from)}H${px(far * width)}V${px(to)}H${px(near * width)}Z`;
        }).join('')}')`;
        tl.fromTo(run, { k: 0 }, { k: 1, duration: time, ease: 'none', onUpdate: () => (b.style.clipPath = run.k >= 1 ? 'none' : bars(run.k)) }, show(at));
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'slash') {
        // The blade is through before anybody sees it. For a breath nothing happens, then both halves slide off along the cut.
        const time = seconds ?? 0.95;
        const [cut, fall] = [time * 0.1, time * 0.24];
        const lean = (turn * Math.PI) / 180;
        const [along, across] = [[Math.cos(lean), Math.sin(lean)], [-Math.sin(lean), Math.cos(lean)]];
        const far = Math.hypot(width, height) * 1.4;
        const reaches = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
        const corner = (way, off) => `${px(x + along[0] * way + across[0] * off)}px ${px(y + along[1] * way + across[1] * off)}px`;
        const band = (from, to) => `polygon(${corner(-far, from)}, ${corner(far, from)}, ${corner(far, to)}, ${corner(-far, to)})`;
        const frame = (from) => {
          const node = document.createElement('div');
          node.style.cssText = 'position:absolute;inset:0;pointer-events:none';
          node.setAttribute('data-layout-ignore', '');
          from(node);
          return node;
        };
        const line = (host, thick, glow) => {
          const node = document.createElement('i');
          node.style.cssText = `position:absolute;left:${px(x - reaches)}px;top:${px(y - thick / 2)}px;width:${px(reaches * 2)}px;height:${thick}px;background:${color};box-shadow:0 0 ${glow}px ${glow / 4}px ${color}`;
          gsap.set(node, { rotation: turn });
          host.append(node);
          return node;
        };
        const layers = b.parentNode;
        // Paintings, studios and videos are only there once. They stay whole, and the next world opens from the cut.
        const whole = Boolean(a.matches('.kit-shot, video, canvas') || a.querySelector('.kit-shot, video, canvas'));
        if (whole) {
          const run = { w: 0 };
          tl.fromTo(run, { w: 0 }, { w: far * 0.62, duration: time - fall, ease: 'power3.in', onUpdate: () => (b.style.clipPath = run.w >= far * 0.61 ? 'none' : band(-run.w, run.w)) }, show(at + fall));
          tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        } else {
          const upper = frame((node) => (a.before(node), node.append(a)));
          const lower = frame((node) => upper.after(node));
          const same = twins(a, [lower]);
          const run = { k: 0 };
          lower.style.opacity = 0;
          tl.fromTo(run, { k: 0 }, { k: 1, duration: time, ease: 'none', onUpdate: () => {
            // Whole until the blade is through: a seam that shows earlier gives it away.
            const going = run.k >= cut / time && run.k < 1;
            if (going) same();
            upper.style.clipPath = going ? band(-far, 0.6) : 'none';
            lower.style.clipPath = band(-0.6, far);
            upper.style.zIndex = lower.style.zIndex = run.k > 0 ? 9 : '';
            lower.style.opacity = going ? 1 : 0;
            upper.style.visibility = run.k >= 1 ? 'hidden' : '';
          } }, at);
          [[upper, -1], [lower, 1]].forEach(([half, way]) => {
            const edge = line(half, 3, 14);
            tl.fromTo(edge, { opacity: 0 }, { opacity: 0.9, duration: 0.001 }, at + cut);
            tl.fromTo(half, { x: 0, y: 0, rotation: 0 }, { x: way * (along[0] * width * 0.34 + across[0] * height * 1.05), y: way * (along[1] * width * 0.34 + across[1] * height * 1.05), rotation: way * 5, transformOrigin: `${px(x)}px ${px(y)}px`, duration: time - fall, ease: 'power3.in' }, at + fall);
          });
          show(at + cut);
        }
        tl.fromTo(b, { scale: 1.07 }, { scale: 1, duration: time, ease: 'expo.out' }, at + fall);
        const blade = frame((node) => layers.append(node));
        blade.style.zIndex = 10;
        // The light runs from one end of the cut to the other: a window that opens over the line.
        const light = line(blade, 6, 60);
        tl.fromTo(light, { clipPath: 'inset(-90px 100% -90px 0%)' }, { clipPath: 'inset(-90px 0% -90px 0%)', duration: cut, ease: 'power2.in' }, at);
        tl.fromTo(light, { opacity: 1 }, { opacity: 0, duration: fall, ease: 'power2.out', immediateRender: false }, at + cut);
        tl.fromTo(blade, { opacity: 0 }, { opacity: 1, duration: 0.001 }, at);
        return at + time;
      }
      if (how === 'blocks') {
        const time = seconds ?? 0.5;
        kit.tiles(tl, b, at, { seconds: time, columns, rows, first });
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'focus') {
        // The lens lets go of one and finds the other. A little closer while it's soft, or the edges of the frame go dark.
        const time = seconds ?? 0.6;
        const turn = at + time * 0.42;
        tl.fromTo(a, { scale: 1, filter: tinted(a, 'blur(0px)') }, { scale: 1.07, filter: tinted(a, 'blur(22px)'), duration: time * 0.48, ease: 'power2.in', immediateRender: false }, at);
        tl.fromTo(b, { autoAlpha: 0 }, { autoAlpha: 1, duration: time * 0.12, ease: 'none' }, turn - time * 0.06);
        tl.fromTo(b, { scale: 1.09, filter: tinted(b, 'blur(28px)') }, { scale: 1, filter: tinted(b, 'blur(0px)'), duration: time * 0.6, ease: 'power3.out' }, turn - time * 0.06);
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, turn + time * 0.06);
        return at + time;
      }
      if (how === 'column') {
        // A column goes across. In it everything is inside out, behind it is the next picture.
        const time = seconds ?? 0.6;
        const thick = 0.26;
        const rod = sheet('backdrop-filter:invert(1) grayscale(1) contrast(1.3)');
        rod.dataset.motionBlur = 'off';
        b.after(rod);
        const band = (from, to) => {
          const [near, away] = [from, 1 - to].map((share) => `${(Math.min(1, Math.max(0, share)) * 100).toFixed(2)}%`);
          return { left: `inset(0 ${near} 0 ${away})`, right: `inset(0 ${away} 0 ${near})`, up: `inset(${away} 0 ${near} 0)`, down: `inset(${near} 0 ${away} 0)` }[dir];
        };
        const run = { k: 0 };
        tl.fromTo(run, { k: 0 }, { k: 1, duration: time, ease: 'power2.inOut', onUpdate: () => {
          const lead = run.k * (1 + thick);
          rod.style.clipPath = band(lead - thick, lead);
          b.style.clipPath = run.k >= 1 ? 'none' : band(0, lead - thick / 2);
          rod.style.visibility = run.k > 0 && run.k < 1 ? 'inherit' : 'hidden';
        } }, show(at));
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'negative') {
        // One beat inside out: the last pictures of the one and the first of the other.
        const time = seconds ?? 0.2;
        const half = Math.max(1, Math.round(time * 15));
        kit.flash(tl, a, at, 'negative', { frames: half });
        kit.flash(tl, b, show(at + time / 2), 'negative', { frames: half });
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time / 2);
        return at + time;
      }
      if (how === 'dissolve') {
        const time = seconds ?? 0.7;
        tl.fromTo(b, { autoAlpha: 0 }, { autoAlpha: 1, duration: time, ease: 'sine.inOut' }, at);
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'dip') {
        const time = seconds ?? 0.9;
        const night = document.createElement('div');
        night.style.cssText = `position:absolute;inset:0;background:${color === '#fff' ? '#000' : color};pointer-events:none`;
        b.after(night);
        tl.fromTo(night, { opacity: 0 }, { opacity: 1, duration: time * 0.45, ease: 'sine.in' }, at);
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, show(at + time / 2));
        tl.to(night, { opacity: 0, duration: time * 0.45, ease: 'sine.out' }, at + time * 0.55);
        return at + time;
      }
      if (how === 'glitch') {
        const time = seconds ?? 0.32;
        // A little larger meanwhile: what slips sideways has nothing beyond the edge.
        tl.set(a, { scale: 1.09 }, at);
        kit.glitch(tl, a, at, { seconds: time / 2, power: 1.2 });
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, show(at + time / 2));
        tl.fromTo(b, { scale: 1.09 }, { scale: 1.07, duration: time / 2, ease: 'none' }, at + time / 2);
        tl.to(b, { scale: 1, duration: 0.3, ease: 'power3.out' }, at + time);
        kit.glitch(tl, b, at + time / 2, { seconds: time / 2, seed: 15 });
        return at + time;
      }
      // flash
      const light = document.createElement('div');
      light.style.cssText = `position:absolute;inset:0;background:${color};pointer-events:none;z-index:9999`;
      b.parentNode.append(light);
      tl.fromTo(light, { opacity: 0 }, { opacity: 1, duration: 0.05, ease: 'none' }, at);
      tl.to(a, { autoAlpha: 0, duration: 0.001 }, show(at + 0.05));
      tl.to(light, { opacity: 0, duration: seconds ?? 0.3, ease: 'power2.out' }, at + 0.07);
      return at + 0.4;
    },
  };
  return kit;
  };
  /**
   * What was set on the clips of the timeline themselves: where the camera goes while they run, their light and colours, and
   * how one becomes the next while both are there. It's written in their data-shot, by hand or by Rout's tools, and one call at
   * the end of the film's page plays all of it: <script>kit.shots()</script>. Scenes don't need it.
   */
  const shots = () => {
    const root = document.querySelector('[data-composition-id]');
    const tl = root && window.__timelines?.[root.dataset.compositionId];
    if (!tl) return;
    const [wide, high] = [Number(root.dataset.width ?? 1920), Number(root.dataset.height ?? 1080)];
    const read = (node) => {
      try {
        return JSON.parse(node.dataset.shot ?? '{}') ?? {};
      } catch {
        return {};
      }
    };
    const clips = [...root.children]
      .filter((node) => node.dataset.start !== undefined && node.tagName !== 'AUDIO')
      .map((node) => ({ node, start: Number(node.dataset.start), long: Number(node.dataset.duration ?? root.dataset.duration), lane: node.dataset.trackIndex ?? '0', plan: read(node) }));

    // The camera. The picture gets closer evenly and towards one point, and its edges never show.
    const inside = ([x, y, zoom]) => {
      const edge = 50 / zoom;
      return [Math.min(100 - edge, Math.max(edge, x)), Math.min(100 - edge, Math.max(edge, y)), zoom];
    };
    const seen = ({ plan, long }, t) => {
      const { from, to, ease = 'sine.inOut', at = 0, for: takes = long - at } = plan.move ?? {};
      if (!from) return [50, 50, 1];
      const k = gsap.parseEase(ease)(Math.min(1, Math.max(0, (t - at) / Math.max(0.02, takes))));
      const [a, b] = [inside(from), inside(to)];
      const size = (1 / a[2]) * (a[2] / b[2]) ** k;
      const way = Math.abs(a[2] - b[2]) < 0.001 ? k : (1 / a[2] - size) / (1 / a[2] - 1 / b[2]);
      return [a[0] + (b[0] - a[0]) * way, a[1] + (b[1] - a[1]) * way, 1 / size];
    };
    const frame = (clip) => {
      const { node, plan, t = 0 } = clip;
      if (!plan.move && !clip.moved) return;
      clip.moved = true;
      const [x, y, zoom] = seen(clip, t);
      const [w, h] = [node.offsetWidth || wide, node.offsetHeight || high];
      node.style.scale = String(Math.round(zoom * 1e5) / 1e5);
      node.style.translate = `${Math.round((50 - x) * w * zoom) / 100}px ${Math.round((50 - y) * h * zoom) / 100}px`;
      // A picture in the picture keeps its size: only what is in it gets closer.
      if (w < wide - 2 || h < high - 2) {
        const edge = 50 / zoom;
        node.style.clipPath = `inset(${px(y - edge)}% ${px(100 - x - edge)}% ${px(100 - y - edge)}% ${px(x - edge)}%)`;
      }
    };

    // Light and colours, as curves on the graphics card.
    const holder = svg('svg', { width: 0, height: 0, style: 'position:absolute' });
    const colour = (clip) => {
      const { node, plan } = clip;
      const id = `kit-grade-${node.id || clips.indexOf(clip)}`;
      holder.querySelector(`#${CSS.escape(id)}`)?.remove();
      if (!plan.grade) {
        delete node.dataset.kitGrade;
      } else {
        const { r, g, b, mix } = plan.grade;
        const filter = svg('filter', { id, x: 0, y: 0, width: 1, height: 1, 'color-interpolation-filters': 'sRGB' });
        const curves = svg('feComponentTransfer');
        [['R', r], ['G', g], ['B', b]].forEach(([name, values]) => curves.append(svg(`feFunc${name}`, { type: 'table', tableValues: values.join(' ') })));
        filter.append(svg('feColorMatrix', { type: 'matrix', values: `${[0, 1, 2].map((row) => `${mix.slice(row * 3, row * 3 + 3).join(' ')} 0 0`).join(' ')} 0 0 0 1 0` }), curves);
        holder.append(filter);
        node.dataset.kitGrade = `url(#${id})`;
      }
    };

    for (const clip of clips) {
      const { node, start, long, plan } = clip;
      if (plan.grade) {
        if (!holder.isConnected) root.append(holder);
        colour(clip);
        node.style.filter = node.dataset.kitGrade;
      }
      if (plan.move) {
        apart(node);
        const time = { t: 0 };
        tl.fromTo(time, { t: 0 }, { t: long, duration: long, ease: 'none', onUpdate: () => {
          clip.t = time.t;
          frame(clip);
        } }, start);
        frame(clip);
      }
    }
    for (const clip of clips) {
      const { how, dir } = clip.plan.join ?? {};
      if (!how) continue;
      const before = clips.filter((one) => one !== clip && one.lane === clip.lane && one.start < clip.start && one.start + one.long > clip.start + 0.04).sort((a, b) => b.start - a.start)[0];
      if (!before) continue;
      const seconds = Math.min(before.start + before.long - clip.start, clip.long);
      [before, clip].forEach(({ node }) => apart(node));
      // Where the edges of both are just then: closer up they are further out, and have further to go.
      const [side, back] = [dir !== 'up' && dir !== 'down', dir === 'right' || dir === 'down'];
      const far = [[before, clip.start - before.start], [clip, 0]].map(([one, t], i) => {
        const [x, y, zoom] = seen(one, t);
        const size = side ? wide : high;
        const first = size * (0.5 - ((side ? x : y) / 100) * zoom);
        return (back === Boolean(i) ? first + size * zoom : size - first) / zoom;
      });
      window.kit.cut(tl, before.node, clip.node, clip.start, how, { width: wide, height: high, seconds, ...(dir ? { dir } : {}), far });
    }

    /** Shows what a clip would look like, now and only here. */
    shots.try = (id, plan) => {
      const clip = clips.find(({ node }) => node.id === id);
      if (!clip) return;
      clip.plan = { ...clip.plan, ...plan };
      clip.t = Math.min(clip.long, Math.max(0, tl.time() - clip.start));
      if (!holder.isConnected) root.append(holder);
      colour(clip);
      clip.node.style.filter = clip.node.dataset.kitGrade ?? 'none';
      if (plan.move !== undefined) apart(clip.node);
      frame(clip);
    };
  };
  window.kit = Object.assign(make, make(document), { shots });

  // Recorded from real cameras by Ian Hubert and Nathan Vegdahl for Camera Shakify, and given to everybody (CC0): how many
  // pictures, the furthest turn and way in thousandths, and all of it as letters.
  const HELD = {
    still: [439, 4.204, 1.146, 'c3dBdfeGfBgKhJiPjRkHlBl1mlnQn5ogpFpoqEqeq3rJrWrpr1r+sGsHsGsBsEsRshtDtgtrt7t6t1t2txt9uQuYufujuKtptPsrsLrtrKqkqDpupYpFpDo+o1o5pEpOpbpvqHqkrArarxr8sIsQsVsmsws2tItWtZthtntjtjtjtftXtJs+srsRsAr3rurnrnrfrPrAqsqUqDpzphpPo4ocn5ndnKm5mhmNmGl5l4mJmQmbmwm7nFnSncnnn+oepBpxqirOsDsrtGtlt8ubvKv1whxJxcxnxxx4yByTywzMzn0C0S0Z0e0g0n0y0/1J1P1X1T1N1F010v0p0e0e0b0V0Y0W0X0Y0Z0e0p0202000l0Pz9zqzUzAyvyQxyxYw2wSvtvSu+unuQt7tfs7sar9rXqrqKp2pdpHo0oSnmm5mQlqlHktkZkBjpjajDioiRh9hohRhBgsgVgDfxflfcfNe7ekeHdudYc9ctcjcQb7bkbKawaZaNaIaLaLaGZ+ZuZVY+YsYWYGX+X1XuXtXvXmXXXJWvWKVkU+UcUGT2TnTXTBSpSLRrRTQ4QVP7PpPPO9OvOVODNzNlNrN0OGOgO4PLPVPVPMO+OwOhOgOfOVOOOFN+OBOKOQOTOTOTOWOVOKNyNZNLNONfNqNuNyN4OGOjO8POPcPfPgPkPiPUPBO2OtOrOrOiOVN/NjNQNHNGNRNgNrNjNRNBMvMYMGL+LwLgLVLPLJK6K2K8LELTLpL0L4L/L/MCMVMnM/NaN1OHOROeOhOlOyPCPbP6QbQzRARHRGQ/RARDRFRUReRoR+SMSXSoSuStS5TPTwUdVTWPW6XpYWY1ZfaTbPcIc2dleLehe2e8eYdndCcgcYclc0c9PHPKPJO5OcN9NjNONBNDNHNKNXNuN+OIOZOpO6PRPaPcPnP6QXQuQ9RHRVR7TOVCXAZTbxeBgBhiiUiti5jIjajoj2j4jyj8kHkCj8jvjWi4iXhvg7f/fJeVdScYbtavZ/ZnY8YEXRWmV7VVU6UiUCThTDSfSFR0RwSFShS+TaTlTrT+UJUJUKUPUZUpU+VYV0WHWlXWXzYHYgYkY1ZXZjZpZ7aCaNaoa9bNbablb3cPcjc6dNdYdod1d3d4d1dqdndldmdmdnd4eVfDf0ghhShxh+iNiUiFhuhmhnhmhwiDiIiQidiyjekIkvlemEnGowqnsluPvSwAwsxqzK1e4G6f8v+Z/P/s///9/p/d/M+t+a+J9k9L828J7L6D41363V3F3G3E2y2b171O0JyqxFvcttsAqXo3nimnmTmSmbmdmYmSmImBl+mEmPmYmsnEnen7oYoqoxo2o7o+o+o+o9o1ouoioSoCntncnNm1mUlrlBkYjzjdjLi9ividiPh7hkhXhXhYhhh0h+iIiWitjJj7k1lrmlnCnTnfnbnYnKm1mdl5lblGkrkUj7jjjYjHixiqidiPiWiViHh3hihPg6gaf4fcfGe2e6e8eteceLd5dsdndWc8cdcAbrbQayaNZcYzYcYZYoY8ZNZoaLaybecIc1deeCewfdf6gXg1hIhbhviAiIiEiQikiri9jJjLjRjRjMjCioiHhwhihahVhKgygZgOfzfMeedeckbybLawaVZ4ZfZSZKY/Y0YpYYYNYSYeYqYzY2Y5ZJZcZrZ8aAZ6aAaRaqbJbmb/cOcScXcbcZcOcAbwbebUbHawaaaWaIZeYpXxW+WNVdU1UdUDURWkaOdDe/exbVW9S8QMPJPDPKnGnInInOnVnInDm2mWmHl7lwl1l5mRmtnGn0ofpIp7qdqpqjqYqSp9ptpppVpcqGqqrYr1ryr5sEsMsis0tDtguIu2v1wkxBxsyNykzDzmz90P0n0y0o0l0Zz2zPypxyxBwfv+viu6uNtjsusErkq8qWp/pvpkphpbpTpCozopoXoEnmnQnIm7mzmqmimUmFl9lylflEkzkkkRj9jci0iQhyhKgxgbgCfzflfifZfLfAe1ewepeiebeKd8dudRdBcpcAbwbgbXbOa4asaWaAZzZjZOY5YsYjYkYeYNYDX2XsXtX3X/X/X/YAYIYNYOYaYbYfY8ZXZyaTakaqacaMZ+ZhZdZfZXZaZiZqZ+aMaRabaQaEaGaBZ3ZyZ0Z0Z3aAaLaMaHaHaFaGaPaha+bcb7cfdCdoeYfQf7gag5g6gyg2gsgbgNf/fxfXfDemduc9cDbCaSZfY7YjYJYCYFYEYPYYYaYlYuY2ZAYyYeYdYRYPYgYpYuY1Y8ZEZPZVZQZVZbZZZrZ+Z8aDaBZ4Z6Z6Z9aBaBaLacaoa0bCbMbdcHcudWeKeoe+fPfbflfdfWfNewedeIdidGcxcSb8brbJa0apabaZaYaSaMaJaQajavatapabaLaHZ7ZsZcY/YqYiYZYbYeYVYWYaYaYeYbYhYqYpY4ZGZDZIZZZeZpZ+aCaDaMaPaMaNaDaAaKaQagaya1a6bVbwcRdJd2eafAfVfogGgZgrhMhoh+iNiQiPiLiOiSiViciXiMiVidiUiYiNhbg3gdf5fsfeexeDdXcrcScIcCbzbgbMaoaBZeZEYtYWYSYSYRYlY8ZXaCa5cWeZgri6kymFm8ntpFrKtLuwvbulstq5plo9ototoen1ncnJm8wXvxuXsyqcnhlNi1gNd4bEYAVFR+PaNQLEJeIMHZHiIEI+KFLXNCOZPoQxRERvS1TqVJWaW9X6ZBZ/bPcddiezf4gmhfhphLhXhmhyidjdkOk3l9m1naoepqqtrqsXsgsasQsMsgsbr9rSp6oNmckVhwfCcMY0VLRcNxKNHcFmETDoC+CwDEDPDeDrDxDtDzEWFKGEHJIwKoMxPLRfTyWZZLbqeYg6jPlknjpmrVsjtgumvqwmx1zA0A1f3N417H9D+F/J/f/h++9p8h7A5b4V3e2m1o0zz7zBxzwUu/tisFqwpbn6mBkBiDgMeIb8Z4XvWAVdVcVyWmXBXLW2WvW4WyXnYqZja9cad8fkgjg7hPg4gshOh+i4kJliminQninZm0l8lSkpkBjei5iThkg1gGfHd/c1byalZZYuX4XGXCW5WnWjWmW1XVYjaAbddofbhDjIkomEnaoLo8pXpPpJovn+ntnyoWpnqmrfsvtUtqt9tttPstsTr+rxrZqoqEpmo1okoen6njm7mIlgkljwjFiMhuhvhqhmhqhchFhOhAgmggf1fLe0eyfWgIhei6j7k/lllflkl/mZnRohpOp9qvrPrtr+sBryrirjr6sNsbtDtxu0wLxDxcxcwuwFvguRszq0oGlgi8gTd2bLY0W9VNULTmSrR3RaQmP2PgO5OSOQOWOTOVNwM5MMLVKwKdJ7JbJLIiHqG7FyElDuC0CEBsBDASAKAPAXAjAnAcAFAAAKAnBeCVDIEaFyG/I7K7MYOlRST5XCaCcQeSgJh0jnlOmsn3pHqssBtau+whx3y90L1D1l2O2M1t1Bztyjxlw5xPx7yWy6zIzEzRzr0AzqzDx8wqwiwzw7xjxvxIwxwfwOdJc7cQbda5aoa9cFdieyftgJgJfwe4ducTauZGXXV6U0TtSlROPsOeNYM8NdOHPRQ4SrUhWCXLXfXYXWXcXrYHY9Z2a6cmeogfiEjBjSi1iChCf0e4eZeYelfRgVg3hXh+h+hohShAgrgTgGgBfvfVfFe3e5fTgEhDiFjMkSlMmKm3m9mpmHlvlilalbldlXk9kzkxkTkNkNjbi1iShAfze9dzcub7bNa9bQbtcVdNd9ege3e3eid+dMcgbwa5aQZbYpYPYYZMadcSeQf8hli4jgjnjNiAgjfgeneCeJeOeLegewfLgUhni+kpmKnjpHqXrSsCsitGt8vOwzy20m1l2U2Y2L2C151t1H0j0CzRy2yhx4xoxYw3wtwgwbxCxmyHzAzlz70Kz3y/xTvFs2qjoMl/j/iShOhMiAjIkLktk1kjj3jFiPhjg3gggug8hKhfhnhjhnh8icjCjZjqj/kIkmlSl1mnnan6oRoPnpmzl+lQkrkdkYkakTj+jnjHiniUiWiaitjTjwkJkVkZkZkwlbmRnHncnsn6n8oHoOoBnjm0mElQkWjiiriIh9hshkhigzgEfwe8d4c2bsaZZDX5W/WPVsVZVeVkVdVTVAUkUPUBTlTBSRRIP1OWMnKyJSIVH+IWJIKOLqNaPRRKS6UcWNYBZtbidEeNfTgUhGhzifjKjukPlGl0mMmlmqmvnCnOnTnJmdlgknkGkCkQkjkfkLjniehOfzeQcwbGZxYsXpW7WiWfWaWRWUWdWsXHX6YwZbZyZ5Z7ZwZSY6YuYmY2ZjajbtcndPdodZcnbrajZaYYXrXNXHX0YsZlahbQbVbEbEbgcqeAe3fcfceoeJe2gZhShXgteMbVZjZPaAbDcHc3'],
    walk: [123, 6.725, 10.037, 'jVjSjUjjj7j+j6jfighMfqeDcmbTaDY3XwWyWJV5V9WWW1XJXdX3YRYqZHZcZmZwZ6aFaPaeawbHbjb/cZc3dSdseGeaegePdrc5b8bGaiaRaPaZakasa8bTcIdqfahKiijYjjjSjFi+i/jGjQjhj5kRkqlHlWldlflZlOkxkLjnjEiuiqiti4jFjTjlj1kIkakpk6lKlXlglgldlTlBk0kpkhkfkjkylBlElFk5kfkMj8jwjojhjVkKgqeUdJc3c6dCc9cRbOZ7YcXAVpUbThTLTkU7XRaZd/hplLojrgt2vZwLwHvdust3tCsYr7rirUrWrir2sPslstsKqyoZkzgZbjWuSVOsMMLMLqNiQ0VDZWdSghiejHizhxgWe/eBdqd5ewgJiFk1oArCtovEvIt7roomk8g9c/ZXWZUNS4SfS9UNWHYNaNb4c+dldrdQcZbCZTXfV6U5UmVGWeYsble5iYlnoHporztVs6qenekLEyFxGWG5I4MKQbViaZeGhBjclVm0oJpPqDqrq9q1qTphorn2nNnNohq4tiwIxzyAxMv3uUs2rvrCqpqRpRnYlPjpjalFoArNt/wGxcySywygxZvMr6n5jygCcsaHYPWvWLXAYxa6czd6eLeDeEebfshsjhk6lflBj7ivhrg5gYf6fce8eYd3dedMdDc8c4c3c8dKdqe3g1jPlqnWnqmgkbh3fFcJZDVwSMN8JXFhCQAIAAA5CHDbEqHBGDEbEFD2DxDzD8EHEaE3FbGIG6HuIdJHJsKOKyLeMTNWOnQDRrTbVMW4YlaUcHeEgJiTkdmhocqMr2tevGwtyGzKzzz6zqzOypyGxsxgxhx1yhzZ0d1z3Q416g8J9o+0/o///6/j/D+i+C9h848H7T6d5s5C4S3a2Y1Gzjx6wKuVsgqso3m+lAi/g7e4c8bHZaXzWSU0TZSDQwPkOgNjMuMALXKzKSJ7JtJjJZJIIsIGHmHZHaHBk+jiiQhXgff5f1gWhLiPjTj/kQkCjRiCgcekcgaeYoXQWfWeXPYoahcwfMhoj2lqm3nWnFmLkui5g9fEdbcLbXbDbRcFdafFg4ifjlj/jiiRgXd+bdZJXOV6VTVZWJXXY5ajcFdTeGeVd8dAbiZ0YIWrVwViWDXQZDbRdqgDiMj6lGlqlkk4jsiIgYesdScYcFccdYeygiigkmmsoqqTrcr8rvq4phoDmzl8lrl5mRmpm1mpmQl1lH'],
    run: [65, 5.961, 2.841, 'kajWkNjfg4cOb3bWXCUUVAUuU3TRQ6VtdhgKidlzm/lDjah5f/ggikfqZoXZZlcnd3ZaULTsUIX4bXkHswxPyKv4tPq4qblScZYbbff2gpgxiSkWmniIhLl6oKnIlJkojWYIUcWob0igl8mWl9jidfbaa9dakZptrruew/uSoagRbccvgaj2oLr+qQh5aWWRVAXmcllsyJxdvBnrczSnL3OgVHdPgPhegUbHYBY0YeaLknvJtKsnqRhgYrRZOeSJX2X3QLQXQ5RbTbafhAmim8mhmMmCmLkBhGgzhofIW2TQWidYgTjopow1y60j2l1GxNujs5nti1mFrUqCgDbYeqf0hin4pSpipruPvApik4lSinbHYOZHX2LNAAA4IOIBKWQDQXfldubRXgTEOoKmHkFAC4BlAdAABSDzG/K3O7R9TxVPWtYOZ+cLe5hljvmDowq7sYt6vdw4yc0Y294k4W4x5a4U3M2IzVvcruo4m1lFkCkFkdkylWmAl6kaiuh7gxfxfpdunAsMtUqrl2gRaHW7X5ZoeOkFk0jOhibrWdVZV4ZVganVsturtOoLfbbFZra9iLpUxGzsueo4dzSdN2NfUtcuhzjNfKZfSfRNUCWudBkmnkmnl1g3ZWXGW5YqeninlynHsM'],
    ride: [161, 5.635, 3.861, 'iDiEiDhjg+gkgegFfkfFeqeYeaeSeDdqdfdBdRdVdNdFc+dFc/cvcfcBbQafZvaObUcVcIb4byb8cTeQg3i3j0i2iDg8g6glgBfuf8gagDf6fifffkgyickLmTlBj0ilgrfCdxdIcWbNawadbCaraEbTcQcec/doeXeke+ele/e9e3fJfFfOf2f5fvfjfifpfgfnfPfHe1fBfNfvgVhDhHhchuh0hyhkhOgvgRf3gCgjhIiHiUjAjDjqjWjPjokbkulFlUlNlPlWk5kgj4jxjhi8iWh9h6h8hwiIiFiEh1hih0hRhFg1gngeghgkgmhSiCbWbZbdbsbRcrdud+d8eZgAhdh6h4hrhmiKjdk4mImPmOl7lVkLiwiFihjdmGqEucyMz30p0FyXvXrxm3iOdibDZ/bHfdl9qrtqvIwDw+xAweuwsto5k7hvd5cSb1dUhUoFuP0V3/576b6X3LywuprFoUnqnCmRmImdmHmTnPpRqurDr5sQsjr0p7nzm1lZkOjrj1kOkgkkkhkbkHjiihgSdhcGa7ZoZAZKbld7d3d4eCd0cuaqZHWfUYQyLlJ8JzKTLUM3N8OCOzPJPiP8Q2RFRKQ8PWNfJ2GHDrCuBZAAAqERIfMwRFVhYGaVcXcfb0bPd+d9eAdhdNcOcCc2czcecIcWc1dRdheDeUeCdxdRdgdvd9eFebeYejexe7e3eSegeke3eVd2c4cGcIb+cnd0e/e5eZeLeqese0eoeIeLeFeVdXdPcGcFcncwcncsdeeZesekfMfnfie+e8fPgfg3gRfIfngjg8hMhuh/iOiCiEhjhahmhzhshIhYhvhmhBhQiTi5ifh8iGiaiLhdhahlhXgXftfrf/f9gAheiUisjSkXlvl2mkmck/isjQjgjMj5kXlKlIlallmSmildlBlBlYlWktkBjChAe8didbdMczc/dxeYfgfZfEeufaeyd6c/eAjpl8lxkTj4jxkFkxkrkpkkkpk4lXlpl/lrlOlvlgljlolWkqjyiFgxf8esdicZcYchd5fEhTj3mBn+ompNpGn2lWigf8eedQdUdbdzfkh4lSm5qytlwcyuzvzlyHvTsMpOnBlEjPiCg+hPh1jfllnMoQp/rtsotBtBsMrKpLn8mLkhjUiUh6hliCiBh2hmiLjIj+kTk+l7nDnyn/opo+omnymPk8jTg2daaqX0WSViU3WDXZZnbRcacmdMdAbnaoYPWISjPqLxIjGFDLCVCRDUEVFmIYLrOiQySoUIVSVMU4T8TNUxVjV+XFZzbXdcftjwZXYvZJZXZ2abaDZ2aiced+eOeFdxd9fbhdjckXlMlhkRiZgKekdfeSf1iamfrDvfynzvzDxUuJpukpe5ZcWQUmXidAkWpwuYw6ySzVyxyGvkuLrDoCj/f1dbcofajmpxv72Q7K+j///l8d39yzt2qopLocoDovpMoxp1rjuSwKxlyaxewiuNrIobmKj/ioiOjakQlPlwmFmDlAjGgNdEZyXbV+UkUiVxYIaqbub/b4bTY6WQUMRBPMMqKIIoIEIhJDJbKyMUOnQjS4T7VgVtVnU3S2RXOlMLKeIzG3FhHLI9L/O8S6WxaRdRe0dpcabcZY'],
  };
})();
