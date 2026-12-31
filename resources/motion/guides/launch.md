# launch: a product, an app, a feature, a website, in 15 to 45 seconds

## The idea
Not a list of features. One person's one problem, one move of the product, one result. Find the moment where people say "oh" and build everything towards it. Show it working on something real within the first five seconds.

## The real thing
- Everything that claims to be the product is the product: `capture` its pages (width 1280 to 1440 for a desktop, 390 for a phone; `selector` for one part, sharp), ask the person for screens behind a sign-in, use their logo file. Never draw an interface that doesn't exist, never invent numbers, users or quotes.
- Crop hard. The viewer sees one thing at a time: the field, the button, the result, 2 to 3 times its size. Whole pages only to say where we are.
- Rebuild only what has to move (a field that is typed into, a list that fills), with its real words, colours and corners, exactly over the screenshot.

## Moves that do it
In `craft`: screen-zoom (into the click), tilted-screen (the screen as an object), exploded-view (what it's made of), window-swarm (the mess before), search and chat, before-after, share-ring and bars, logo-build for the end. Start scenes from them.
In a studio (guide 3d): device-wakes with their own recording on the screen, panes-in-space for several windows, taken-apart, light-cuts on the beat, logo-in-metal for the last second. One or two of these in a film, for the moments when the thing should be wanted. In between the interface itself, full size: that is what they came for.

## The shape
Hook (the pain or the result, 0 to 3 s), the name (as big type, not a logo on a plain ground), three to five moves of the product, each with its own picture and at most four words, the "oh", the way to get it (address or command, held 2 s).

## How it moves
- The pointer is big, comes from outside, moves in an arc, and what it clicks causes the next thing on the same frame (`kit.cursor`).
- The button becomes the next world; a card grows until it is the screen; the result flies out of the window. No scene simply ends.
- Real type: huge, short, against flat colour, in the brand's face. Sentences of the kind "One button." "Take it."
- Between two screens a second without any screen: colour, type, an object. It lets the eye rest.
- Music: upbeat or minimal, cuts on bars, a click under every click.

## A scene that does it
```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #f2ede4; }
  #shop-world { position: absolute; inset: 0; }
  #shop-world > * { position: absolute; margin: 0; }
  #shop-line { left: 110px; top: 90px; font: 400 250px/.86 "League Gothic"; letter-spacing: -.01em; text-transform: uppercase; color: #15120d; white-space: nowrap; }
  #shop-page { left: 760px; top: 300px; width: 1500px; height: 990px; }
  #shop-page img { display: block; width: 100%; }
  #shop-flood { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; background: #1f8b3b; color: #fff; }
  #shop-flood h2 { position: absolute; left: 110px; bottom: 70px; margin: 0; font: 400 460px/.8 "League Gothic"; text-transform: uppercase; }
  #shop-flood p { position: absolute; right: 110px; top: 100px; margin: 0; width: 520px; font: 600 40px/1.3 Inter; }
</style>
<div id="root" data-composition-id="shop" data-width="1920" data-height="1080" data-duration="6">
  <div id="shop-world">
    <h1 id="shop-line">One<br>button</h1>
    <div id="shop-page"><img src="assets/repo.png"></div>
  </div>
  <div id="shop-flood"><p>Everything on this page, on your computer, in one move.</p><h2>Take it</h2></div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  const at = { page: 0.5, over: 1.5, click: 2.25, claim: 2.75 };
  // Where the button is in the page's own pixels, measured in the picture.
  const button = { x: 760 + 1295 * (1500 / 1920), y: 300 + 52 + 440 * (1500 / 1920) };
  kit.window('#shop-page', { url: 'github.com/heygen-com/hyperframes', dark: true });
  const cam = kit.camera(tl, '#shop-world');
  kit.enter(tl, '#shop-line', 0.1, 'rise', { each: 0.12 });
  tl.fromTo('#shop-page', { y: 900, rotation: 5 }, { y: 0, rotation: 0, duration: 0.8, ease: 'expo.out' }, at.page);
  const mouse = kit.cursor(tl, '#shop-world', { x: 2300, y: 1250, size: 74 });
  mouse.to(at.over - 0.2, button.x, button.y);
  cam.to(at.over, { x: button.x - 120, y: button.y + 60, zoom: 2.5, seconds: 0.75 });
  mouse.click(at.click);
  // The button becomes the next world: its colour opens from the click.
  const spot = { x: 960 + 120 * 2.5, y: 540 - 60 * 2.5 };
  tl.fromTo('#shop-flood', { clipPath: `circle(0px at ${spot.x}px ${spot.y}px)` }, { clipPath: `circle(1700px at ${spot.x}px ${spot.y}px)`, duration: 0.5, ease: 'power3.in' }, at.click + 0.08);
  kit.enter(tl, '#shop-flood h2', at.claim, 'rise', { by: 'words', each: 0.09 });
  kit.enter(tl, '#shop-flood p', at.claim + 0.35, 'blur', { each: 0.05 });
  window.__timelines['shop'] = tl;
})();
</script>
</template>
```
Find a button's place by looking at the screenshot with `look` (file) and measuring in its pixels.
