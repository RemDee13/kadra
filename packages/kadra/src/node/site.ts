import { mkdir, mkdtemp, readdir, readFile, rename, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { z } from 'zod';
import {
  checkEntry,
  SITE_MANIFEST,
  startSite,
  writeSite,
  type Site,
  type SiteServeOptions,
} from './bundle.ts';
import { removePath } from './remove.ts';
import {
  answerSiteRequest,
  checkAssetRoots,
  decodeSegments,
  hasPlainPath,
  isRead,
  type SiteFiles,
} from './server.ts';
import { SoundTracks } from './sound-tracks.ts';
import { kadraVersion } from './version.ts';
import { FrameServer } from './video/frame-server.ts';

export interface BuildSiteOptions {
  /** The file whose default export is the project's compositions. */
  entry: string;
  /**
   * The folder to write the site to: a new or empty one, or an earlier build, which the
   * new one replaces once it is done.
   */
  outDir: string;
}

export interface BuiltSite {
  /** The site's folder, as an absolute path. */
  readonly dir: string;
  /** The version of kadra that built it, which must also serve it. */
  readonly kadra: string;
}

export interface ServeSiteOptions extends SiteServeOptions {
  /** A folder made by `buildSite()` or `kadra bundle`. */
  dir: string;
}

export interface SiteHandlerOptions extends ServeSiteOptions {
  /**
   * The path the site is served under, as the requests that reach the handler have it.
   * Default: `/`. A request for another path goes to `next`, or gets a 404 without one.
   */
  basePath?: string | undefined;
  /**
   * The pages that may show the site in a frame, as in CSP `frame-ancestors`.
   * Default: `["'self'"]`, the site's own origin; `[]` allows none.
   */
  frameAncestors?: readonly string[] | undefined;
}

/**
 * Serves a built site from a server of your own: Node's `http`, or anything that takes
 * `(request, response, next)`, such as Express or Connect.
 */
export interface SiteHandler {
  (request: IncomingMessage, response: ServerResponse, next?: (error?: unknown) => void): void;
  /** Stops ffmpeg and removes the sound tracks made for playback. Safe to call twice. */
  close(): Promise<void>;
}

const Manifest = z.object({ kadra: z.string() });

/**
 * Builds a project into a folder that `serveSite()` renders from and `createSiteHandler()`
 * serves to a player, with no Vite at that point.
 */
export async function buildSite(options: BuildSiteOptions): Promise<BuiltSite> {
  const entry = await checkEntry(options.entry);
  const out = path.resolve(options.outDir);
  const existing = await stat(out).catch(() => undefined);
  if (existing) {
    if (!existing.isDirectory()) throw new Error(`${out} is a file; give a folder for the site`);
    const names = await readdir(out);
    if (names.length > 0 && !names.includes(SITE_MANIFEST)) {
      throw new Error(
        `${out} is not empty and holds no site built by kadra; give a new or empty folder`,
      );
    }
  }
  await mkdir(path.dirname(out), { recursive: true });
  // Built next to the folder and put in place when done, so a failed build leaves the
  // earlier one as it was.
  const temp = await mkdtemp(path.join(path.dirname(out), `.${path.basename(out)}-`));
  try {
    await writeSite(entry, temp);
    if (existing) await removePath(out);
    await rename(temp, out);
  } catch (error) {
    await removePath(temp);
    throw error;
  }
  return { dir: out, kadra: await kadraVersion() };
}

/**
 * The absolute path of a site built by this version of kadra: the render page and its
 * scripts must match the code that drives them.
 */
export async function checkSite(dir: string): Promise<string> {
  const resolved = path.resolve(dir);
  const text = await readFile(path.join(resolved, SITE_MANIFEST), 'utf8').catch(() => undefined);
  if (text === undefined) {
    throw new Error(`${resolved} is not a site built by kadra: it has no ${SITE_MANIFEST}`);
  }
  let manifest;
  try {
    manifest = Manifest.parse(JSON.parse(text));
  } catch (error) {
    throw new Error(`${path.join(resolved, SITE_MANIFEST)} is not a kadra site manifest`, {
      cause: error,
    });
  }
  const version = await kadraVersion();
  if (manifest.kadra !== version) {
    throw new Error(
      `${resolved} was built by kadra ${manifest.kadra} and this is kadra ${version}; ` +
        'build it again with this version',
    );
  }
  return resolved;
}

/** Serves a built site on 127.0.0.1 for renders, as `bundle()` does, until `dispose()`. */
export async function serveSite(options: ServeSiteOptions): Promise<Site> {
  return startSite(await checkSite(options.dir), options);
}

function basePathOf(given: string | undefined): string {
  const base = given ?? '/';
  if (!base.startsWith('/') || !hasPlainPath(base) || /[?#]/.test(base)) {
    throw new RangeError(`basePath must be a plain path starting with "/", got "${base}"`);
  }
  return base.endsWith('/') ? base : `${base}/`;
}

/**
 * Serves a built site, with its asset roots, video frames and sound tracks, from your own
 * server, for `kadra-video/player`. It does no access control: mount it where your server
 * checks who may see the files.
 */
export async function createSiteHandler(options: SiteHandlerOptions): Promise<SiteHandler> {
  const dir = await checkSite(options.dir);
  const roots = options.assetRoots ?? {};
  checkAssetRoots(roots);
  const base = basePathOf(options.basePath);
  const ancestors = options.frameAncestors ?? ["'self'"];
  const pageHeaders = {
    'Content-Security-Policy': `frame-ancestors ${ancestors.length > 0 ? ancestors.join(' ') : "'none'"}`,
  };
  const frames = new FrameServer({
    ffmpegPath: options.ffmpegPath,
    ffprobePath: options.ffprobePath,
  });
  const sounds = new SoundTracks({
    ffmpegPath: options.ffmpegPath,
    probe: (file) => frames.probe(file),
  });
  const site: SiteFiles = { siteDir: dir, roots, videoFrames: frames, soundTracks: sounds };

  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
    next: ((error?: unknown) => void) | undefined,
  ): Promise<void> => {
    const raw = request.url ?? '/';
    const url = new URL(raw, 'http://kadra.invalid');
    // The path as sent: whether it is the site's is decided before any `..` is folded.
    const end = raw.search(/[?#]/);
    const rawPath = end === -1 ? raw : raw.slice(0, end);
    if (!rawPath.startsWith(base)) {
      if (rawPath === base.slice(0, -1) && base !== '/') {
        // Relative, so it holds behind a proxy that serves the site under another path.
        const last = base.slice(0, -1).split('/').pop() ?? '';
        response.writeHead(308, { Location: `${last}/${url.search}` }).end();
        return;
      }
      if (next) next();
      else response.writeHead(404).end();
      return;
    }
    response.setHeader('Cache-Control', 'no-cache');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (!isRead(request, response)) return;
    const rest = hasPlainPath(raw) ? decodeSegments(rawPath.slice(base.length)) : undefined;
    if (!rest) {
      response.writeHead(404).end();
      return;
    }
    await answerSiteRequest(site, request, response, url, rest, { pageHeaders, revalidate: true });
  };

  let closing: Promise<void> | undefined;
  return Object.assign(
    (request: IncomingMessage, response: ServerResponse, next?: (error?: unknown) => void) => {
      // What failed stays on the server: the message may hold its paths.
      answer(request, response, next).catch(() => {
        if (!response.headersSent) response.writeHead(500);
        response.end();
      });
    },
    {
      close() {
        closing ??= Promise.allSettled([frames.close(), sounds.close()]).then(() => undefined);
        return closing;
      },
    },
  );
}
