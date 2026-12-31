# format: how a scene is written, everything the kit can do, and what the engine draws. Read it before your first scene

## A scene
`compositions/deep.html`, whole:

```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: var(--ground); }
  #deep-world { position: absolute; inset: 0; }
  #deep-title { position: absolute; left: 160px; top: 380px; margin: 0; font: 400 220px/.95 var(--display); }
</style>
<div id="root" data-composition-id="deep" data-width="1920" data-height="1080" data-duration="4">
  <div id="deep-world"><h1 id="deep-title">Forty metres down</h1></div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  kit.enter(tl, '#deep-title', 0.3, 'rise');
  window.__timelines['deep'] = tl;
})();
</script>
</template>
```

Hand it to `scene`: name deep, html, start 0, duration 4. It comes back with pictures. To mend it, `scene` with changes: a piece of the text and what it becomes.

- One word names the scene in four places: its file, its `data-composition-id`, its place on the timeline, its `window.__timelines` key. Start other ids with it (`#deep-title`): ids are shared by the whole film.
- Everything goes inside `<template>`. Its root is `#root`, and gets its own background or the scenes below shine through.
- The script starts with `const kit = window.kit(document);` so that selectors mean this scene.
- Times are the scene's own, starting at 0. Everything visible is a function of the timeline. Use `fromTo`, not `from`, and place tweens at absolute seconds.
- A `fromTo` shows its from-state from the first frame on. That hides entrances, as wanted. For a second `fromTo` on the same thing give `immediateRender: false`.
- Animate transforms, opacity, filter, clip-path. Not left, top, width. What GSAP moves has no CSS `transform` of its own (use `translate`, `rotate`, `scale` properties, or a wrapper).
- Scenes on the timeline may overlap: the later one lies on top. For a move from one to the next, let them overlap by its length and animate the new one's root in (it needs its own edge or cover), or put both worlds in one scene and use `kit.cut`.
- Addresses are written from the film's folder: `assets/plane.webp`, in scenes too.
- Footage in a scene: `<video id="deep-sea" src="assets/sea.mp4" muted playsinline data-start="0" data-duration="4" data-media-start="2.5" data-track-index="1">` with its times in the scene's seconds. `data-playback-rate="1.5"` for a constant speed; for ramps make a new file with `footage`. Never tween a timed video: wrap it, move the wrapper.
- Sound belongs on the film's timeline (`timeline`, `sound` with `at`), not in scenes.
- Colours and fonts that repeat are variables in index.html's `:root`.

## Fonts
There already, by name: Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Playfair Display, EB Garamond, Poppins, Roboto, Open Sans, Lato, Space Mono, IBM Plex Mono, JetBrains Mono, Source Code Pro. Any other Google font: `get` with "font:Bebas Neue"; it's linked for you. For outlined type take a font with clean outlines (Archivo Black, League Gothic, Anton): the others show their overlaps.

## The kit
Every move takes the timeline first, then what, then when, and returns when it's over.

Type
- `kit.enter(tl, what, at, how, { by, each, seconds, from })` how: rise, blur, slam, drop, type, pop, slide, flip. by: 'words', 'letters' or 'whole'.
- `kit.leave(tl, what, at, how)` blur, up, down, shrink, cut. Shorter than it came.
- `kit.say(tl, what, times, how)` each word on the moment it's spoken: times is a list of starts.
- `kit.captions(tl, host, [['Water', 0.12], ['has', 0.48], …], { max: 4, upper: true })` spoken words, the current one marked. Style `.kit-caption`, `--now` is the mark's colour.
- `kit.chrome('#t', { glow: '#2f6bff', side: '#111' })` big metal type; returns its words to throw in: `kit.enter(tl, kit.chrome('#t'), 1, 'slam', { by: 'whole' })`. `kit.shine(tl, '#t', 1.6)` light over it.
- class `kit-neon` (with `--neon: #38e05a`) type as a glowing line. `kit.count(tl, what, at, { from, to, seconds, format })`. `kit.split(what, 'letters')`.

Hand
- `kit.ink(what, kind, { color, width, from })` underline, circle, box, cross, strike, arrow; draw it: `kit.draw(tl, kit.ink('#word', 'circle'), 1.2)`. `kit.draw` works on any SVG line.
- `kit.marker(tl, what, at, { color })` a highlighter. `kit.paper(what, { tear: 'top bottom', color })` torn paper. `kit.tape(what)`.

Things
- `kit.put(tl, what, at, { from, tilt, each })` lands like something put down by hand: above, below, left, right, front.
- `const man = kit.puppet('#deep-man', { head: [52, 14, 16, 52, 25], hand: [88, 31, 12, 80, 48] })` a painted figure that really moves, from one still picture. Each pin: the middle of a part in percent of the picture (x, y), how far it reaches (percent of the height), and the joint it turns round (a neck, an elbow, a shoulder). Read the numbers off the picture with `look` (file). Then `man.live(tl, 0, 6)` it breathes; `man.to(tl, 'head', 1.2, { turn: -9, y: 1.5, seconds: 0.25 })` a nod, a turn, a flinch; `man.wave(tl, 'hand', 2, { turn: 18, times: 3 })`; `man.shake(tl, 'hand', 3, 0.8)` trembling; `man.talk(tl, 'jaw', [word starts])` with a small pin on the chin. Turns up to 30 degrees look real. The `<img>` needs an id; move the whole thing as before.
- `kit.sway(tl, what, at, seconds)` a cutout that hangs in the air, stiff. `kit.bump(tl, what, [times])` a nudge on beats.
- `kit.burst(host, kind, { x, y, size, color })` a splash, star or rays behind something. `kit.ring(host, 'words', { x, y, radius })` words running round in a circle; turn what it returns.
- `kit.board(what, kind)` cork, chalk, desk, concrete, blueprint. `kit.pin(what)` a pin on a photo. Class `kit-photo` a print with a white edge, `kit-sticker` a cutout's shadow, `kit-print` a printed black and white.
- `kit.window(what, { url, dark })` a browser window around a screenshot. `kit.cursor(tl, host, { x, y })` with `.to(at, x, y)` and `.click(at, what)`.

Space
- `const cam = kit.camera(tl, '#world', { x, y, zoom, turn })`, then `cam.to(at, { x, y, zoom, turn, seconds, ease })`, `cam.at('#thing', at, { zoom })`, `cam.drift(at, seconds)`, `cam.shake(at, power)`. The world can be as big as you like. `cam.behind(kit.stars('#root'))` puts dust behind it that moves by its distance; anything with `data-depth` can go there.
- `kit.parallax(tl, '.layer', at, seconds, { x })` layers by `data-depth`. `kit.depth(tl, canvas, photo, map, at, seconds)` a camera through a still photo (`depth` makes the map). `kit.floor(host, 'checker' | 'grid')`.
- `kit.punch(tl, what, at, { zoom, x, y, how })` a step closer on footage.
- `kit.cut(tl, '#one', '#two', at, how, { dir, x, y })` whip, zoom, iris, push, flash: between two layers of one scene.
- `kit.grain(tl, '#root', seconds)` last, over everything. Class `kit-vignette`.

## What the engine draws
As a current Chrome does: grid, flex, 3D transforms, blend modes, masks, clip-path, backdrop-filter, SVG with filters, text on paths, canvas, WebGL, three.js, Lottie, video with transparency. No fetch, no timers, no network. `look` shows the truth: if it looks right there, it is right in the file.
