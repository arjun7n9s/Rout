# footage: editing real video: talking people, vlogs, trips, interviews, old film

## Look and listen first
`look` (file) at every clip, `listen` (file, words: true) to every clip with speech. Write down for yourself: the best sentences with their times, the dead stretches, the best pictures. The film is in there; you take the rest away.

## The cut (on the timeline, so the person can move it by hand)
Each piece is its own clip: `timeline` add with `src`, `start`, `from` (where in the source) and `duration`. Same source as often as you like.
- **Speech**: cut 0.05 s before the first sound of a sentence and 0.1 s after its last. Take out "um", false starts and every silence over 0.35 s; leave one or two real pauses before what matters.
- **Jump cuts** need a reason for the eye: go closer at every second or third cut (scale 1.12 to 1.3 on the face, never the same twice running), or lay another picture over it.
- **B-roll** over speech: starts on the noun it shows, 1.2 to 3 s, muted, on a lane above. The voice goes on under it.
- **Sound leads**: let the next voice or place be heard 0.2 to 0.5 s before it's seen, or run on after it. For that the sound is a separate clip: add the file a second time, hide or mute the picture.
- **Music video**: cuts on the bars, the fast ones on beats, one held shot where the song breathes.

## Going closer, moving
For movement on footage put it into a scene (`<video>` inside a wrapper, move the wrapper): `kit.punch(tl, '#wrap', at, { zoom: 1.25, x: 48, y: 36, how: 'snap' })` on a word; `how: 'push'` over a whole sentence. x and y are where the face is, in percent.

## Speed
A ramp makes a move feel like a choice: normal, fast through the boring part, slow exactly at the best moment. `footage` with `speed: [[0,1],[1.8,1],[2.3,6],[3.4,6],[3.7,0.3],[4.6,0.3],[5,1]]`. The slow part sits on the hit in the music. Slow motion below 0.4 needs movement that isn't too wild.

## Words behind a person
`cutout` with the video and 2 to 6 seconds. Three layers with the same start: the clip, the words, the lifted person. The words are huge, a third of them covered. In a scene:
```html
<div class="fill"><video id="walk-src" src="assets/walk.mp4" muted playsinline data-start="0" data-duration="3" data-media-start="4" data-track-index="1" style="width:100%;height:100%;object-fit:cover"></video></div>
<h1 id="walk-word">HOME</h1>
<div class="fill"><video id="walk-cut" src="assets/walk-cut.webm" muted playsinline data-start="0" data-duration="3" data-track-index="2" style="width:100%;height:100%;object-fit:cover"></video></div>
```

## Captions
`listen` with words, then in one scene over the whole stretch: `kit.captions(tl, '#root', [['So', 0.2], …], { max: 3, upper: true })`. One face, thick outline or none, the spoken word marked, never over a mouth. That scene has a transparent root (`background: none`) and lies on the top lane.

## Making it one film
The same look on all clips (`footage` look), the same loudness (`sound: 'voice'` for every voice), `steady` for shaky hands, `shape: 'tall'` follows the person when a wide clip has to become a short. Old film: `find` video, then look archive, a handwritten date, projector noise (`sound` static at 0.15).
