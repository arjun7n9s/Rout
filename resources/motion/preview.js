// Rout's half inside a film's preview. The film is sealed off, so when the person points at the picture, this says what
// is there: what it is, which file it's in and how to find it again. It reads the page and changes nothing.
(() => {
  // Pictures a script makes ask for themselves like those in the page do (serve.ts), or no canvas could show them.
  const create = Document.prototype.createElement;
  Document.prototype.createElement = function (name, ...more) {
    const made = create.call(this, name, ...more);
    if (/^(img|video)$/i.test(name)) {
      made.crossOrigin = 'anonymous';
    }
    return made;
  };
  window.Image = class extends window.Image {
    constructor(...size) {
      super(...size);
      this.crossOrigin = 'anonymous';
    }
  };

  const OWN = '.kit-w, .kit-l, .kit-mask, .kit-marker, .kit-marked > span, .kit-chrome > span, .kit-chrome, .word, .now, .sheet, .edge, .inside, tspan, b, i, em, strong, span, small, a';
  const cut = (text, length) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text);
  const nice = (name) => name.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();

  /** The words of an element, once: metal type is several copies of them. */
  const wordsOf = (node) => {
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, (text) => (text.parentElement?.closest('[aria-hidden="true"], script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    let words = '';
    while (walk.nextNode()) {
      words += walk.currentNode.nodeValue;
    }
    return words.replace(/\s+/g, ' ').trim();
  };

  const seen = (node) => {
    for (let at = node; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.06) {
        return false;
      }
    }
    return true;
  };

  const clipOf = (node) => {
    let clip = null;
    const main = document.querySelector('[data-composition-id]');
    for (let at = node; at && at !== main; at = at.parentElement) {
      if (at.parentElement === main) {
        clip = at;
      }
    }
    return clip;
  };

  const selectorOf = (node, inside) => {
    const parts = [];
    for (let at = node; at && at !== inside && at !== document.body; at = at.parentElement) {
      if (at.id) {
        parts.unshift(`#${CSS.escape(at.id)}`);
        break;
      }
      const same = [...(at.parentElement?.children ?? [])].filter((other) => other.tagName === at.tagName);
      parts.unshift(`${at.tagName.toLowerCase()}${same.length > 1 ? `:nth-of-type(${same.indexOf(at) + 1})` : ''}`);
    }
    return parts.join(' > ');
  };

  /** What someone would call the thing at this point. */
  const at = (x, y) => {
    const frame = { width: innerWidth, height: innerHeight };
    let ground = null;
    for (const hit of document.elementsFromPoint(x, y)) {
      if (hit === document.documentElement || hit === document.body || !seen(hit)) {
        continue;
      }
      ground ??= hit;
      let node = hit.closest('svg') ?? hit;
      // Letters belong to words, words to their line.
      while (node.matches(OWN) && node.parentElement && !node.id) {
        node = node.parentElement;
      }
      const box = node.getBoundingClientRect();
      const media = /^(img|video|canvas|svg)$/i.test(node.tagName);
      const words = media ? '' : wordsOf(node);
      const style = getComputedStyle(node);
      const painted = style.backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)|transparent/.test(style.backgroundColor);
      const whole = box.width * box.height > frame.width * frame.height * 0.9;
      const own = [...node.childNodes].some((child) => child.nodeType === 3 && child.nodeValue.trim()) || node.querySelector(':scope > .kit-w, :scope > .kit-mask, :scope > .kit-chrome, :scope > br');
      if (media || (words && own) || (painted && !whole)) {
        return describe(node, box, words, media);
      }
    }
    return ground ? describe(clipOf(ground) ?? ground, { x: 0, y: 0, left: 0, top: 0, right: frame.width, bottom: frame.height }, '', false, true) : null;
  };

  const describe = (node, box, words, media, scene = false) => {
    const clip = clipOf(node);
    const tag = node.tagName.toLowerCase();
    // A studio is a canvas while it is drawn live, and a film of itself once it was drawn in full. In the scene's file it is
    // the box around that.
    const studio = /^(canvas|video)$/.test(tag) && node.parentElement?.matches('.kit-stage');
    const own = studio ? node.parentElement : node;
    const src = studio ? '' : (node.getAttribute('src') ?? '');
    const label = scene
      ? `the whole scene${clip ? ` “${nice(clip.id)}”` : ''}`
      : words
        ? `“${cut(words, 46)}”`
        : media && src
          ? `${tag === 'video' ? 'the clip' : 'the picture'} ${nice(decodeURIComponent(src))}`
          : tag === 'svg'
            ? 'the drawing'
            : tag === 'canvas' || studio
              ? 'the picture'
              : node.id
                ? nice(node.id.replace(/^[a-z0-9]+-(?=[a-z])/i, ''))
                : 'this shape';
    const left = Math.max(0, box.left);
    const top = Math.max(0, box.top);
    return {
      selector: selectorOf(own, null) || `#${clip?.id ?? 'root'}`,
      label,
      ...(words ? { text: cut(words, 400) } : {}),
      ...(own.id ? { id: own.id } : {}),
      ...(clip?.id ? { clip: clip.id } : {}),
      file: clip?.getAttribute('data-composition-src') || clip?.getAttribute('data-composition-file') || 'index.html',
      box: { x: left, y: top, width: Math.max(4, Math.min(innerWidth, box.right) - left), height: Math.max(4, Math.min(innerHeight, box.bottom) - top) },
    };
  };

  addEventListener('message', (event) => {
    const ask = event.data;
    if (event.source === parent && ask?.rout === 'settled') {
      // The frame it was sent to is in the picture once every video that's on has it.
      const until = performance.now() + 2400;
      const main = document.querySelector('[data-composition-id]')?.dataset.compositionId;
      const wait = () => {
        const film = window.__timelines?.[main];
        const late =
          (film && Math.abs(film.time() - ask.time) > 0.05) ||
          [...document.querySelectorAll('video')].some((video) => (video.seeking || video.readyState < 2) && getComputedStyle(video).visibility !== 'hidden' && getComputedStyle(video).display !== 'none');
        if (late && performance.now() < until) {
          setTimeout(wait, 30);
        } else {
          requestAnimationFrame(() => requestAnimationFrame(() => parent.postMessage({ rout: 'settled' }, '*')));
        }
      };
      setTimeout(wait, 60);
      return;
    }
    if (event.source === parent && ask?.rout === 'try') {
      window.kit?.shots?.try?.(ask.id, ask.plan);
      return;
    }
    if (event.source !== parent || ask?.rout !== 'at') {
      return;
    }
    let target = null;
    try {
      target = at(ask.x, ask.y);
    } catch {
      // The film is changing this instant.
    }
    parent.postMessage({ rout: 'found', id: ask.id, target }, '*');
  });
})();
