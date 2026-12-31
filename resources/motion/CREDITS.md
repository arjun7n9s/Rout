# What Motion is made with

In this folder:

- `runtime.js` plays films in the preview. It's the runtime of [HyperFrames](https://github.com/heygen-com/hyperframes) 0.10.84 by HeyGen, unchanged. Apache-2.0. The player around it is in `src/renderer/src/motion/player`.
- `blocks.json` lists the pieces of the HyperFrames catalog, so they can be searched offline. The pieces themselves are fetched from there when a film uses one. Apache-2.0.
- `guides/` and `brief.md` are Rout's own words. Some of the numbers in `guides/motion.md` and some rules in `guides/format.md`, `guides/story.md` and `guides/review.md` go back to the HyperFrames skill files. Apache-2.0.
- `bench/speech.mjs` turns English into sounds the way [misaki](https://github.com/hexgrad/misaki) does. Apache-2.0.
- `starter/` (the kit), `preview.js`, `bridge.cjs` and `bench/` otherwise belong to Rout. MIT. The hand-held camera in the kit was recorded from real cameras by Nathan Vegdahl and Ian Hubert for [Camera Shakify](https://github.com/EatTheFuture/camera_shakify): the data, not the code. CC0.

Built with Rout from `src/stage`: the studio for things in three dimensions, which goes into each film's folder. It draws with [three.js](https://threejs.org). MIT.

Fetched on the person's computer when they ask for it, each from its makers and checked against a known hash:

- [bloodmotion](https://github.com/bikinmotion/bloodmotion) 0.5.0 draws, checks and writes films. Written in Blood. Apache-2.0.
- [BEN2](https://huggingface.co/PramaLLC/BEN2) lifts subjects off their background. MIT.
- [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) sees depth in a photo. Apache-2.0.
- [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) speaks. Apache-2.0.
- [Whisper](https://github.com/openai/whisper) by way of [whisper.cpp](https://github.com/ggml-org/whisper.cpp) writes down speech. MIT.
- [ONNX Runtime](https://github.com/microsoft/onnxruntime) runs the models. MIT.
- [Sculta](https://github.com/wrong-nebula/sculta) 0.6.0 builds models in three dimensions from a script. MIT.
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) opens video links. The Unlicense; its Windows build carries GPL parts.
- [GSAP](https://gsap.com) moves things. Free to use, also commercially, under GSAP's own [licence](https://gsap.com/community/standard-license/), which isn't an open source one. It goes into each film's folder.

Photos, films, sounds, icons, fonts and models that a film uses are listed with their makers and licences in that film's `.rout/credits.json`.

## The pictures in the techniques

Free photos from StockSnap, under CC0: skater by Willian Was (https://stocksnap.io/photo/skateboarder-jump-YRZ9JYHXXF); park by Jay Mantri (https://stocksnap.io/photo/skatepark-half-pipe-BBA96CDDCD); hiker by Burst (https://stocksnap.io/photo/hiker-sunset-CEXAWQJUOS); peak by Burst (https://stocksnap.io/photo/hiker-mountains-WESFMRUJB2); surfer by Wyncliffe (https://stocksnap.io/photo/surfer-wave-VG0TG1V0XV); pour by Burst (https://stocksnap.io/photo/barista-pourover-6B1SUAYDO1); cup by Kristin Hardwick (https://stocksnap.io/photo/barista-latte-UURYRCF9I6); bar by Afta Putta Gunawan (https://stocksnap.io/photo/restaurant-bar-KI4IDLRWIJ); woman by Joseph L. Etchingham (https://stocksnap.io/photo/woman-portrait-KHUKGKJ70W).

moon: NASA's Goddard Space Flight Center (GSFC_20171208_Archive_e000868), public domain. world: outlines from Natural Earth, public domain.

Made for Rout: the models laptop, phone and speaker, and the invented apps app-wide, app-phone, pane-chat, pane-code and pane-plan. MIT, like Rout.
