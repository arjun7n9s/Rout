# storytime: someone tells a story, fast, and every word throws a picture into black space

The way young YouTubers open a video. Simple tricks, dead on the words. Measured on an 80-second opening: 33 things shown, half of them for less than 1.3 s; 29 of 32 changes were moves of the camera or of things and only 3 hard cuts, each move 0.3 to 0.7 s; pictures land about 0.1 s after the word they belong to starts; 180 spoken words a minute; music at 118 bpm far below the voice.

## What it's made of
- **One dark world.** Black with a little dust (`kit.stars`), things floating in it, bright thin edges round them. Everything hangs in the same space and one camera falls, swings and dives from thing to thing. Sometimes the dark breaks: a pin board, a school in grey, a screen full of white.
- **The storyteller as a figure**: a drawn character that comes back in every mood (sitting on a throne, hacking in a hoodie, head in hands, crawling). Make it with `imagine`: a sheet of three or four poses keeps them large and sharp, outline white if stickers suit the film. More poses later with `like` one of the first and the same words for the drawing style. Give the figure pins (`kit.puppet`): a head that snaps to the thing that just appeared, hands that tremble over the keys, a jaw on the words. A stiff sticker is a prop, a moving one is somebody.
- **Metal words**: only the word that hits, huge, slanted, landing on its sound, gone after a second. Never the whole sentence.
- **Stickers**: logos, objects, maps, emoji-like things, a white edge round them, popping in with a small overshoot and a turn. Real ones (`find` icon, photo with cutout) or made ones.
- **Frames in frames**: what you just saw turns out to be a photo pinned on cork, a picture on an old TV, a page in a book. The camera pulls back out of it.
- **Screens**: a search being typed, the answer, a marker over the one line that matters.
- **Lists as places**: school years on a ruler over the top of the frame; the camera travels along, and under each year the thing it taught.
- **Feelings as rooms**: thoughts in handwriting turning round a head; a red splash behind the heavy book; a white grid behind the reveal; nearly nothing but one small thing in the dark when it gets quiet.
- **A joke every ten seconds**: something wrong, small and silly, gone before you're sure you saw it.

## How to build one
1. Script first, spoken like to a friend, with a "but" every ten seconds. `speak` it (or let the person record it), or `listen` with words to the voice they gave you.
2. Go through the words and underline every noun, name, number and feeling: that's a picture for each 1 to 2.5 s. Write the list with its times.
3. Order the pictures all at once: for 25 seconds two sheets with three poses of the character each, one or two with the cast and the objects of the story (four to seven each), and a wide picture or two for the places. That's four or five pictures and twenty things to throw in.
4. Four to six scenes, each a big world with three to six stations, 6 to 12 s long. The camera moves on the first sound of the next picture's word, minus half its length.
5. Sounds: a swish or whoosh for every camera move, a hit for metal words, pops for stickers. Music low.

## A scene that does it
Three stations, metal, ring, splash, pinned photo, spinning thoughts, a dive into the next scene. Use its parts, not its content:

```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #030306; }
  #dive-world { position: absolute; inset: 0; }
  #dive-world > * { position: absolute; margin: 0; }
  #dive-man { left: 740px; top: 250px; width: 440px; filter: drop-shadow(0 0 2px #fff) drop-shadow(0 0 2px #fff); }
  #dive-name { left: 330px; top: 690px; width: 1260px; text-align: center; font: 400 210px/1 "Archivo Black"; letter-spacing: -.03em; }
  #dive-print { left: 2360px; top: 170px; width: 1000px; height: 740px; rotate: -4deg; }
  #dive-year { left: 3330px; top: 700px; font: 700 150px/1 "Caveat"; color: #ffd92e; rotate: -6deg; }
  .dive-thought { font: 700 84px/1 "Caveat"; color: #fff; white-space: nowrap; }
</style>
<div id="root" data-composition-id="dive" data-width="1920" data-height="1080" data-duration="9">
  <div id="dive-world">
    <img id="dive-man" src="assets/helmet.png">
    <h1 id="dive-name">SIEBE</h1>
    <div id="dive-print" class="kit-photo"><img src="assets/street.jpg"></div>
    <p id="dive-year">1837</p>
  </div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  // The voice's words. Everything lands on one of them.
  const at = { man: 0.35, name: 1.3, year: 3.1, thoughts: 5.4 };
  const world = document.querySelector('#dive-world');
  const cam = kit.camera(tl, world, { x: 960, y: 480, zoom: 1.7 }).behind(kit.stars('#root'));

  // 1. A thing hangs in the dark, words run round it, the camera falls back.
  const ring = kit.ring(world, 'BREATHE', { x: 960, y: 470, radius: 345 });
  ring.style.setProperty('--neon', '#3b8cff');
  world.prepend(ring);
  tl.fromTo(ring, { rotation: 20 }, { rotation: -75, duration: 9, ease: 'none' }, 0);
  kit.sway(tl, '#dive-man', 0, 9);
  cam.to(at.man, { zoom: 1, y: 540, seconds: 0.75 });

  // 2. The name hits: metal, a splash behind, the camera shakes.
  const splash = kit.burst(world, 'splash', { x: 960, y: 500, size: 1000, color: '#c0141e' });
  world.prepend(splash);
  tl.fromTo(splash, { scale: 0, rotation: -40, transformOrigin: '50% 50%' }, { scale: 1, rotation: 0, duration: 0.3, ease: 'back.out(1.6)' }, at.name + 0.12);
  kit.enter(tl, kit.chrome('#dive-name', { glow: '#2f6bff' }), at.name - 0.12, 'slam', { by: 'whole' });
  kit.shine(tl, '#dive-name', at.name + 0.5);
  cam.shake(at.name + 0.12, 22);
  cam.drift(at.name + 0.4, 0.9, 0.04);

  // 3. The camera travels to the next thing in the same dark: a photo, pinned, with a year in somebody's hand.
  cam.to(at.year - 0.7, { x: 2900, y: 560, zoom: 1.02, turn: 2, seconds: 0.9 });
  kit.pin('#dive-print', { size: 96 });
  kit.enter(tl, '#dive-year', at.year + 0.35, 'drop');
  kit.draw(tl, kit.ink('#dive-year', 'underline', { color: '#ffd92e', width: 9 }), at.year + 0.9);
  cam.drift(at.year + 0.2, 1.6, 0.05);

  // 4. Thoughts turn round the man, faster and faster, and the camera turns against them.
  cam.to(at.thoughts - 0.6, { x: 960, y: 480, zoom: 1.15, turn: 0, seconds: 0.8 });
  const wheel = document.createElement('div');
  wheel.style.cssText = 'left:960px;top:480px;width:0;height:0';
  ['what if it leaks', 'who tests it', 'how deep', 'nobody came back', 'one more metre', 'it holds', 'no', 'maybe', 'again'].forEach((text, i) => {
    const [far, turn] = i < 6 ? [440, i * 60] : [300, (i - 6) * 120 + 30];
    const line = document.createElement('p');
    line.className = 'dive-thought';
    line.textContent = text;
    line.style.cssText = `position:absolute;margin:0;transform:translate(-50%,-50%) rotate(${turn}deg) translateY(${-far}px)`;
    wheel.append(line);
  });
  world.append(wheel);
  tl.fromTo(wheel, { opacity: 0 }, { opacity: 1, duration: 0.25 }, at.thoughts - 0.2);
  tl.fromTo(wheel, { rotation: 0, scale: 1.25 }, { rotation: 240, scale: 0.72, duration: 3.4, ease: 'power2.in' }, at.thoughts - 0.2);
  tl.to([ring, splash, '#dive-name'], { opacity: 0, duration: 0.2 }, at.thoughts - 0.5);
  cam.to(8.1, { zoom: 9, y: 400, seconds: 0.9, ease: 'power3.in' });
  kit.grain(tl, '#root', 9, { amount: 0.16 });
  window.__timelines['dive'] = tl;
})();
</script>
</template>
```

Pull back from a full picture to a photo on a board: put a 1920×1080 element into a `kit-photo` at the world's origin, start the camera at `{ x: 960, y: 540, zoom: 1 }`, and `cam.to(t, { zoom: 0.46, x: 1200, y: 640, turn: -3, seconds: 1.1 })` over a big `kit.board(…, 'cork')`. What was the scene is now a thing in the next one.
