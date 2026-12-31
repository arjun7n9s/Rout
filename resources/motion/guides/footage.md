# footage: editing real video: talking people, vlogs, trips, interviews, sport, old film

## Look and listen first
`look` (file) at every clip, `talk` (file) or `listen` to every clip with speech. Write down for yourself: the best sentences with their numbers, the dead stretches, the best pictures and the seconds they are in. The film is in there; you take the rest away. With more than a handful of clips start with `rushes`: it has gone through all of them in seconds and shows you the best moments of each on one sheet.

## A pile of raw clips
A trip, a match, a wedding, a day. `rushes` with `cut` lays a first cut on the timeline: it opens with the strongest moment, then the best of every clip in the order they were filmed, on the beat, with light and colour set right and the shaky ones steadied. That saves the first hour. What it can't do is yours:
- **Throw out.** Half the clips say the same. A second shot of the sea is one too many, unless something has changed since the first. Make the cut again with `picks`, only from the moments you keep.
- **Ask something.** What does one want to know after the first shot, and which shot answers it? Setting out, getting there, what went wrong, the best minute, going home. The order they were filmed in is where you start, not a law.
- **Change size.** After a wide shot a close one, after a still one something that moves. Three landscapes in a row are a calendar. When there are no close ones, make them: the same clip, 1.6 times as large, on the hand, the bird, the wheel.
- **Give the best moment its time.** One shot of the film may stay three times as long as the others, or slow down. Everything before it gets shorter on the way there.
- **Let it sound.** A place is heard before it's believed. Take one long, good stretch of wind or water out of a clip (`footage` with sound only) and lay it under several shots, so that cuts don't chop the air into pieces. On top of it two or three things from the pictures themselves, loud: a wave, wings, an oar, a laugh, each a little before one sees it (`mix`).
- **Few words.** A place and a date, once, small. Or a sentence somebody says in it, heard over other pictures.

## Somebody talks
1. **The words first.** `talk` shows everything that is said, numbered. Choose: the strongest sentence goes to the front, what is said twice or leads nowhere goes. Call it again with `drop` or `order`; ums, repeats and long pauses go by themselves. You get a tight new file, the new times of all words, and the joins.
2. **The joins.** At each one the picture jumps. Hide them in this order: another picture over it (1.5 to 3 s, starting on the word it shows), a step closer on the cut (`kit.punch` with how: 'cut', 15 to 25%, never the same twice running, eyes on the same line), or leave them, all of them, as a style.
3. **What is meant.** On the two or three words that carry it: a number, a name, a small picture, a step closer (punch-in). Between them let the person be. A face at rest is not dead air.
4. **Captions** in one scene over the whole stretch: `kit.captions(tl, '#root', words, { max: 3, upper: true })`, transparent root, top lane, never over a mouth.
5. **Sound leads**: the next voice or place is heard 0.2 to 0.5 s before it's seen, or runs on after it (j-cut, l-cut). For that the sound is a clip of its own: add the file a second time and mute the picture.

## Shots that belong together
Clips from different days and cameras look like different films. First `footage` with `balance` for the best one, then `match` for all others with that one as the model, then the same `look` over all. `steady` for shaky hands, `sound: 'voice'` for every voice.

## A montage
Beats first (`listen` to the song). Sort the clips: which move to the right, which are wide, which close. Then beat-montage: bars, beats, halves, and a held shot. Keep the direction from cut to cut, cut in the middle of moves (cut-on-action), let two or three real sounds through the music. One ramp, on the best moment.

## From clip to clip
A plain cut is right nine times out of ten. `timeline` with `{"op":"join","id":"the later one","how":"whip"}` is for the tenth, and needs a reason: a dissolve when time passes, through black when a chapter ends, a whip or a push when both pictures already move that way, zoom through when the next place lies inside this one, a flash or a glitch on a hit. One kind for the whole film, twice or three times, or it's a catalogue. It stays on the beat the cut was on.

## Speed
A ramp makes a move feel like a choice: normal, fast through the boring part, slow exactly at the best moment. On a clip that lies on the timeline: `{"op":"speed","id":"surf","points":[[0,1],[0.25,1],[0.4,5],[0.55,5],[0.62,0.25],[1,0.25]],"keep":true}`, in shares of its time, and no cut moves. Or `footage` with `speed: [[0,1],[1.8,1],[2.3,6],[3.4,6],[3.7,0.3],[4.6,0.3],[5,1]]` in seconds of the source for a new file. The slow part starts just before the peak and sits on the hit in the music. What lies between two frames is drawn by a model, so 0.2 still flows; wild water and wings below that turn soft.

## Things that stick
`track` follows a face, a wheel, a ball, a plate; `kit.follow(tl, '#label', 'ball', { on: '#clip', x: 160, y: -120 })` puts a name, an arrow or a number beside it. For a blur over a face or a plate: an element with `backdrop-filter: blur(26px)`, round, `{ near: 1 }`. It looks like much work, and once in a film is enough.

## Words behind a person
`cutout` with the video and 2 to 6 seconds. Three layers with the same start: the clip, the words, the lifted person. The words are huge, a third of them covered. In a scene:
```html
<div class="fill"><video id="walk-src" src="assets/walk.mp4" muted playsinline data-start="0" data-duration="3" data-media-start="4" data-track-index="1" style="width:100%;height:100%;object-fit:cover"></video></div>
<h1 id="walk-word" data-layout-allow-occlusion>HOME</h1>
<div class="fill"><video id="walk-cut" src="assets/walk-cut.webm" muted playsinline data-start="0" data-duration="3" data-track-index="2" style="width:100%;height:100%;object-fit:cover"></video></div>
```
The same lift with a still (`footage` still, `cutout`) makes freeze-name and echo.

## Going closer, moving
Where the clip lies, with `timeline`: `{"op":"shot","id":"talk","move":{"from":[50,50,1],"to":[48,36,1.15]}}` pushes in over the whole clip, `"at":3.2,"for":0.16,"ease":"power3.out"` with zoom 1.3 is a punch-in on a word, the same from and to a tighter crop. x and y are where the face is, in percent. Split a clip and give every other piece a tighter crop, and one camera looks like two. `"look"` in the same op gives it light and colours; what fits one shot goes on all of them.
A scene (`<video>` inside a wrapper, `kit.punch` and the camera on the wrapper) is only needed when words, cutouts or other layers move along with it.

## On the timeline
Pieces the person should be able to move by hand are clips of their own: `timeline` add with `src`, `start`, `from` (where in the source) and `duration`. `shape: 'tall'` follows the person when a wide clip has to become a short. Old film: `find` video, then look archive, a handwritten date, projector noise (`sound` static at 0.15).
