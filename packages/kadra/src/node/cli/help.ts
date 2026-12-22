import type { CommandName } from './args.ts';

const MEDIA = `
  --asset-root <name=folder>  Serve a folder to scenes as assetUrl(name, ...); repeatable
  --ffmpeg <path>             ffmpeg to use (default: ffmpeg on the PATH)
  --ffprobe <path>            ffprobe to use (default: ffprobe on the PATH)`;

const PROJECT = `
Project options:${MEDIA}
  --chrome <path>             A Chrome Headless Shell installed some other way
  --network <all|local>       local: scenes reach only kadra's own server (default: all)`;

const TEXTS: Readonly<Record<CommandName | 'all', string>> = {
  all: `kadra: video editing and animation in code

Usage:
  kadra render <entry> <composition> <output>   Render a video file or a PNG sequence
  kadra still <entry> <composition> <output>    Render one frame to PNG
  kadra preview <entry>                          Play and step through frames in the browser
  kadra compositions <entry>                     List the compositions of a project
  kadra bundle <entry> <folder>                  Build the project into a site folder
  kadra browser install                          Download Chrome Headless Shell

  kadra <command> --help                         Options of a command
  kadra --version

<entry> is the file whose default export is the project's compositions. render,
still and compositions also take a folder made by kadra bundle in its place.`,

  render: `Usage: kadra render <entry> <composition> <output> [options]

Renders a composition to a video file, or to a folder of PNG frames.

Options:
  --props <json|@file>      Props merged over the composition's defaults
  --codec <codec>           h264, prores, prores-4444, vp9, gif or png
                            (default: vp9 for .webm, gif for .gif, otherwise h264)
  --alpha                   Keep transparency: prores-4444, vp9, gif and png only
  --crf <n>                 H.264 and VP9 quality, lower is better (default: 18, VP9 30)
  --image-format <format>   How frames leave Chrome: png (default) or jpeg
  --jpeg-quality <n>        0 to 100 (default: 90)
  --concurrency <n>         Tabs drawing frames at once (default: from cores and memory)
  --from <frame>            First frame to render (default: 0)
  --duration <frames>       How many frames to render (default: to the end)
  --muted                   Leave the sound out
${PROJECT}

Press Ctrl+C to stop; the unfinished file is deleted.`,

  still: `Usage: kadra still <entry> <composition> <output.png> [options]

Renders one frame of a composition to PNG.

Options:
  --frame <n>               The frame to render (default: 0)
  --props <json|@file>      Props merged over the composition's defaults
  --alpha                   Transparent where the scene has no background
${PROJECT}`,

  preview: `Usage: kadra preview <entry> [options]

Serves the project on 127.0.0.1 to open in a browser: pick a composition, step
through its frames and edit its props. Saving a scene file reloads the frame.

Options:
  --port <n>                  Port to listen on (default: 4100, or the next free one;
                              0 for any)${MEDIA}

Press Ctrl+C to stop.`,

  compositions: `Usage: kadra compositions <entry> [options]

Lists the compositions a project exports, with their size, frame rate and length
for the default props.

Options:
  --json                    Print JSON, with the default props
${PROJECT}`,

  bundle: `Usage: kadra bundle <entry> <folder>

Builds the project into a folder: the render page, its scripts and the files they
import. kadra render, still and compositions take the folder in place of <entry>
and render from it without building again; createSiteHandler() and serveSite()
serve it from Node. Serve it with the kadra version that built it.

The folder must be new, empty or an earlier build, which the new one replaces.`,

  browser: `Usage: kadra browser install [--project]

Downloads the Chrome Headless Shell version kadra renders with, unless it is
already there.

Options:
  --project                 Install into node_modules/.cache/kadra of this folder
                            instead of the user's cache

KADRA_CACHE_DIR, when set, is used instead of both.`,
};

export function helpText(topic: CommandName | undefined): string {
  return TEXTS[topic ?? 'all'];
}
