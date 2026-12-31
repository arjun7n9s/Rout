# explain: how something works, numbers, charts, maps: one idea the viewer has understood at the end

## The way in
Start with a person and a question they'd really ask, not with the diagram. One example goes through the whole film (one letter, one coin, one cell, one car), and everything is shown on it. The film ends back at the person, with the answer.

## Showing an idea
- **The thing explains itself.** Build it so its working is visible: cut open, taken apart, slowed down, a hundred times bigger. Every number sits on the part it belongs to.
- **It grows.** Start with the simplest true picture and add one part per sentence, when it's named. Never the whole diagram at once.
- **It changes, it isn't replaced.** The bar becomes the road, the dot becomes the crowd: the viewer keeps the thread.
- **Compare with something from the kitchen.** "As heavy as four buses" and then four buses.

## Moves that do it
In `craft`: line-chart (the camera rides on the line), bars, people-dots (one in ten), share-ring, rolling-number, map-route, timeline-walk, callout, highlight, exploded-view. Start scenes from them, with your numbers.

## Numbers
- One at a time, the biggest thing in the frame, earned by the picture before it. Count it up in 0.8 to 1.4 s, then let it stand.
- A chart is made of the thing itself: helmets, coins, people, bottles. Size is the number (for pictures the area, so width goes with the square root). One of them has colour, the others step back.
- Draw in the order it's read: ground line, the things one after the other, then the one that matters, then the mark on it. Labels on the things, no legend.
- Real numbers with their source in small type; round them the same way everywhere. A number you don't know isn't shown.

## A chart that does it (the numbers are only an example)
```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #efe8da; color: #17130d; }
  #tall-line { position: absolute; left: 110px; top: 90px; margin: 0; width: 900px; font: 400 120px/.95 "Archivo Black"; letter-spacing: -.03em; }
  #tall-row { position: absolute; left: 0; right: 0; bottom: 120px; height: 900px; }
  .tall-man { position: absolute; bottom: 0; translate: -50% 0; width: 210px; transform-origin: 50% 100%; }
  .tall-man img { display: block; width: 100%; filter: grayscale(1) contrast(1.3); }
  .tall-man.hot img { filter: none; }
  .tall-man b { position: absolute; left: 50%; bottom: -84px; translate: -50% 0; font: 400 44px "Archivo Black"; white-space: nowrap; }
  #tall-ground { position: absolute; left: 0; right: 0; bottom: 110px; height: 10px; background: #17130d; transform-origin: 0 50%; }
</style>
<div id="root" data-composition-id="tall" data-width="1920" data-height="1080" data-duration="4.5">
  <h1 id="tall-line">Nobody went deeper than ten metres</h1>
  <div id="tall-ground"></div>
  <div id="tall-row"></div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  const depths = [['1690', 18], ['1715', 20], ['1789', 10], ['1837', 53]];
  const at = { line: 0.2, first: 0.7, last: 2.2 };
  kit.enter(tl, '#tall-line', at.line, 'rise');
  tl.fromTo('#tall-ground', { scaleX: 0 }, { scaleX: 1, duration: 0.6, ease: 'expo.out' }, at.first - 0.2);
  const row = document.querySelector('#tall-row');
  depths.forEach(([year, metres], i) => {
    const hot = i === depths.length - 1;
    const man = document.createElement('div');
    man.className = `tall-man${hot ? ' hot' : ''}`;
    man.style.left = `${[300, 640, 960, 1470][i]}px`;
    // The size is the number: the area of the thing, not only its height.
    man.style.width = `${Math.round(104 * Math.sqrt(metres))}px`;
    man.innerHTML = `<img src="assets/helmet.png"><b>${year} · <span>0</span> m</b>`;
    row.append(man);
    const when = hot ? at.last : at.first + i * 0.32;
    tl.fromTo(man, { scaleY: 0.2, scaleX: 1.25, opacity: 0 }, { scaleY: 1, scaleX: 1, opacity: 1, duration: hot ? 0.55 : 0.45, ease: 'back.out(1.8)' }, when);
    kit.count(tl, man.querySelector('span'), when, { to: metres, seconds: hot ? 0.9 : 0.4 });
  });
  kit.leave(tl, '#tall-line', at.last - 0.25, 'up');
  tl.to('.tall-man:not(.hot)', { opacity: 0.35, duration: 0.3 }, at.last + 0.4);
  kit.draw(tl, kit.ink('.tall-man.hot b', 'underline', { color: '#e2382b', width: 12 }), at.last + 0.8);
  kit.grain(tl, '#root', 4.5, { amount: 0.25 });
  window.__timelines['tall'] = tl;
})();
</script>
</template>
```

## Maps
`get` "lib:d3", "lib:topojson" and "lib:world" ("lib:us" for the states). Country names are the English ones in the data (`WORLD.objects.countries.geometries.map((g) => g.properties.name)`). Start close, pull out to show the distance, land close. One colour for the places of the story, everything else quiet.

```html
<template>
<style>
  #root { position: absolute; inset: 0; overflow: hidden; background: #0d2230; }
  #trip-world { position: absolute; left: 0; top: 0; width: 3840px; height: 2160px; }
  #trip-world svg { position: absolute; left: 0; top: 0; overflow: visible; }
  .trip-land { fill: #1d3d4f; stroke: #0d2230; stroke-width: 1.4; }
  .trip-hot { fill: #ffd92e; stroke: #fff7d0; stroke-width: 3; }
  .trip-tag { position: absolute; translate: -50% -50%; font: 400 64px/1 "Archivo Black"; color: #17130d; white-space: nowrap; --tape: #fff; }
  #trip-number { position: absolute; left: 120px; bottom: 90px; color: #fff; font: 400 300px/.8 "League Gothic"; }
  #trip-number small { display: block; font: 600 34px/1.3 Inter; margin-top: 22px; color: #a9c4d2; }
</style>
<div id="root" data-composition-id="trip" data-width="1920" data-height="1080" data-duration="5">
  <div id="trip-world"><svg id="trip-map" width="3840" height="2160"></svg></div>
  <div id="trip-number"><span>0</span><small>kilometres, straight across</small></div>
</div>
<script>
(() => {
  const kit = window.kit(document);
  const tl = gsap.timeline({ paused: true });
  const at = { from: 0.35, go: 1.2, land: 2.6 };
  const [from, to] = [{ name: 'India', at: [77.2, 28.6] }, { name: 'United States of America', at: [-122.4, 37.8] }];
  const places = topojson.feature(WORLD, WORLD.objects.countries).features;
  const project = d3.geoNaturalEarth1().rotate([20, 0]).fitExtent([[100, 100], [3740, 2060]], { type: 'Sphere' });
  const path = d3.geoPath(project);
  const map = d3.select(document.querySelector('#trip-map'));
  map.selectAll('path').data(places).join('path').attr('d', path).attr('class', 'trip-land');
  const country = (name) => map.selectAll('.trip-land').filter((d) => d.properties.name === name).node();
  const [a, b] = [project(from.at), project(to.at)];
  // The way, higher in the middle, drawn as the camera follows it.
  const way = `M ${a} Q ${(a[0] + b[0]) / 2} ${Math.min(a[1], b[1]) - 620} ${b}`;
  const line = map.append('path').attr('d', way).attr('fill', 'none').attr('stroke', '#fff').attr('stroke-width', 9).attr('stroke-linecap', 'round').node();
  const world = document.querySelector('#trip-world');
  const tag = ([x, y], text) => {
    const node = document.createElement('div');
    node.className = 'trip-tag';
    node.textContent = text;
    node.style.left = `${x}px`;
    node.style.top = `${y - 120}px`;
    world.append(node);
    kit.tape(node);
    return node;
  };
  const cam = kit.camera(tl, world, { x: a[0], y: a[1] - 40, zoom: 1.75 });
  tl.fromTo(country(from.name), { fill: '#1d3d4f' }, { fill: '#ffd92e', duration: 0.25 }, at.from);
  kit.enter(tl, tag(a, 'DELHI'), at.from + 0.1, 'slam', { by: 'whole' });
  kit.draw(tl, line, at.go, { seconds: at.land - at.go, ease: 'power2.inOut' });
  cam.to(at.go - 0.2, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 - 180, zoom: 0.62, seconds: 0.9 });
  cam.to(at.land - 0.65, { x: b[0] + 160, y: b[1] - 20, zoom: 1.5, seconds: 0.8 });
  tl.fromTo(country(to.name), { fill: '#1d3d4f' }, { fill: '#ffd92e', duration: 0.2 }, at.land);
  kit.enter(tl, tag(b, 'SAN FRANCISCO'), at.land, 'slam', { by: 'whole' });
  cam.shake(at.land + 0.2, 14);
  cam.drift(at.land + 0.4, 2, 0.05);
  tl.fromTo('#trip-number', { opacity: 0 }, { opacity: 1, duration: 0.15 }, at.go);
  kit.count(tl, '#trip-number span', at.go, { to: Math.round((d3.geoDistance(from.at, to.at) * 6371) / 10) * 10, seconds: at.land - at.go, ease: 'power2.inOut' });
  window.__timelines['trip'] = tl;
})();
</script>
</template>
```
More ready pieces: `find` block "chart", "map", "timeline", "flowchart". Restyle them until they belong to this film.
