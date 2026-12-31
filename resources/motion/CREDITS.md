# What Motion is made with

In this folder:

- `runtime.js` plays films in the preview. It's the runtime of [HyperFrames](https://github.com/heygen-com/hyperframes) 0.10.84 by HeyGen, unchanged. Apache-2.0. The player around it is in `src/renderer/src/motion/player`.
- `blocks.json` lists the pieces of the HyperFrames catalog, so they can be searched offline. The pieces themselves are fetched from there when a film uses one. Apache-2.0.
- `guides/` and `brief.md` are Rout's own words. Some of the numbers in `guides/motion.md` and some rules in `guides/format.md`, `guides/story.md` and `guides/review.md` go back to the HyperFrames skill files. Apache-2.0.
- `bench/speech.mjs` turns English into sounds the way [misaki](https://github.com/hexgrad/misaki) does. Apache-2.0.
- `starter/` (the kit), `preview.js`, `bridge.cjs` and `bench/bench.mjs` belong to Rout. MIT.

Fetched on the person's computer when they ask for it, each from its makers and checked against a known hash:

- [bloodmotion](https://github.com/bikinmotion/bloodmotion) 0.5.0 draws, checks and writes films. Written in Blood. Apache-2.0.
- [BEN2](https://huggingface.co/PramaLLC/BEN2) lifts subjects off their background. MIT.
- [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) sees depth in a photo. Apache-2.0.
- [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) speaks. Apache-2.0.
- [Whisper](https://github.com/openai/whisper) by way of [whisper.cpp](https://github.com/ggml-org/whisper.cpp) writes down speech. MIT.
- [ONNX Runtime](https://github.com/microsoft/onnxruntime) runs the models. MIT.
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) opens video links. The Unlicense; its Windows build carries GPL parts.
- [GSAP](https://gsap.com) moves things. Free to use, also commercially, under GSAP's own [licence](https://gsap.com/community/standard-license/), which isn't an open source one. It goes into each film's folder.

Photos, films, sounds, icons, fonts and models that a film uses are listed with their makers and licences in that film's `.rout/credits.json`.
