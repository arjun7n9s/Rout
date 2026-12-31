# shots: painted shots that play like stop-motion: acting, real changes of light, a camera, type inside the picture. And the same camera and light for any photo

For stories nobody can film: a character, a small world, a joke, a memory, a machine from the inside. The whole frame is one painting, so everything in it stands in the same light. That is what a pile of cutouts never gets.

## Plan it like a film shoot
- **The look, once** (`imagine`, look): what it's made of, lens, light, colours, ground. "A frame of a stop-motion film: handmade puppets of felt and tin on a miniature set, 85 mm, one hard warm lamp from the upper left, a thin cold edge from the right, everything else falls into clean black, a dark polished table." It works for any technique: charcoal on brown paper, a 1970s press photo, a paper theatre lit from behind, a real photograph.
- **Few places, many angles.** A film of 25 seconds needs three to five places. For each: one wide shot, then angles of the same moment (close-up of the eyes, the hand, from above, through the window). You cut between them like between cameras.
- **Acting is poses.** One idea each, told from the first picture: "his eyes go to the tower", "both hands in his hair, he screams", "his forehead is on the keyboard". For a move that flows ask for the pose between two others (like). Three to six poses make a shot, two make a blink.
- **Light is a second painting of the same frame**: "only the screen lights his face". Then lamps can go on and off, flicker, take turns.
- Leave room in the frame: clean dark space for type, and for the eye.
- Order it all in one call. Each painting takes a minute and counts against somebody's plan: 12 to 25 make a film. Say so when it gets more.

## Play it
`imagine` gives you the box with its pictures. The first is the shot.
```html
<div id="desk" class="kit-shot"><img src="assets/desk.png"><img src="assets/desk-look.png"><img src="assets/desk-half.png"><img src="assets/desk-down.png"><img src="assets/desk-dark.png"><img src="assets/desk-depth.webp"></div>
```
```js
const desk = kit.shot(tl, '#desk', { zoom: 1.03 });
desk.light(0, 'desk-dark');                                        // starts in the other light
desk.flicker(0.6, 'desk-dark', { low: 1, high: 0, end: 0 });       // the lamp catches
desk.to(0, { zoom: 1.15, x: 44, y: 50, seconds: 2.4, ease: 'sine.inOut' });
desk.pose(1.5, 'desk-look');                                       // he notices
desk.to(2.56, { zoom: 1.6, x: 38, y: 42, seconds: 0.2, ease: 'expo.out' });
desk.pose(2.9, ['desk-half', 'desk-down'], { on: 3 });             // falls, 3 frames of 24 for each
desk.shake(3.03, 12);
```
- **Poses are cuts.** Never blend two poses, never bend one. Hold each at least 6 frames of 24, the last one longer. A move: the pose before it (3 frames), between (2 to 3), the end pose, and the camera kicks. Something quick and small (eyes, a finger) is one cut.
- `to` moves every number: camera `x`, `y` (what is looked at, percent of the picture), `zoom`, `turn`, `slide` and `rise` (the camera travels, near things pass faster; 3 percent is plenty), `hand` (held by hand, 0.3 to 1); `focus` (1 near, 0 far) with `blur` in pixels; `light`, `warm`, `contrast`, `colour`, `black`; `haze`, `dust`, `glow`, `edge`, `grain`. Without seconds it's a cut, also from wide to close in one painting (up to zoom 1.7, then it gets soft: ask for another angle).
- `lamp(at, 'spark', { x, y, size, color, power })` a light of your own that falls on what is painted, `beam` a shaft through the air, `flicker` for either.
- `behind('#title', 0.5)` puts type between what is far and what is near. Then it belongs to the picture.
- One shot, one scene, 1.2 to 4 seconds. The cut comes on the reaction or in the middle of a move.

## Photos too
`depth` on any photo or still, then the same box: the camera walks into it, focus wanders, a lamp turns day into night. Old photos, products, places. The techniques photo-in-depth, rack-focus, lamp-on and type-behind show it.

## So that it holds together
- Never mix a painted shot with sticker cutouts or another technique of painting in the same film, except on purpose and with a border: a screen, a page, a poster on the wall.
- Type over it: one face, white or the accent, in the dark part of the frame, or standing in the scene with `behind`. No metal, no neon if the world is made of felt.
- The next shot has the same light, or a reason why not.
- A word of sound for every pose: cloth, a chair, a breath, the lamp's hum.
