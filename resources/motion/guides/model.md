# model: build what no library has, in ten lines, for the studio

Only after `find` kind 3d had nothing that says it: real things are better bought than built. But a cutaway with exactly the parts your sentence names, a race track, a wall in layers, a chip on its board are built faster than found, and they say exactly what you mean.

Sculta-Pipe, z is up, -y is the front, sizes as you like. Every `name = …` is a part; names with `_` are helpers and aren't in it. Five to twelve parts, each with its own `mat`. Look at the picture you get, change it with changes, two or three times: proportions first, then edges, then small things (a seam, a button, a hole for a plug). Nothing in the world has sharp edges: bevel everything.
```
base = box(3.2, 2.2, 0.10, z0=0) | bevel(vertical, 0.14, segs=6) | bevel(top_rim, 0.015, segs=2) | mat("alu", color=(0.60,0.62,0.65), metallic=0.9, roughness=0.36)
_key = box(0.17, 0.17, 0.03) | bevel(vertical, 0.03)
keys = add(_key, _key, at=[(-1.2 + 0.2*i, 0.62 - 0.2*j, 0) for i in range(13) for j in range(5)]) | move(0,0,0.112) | mat("keys", color=(0.05,0.05,0.06), roughness=0.6)
_leaf = fillet2d([(-1.6,0,0.12),(1.6,0,0.12),(1.6,2.16,0.12),(-1.6,2.16,0.12)], segs=6)
lid = extrude2d(_leaf, -0.07, 0, plane="xz") | rot(-14,0,0) | move(0,1.12,0.10) | mat("alu2", color=(0.60,0.62,0.65), metallic=0.9, roughness=0.36)
screen = box(3.04, 0.012, 1.92, at=(0,-0.074,1.08)) | rot(-14,0,0) | move(0,1.12,0.10) | mat("screen", color=(0.02,0.02,0.03), roughness=0.1)
```
- Shapes: `box(x,y,z)`, `cyl(r,h,segs=48)`, `cone(r0,r1,h)`, `sphere(r)`, `torus(R,r)`, `pipe(r_out,r_in,h)`, `revolve([(r,z),…],segs=64)` for anything turned on a lathe (cups, bottles, lamps, lenses), `extrude2d(points, d0, d1, plane="xy"|"xz"|"yz")` with `fillet2d([(x,y,round),…])` for rounded outlines, `loft([(z,[(x,y),…]),…])` for bodies that change on the way, `sweep`, `tube([(x,y,z),…], r)` for cables and handles, `text3d("A", height, depth)`, `gear(teeth, module, h)`. All take `at=(x,y,z)` or a list of places, `z0=` for the foot.
- Then `| cut(shape)`, `| add(shape)`, `| bevel(vertical|top_rim|bottom_rim|all, w, segs=3)`, `| shell(t)`, `| rot(x,y,z)`, `| move(x,y,z)`, `| scale(…)`, `| mirror(x)`, `| radial(n, r=)`, `| array(n, step)`, `| subsurf(2)` for soft things, `| mat("name", color=(r,g,b), metallic=0..1, roughness=0..1)`.
- What gets a picture has to be a part of its own, with one flat side that is bigger than the others: a box a hundredth thick, a little in front of what it lies on. Parts that lie in the same plane flicker: 0.005 apart is enough.
- What moves together has to be parts you can name: lid and screen, wheel and tyre. A hinge is at an edge of the box round them: 'bottom', 'left', 'back', or two of them.
- `model` with topic: patterns, curves, deform tells more.

## Three that did their job in a film
A chip on its board, for a close-up: small things around the main thing are what makes it real.
```
board = box(7.4, 4.6, 0.12, z0=-0.12) | bevel(vertical, 0.3, segs=6) | bevel(top_rim, 0.02, segs=2) | mat("board", color=(0.045,0.20,0.16), roughness=0.5)
traces = box(2.3, 0.045, 0.012, at=[(s*(2.05 + 0.05*abs(i-3.5)), -0.63 + 0.18*i, 0.006) for i in range(8) for s in (-1, 1)]) | mat("traces", color=(0.95,0.66,0.34), metallic=0.85, roughness=0.3)
chip = box(1.7, 1.7, 0.26, z0=0.07) | bevel(all, 0.035, segs=3) | mat("chip", color=(0.035,0.04,0.06), roughness=0.38)
legs = box(0.26, 0.075, 0.05, at=[(x, -0.63 + 0.18*i, 0.05) for i in range(8) for x in (-0.93, 0.93)]) | mat("legs", color=(0.86,0.87,0.9), metallic=0.95, roughness=0.25)
caps = box(0.34, 0.2, 0.2, at=[(-2.9,1.45,0.1),(-2.35,1.45,0.1),(2.6,1.5,0.1),(2.45,-1.6,0.1)]) | bevel(all, 0.02, segs=2) | mat("caps", color=(0.78,0.62,0.42), roughness=0.55)
tins = cyl(0.3, 0.55, at=[(-1.75,1.6,0.275),(1.8,-1.65,0.275)], segs=40) | bevel(all, 0.02, segs=3) | mat("tins", color=(0.80,0.82,0.86), metallic=0.9, roughness=0.28)
```
A track for a race of two balls (`ball = sphere(0.25, segs=64) | mat("ball", color=(1,0.4,0.2), roughness=0.2)` is a model of its own):
```
_lane = cyl(0.27, 12, segs=48) | rot(0,90,0)
track = box(11, 1.7, 0.34, z0=0) | bevel(all, 0.05, segs=3) | cut(_lane | move(0,-0.4,0.42)) | cut(_lane | move(0,0.4,0.42)) | mat("track", color=(0.97,0.95,0.91), roughness=0.45)
rails = box(11.05, 0.07, 0.10, at=[(0,-0.86,0.38),(0,0,0.375),(0,0.86,0.38)]) | bevel(all, 0.02, segs=2) | mat("rails", color=(0.10,0.15,0.30), roughness=0.5)
feet = cyl(0.16, 0.5, at=[(x, y, -0.25) for x in (-4.6, 0, 4.6) for y in (-0.5, 0.5)], segs=32) | mat("feet", color=(0.10,0.15,0.30), roughness=0.5)
```
Something round that will be cut open: the shell is turned on a lathe with an inside and an outside, and what is in it are parts of their own, one behind the other, so that `apart` along one axis lays them out like on a table.
```
shell = revolve([(0,0.64),(0.42,0.62),(0.75,0.53),(0.94,0.35),(1,0),(0.935,0),(0.88,0.31),(0.70,0.47),(0.39,0.56),(0,0.575)], segs=112) | mat("shell", color=(0.92,0.89,0.83), roughness=0.42)
board = cyl(0.62, 0.03, at=(0,0.02,0.28)) | mat("board", color=(0.10,0.20,0.40), roughness=0.55)
magnet = cyl(0.28, 0.12, at=(0,0,0.15)) | bevel(all, 0.02, segs=3) | mat("magnet", color=(0.55,0.57,0.62), metallic=0.9, roughness=0.32)
cushion = torus(0.80, 0.19, segs=96) | scale(1,1,0.9) | move(0,0,-0.17) | mat("cushion", color=(0.13,0.16,0.26), roughness=0.85)
```
Flat things with a thickness (a wall with windows, a coin, an arrow, a country) need no model: write them as an SVG and give them to `studio.solid`.
