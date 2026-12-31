# motion: timing, eases, holds, cuts, camera, in numbers

Measured on films people shared, not guessed. A reference the person gave wins over these.

## One move
- **Fast in, slow to settle.** An arrival takes 0.35 to 0.7 s on a long tail (`expo.out`, `power4.out`). An exit takes half of that and speeds up (`power3.in`). A camera eases both ways (`expo.inOut`, 0.6 to 1.1 s). Linear is only for turning, travelling and progress.
- **The first tenth decides.** After 0.1 s an arriving thing has done most of its way. If you see it crawl in, it's too slow.
- **Overlap.** The next thing starts when the last one is a third done. Letters 25 to 40 ms apart, words 50 to 120, objects 60 to 120.
- **Weight.** Heavy things drop fast, stop hard and shake the camera a little (`cam.shake`). Light things overshoot (`back.out(1.6)`) and swing out. Position, size and turn may bounce; opacity and colour never do.
- **Blur** belongs to speed. The film's shutter makes it: don't add blur to a move by hand.
- **Then stillness.** What is read stands still, and what has landed stays where it is: no breathing, no wobbling, no floating for the sake of it. Life comes from the camera (1.5 to 2.5% closer a second), light, air, and the next thing that happens.
- **Solid things.** Turn, shift and scale a figure as a whole, with its feet or its string as the point it turns round, or cut to another pose. Never bend a picture.

- **A wind-up has to be seen.** 4 px before a jump is nothing, 30 to 50 px is one. One for a stretch, not one for every thing in it.
- **Cause and effect** lie at most six frames apart, and the effect begins at the place that caused it: night at the switch, the next world at the button.
- **Rows that arrive** speed up: each wait a fifth shorter than the last (0.20, 0.16, 0.13 s). Even gaps are a machine. Things that run side by side differ by a quarter in speed or run against each other, or they look like one big picture.
- **Too far and back** only for the last thing or the one that counts. If all of it bounces, nothing lands.
- **What floats has a shadow** that is wide and pale while it is high, and closes under it as it lands. Without one nobody sees that it floats.

## One shot
- One hero move. Everything else travels half as far and starts 0.1 to 0.2 s later, or holds still.
- A shot lasts 1 to 3 s. When it has to be longer, something new happens in it: a word lands, an object joins, the camera goes closer.
- Vary how things arrive: in one film at least four ways (slam, drawn by hand, put down, revealed by the camera, cut in on a beat). Never the same way in two shots running.
- Words to read stay 0.5 s plus 0.3 s for each word. The last line stays 2 s. A chart, a name, an end stand dead still for a second at least: a rest of drift looks as if it weren't finished.
- A line in which a word changes is pinned at its left edge. If the words push each other about, nobody reads.

## From shot to shot
- Every change has a cause: the camera follows something, a thing covers the frame, a hit lands, a word starts. Cut in the fastest frame of a move and go on in the same direction with the same speed.
- Rather than cut, travel: build three or four moments into one big world and move the camera between them (`kit.camera`). It's the difference between a film and slides.
- Pull back: what filled the frame turns out to be a photo on a wall, a screen, a page in a book. Push in: a detail becomes the next world. Match: a round thing becomes another round thing in the same place.
- Most changes are hard cuts: seven to nine of ten. They land on a word's first sound or on a beat. A made one (`kit.cut`, or a technique from joins) two or three times in a film, each for a reason, never the same twice.
- A breath: half a second of nearly nothing before the thing that matters.

## Rhythm
- Beats: put a list of moments at the top of the scene (`const at = { door: 1.24, bang: 2.08 }`), taken from the voice's words or the music's bars, and use only those.
- Fast stretch, then a held shot, then the hit. Three quick shots of 0.3 to 0.5 s before a slow one of 3.
- A move that has to land on a beat starts early by its own length. The hit itself is on the frame.

## When they say
"too fast": everything that moves to 0.75 of its speed, holds longer; not the cuts. "boring": halve the shots, make the subject bigger, take away every fade. "messy": one move at a time, a third fewer things. "it feels like slides": join two scenes with a camera move or an object that goes along.

Watch a move with `look` from/to and 12 frames over its length, not only its end.
