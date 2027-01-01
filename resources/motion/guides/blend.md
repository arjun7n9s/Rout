# blend: several worlds in one film. Which ones, how much of each, the doors between them, and what holds them together

One look for a minute is a slide show. Six looks are a mess. Films that hold people live in one world, leave it on purpose, and come back.

## Worlds
A world is a ground, a light, what things are made of, and how they move.
- **The room**: a place of somebody's own, drawn, with him in it: sofa, lamp, blackboard (studio.host, studio.board, guide 3d). For the first person, for what is dry, for doubt and jokes. The warmest home a film can have.
- **The lab**: a dark studio, strips of light, one thing that opens and turns. For what is inside, for energy, sound, anything that shines.
- **The table**: a bright studio in one flat colour, toys, balls, a track, soft shadows. For rules, races, comparisons, jokes.
- **The place**: a model under a real sky, a photo, old film. Proof. One to two seconds are enough.
- **The line**: a curve, a map, a drawing on an empty ground. For relations. Its line is the same colour as the thing in the lab.
- **The word**: type as the picture, behind a thing or as large as the frame. For a turn, a number, a claim.
- **The burst**: the whole frame in the loud colour, a cut-out face, rays. Once in a film, for a second.
- **Paper**: clippings, board, tape, a hand. For people, history, cases (guide collage).
- **The screen**: a real interface, near (guide launch).

## How much of each
Where to start from. Your film may have reasons of its own; know them.

| Film | Home | Second | The rest |
|---|---|---|---|
| Somebody explains it, 60 s | room 40% | lab 30%, inside what he drew | table or place 20%, line and word 10% |
| How it works, no host, 60 s | lab 35% | table 25%, one chapter | place 25%, line and word 12%, burst 3% |
| Product with a body, 30 s | lab 40% | its use in real places or in somebody's room 25% | its parts very near 15%, word on colour 15%, burst 5% |
| App or service, 30 s | its screens in space 40% | its idea as things on a black stage 25%, first and last | what hurts on one loud colour 20%, a heap of nobody's windows 15% |
| Story of a person or a thing, 60 s | photos and footage 45% | map or timeline 15% | objects in the studio 20%, paper 10%, word 10% |
| News, money, numbers, 60 s | charts made of things 40% | footage 25% | map 15%, word 15%, burst 5% |
| Made for the phone, 30 s | the person or the place 50% | things and drawings over them 30% | burst 10%, word 10% |

- Never more than four, and each comes at least twice, except the burst. The home world opens the film or ends it, best both.
- **The kind of statement chooses the world**, not the wish for a change: how it works is the lab, what follows from it is the table, you know this is the place, in other words is the line, so is the word.
- One thing in an empty dark studio is a third of a film at most, whatever it is about. It looks expensive for ten seconds and is cold after that: no place, nobody there.
- Three to five shots in a world, then the next. Dark for a long time makes the bright one a present: put it where attention sinks, a little after the middle.

## What holds them together
At least three of these, in every world:
1. **A colour is a thing.** Noise is orange: the dots, the curve, the ball, the engine of the plane, the light in the cabin. It is never anything else.
2. **The same thing again**, in the same paint, in each of them.
3. **Twin shots.** Two things that are compared stand at the same place, in the same size, with the same line coming out of them.
4. One typeface, one family of grounds.
5. One sound that goes on underneath, and the music on the same beat.

## Doors
Nine of ten cuts are plain cuts on a word. Where the world changes, something carries over:
- **Into the thing.** The camera dives into an engine, a cup, a screen, a pupil until it fills the frame; the next shot starts inside and pulls back. `studio.to(at, { x, y, z, far: 0.3, seconds: 0.5, ease: 'power3.in' })`, and the next scene begins at `far: 1.5` and goes out with `'power3.inOut'`.
- **The same shape** at the same place: ball and sun, ring and plate, the gap of a wave and a door.
- **The colour floods.** What is loud fills the frame, and the next ground has it.
- **The line goes on.** Drawn in one world, it is a wire, a road, a horizon in the next.
- **A front runs through**: behind it the world is another one. Paint that runs over a thing (`paint` with along), a mask that goes from left to right, heat that leaves a room.
- **Nothing.** Black, no sound, 0.6 s. Then the brightest shot of the film. Once.
- **Whip** with real speed on both sides, for the same place somewhere else.
About one door every ten to fifteen seconds. Two of the same kind in a film are one too many.

## Several effects in one moment
A big moment is three or four things within 0.15 s that have one cause, and then half a second of calm. A small moment is one thing.
- **It lands**: falls (`power3.in`) · the camera jumps a step closer in 0.08 s · what stands round it answers (dots burst, rings, dust) · thud, and the hum is gone.
- **It opens**: a breath of quiet · the cut runs through · its parts fly out (`apart`, `back.out(1.3)`) · the camera steps back · clicks, one for each part.
- **It turns into the other**: it lifts, turns over in 0.5 s · what goes in is one colour, what comes out the other · it lands with a click.
- **It is gone**: everything loses its colour or its light from one side · the sound dies with it · nothing moves for half a second.
- **So many**: one alone, near, for a second · the others grow out from it, ring by ring · the camera goes ten times as far · one of them keeps its colour.
- **It is hit**: the picture jumps · the thing turns to glass for a moment and one sees it inside · a dull blow, the cry goes on far away.
- **Two are one**: the word, the thing or the picture stands there twice in two colours that are white together; they part, and find each other on the last word.
Each effect says something. If one can't say what, it goes.

## Cut-out people and things
What `cutout` lifts out of a photo stands in a studio like a figure: `studio.card('assets/worker-cut.webp', { size: 1.7 })`. It has the light of the room and its own shadow, so a real baby can cry next to a model of an engine. Two or three in a scene, in different depths, and the camera goes past them.

## The plan, before you build
One line for each world: what it is for, its ground in hex, its share in seconds, where its door is. If the shares don't add up to the table above within ten points, or two neighbours have no door, change the plan and not the shots.
