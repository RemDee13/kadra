# kadra documentation

kadra makes videos from React components: headless Chrome draws every frame, and ffmpeg encodes the frames. These pages describe kadra 0.7. Versions 0.x are experimental, and the API may change between minor versions; the [changelog](../CHANGELOG.md) lists every change.

- [Getting started](getting-started.md): install kadra, write a first scene, preview it and render it.
- [Compositions and time](compositions.md): `defineComposition`, props, `Sequence`, `Layer`, `useFrame` and `useTimeline`.
- [Animation](animation.md): `interpolate`, easing curves and `keyframes`.
- [Scenes and transitions](scenes.md): `Scenes`, `Scene`, crossfade, slide, push and wipe, `useSceneTransition`.
- [Captions](captions.md): `parseCaptions` for SRT and WebVTT, and `useCaption`, word by word.
- [Images, fonts, video and sound](media.md): `Image`, `useFonts`, `Video`, `Audio`, and where their files come from.
- [Lottie](lottie.md): `<Lottie>` from `kadra-video/lottie`, for animations from After Effects and Lottie editors.
- [3D](three.md): `<ThreeLayer>` from `kadra-video/three`, with three.js and react-three-fiber.
- [When a frame is ready](readiness.md): what kadra waits for before it captures a frame, and `useHold`.
- [Rendering from Node](rendering.md): `bundle`, `buildSite`, `serveSite`, `renderStill`, `renderVideo`, codecs, alpha and the browser.
- [Player](player.md): `kadra-video/player` plays a composition in your own web app, served by `createSiteHandler`.
- [The `kadra` command](cli.md): every command and option.
- [Preview](preview.md): `kadra preview` and `startPreview`.
- [Troubleshooting](troubleshooting.md): Chrome, ffmpeg, Linux servers and common errors.

The [README](../README.md#how-it-works) explains how a render works, step by step.
