# Troubleshooting

## Chrome

**`Chrome Headless Shell 159.0.8154.107 is not installed`**

Run `npx kadra browser install`, or `installBrowser()` from Node. The message lists the folders kadra looked in. If Chrome was installed with `--project` in another folder, or with a different `KADRA_CACHE_DIR`, kadra does not see it.

**`Chrome exited while starting` or `Chrome did not start`**

The message ends with what Chrome printed. The usual causes on Linux:

- *A missing system library*, e.g. `error while loading shared libraries: libnss3.so`. Chrome Headless Shell needs the libraries a desktop Chrome needs. To see which ones are missing:

  ```bash
  ldd "$(node -e "import('kadra-video/node').then((k) => console.log(k.resolveBrowser()))")" | grep 'not found'
  ```

  On Debian and Ubuntu, install the packages that provide them with `apt-get install`; in a slim container image this is usually `libnss3`, `libatk1.0-0`, `libatk-bridge2.0-0`, `libcups2`, `libdrm2`, `libxkbcommon0`, `libxcomposite1`, `libxdamage1`, `libxfixes3`, `libxrandr2`, `libgbm1`, `libpango-1.0-0`, `libcairo2` and `libasound2`, with the names your distribution uses.

- *No usable sandbox.* Chrome isolates its renderers in a sandbox built on Linux user namespaces. Ubuntu 23.10 and later restrict them with AppArmor; allow them with `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, or give Chrome an AppArmor profile.

- *Running as root.* Chrome refuses to sandbox itself as root. In a container, run kadra as an ordinary user. Where that is not possible, turn the sandbox off from Node with `launch: { sandbox: false }`, and render only scenes you trust.

**Chrome runs out of memory, or a tab crashes**

Each tab needs memory for its page and frames. Lower `concurrency` (`--concurrency` on the command line); 1 or 2 is enough on a machine with 8 GB.

In Docker, `/dev/shm` is 64 MB unless the container is started with `--shm-size`. kadra notices a `/dev/shm` under 512 MB and has Chrome keep its shared memory in the temp folder instead, so this alone no longer crashes tabs.

## ffmpeg

**`ffmpeg was not found at "ffmpeg"`**

kadra runs ffmpeg and ffprobe as separate programs and does not install them. Install ffmpeg with your package manager, or pass the paths: `--ffmpeg` and `--ffprobe` on the command line, `ffmpegPath` and `ffprobePath` in `bundle()` and `startPreview()`.

**`Unknown encoder` or a missing filter**

kadra uses ffmpeg's `libx264`, `prores_ks`, `libvpx-vp9`, `aac`, `libopus`, `scale` and `atempo`. The builds from Homebrew and from the Debian and Ubuntu archives have them all; a minimal build may not.

**`This ffmpeg has no zscale filter`**

kadra tone maps HDR video to SDR with ffmpeg's `zscale` filter, which ffmpeg has only when it is built with zimg (`--enable-libzimg`). The Debian and Ubuntu packages have it; Homebrew's ffmpeg does not. Use an ffmpeg with zimg, or convert the clip to SDR before using it.

**Colours of a clip look different in another player**

kadra tags its output as BT.709, limited range, and reads the colour tags of the source clip. A player that ignores the tags, or a source without tags, can show slightly different colours. Compare with the same clip passed through ffmpeg alone: the two should match.

## Scenes

**`Frame not ready after 30000 ms, still held by …`**

Something held the frame too long: an image or font that never loaded, a video that ffmpeg could not decode in time, or a `useHold` that was never released. The message names each hold. See [When a frame is ready](readiness.md).

**`… is not served by kadra: use assetUrl() or import the file`**

Video and sound must come from the project or an asset root, because ffmpeg reads them from disk. Import the file, or serve its folder with `assetRoots` and use `assetUrl()`. See [where files come from](media.md#where-files-come-from).

**`Props must be plain JSON data`**

Props travel to Chrome as JSON. Pass dates as strings, and leave out functions, `Map`s, `undefined` and `NaN`. See [props are JSON](compositions.md#props-are-json).

**Text looks different on another machine**

System fonts differ between machines. Load the fonts a scene uses with `useFonts` or CSS `@font-face`, and the text will look the same everywhere.

**Frames are not what the previous frame left behind**

kadra draws frames in several tabs, in any order. Compute everything from `useFrame()` and the props; see [every frame on its own](compositions.md#every-frame-on-its-own).

## Getting more detail

`KADRA_DEBUG=1` makes the `kadra` command print the stack trace of a failure. When you report a bug, include the kadra, Node.js, ffmpeg and operating system versions, the command or code you ran, and the full error.
