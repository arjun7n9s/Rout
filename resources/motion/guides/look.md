# look: choosing a style and holding it, so the film doesn't look generated

Left alone, every film comes out the same: dark gradient, glow, thin white type in the middle. Decide the look before the first scene, from something outside: the person's reference, a brand, the subject's own time and material.

## Decide with numbers
Write these as variables into index.html's `:root` and keep to them:
- **Ground**: one colour or material (paper, cork, a wall, a photo out of focus, black space with dust). Not a gradient over the whole frame.
- **Type**: one loud face with a voice and one quiet one. The loud one at 12 to 30% of the frame's height, tight (line height .85 to 1, tracking -2%). League Gothic and Bebas Neue for posters, Archivo Black for shouting, Playfair Display or EB Garamond for a past, Space Mono for machines, a handwritten Google font (Caveat, Permanent Marker, Nanum Pen Script) for a person's note.
- **Colours**: ground, ink and one accent that only sits on what matters. Take them out of the main picture.
- **Material**: how things exist in this world: cut out with a white edge and a shadow, printed in dots, pinned, projected, made of metal. All of them in the same way.
- **Light**: where it comes from. All shadows fall the same way.

## Worlds that work
- **Paper on a desk**: photos cut out, torn paper, tape, ink arrows, two printed colours (guide collage).
- **Black space**: things float in the dark with bright edges, metal type, one travelling camera (guide storytime).
- **Real photo, moving**: one great photo with `depth`, big type partly behind the subject.
- **Poster**: two flat colours, type so big it's cut off by the frame, one black and white cutout breaking out of it.
- **Screen**: the real product, huge, cropped to the one thing that matters (guide launch).
- **Old film**: archive footage (`find` video, `footage` look archive), handwritten dates, hard cuts.
- **A made world**: every picture from `imagine` in one stated style (the same words for style, light and lens in every prompt, and `like` with the first picture).
- **3D**: one object, well lit, turning into place (guide 3d).

## In every frame
- One thing is biggest. Put it off the middle, or so big that it's cut off.
- Three depths: something near and soft, the subject, something far. It costs one more layer and looks ten times richer.
- Nothing sits on nothing: objects throw a shadow on the ground or have an edge of light.
- Type over a picture needs a quiet place in it, a dark side, or its own strip of paper. No grey box behind text.
- A little grain (`kit.grain` 0.15 to 0.3) and a vignette hold different pictures together. Grade them alike: the same `footage` look, `filter: contrast() saturate() sepia()`.
- Empty space is fine when it's meant: then it's most of the frame and the subject is strong.

## With their brand
Take colours, fonts and logo from their site (`capture`) or files. Never draw a logo from memory; ask for the file or leave the name as type.
