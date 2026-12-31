# collage: a documentary made of cut paper: photos cut out, torn sheets, tape, ink, printed colour

For history, portraits, money, politics, "how did this happen". It looks made by hand, and carries any subject because every picture becomes the same material.

## The material
- **Ground**: one painted or paper colour with fibre (`kit.noise`), never white, never a gradient. It can change with each chapter.
- **Paper**: `kit.paper` with torn sides for headlines and photos. Off-white, a few degrees off straight, all shadows falling the same way.
- **Cutouts**: people and things with `imagine` or `find` plus `cutout`, class `kit-sticker`. Black and white with one colour printed under them looks better than full colour, and makes pictures from anywhere belong together: `filter: grayscale(1) contrast(1.4)`, a layer of the accent colour with `mix-blend-mode: multiply`, class `kit-dots` over it.
- **Ink**: circles, arrows, underlines drawn over what matters (`kit.ink` with `kit.draw`), a highlighter on one word (`kit.marker`). Red or black.
- **Tape** for years, names, places (`kit.tape`). A handwritten font for the narrator's asides.
- Three colours in all: ground, paper, accent. Plus black.

## How it moves
- Things are **put down**, they don't fade: from the side the hand would come from, a little too far, a tiny turn, a soft thud (`kit.put`, sound thud or paper). Two or three on top of each other within half a second.
- Paper moves at 12 pictures a second: `const hand = kit.frames(tl, 12)`, and put `kit.put(hand, …)` on it. The camera and type stay on tl, or it stutters. `kit.boil` lets edges and ink live.
- The camera travels over one big desk from thing to thing, following an arrow. That's the change of scene.
- Chapter change: a big sheet slides over everything, or the page is torn (`tear`).

## A scene that does it
```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #2f6f8c; }
  #desk-world { position: absolute; inset: 0; }
  #desk-world > * { position: absolute; margin: 0; }
  #desk-ground { left: -1200px; top: -900px; width: 5600px; height: 2900px; background: #2f6f8c; }
  #desk-page { left: 130px; top: 120px; width: 1120px; height: 800px; }
  #desk-title { left: 220px; top: 210px; width: 820px; font: 400 132px/1.02 "Archivo Black"; letter-spacing: -.03em; color: #17130d; }
  #desk-man { left: 1010px; top: 130px; width: 700px; }
  #desk-year { left: 1310px; top: 850px; font: 400 96px "Archivo Black"; }
  #desk-street { left: 2230px; top: 60px; width: 1240px; height: 860px; }
  #desk-street .print { position: absolute; inset: 34px; overflow: hidden; }
  #desk-street img { width: 100%; height: 100%; object-fit: cover; filter: grayscale(1) contrast(1.45) brightness(1.08); }
  #desk-street .red { position: absolute; inset: 0; background: #e2382b; mix-blend-mode: multiply; }
  #desk-street .kit-dots { color: rgba(0,0,0,.35); }
  #desk-note { left: 2980px; top: 700px; white-space: nowrap; font: 700 96px/1 "Caveat"; color: #17130d; rotate: -4deg; background: #ffe14a; padding: .15em .45em; box-shadow: 0 16px 22px rgba(0,0,0,.35); }
</style>
<div id="root" data-composition-id="desk" data-width="1920" data-height="1080" data-duration="6">
  <div id="desk-world">
    <div id="desk-ground"></div>
    <div id="desk-page"></div>
    <h1 id="desk-title">The man who <em style="font-style:normal">walked</em> under the sea</h1>
    <img id="desk-man" class="kit-sticker" src="assets/helmet.png">
    <div id="desk-year">1837</div>
    <div id="desk-street"><div class="print"><img src="assets/street.jpg"><div class="red"></div><div class="kit-dots"></div></div></div>
    <p id="desk-note">his front door</p>
  </div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  const at = { page: 0.1, title: 0.45, man: 0.95, year: 1.6, street: 2.9, note: 3.9 };
  document.querySelector('#desk-ground').style.backgroundImage = kit.noise('.7', 0.5, 3);
  kit.paper('#desk-page', { seed: 4, tear: 'right bottom' });
  kit.paper('#desk-street', { seed: 9, tear: 'left right', color: '#f7f2e6' });
  kit.tape('#desk-year');
  const cam = kit.camera(tl, '#desk-world', { zoom: 1.12 });
  cam.to(0, { zoom: 1, seconds: 2.4, ease: 'power2.out' });

  kit.put(tl, '#desk-page', at.page, { from: 'left', tilt: -2.4 });
  kit.enter(tl, '#desk-title', at.title, 'rise');
  kit.marker(tl, '#desk-title em', at.title + 0.75, { color: '#ffd92e' });
  kit.put(tl, '#desk-man', at.man, { from: 'right', tilt: 5 });
  cam.shake(at.man + 0.28, 10);
  kit.draw(tl, kit.ink('#desk-man', 'circle', { color: '#e2382b', width: 12, gap: -30, seed: 6 }), at.man + 0.45, { seconds: 0.55 });
  kit.put(tl, '#desk-year', at.year, { from: 'front', tilt: -5, seconds: 0.26 });

  // An arrow leads the eye, the camera follows it over the desk.
  const way = kit.ink('#desk-street', 'arrow', { color: '#17130d', width: 13, from: [-1080, 120] });
  kit.draw(tl, way, at.street - 0.75, { seconds: 0.6, each: 0.4 });
  cam.to(at.street - 0.6, { x: 2850, y: 520, zoom: 1.08, turn: 2.5, seconds: 0.9 });
  kit.put(tl, '#desk-street', at.street - 0.25, { from: 'below', tilt: 2 });
  tl.fromTo('#desk-street img', { scale: 1.25 }, { scale: 1.05, duration: 3, ease: 'power1.out' }, at.street - 0.25);
  kit.put(tl, '#desk-note', at.note, { from: 'front', seconds: 0.28 });
  cam.drift(at.note, 2, 0.05);
  kit.grain(tl, '#root', 6, { amount: 0.28 });
  window.__timelines['desk'] = tl;
})();
</script>
</template>
```
