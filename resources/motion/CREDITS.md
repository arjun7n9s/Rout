# What Motion is made with

In this folder:

- `runtime.js` plays films in the preview. It's the runtime of [HyperFrames](https://github.com/heygen-com/hyperframes) 0.10.84 by HeyGen, unchanged. Apache-2.0. The player around it is in `src/renderer/src/motion/player`.
- `blocks.json` lists the pieces of the HyperFrames catalog, so they can be searched offline. The pieces themselves are fetched from there when a film uses one. Apache-2.0.
- `guides/` and `brief.md` are Rout's own words. Some of the numbers in `guides/motion.md` and some rules in `guides/format.md`, `guides/story.md` and `guides/review.md` go back to the HyperFrames skill files. Apache-2.0.
- `bench/speech.mjs` turns English into sounds the way [misaki](https://github.com/hexgrad/misaki) does. Apache-2.0.
- `starter/` (the kit), `preview.js`, `bridge.cjs` and `bench/` otherwise belong to Rout. MIT. The hand-held camera in the kit was recorded from real cameras by Nathan Vegdahl and Ian Hubert for [Camera Shakify](https://github.com/EatTheFuture/camera_shakify): the data, not the code. CC0.

- `reels.txt` lists four thousand film sounds. Sound editors in Hollywood recorded them from the thirties to the nineties, and Craig Smith saved them for the [USC Optical Sound Effects Library](https://archive.org/details/usc-sound-effect-archive). The sounds themselves come from the Internet Archive when a film uses one. CC0.

Built with Rout from `src/stage`: the studio for things in three dimensions, which goes into each film's folder. It draws with [three.js](https://threejs.org). MIT. The land on its globe is from [Natural Earth](https://www.naturalearthdata.com), public domain.

Fetched on the person's computer when they ask for it, each from its makers and checked against a known hash:

- [bloodmotion](https://github.com/bikinmotion/bloodmotion) 0.5.0 draws, checks and writes films. Written in Blood. Apache-2.0.
- [BEN2](https://huggingface.co/PramaLLC/BEN2) lifts subjects off their background. MIT.
- [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) sees depth in a photo. Apache-2.0.
- [RIFE](https://github.com/hzwer/Practical-RIFE) draws the pictures between two frames, for slow motion. MIT.
- [Foveacast](https://github.com/khawkins98/foveacast-training) 0.2.0 says where people look first. It's [MSI-Net](https://github.com/alexanderkroner/saliency) by Alexander Kroner and others, taught by Ken Hawkins with [UEyes](https://zenodo.org/records/8010312) by Yue Jiang and others, which followed the eyes of sixty-two people. MIT, MIT and CC BY 4.0.
- [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) speaks, in a [build](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped) that also says how long every sound lasts. Apache-2.0.
- [SigLIP](https://huggingface.co/google/siglip-base-patch16-224) by Google knows what a picture shows. Of a hundred finds the right ones come first, and it can tell whether a picture goes with what is being said. Apache-2.0.
- [Whisper](https://github.com/openai/whisper) by way of [whisper.cpp](https://github.com/ggml-org/whisper.cpp) writes down speech. MIT.
- [ONNX Runtime](https://github.com/microsoft/onnxruntime) runs the models. MIT.
- [Sculta](https://github.com/wrong-nebula/sculta) 0.6.0 builds models in three dimensions from a script. MIT.
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) opens video links. The Unlicense; its Windows build carries GPL parts.
- [GSAP](https://gsap.com) moves things. Free to use, also commercially, under GSAP's own [licence](https://gsap.com/community/standard-license/), which isn't an open source one. It goes into each film's folder.

The catalogue of the prop house, `data/props-1.gz`, is made by `scripts/props.py` from three open data sets, all under ODC-By 1.0: the models in [Objaverse](https://huggingface.co/datasets/allenai/objaverse) by the Allen Institute for AI, people's judgement of them in [Objaverse++](https://huggingface.co/datasets/cindyxl/ObjaversePlusPlus), and what each one shows, as [Cap3D](https://huggingface.co/datasets/tiange/Cap3D) put it. The models belong to those who built them and put them on Sketchfab under CC0 or CC BY.

Seven thousand sounds under CC0 are found in the [free-sfx-library](https://github.com/Robj1925/free-sfx-library) Robj1925 collected. Grounds, skies and some models come from [Poly Haven](https://polyhaven.com), CC0.

Photos, films, sounds, icons, fonts and models that a film uses are listed with their makers and licences in that film's `.rout/credits.json`.

## The techniques

The scenes in `craft/`, their words and their pictures were made for Rout. Some began with a recipe from [video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) (Apache-2.0), whose makers write down what went wrong and which numbers put it right: off-the-chart, title-steps-back, word-slot, second-thought, page-wall, flows-into-one, read-by-light, all-but-one, lights-wave, needle, rows-of-words, many-hands, it-listens, day-to-night, hard-stop, card-ring, dealt, trailer-bumper and on-threes. Rout's scenes for them are written from nothing.

## The pictures in the techniques

Free photos from StockSnap, under CC0: skater by Willian Was (https://stocksnap.io/photo/skateboarder-jump-YRZ9JYHXXF); park by Jay Mantri (https://stocksnap.io/photo/skatepark-half-pipe-BBA96CDDCD); hiker by Burst (https://stocksnap.io/photo/hiker-sunset-CEXAWQJUOS); peak by Burst (https://stocksnap.io/photo/hiker-mountains-WESFMRUJB2); surfer by Wyncliffe (https://stocksnap.io/photo/surfer-wave-VG0TG1V0XV); pour by Burst (https://stocksnap.io/photo/barista-pourover-6B1SUAYDO1); cup by Kristin Hardwick (https://stocksnap.io/photo/barista-latte-UURYRCF9I6); bar by Afta Putta Gunawan (https://stocksnap.io/photo/restaurant-bar-KI4IDLRWIJ); woman by Joseph L. Etchingham (https://stocksnap.io/photo/woman-portrait-KHUKGKJ70W); eye by Skitter Photo (https://stocksnap.io/photo/eye-FURMEWK4OJ); tv by Pawel Kadysz (https://stocksnap.io/photo/tv-television-UNR73B9XH9).

moon: NASA's Goddard Space Flight Center (GSFC_20171208_Archive_e000868), public domain. world: outlines from Natural Earth, public domain.

Old photographs that belong to everybody, by way of Wikimedia Commons: worker is Power house mechanic working on steam pump by Lewis Hine, 1920, public domain; icarus is Icarus, Empire State Building by Lewis Hine, 1930, from The Metropolitan Museum of Art (DT1655), CC0; launch (GPN-2000-000628) and liftoff (KSC-67PC-0435) are by NASA, public domain; faces are six people who came through Ellis Island, photographed there by Augustus F. Sherman between 1905 and 1914, public domain. What the example scenes say next to these faces is made up.

Made for Rout: the models laptop, phone and speaker, the empty window, and the invented apps app-wide, app-phone, pane-chat, pane-code and pane-plan. MIT, like Rout.
