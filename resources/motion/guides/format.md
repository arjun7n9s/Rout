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
- **Where somebody speaks, times are words.** `const at = kit.said;` then `at('cut it open')` is the moment these words begin, in this scene's seconds (`at('open', { end: true })` when they are over, `{ nth: 2 }` the second time). `scene` with says: "And let's cut … a chip" puts the scene under those words and makes it as long as they are. When the voice is recorded again or moved, every picture goes along. Write a number only for what hangs on a picture: 0.15 s after it has opened.
- A `fromTo` shows its from-state from the first frame on. That hides entrances, as wanted. For a second `fromTo` on the same thing give `immediateRender: false`.
- Frames are drawn in any order, several at once, and the person winds the film back and forth. So a frame may depend on its time and on nothing else: give a movement both its ends, don't let two movements of one property overlap, count nothing in callbacks. `scene` and `check` play every scene forwards and backwards and name what isn't the same.
- Animate transforms, opacity, filter, clip-path. Not left, top, width. What GSAP moves has no CSS `transform` of its own (use `translate`, `rotate`, `scale` properties, or a wrapper).
- Scenes on the timeline may overlap: the later one lies on top. For a move from one to the next, let them overlap by its length and animate the new one's root in (it needs its own edge or cover), or put both worlds in one scene and use `kit.cut`.
- Addresses are written from the film's folder: `assets/plane.webp`, in scenes too.
- Footage in a scene: `<video id="deep-sea" src="assets/sea.mp4" muted playsinline data-start="0" data-duration="4" data-media-start="2.5" data-track-index="1">` with its times in the scene's seconds. `data-playback-rate="1.5"` for a constant speed; for ramps make a new file with `footage`. Never tween a timed video: wrap it, move the wrapper.
- Sound belongs on the film's timeline (`timeline`, `sound` with `at`), not in scenes.
- Clips on the film's own timeline can have a camera, a look and a way to come in, set with `timeline` (shot, join), by you or by the person. It's in their `data-shot`, and `kit.shots()` at the end of index.html plays it: leave both alone when you write into that page. Scenes can be joined the same way.
- Fast moves get a shutter's blur by themselves (`data-motion-blur` on the film's root): move things with the timeline (x, y, rotation, scale), not from a callback. `data-motion-blur="off"` on an element keeps it sharp.
- What is covered, overlaps or runs out of the frame on purpose says so, or `check` complains: `data-layout-allow-occlusion`, `data-layout-allow-overlap`, `data-layout-allow-overflow` on it.
- A technique from `craft` is such a scene already: `scene` with from, and changes. Its own pictures are examples (assets/example-…), put yours in.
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
- `kit.speak(tl, '#talk', [[['you', 0.1], ['already', 0.3], ['know', 0.5, 'big'], ['that', 0.8]], …], { x, y, align, size, big })` small words that line up on the voice and one big one that comes up under them. 'alone' instead of 'big' wipes the small ones out first; mode 'light' shows the whole line and lights it up word by word.
- `kit.fit('#word', { x: 56, y: 60 })` stretches a word until its letters touch the edges of the frame or of a box.
- `kit.onto('#words', '#photo', corners, 'lighter', { much, soft })` lays words, a film, a poster onto a wall, a table, a road, a screen in a picture. corners: four [x, y] in percent of the picture, from the top left one round. 'lighter' and 'darker' paint the surface itself, so its texture and light stay; 'shines' for signs; 'plain' for screens. Animate what is inside.
- `kit.chrome('#t', { glow: '#2f6bff', side: '#111' })` big metal type; returns its words to throw in: `kit.enter(tl, kit.chrome('#t'), 1, 'slam', { by: 'whole' })`. `kit.shine(tl, '#t', 1.6)` light over it.
- class `kit-neon` (with `--neon: #38e05a`) type as a glowing line. `kit.count(tl, what, at, { from, to, seconds, format })`. `kit.split(what, 'letters')`.

Hand
- `kit.ink(what, kind, { color, width, from })` underline, circle, box, cross, strike, arrow; draw it: `kit.draw(tl, kit.ink('#word', 'circle'), 1.2)`. `kit.draw` works on any SVG line.
- `kit.marker(tl, what, at, { color })` a highlighter. `kit.paper(what, { tear: 'top bottom', color })` torn paper. `kit.tape(what)`.

Things
- `kit.put(tl, what, at, { from, tilt, each })` lands like something put down by hand: above, below, left, right, front.
- `kit.shot(tl, '#box', { … })` plays a painted shot or a photo: camera, poses, lights, focus, air. Guide shots has all of it.
- `const hand = kit.frames(tl, 12)` a timeline that plays 12 pictures a second: put the moves of paper and cutouts on it, camera and type on tl. `kit.boil(tl, what, { rough, rate })` edges cut by hand that change a little six times a second.
- `kit.many('#bird', 9, { dx: 130, scale: 0.92, fade: 0.85 })` copies in a line, or `{ ring: 400 }` round where it stands. Returns them, the real one first, to bring in one after the other. `kit.mirror('#photo', { parts: 8 })` folds a picture into a kaleidoscope.
- `kit.shatter(tl, '#wall', at, { x, y, pieces, power })` cracks run out from there and it falls apart. `kit.stretch(tl, '#who', at, { side: 'left', line: 34 })` pulls one line of its pixels out to the edge of the frame. Both put the thing on a sheet of its own; move its parent if it has to move as well.
- `kit.follow(tl, '#label', 'car', { on: '#clip', x, y, near })` sticks to something in a video, once `track` has found its path. `kit.bump(tl, what, [times])` a nudge on beats. `kit.sway` only for things that really hang or float.
- `kit.burst(host, kind, { x, y, size, color })` a splash, star or rays behind something. `kit.ring(host, 'words', { x, y, radius })` words running round in a circle; turn what it returns.
- `kit.board(what, kind)` cork, chalk, desk, concrete, blueprint. `kit.pin(what)` a pin on a photo. Class `kit-photo` a print with a white edge, `kit-sticker` a cutout's shadow, `kit-print` a printed black and white.
- `kit.window(what, { url, dark })` a browser window around a screenshot. `kit.cursor(tl, host, { x, y })` with `.to(at, x, y)`, `.over(at, what, part)` and `.click(at, what)`. `.trace('#take', path, { start, rate, looks })` goes where somebody's hand went over a recording and presses where it was pressed.
- A part of a screenshot is four numbers in percent of it, [x, y, width, height]. `look` with file and words says them: “New folder” [44.1, 60.2, 6.3, 2.8]. Make the part a little larger than the words, so that the whole button or answer is in it. Give the picture a width and a height in its style.
- `const answer = kit.lift(tl, '#app img', [21, 16, 24, 8], 1.5, { x: 960, y: 480, width: 1300, lean: [3, -9] })` takes that part out of the screen and holds it up, large and sharp, while the screen behind gets dark and soft. `answer.move(at, { x, y, width, lean })`, `answer.back(at)`. This is how an interface is shown: what counts, big, and where it comes from.

Light and colour
- `kit.tone('#clip', 'ember', { contrast: 0.7, light: 0 })` one scale of colours by lightness, over photos, footage, whole layers: ember, gold, red, blue, ice, heat, negative, ghost, mono, or your own list from dark to light. A word laid on with `mix-blend-mode: multiply` in a colour from the middle of the scale stands behind dark figures by itself.
- `kit.flash(tl, '#shot', [1.2, 1.8], 'negative')` two pictures inside out, on a beat. Also 'ghost' and 'burn'.
- `kit.tiles(tl, '#photo', at, { columns, rows, first })` it arrives in blocks. first: 'negative', 'burn', 'white' or flat colours that turn over.
- `const one = kit.only(tl, '#crowd', [66, 33, 9, 18], at, { how: 'negative', dim, blur })` that part stays, the rest steps back. `one.to(at, part)`, `one.back(at)`.
- `const heat = kit.aura(tl, '#word', at, { size: 60, tones: 'ember' })` heat that comes off type or a cutout. `heat.to(at, { size, much, seconds })`.

Space
- `const cam = kit.camera(tl, '#world', { x, y, zoom, turn })`, then `cam.to(at, { x, y, zoom, turn, seconds, ease })`, `cam.at('#thing', at, { zoom })` or `cam.at('#app img', at, { part: [21, 16, 24, 8], fill: 0.8 })`, `cam.drift(at, seconds)`, `cam.shake(at, power)`. The world can be as big as you like. `cam.behind(kit.stars('#root'))` puts dust behind it that moves by its distance; anything with `data-depth` can go there.
- `kit.parallax(tl, '.layer', at, seconds, { x })` layers by `data-depth`. For a camera through a still photo: `depth`, then `kit.shot`. `kit.floor(host, 'checker' | 'grid')`.
- `kit.punch(tl, what, at, { zoom, x, y, how })` a step closer on footage.
- `kit.cut(tl, '#one', '#two', at, how, { dir, x, y, color, seconds })` whip, zoom, iris, push, flash, blot (ink), burn (light eats the film), panels, glitch, slash (a blade cuts the picture in two, { x, y, turn }), blocks, column (inside out where it passes), negative (one beat), focus: between two layers of one scene. `kit.glitch(tl, what, at)` for a hit in between.
- `kit.tour(tl, cam, '#take', steps, { start, rate, near })` the camera of a good screen recording, by itself: in shortly before a click, along to what comes of it, back when nothing happens. steps are what `capture` with steps says about its film. The recording lies in the world of `cam`, in a frame of its own. A page Rout used has the pointer in it already, a window the person used has not. For either, `scene` with from: "assets/….mp4" makes the whole scene.
- `kit.place(node, '#root')` where something lies: x, y, width, height. `kit.part('#app img', [21, 16, 24, 8], '#root')` where a part of a picture does.
- `kit.grain(tl, '#root', seconds)` last, over everything. Class `kit-vignette`.

## What the engine draws
As a current Chrome does: grid, flex, 3D transforms, blend modes, masks, clip-path, backdrop-filter, SVG with filters, text on paths, canvas, WebGL, three.js, Lottie, video with transparency. No fetch, no timers, no network. `look` shows the truth: if it looks right there, it is right in the file.
