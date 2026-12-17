# kadra

Video editing and animation in code: write scenes in React, render frames in headless Chrome, encode with ffmpeg.

> **Status: early development.** Nothing is published yet. Versions 0.x are experimental, and the API will change between releases.

## Planned for 0.1

- Scenes in React: compositions, sequences, layers and a frame clock
- Animation: interpolation, easing curves, keyframes
- Media: images, video, audio and fonts; video frames are decoded by ffmpeg, so the preview shows the same frame as the render
- Output: PNG stills, H.264, ProRes 422 and 4444, VP9 with alpha, PNG sequences
- Rendering on your own machine or server, with no accounts or license keys
- A CLI and a frame-by-frame preview in the browser

kadra will need Node.js 22.18 or newer and ffmpeg on `PATH`. ffmpeg and Chrome are not bundled: Chrome Headless Shell is downloaded by a `kadra browser install` command.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Every commit needs a DCO sign-off.

## License

[Apache-2.0](LICENSE). Copyright 2026 Anton Pavlov.
