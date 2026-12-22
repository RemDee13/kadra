# The `kadra` command

The `kadra-video` package installs a `kadra` command. Run it with `npx kadra` in a project, or from a `package.json` script.

```
kadra render <entry> <composition> <output>   Render a video file or a PNG sequence
kadra still <entry> <composition> <output>    Render one frame to PNG
kadra preview <entry>                          Play and step through frames in the browser
kadra compositions <entry>                     List the compositions of a project
kadra bundle <entry> <folder>                  Build the project into a site folder
kadra browser install                          Download Chrome Headless Shell
```

`<entry>` is the file whose default export is the project's compositions. `render`, `still` and `compositions` also take a folder made by `kadra bundle` in its place, and render from it without building again. `kadra <command> --help` shows the options of a command, and `kadra --version` the version.

## `kadra render`

```bash
npx kadra render scenes.tsx intro out/intro.mp4 --props '{"title":"Episode 12"}'
```

Renders a composition to a video file, or to a folder of PNG frames. It prints the progress on one line; Ctrl+C stops the render and deletes the unfinished file.

| Option | Meaning |
| --- | --- |
| `--props <json\|@file>` | Props merged over the composition's defaults, as JSON or from a JSON file: `--props @props.json` |
| `--codec <codec>` | `h264`, `prores`, `prores-4444`, `vp9`, `gif` or `png`. Default: `vp9` for a `.webm` output, `gif` for a `.gif` output, otherwise `h264` |
| `--alpha` | Keep transparency: `prores-4444`, `vp9`, `gif` and `png` only |
| `--crf <n>` | H.264 and VP9 quality, lower is better. Default: 18, or 30 for VP9 |
| `--image-format <format>` | How frames leave Chrome: `png` (default) or `jpeg` |
| `--jpeg-quality <n>` | 0 to 100. Default: 90 |
| `--concurrency <n>` | Tabs drawing frames at once. Default: from the CPU cores and free memory |
| `--from <frame>` | First frame to render. Default: 0 |
| `--duration <frames>` | How many frames to render. Default: to the end |
| `--muted` | Leave the sound out |

See [codecs](rendering.md#codecs) for the outputs each codec writes.

## `kadra still`

```bash
npx kadra still scenes.tsx intro out/frame.png --frame 45
```

Renders one frame to PNG.

| Option | Meaning |
| --- | --- |
| `--frame <n>` | The frame to render. Default: 0 |
| `--props <json\|@file>` | As for `render` |
| `--alpha` | Transparent where the scene paints nothing; otherwise the frame is on white |

## `kadra compositions`

```bash
npx kadra compositions scenes.tsx
```

Lists the compositions with their size, frame rate and length for the default props. With `--json` it prints a JSON array of `{ id, defaultProps, metadata }`, for scripts.

## `kadra preview`

```bash
npx kadra preview scenes.tsx
```

Serves the project on `127.0.0.1` to open in a browser. See [Preview](preview.md).

| Option | Meaning |
| --- | --- |
| `--port <n>` | Port to listen on. Default: 4100, or the next free one; 0 for any free port |

## `kadra bundle`

```bash
npx kadra bundle scenes.tsx site
npx kadra render site intro out/intro.mp4
```

Builds the project into a folder: the render page, its scripts and the files they import. `render`, `still` and `compositions` take the folder in place of `<entry>`, and [the player](player.md) plays it. The folder must be new, empty or an earlier build, which the new one replaces once it has finished. Render from it with the same kadra version that built it. See [A site built once](rendering.md#a-site-built-once).

## `kadra browser install`

```bash
npx kadra browser install
```

Downloads the Chrome Headless Shell version kadra renders with, unless it is already there, into the user cache. With `--project` it goes into `node_modules/.cache/kadra` of the current folder instead. `KADRA_CACHE_DIR`, when set, is used instead of both.

## Options for every project command

`render`, `still`, `compositions` and `preview` also take:

| Option | Meaning |
| --- | --- |
| `--asset-root <name=folder>` | Serve a folder to scenes as `assetUrl(name, …)`. Repeat it for more folders |
| `--ffmpeg <path>` | The ffmpeg to use. Default: `ffmpeg` on the `PATH` |
| `--ffprobe <path>` | The ffprobe to use. Default: `ffprobe` on the `PATH` |
| `--chrome <path>` | A Chrome Headless Shell installed some other way. Not for `preview`, which uses your own browser |
| `--network <all\|local>` | `local`: render pages reach only kadra's own server; for props and media you do not trust, see [Rendering](rendering.md#props-and-media-you-do-not-trust). Default: `all`. Not for `preview` |

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | The command failed; the reason is on stderr |
| 2 | Wrong arguments |
| 130 | Stopped with Ctrl+C |

With `KADRA_DEBUG=1`, a failure also prints its stack trace.
