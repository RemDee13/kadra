# Changelog

All notable changes to kadra are listed here. Versions 0.x are experimental: a minor version may change the API, and this file says how.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.7.2] - 2026-12-23

### Fixed

- The npm package now holds the text of its license, Apache-2.0.
- The render page no longer uses an `onerror` attribute, so a Content Security Policy without `'unsafe-inline'` can allow all of it: its own files, and its inline scripts and style by their hashes. Under such a policy, a page whose `entry.js` did not load said so only after 30 seconds.
- `kadra-video/player` painted white under transparent scenes on a page with `<meta name="color-scheme" content="dark">`.

## [0.7.1] - 2026-12-23

### Fixed

- A browser that hung up before a file was answered left that file open on Node 26, which ends the whole process once it collects such a file. It could stop a server that uses `createSiteHandler()`, `kadra preview` or a render. Files are now closed whatever happens to the request.
- On Windows, a render of a project whose path holds a short name, such as `C:\Users\RUNNER~1`, could fail with `useFrame() must be used inside a kadra composition`: depending on timing, the bundle held kadra twice. Short names are now written out before the build.

## [0.7.0] - 2026-12-22

### Added

- `kadra-video/player`: `createPlayer()` and the React `<Player>` play a composition inside your own web app, with sound, scaled to fit their element. They take props, seek, play, pause, loop and report each frame, and bring no controls of their own. The site's page runs in an `<iframe>`, driven through a `MessagePort`, so the site may be on another origin. With `media: 'browser'`, the default, the browser plays video and sound files itself, and a paused frame is the exact frame of a render. With `media: 'server'`, ffmpeg decodes every frame and sound as in `kadra preview`.
- `buildSite()` and `kadra bundle <entry> <folder>` build a project once into a folder. `serveSite()`, and `kadra render`, `still` and `compositions` given the folder in place of the entry, render from it without Vite. A site renders only with the kadra version that built it.
- `createSiteHandler()` serves a built site, its asset roots, video frames and sound tracks from your own Node server, Express or Connect, under a `basePath`, for the player. It does no access control, so mount it behind your own. Pages from other origins may show the site in a frame only when `frameAncestors` names them.

### Changed

- The page asks for `@video` and `@sound` with the path of the file below the site, such as `@assets/footage/clip.mp4`, instead of its full URL, so a site works behind a proxy and under any path. A full URL is refused there, even one of the site itself.

## [0.6.0] - 2026-12-22

### Added

- HDR video. `<Video>` and `useVideoFrame()` tone map HLG and PQ sources, Dolby Vision on an HLG or PQ base layer included, to SDR BT.709 as they decode them: linear light, BT.709 primaries, the hable curve without desaturation. The frames match a plain ffmpeg conversion through the same filters. Before, kadra drew HDR video as if it were SDR, with washed-out colours. Tone mapping needs ffmpeg's `zscale` filter, which comes with zimg; an ffmpeg without it now fails on HDR video with a message that says so. Dolby Vision without an HLG or PQ base layer is refused.

## [0.5.0] - 2026-12-22

### Added

- Windows. CI runs every test on Windows Server 2025 with Node 24, the rendered examples included, against their own reference frames.

### Fixed

- On Windows, stopping ffmpeg ended only a launcher such as the shim that Chocolatey or Scoop puts on the `PATH`. ffmpeg kept running and holding its files, and kadra could not remove unfinished outputs and temporary folders. kadra now ends the whole process tree there, and retries removing temporary files for a moment.

## [0.4.0] - 2026-12-22

### Added

- `kadra-video/lottie`: `<Lottie>` plays a Lottie animation from `animationData` or a `src` URL, drawn as SVG by lottie-web on the composition's clock, with `trimStart`, `speed`, `loop` and `fit`. Each frame waits for the animation, its fonts and its images. lottie-web is an optional peer dependency: install it in projects that use `<Lottie>`.
- `kadra-video/three`: `<ThreeLayer>` draws a three.js scene through react-three-fiber as a full-frame layer, once per frame, after the scene has committed and anything it suspends on has loaded. react-three-fiber's clock is set to the frame's time. three and @react-three/fiber are optional peer dependencies; bundles and the preview use the project's single copy of each.

## [0.3.0] - 2026-12-22

### Added

- Playback in `kadra preview`: *Play* or Space plays from the frame on screen, in real time with the sound of `<Audio>` and `<Video>`, skipping frames it has no time to draw; *Every frame* draws each frame in turn, without sound; *Loop* starts over after the last frame. The preview server makes each source's sound into a WAV track with ffmpeg, through the same filters as a render, keeps it in a temporary folder and removes it on close.

## [0.2.2] - 2026-12-19

### Added

- `network: 'local'` for `launchBrowser()` and the `launch` option of the render functions, and `--network local` for `kadra render`, `still` and `compositions`: a render page reaches only the kadra server of its own site. Everything else fails, whatever the protocol: the internet, the local network, cloud metadata addresses, DNS and the other ports of `127.0.0.1`. Use it when props or media come from people you do not trust. `Browser.newPage()` takes the one origin a page may load from.
- A top-level `types` field in `package.json`, for tools that do not read the types from `exports`.
- Releases are published to npm from GitHub Actions as a trusted publisher, with provenance.

### Fixed

- In Docker, whose `/dev/shm` is 64 MB, Chrome tabs could crash on large frames. On Linux, kadra now starts Chrome with `--disable-dev-shm-usage` when `/dev/shm` is under 512 MB or missing.

## [0.2.1] - 2026-12-19

### Changed

- A new README on GitHub and npm, and a package description and keywords that say what kadra does. No code changed.

## [0.2.0] - 2026-12-19

### Added

- `Scenes` and `Scene` play scenes one after another, cut or brought in by a transition: `crossfade`, `slide`, `push`, `wipe`, or `custom`. Transitions are plain data that a project can store as JSON. `useSceneTransition()` gives a scene its progress in and out, for effects of your own, and `scenesDuration()` the length of a run of scenes.
- `parseCaptions()` reads SubRip and WebVTT captions, WebVTT word timestamps included, and `useCaption()` gives the caption and the word being spoken at each frame.
- GIF output: `codec: 'gif'`, or `kadra render … out.gif`. One palette is built from every frame, so colours do not flicker, and memory does not grow with the length. `alpha: true` keeps clear pixels clear. Above 50 fps, the GIF keeps every second or third frame, since browsers slow shorter GIF frames.
- Video in AVI, MPEG-TS (`.ts`, `.mts`, `.m2ts`, as from AVCHD cameras and OBS), MPEG-PS (`.mpg`, `.vob`), MXF, WMV, FLV, DV and GIF files. None of their ffmpeg demuxers opens another file or a URL. Vite imports GIF files; load the others from an asset root.
- `examples/showreel`: scenes with transitions and word-by-word captions, rendered to GIF.

### Fixed

- A video that cannot seek to its own start, such as an FLV file without an index, gave no frames at its start. kadra no longer seeks when it decodes from the start.

### Security

- ffmpeg and ffprobe read media from local files only.

## [0.1.3] - 2026-12-18

### Security

- The Chrome Headless Shell download is checked against a SHA-256 pinned for each platform, and an archive that differs is refused. Before, only HTTPS protected it.
- ffmpeg and ffprobe open media only in the formats kadra reads: MP4, M4V, MOV, M4A, WebM, MKV, MP3, AAC, WAV, FLAC, Ogg and Opus. An HLS playlist, a concat list or another container that could lead ffmpeg on to other files is refused with an error that names the file.
- `SECURITY.md` says how to report a vulnerability privately.

## [0.1.2] - 2026-12-18

### Fixed

- `bundle()` no longer leaves `NODE_ENV` set to `production` in the calling process, so a program that bundles and then goes on running no longer behaves as a production build. Vite sets it, and `VITE_USER_NODE_ENV`, `BROWSER` and `BROWSER_ARGS` from a project's `.env` file, when they are unset and never unsets them; kadra now unsets them once the bundle is built. A preview keeps them set until it is closed.

## [0.1.1] - 2026-12-18

### Security

- Hidden files and folders, whose names start with a dot such as `.env`, `.git/` or `.npmrc`, are no longer served: not from asset roots, the bundle or, in the preview, the project.
- A request whose path URL parsing would rewrite, through `.` or `..` segments (also percent-encoded), a backslash, a tab or a newline, is refused, as is such a URL in `@video?src=`. Before, such a path could lead from an asset root into the bundle.
- A file is opened before it is checked, and only the file that was checked is read: a folder swapped for a symlink between the check and the read can no longer lead the read out of its root. ffmpeg and ffprobe read served files through that open descriptor on macOS and Linux.

## [0.1.0] - 2026-12-18

### Added

- `kadra preview` and `startPreview()`: step through the frames of a project in the browser, edit props as JSON, and see the frame update when a scene file is saved. Video frames come from the same ffmpeg frame server as in a render.
- Documentation in [`docs/`](docs/README.md): getting started, compositions and time, animation, media, readiness, rendering from Node, the `kadra` command, preview and troubleshooting.
- Issue and pull request templates.

## [0.0.1] - 2026-12-18

The first release, published to reserve the package name.

### Added

- Scene core: `defineComposition` with fixed or computed metadata, `Sequence`, `Layer`, `useFrame`, `useTimeline`, `interpolate`, easing curves, `keyframes` and `useHold`.
- A readiness rule: a frame is captured once nothing holds it, fonts are loaded, images are decoded and two paints have happened.
- Chrome Headless Shell 159.0.8154.107: `installBrowser`, `resolveBrowser` and `launchBrowser`, driven over the DevTools Protocol through a pipe, with transparent capture.
- `bundle()` builds a project with Vite and serves it locally behind an access token; `listCompositions()` and `renderStill()`.
- Media: `Image`, `useImage`, `useFonts`, `Video` and `useVideoFrame` with frames decoded by ffmpeg, `Audio`, and asset roots with `assetUrl()`.
- `renderVideo()`: parallel tabs, H.264, ProRes 422 HQ, ProRes 4444, VP9 and PNG sequences, alpha, a sample-accurate audio mix with per-frame volume, progress, ranges and cancellation.
- The `kadra` command: `render`, `still`, `compositions` and `browser install`.

[0.7.2]: https://github.com/RemDee13/kadra/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/RemDee13/kadra/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/RemDee13/kadra/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/RemDee13/kadra/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/RemDee13/kadra/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/RemDee13/kadra/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/RemDee13/kadra/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/RemDee13/kadra/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/RemDee13/kadra/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/RemDee13/kadra/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/RemDee13/kadra/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/RemDee13/kadra/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/RemDee13/kadra/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/RemDee13/kadra/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/RemDee13/kadra/releases/tag/v0.0.1
