// Rout's motion kit: small moves that are hard to get right from nothing. Every one adds to a GSAP timeline at a time you
// give, in seconds, and is the same on every render. Times are the scene's own. Read it, use it, change it.
//
// A scene starts with   const kit = window.kit(document);   so that '#root' and '.card' mean its own.
(() => {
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

  /** Noise as a picture: paper fibres, film grain. */
  const noise = (frequency, contrast, seed, size = 420) => `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="3" seed="${seed}" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${contrast} 0 0 0 ${-contrast * 0.42}"/></filter><rect width="${size}" height="${size}" filter="url(#n)"/></svg>`,
  )}")`;

  /** Bends pictures over a net of points, on the graphics card. One canvas does it for every puppet of the film. */
  let loom = null;
  const strings = (key, image, width, height, edge, places, values) => {
    if (!loom) {
      const face = document.createElement('canvas');
      const gl = face.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: true, antialias: true });
      const shader = (type, source) => {
        const made = gl.createShader(type);
        gl.shaderSource(made, source);
        gl.compileShader(made);
        return made;
      };
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, `attribute vec2 p;varying vec2 v;uniform vec2 size;uniform float edge;uniform vec3 pin[8];uniform vec2 joint[8];uniform vec4 pull[8];
        void main(){
          vec2 at=p*size;vec2 sum=vec2(0.);float all=0.;
          for(int i=0;i<8;i++){
            if(pin[i].z<=0.)continue;
            vec2 c=pin[i].xy*size;vec2 d=at-c;float r=pin[i].z*size.y;
            float q=dot(d,d)/(r*r);float w=1./(1.+q*q*q);
            float a=radians(pull[i].z);
            vec2 j=joint[i]*size;vec2 to=j+mat2(cos(a),sin(a),-sin(a),cos(a))*(at-j)*pull[i].w+pull[i].xy*size.y;
            sum+=w*(to-at);all+=w;
          }
          at+=sum/max(1.,all);
          vec2 q=(at/size+edge)/(1.+edge*2.);
          v=p;gl_Position=vec4(q.x*2.-1.,1.-q.y*2.,0.,1.);
        }`));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D face;void main(){gl_FragColor=texture2D(face,v);}'));
      gl.linkProgram(program);
      gl.useProgram(program);
      const [across, down] = [44, 44];
      const points = [];
      for (let y = 0; y < down; y++) {
        for (let x = 0; x < across; x++) {
          const [l, t, r, b] = [x / across, y / down, (x + 1) / across, (y + 1) / down];
          points.push(l, t, r, t, l, b, r, t, r, b, l, b);
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
      const slot = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      loom = { face, gl, count: points.length / 2, at: (name) => gl.getUniformLocation(program, name) };
    }
    const { face, gl, count, at } = loom;
    if (face.width < width || face.height < height) {
      face.width = Math.max(face.width, width);
      face.height = Math.max(face.height, height);
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!key.texture) {
      key.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, key.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) {
        gl.texParameteri(gl.TEXTURE_2D, name, value);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, key.texture);
    const pins = new Float32Array(24);
    const joints = new Float32Array(16);
    const pulls = new Float32Array(32);
    places.forEach(([x, y, reach = 18, jx = x, jy = y], i) => {
      pins.set([x / 100, y / 100, reach / 100], i * 3);
      joints.set([jx / 100, jy / 100], i * 2);
      pulls.set([values[i * 4] / 100, values[i * 4 + 1] / 100, values[i * 4 + 2], values[i * 4 + 3]], i * 4);
    });
    gl.uniform2f(at('size'), image.naturalWidth, image.naturalHeight);
    gl.uniform1f(at('edge'), edge);
    gl.uniform3fv(at('pin'), pins);
    gl.uniform2fv(at('joint'), joints);
    gl.uniform4fv(at('pull'), pulls);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    return face;
  };

  const make = (page) => {
  const all = (what) => {
    const found = typeof what === 'string' ? [...page.querySelectorAll(what)] : what?.nodeType ? [what] : [...(what ?? [])];
    if (!found.length) throw new Error(`kit: there is no ${typeof what === 'string' ? what : 'element'} in this scene`);
    return found;
  };
  const one = (what) => all(what)[0];
  const kit = {
    dice,
    noise,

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
        return parts;
      });
    },

    /**
     * Type arrives. how: 'rise' out of a mask, 'blur' into focus, 'slam' down big, 'drop' from above with weight,
     * 'type' as on a keyboard, 'pop' one by one, 'slide' from the side, 'flip' on a hinge. Returns the end time.
     */
    enter(tl, what, at, how = 'rise', { by, each, seconds, from = 'start' } = {}) {
      const plans = {
        rise: { by: 'words', each: 0.055, seconds: 0.62, ease: 'expo.out', mask: true, start: { yPercent: 118, rotation: 4 }, end: { yPercent: 0, rotation: 0 } },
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
      tl.fromTo(parts, plan.start, { ...plan.end, duration: length, ease: plan.ease, stagger: { each: step, from } }, at);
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
        tl.fromTo(node, { opacity: 0, ...ways[from], rotation: lean + (from === 'left' ? -14 : from === 'right' ? 14 : 9) }, { opacity: 1, x: 0, y: 0, scale: 1, rotation: lean, duration: seconds, ease: 'power4.out' }, at + i * each);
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
        tl.fromTo(path, { strokeDashoffset: 100.5, opacity: 0 }, { strokeDashoffset: 0, opacity: 1, duration: seconds, ease, autoRound: false }, at + i * each);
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
     * cam.to(at, { x, y, zoom, turn, seconds, ease }): x and y are the point of the world to look at.
     * cam.at(node, more) looks at an element. cam.drift(at, seconds, by) never quite stands still. cam.shake(at, power).
     */
    camera(tl, world, { width = 1920, height = 1080, x = width / 2, y = height / 2, zoom = 1, turn = 0 } = {}) {
      const node = one(world);
      const now = { x, y, zoom, turn, dx: 0, dy: 0, breathe: 1 };
      const first = { ...now };
      const far = [];
      node.style.transformOrigin = '0 0';
      const set = () => {
        const scale = now.zoom * now.breathe;
        node.style.transform = `translate(${width / 2 + now.dx}px, ${height / 2 + now.dy}px) rotate(${now.turn}deg) scale(${scale}) translate(${-now.x}px, ${-now.y}px)`;
        for (const { layer, depth, tile } of far) {
          const size = 1 + (scale - 1) * depth;
          const left = width / 2 + (now.dx - now.x * size) * depth;
          const top = height / 2 + (now.dy - now.y * size) * depth;
          if (tile) {
            layer.style.backgroundSize = `${px(tile * size)}px`;
            layer.style.backgroundPosition = `${px(left)}px ${px(top)}px`;
          } else {
            layer.style.transform = `translate(${px((now.dx - (now.x - first.x)) * depth)}px, ${px((now.dy - (now.y - first.y)) * depth)}px) scale(${size})`;
          }
        }
      };
      set();
      // A paused timeline draws its first frame before any tween has begun.
      tl.fromTo(now, { ...first }, { ...first, duration: 0.001, onUpdate: set }, 0);
      const cam = {
        /** Layers outside the world that move less the further away they are: data-depth 0 stands still, 1 moves with it. */
        behind(what) {
          far.push(...all(what).map((layer) => ({ layer, depth: Number(layer.dataset.depth ?? 0.3), tile: Number(layer.dataset.tile ?? 0) })));
          set();
          return cam;
        },
        to(at, { seconds = 0.9, ease = 'expo.inOut', ...where }) {
          tl.to(now, { ...where, duration: seconds, ease, onUpdate: set, overwrite: false }, at);
          return at + seconds;
        },
        at(what, at, { zoom: closer, ...more } = {}) {
          const box = place(one(what), node);
          const fit = Math.min((width * 0.72) / box.width, (height * 0.72) / box.height);
          return cam.to(at, { x: box.x + box.width / 2, y: box.y + box.height / 2, zoom: closer ?? fit, ...more });
        },
        drift(at, seconds, by = 0.03) {
          tl.to(now, { breathe: `+=${by}`, duration: seconds, ease: 'none', onUpdate: set }, at);
          return at + seconds;
        },
        shake(at, power = 14, seconds = 0.42, seed = 9) {
          const chance = dice(seed * 17);
          const kicks = Array.from({ length: 9 }, () => [chance() * 2 - 1, chance() * 2 - 1]);
          const run = { t: 0 };
          tl.fromTo(run, { t: 0 }, { t: 1, duration: seconds, ease: 'none', onUpdate: () => {
            const i = Math.min(8, Math.floor(run.t * 9));
            const fade = (1 - run.t) ** 2;
            now.dx = run.t >= 1 ? 0 : kicks[i][0] * power * fade;
            now.dy = run.t >= 1 ? 0 : kicks[i][1] * power * fade;
            set();
          } }, at);
          return at + seconds;
        },
      };
      return cam;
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
     * Moves a camera through a still photo, using the depth picture the depth tool makes. canvas: a <canvas> with
     * width and height. photo and map: <img> elements that are loaded already (put them in the page, hidden).
     */
    depth(tl, canvas, photo, map, at, seconds, { x = 0.035, y = 0, zoom = 0.1, ease = 'sine.inOut' } = {}) {
      const node = one(canvas);
      const gl = node.getContext('webgl', { preserveDrawingBuffer: true, premultipliedAlpha: false });
      const shader = (type, source) => {
        const made = gl.createShader(type);
        gl.shaderSource(made, source);
        gl.compileShader(made);
        return made;
      };
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `precision highp float;varying vec2 v;uniform sampler2D photo,far;uniform vec2 move,fit;uniform float zoom;
        void main(){vec2 uv=(v-.5)*fit/zoom+.5;vec2 at=uv;
          for(int i=0;i<28;i++){float d=texture2D(far,at).r-.5;at=mix(at,uv-move*d,.35);}
          gl_FragColor=vec4(texture2D(photo,at).rgb,1.);}`));
      gl.linkProgram(program);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const p = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(p);
      gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      const [image, far] = [one(photo), one(map)];
      const load = (unit, name, source) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) {
          gl.texParameteri(gl.TEXTURE_2D, key, value);
        }
        gl.uniform1i(gl.getUniformLocation(program, name), unit);
      };
      const state = { t: 0 };
      let ready = false;
      const paint = () => {
        if (!ready) {
          if (!image.naturalWidth || !far.naturalWidth) return;
          load(0, 'photo', image);
          load(1, 'far', far);
          ready = true;
        }
        const photoShape = image.naturalWidth / image.naturalHeight;
        const shape = node.width / node.height;
        gl.viewport(0, 0, node.width, node.height);
        gl.uniform2f(gl.getUniformLocation(program, 'fit'), Math.min(1, shape / photoShape), Math.min(1, photoShape / shape));
        gl.uniform2f(gl.getUniformLocation(program, 'move'), x * (state.t * 2 - 1), y * (state.t * 2 - 1));
        gl.uniform1f(gl.getUniformLocation(program, 'zoom'), 1.06 + zoom * state.t);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      for (const source of [image, far]) source.addEventListener('load', paint);
      paint();
      tl.fromTo(state, { t: 0 }, { t: 1, duration: seconds, ease, onUpdate: paint }, at);
      return at + seconds;
    },

    /**
     * A painted figure that moves. Pins pull at it like strings on a puppet, and what is around them comes along:
     *   const man = kit.puppet('#deep-man', { head: [52, 14, 16, 52, 25], hand: [88, 31, 12, 80, 48] });
     * Each pin is the middle of a part, in percent of the picture's width and height; how far it reaches, in percent of
     * its height (18 if not given); and the joint it turns round, like a neck or an elbow (its own middle if not given).
     * x and y below are percent of the picture's height, turn is degrees, size 1 is as it is.
     *   man.to(tl, 'head', 1.2, { turn: -9, y: 1.5, seconds: 0.25 }) and back with { turn: 0, y: 0 }
     *   man.live(tl, 0, 6) it breathes and is never quite still; man.shake(tl, 'hand', 2, 0.8) it trembles
     *   man.wave(tl, 'hand', 3, { turn: 18, times: 3 }) there and back; man.talk(tl, 'jaw', [0.12, 0.48, …]) on word times
     * what is an <img> with an id. Move, tilt and scale it as before: the id goes with it.
     */
    puppet(what, pins) {
      const image = one(what);
      const names = Object.keys(pins).slice(0, 8);
      const places = names.map((name) => pins[name]);
      const now = Object.fromEntries(names.map((name) => [name, { x: 0, y: 0, turn: 0, size: 1, bx: 0, by: 0, bt: 0 }]));
      // The figure's place in the page is taken by a box that is called the same; there it may reach past its own edges.
      const box = document.createElement('div');
      box.id = image.id;
      box.className = image.className;
      box.style.cssText = image.style.cssText;
      image.removeAttribute('id');
      image.className = '';
      image.replaceWith(box);
      image.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;visibility:hidden';
      const edge = 0.3;
      const face = document.createElement('canvas');
      face.style.cssText = `position:absolute;left:${-edge * 100}%;top:${-edge * 100}%;width:${100 + edge * 200}%;height:${100 + edge * 200}%;pointer-events:none`;
      box.append(image, face);
      const pen = face.getContext('2d');
      const key = {};
      let last = '';
      const paint = () => {
        const [w, h] = [image.naturalWidth, image.naturalHeight];
        if (!w || !h) return;
        if (!face.dataset.ready) {
          box.style.aspectRatio = `${w} / ${h}`;
          face.width = Math.round(w * (1 + edge * 2));
          face.height = Math.round(h * (1 + edge * 2));
          face.dataset.ready = '1';
        }
        const values = names.flatMap((name) => {
          const pin = now[name];
          return [pin.x + pin.bx, pin.y + pin.by, pin.turn + pin.bt, pin.size];
        });
        const state = values.map((value) => value.toFixed(3)).join();
        if (state === last) return;
        last = state;
        pen.clearRect(0, 0, face.width, face.height);
        const drawn = strings(key, image, face.width, face.height, edge, places, values);
        pen.drawImage(drawn, 0, drawn.height - face.height, face.width, face.height, 0, 0, face.width, face.height);
      };
      image.addEventListener('load', paint);
      paint();
      const pin = (name) => {
        if (!now[name]) throw new Error(`This puppet has no pin called ${name}. It has ${names.join(', ')}.`);
        return now[name];
      };
      const wake = (tl) => {
        // The first frame of a paused timeline is drawn before any tween has begun.
        if (!key.awake) tl.fromTo(key, { awake: 1 }, { awake: 1, duration: 0.001, onUpdate: paint }, 0);
      };
      const man = {
        box,
        to(tl, name, at, { seconds = 0.35, ease = 'power3.out', ...where } = {}) {
          wake(tl);
          tl.to(pin(name), { ...where, duration: seconds, ease, onUpdate: paint }, at);
          return at + seconds;
        },
        wave(tl, name, at, { turn = 16, x = 0, y = 0, times = 3, seconds = 0.9 } = {}) {
          wake(tl);
          const run = { t: 0 };
          const own = pin(name);
          tl.fromTo(run, { t: 0 }, { t: 1, duration: seconds, ease: 'none', onUpdate: () => {
            const swing = Math.sin(run.t * Math.PI * 2 * times) * Math.sin(run.t * Math.PI) ** 0.5;
            Object.assign(own, { bt: turn * swing, bx: x * swing, by: y * swing });
            paint();
          } }, at);
          return at + seconds;
        },
        shake(tl, name, at, seconds = 0.8, { power = 1.2, seed = 5 } = {}) {
          wake(tl);
          const run = { t: 0 };
          const own = pin(name);
          const chance = dice(seed * 41 + 7);
          const kicks = Array.from({ length: Math.ceil(seconds * 24) + 1 }, () => [chance() * 2 - 1, chance() * 2 - 1, chance() * 2 - 1]);
          tl.fromTo(run, { t: 0 }, { t: 1, duration: seconds, ease: 'none', onUpdate: () => {
            const [dx, dy, dt] = kicks[Math.min(kicks.length - 1, Math.floor(run.t * kicks.length))];
            const force = run.t >= 1 ? 0 : power * Math.min(1, (1 - run.t) * 4);
            Object.assign(own, { bx: dx * force * 0.7, by: dy * force * 0.7, bt: dt * force * 2.4 });
            paint();
          } }, at);
          return at + seconds;
        },
        live(tl, at, seconds, { power = 1, seed = 3 } = {}) {
          wake(tl);
          const chance = dice(seed * 91 + 11);
          const own = names.map((name) => [now[name], chance() * 6.28, 0.8 + chance() * 0.5]);
          const run = { t: 0 };
          tl.fromTo(run, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: () => {
            for (const [one, phase, speed] of own) {
              one.by = Math.sin(run.t * 2.1 * speed + phase) * 0.55 * power;
              one.bx = Math.sin(run.t * 1.3 * speed + phase * 2) * 0.35 * power;
              one.bt = Math.sin(run.t * 1.7 * speed + phase * 3) * 1.5 * power;
            }
            paint();
          } }, at);
          return at + seconds;
        },
        /** Opens and closes with the words: once for each, or twice when there's time. */
        talk(tl, name, times, { open = 2.2 } = {}) {
          wake(tl);
          const own = pin(name);
          times.forEach((start, i) => {
            const room = Math.min(0.42, (times[i + 1] ?? start + 0.4) - start);
            const beats = room > 0.3 ? 2 : 1;
            for (let n = 0; n < beats; n++) {
              const step = room / beats;
              tl.to(own, { y: open * (n ? 0.65 : 1), duration: step * 0.4, ease: 'sine.out', onUpdate: paint }, start + n * step);
              tl.to(own, { y: 0, duration: step * 0.5, ease: 'sine.in', onUpdate: paint }, start + n * step + step * 0.42);
            }
          });
          return (times.at(-1) ?? 0) + 0.4;
        },
      };
      return man;
    },

    /**
     * Dust in empty space, at three distances. Put it behind the world and give it to the camera:
     * cam.behind(kit.stars('#scene')). It goes on for ever in every direction.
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
        layer.dataset.tile = tile;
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
    floor(host, kind = 'checker', { horizon = 0.56, tile = 220, colors = ['#e9e9ee', '#0a0a0d'], line = '#3b7dff', height = 1080 } = {}) {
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
        const [left = '0px', top = '0px'] = (getComputedStyle(node).translate || 'none').replace('none', '').split(' ').filter(Boolean);
        const [late, long] = [chance() * Math.PI * 2, every * (0.85 + chance() * 0.3)];
        const state = { t: 0 };
        tl.fromTo(state, { t: 0 }, { t: seconds, duration: seconds, ease: 'none', onUpdate: () => {
          const wave = (state.t / long) * Math.PI * 2;
          const grow = Math.min(1, state.t / 0.6, (seconds - state.t) / 0.4);
          node.style.translate = `${left} calc(${top} + ${px(Math.sin(wave + late) * y * grow)}px)`;
          node.style.rotate = `${Math.round(Math.sin(wave * 0.8 + late * 1.7) * turn * grow * 100) / 100}deg`;
        } }, at);
      });
      return at + seconds;
    },

    /** A step closer on footage or a photo, on a word or a cut: how: 'cut' jumps, 'push' glides, 'snap' does it fast. */
    punch(tl, what, at, { zoom = 1.2, x = 50, y = 42, how = 'snap', seconds } = {}) {
      const time = seconds ?? { cut: 0.001, snap: 0.22, push: 1.6 }[how];
      tl.to(all(what), { scale: zoom, transformOrigin: `${x}% ${y}%`, duration: time, ease: how === 'push' ? 'sine.inOut' : 'power4.out' }, at);
      return at + time;
    },

    /**
     * A mouse pointer that moves like a hand does and clicks. const mouse = kit.cursor(tl, '#scene', { x: 1500, y: 980 });
     * mouse.to(0.4, 820, 460); mouse.click(1.1, '#button'). Each returns its end time.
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

    /** From one layer to the next. how: 'whip' (dir: left, right, up, down), 'zoom' through the middle, 'flash', 'iris' from a point, 'push', 'tear' in two. */
    cut(tl, out, into, at, how = 'whip', { dir = 'left', x = 960, y = 540, color = '#fff', seconds, width = 1920, height = 1080 } = {}) {
      const [a, b] = [one(out), one(into)];
      const side = dir === 'left' || dir === 'right';
      const sign = dir === 'left' || dir === 'up' ? -1 : 1;
      const axis = side ? 'x' : 'y';
      const reach = (side ? width : height) * sign;
      const show = (when) => {
        tl.fromTo(b, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.001, ease: 'none' }, when);
        return when;
      };
      if (how === 'whip') {
        // Both worlds hang side by side and the camera swings past the seam, fastest in the middle.
        const time = seconds ?? 0.42;
        tl.to(a, { [axis]: reach, duration: time, ease: 'power4.inOut' }, at);
        tl.fromTo(b, { [axis]: -reach }, { [axis]: 0, duration: time, ease: 'power4.inOut' }, show(at));
        for (const layer of [a, b]) {
          tl.fromTo(layer, { filter: 'blur(0px)' }, { filter: 'blur(26px)', duration: time / 2, ease: 'power3.in' }, at);
          tl.to(layer, { filter: 'blur(0px)', duration: time / 2, ease: 'power3.out' }, at + time / 2);
        }
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
        return at + time;
      }
      if (how === 'zoom') {
        const time = seconds ?? 0.5;
        tl.fromTo(a, { transformOrigin: `${x}px ${y}px` }, { scale: 3.4, filter: 'blur(14px)', duration: time / 2, ease: 'power3.in' }, at);
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time / 2);
        // The next world is a little too close when it appears, and settles. Coming in small would show its edges.
        tl.fromTo(b, { scale: 1.32, filter: 'blur(14px)' }, { scale: 1, filter: 'blur(0px)', duration: time * 0.9, ease: 'expo.out' }, show(at + time / 2));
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
        tl.to(a, { [axis]: reach, duration: time, ease: 'expo.inOut' }, at);
        tl.fromTo(b, { [axis]: -reach }, { [axis]: 0, duration: time, ease: 'expo.inOut' }, show(at));
        tl.to(a, { autoAlpha: 0, duration: 0.001 }, at + time);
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
  window.kit = Object.assign(make, make(document));
})();
