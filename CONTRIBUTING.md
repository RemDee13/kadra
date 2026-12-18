# Contributing to kadra

kadra is in early development (0.x) and its API changes often. For anything bigger than a small fix, please open an issue first so we can agree on the approach before you write the code.

## Developer Certificate of Origin

kadra uses the [Developer Certificate of Origin 1.1](https://developercertificate.org/) (DCO) instead of a contributor license agreement. By signing off a commit, you certify that you wrote the change or otherwise have the right to submit it under the project's license, Apache-2.0.

Every commit must end with a `Signed-off-by` line that matches the commit author:

```text
Signed-off-by: Your Name <you@example.com>
```

Git adds this line when you commit with `-s`:

```bash
git commit -s -m "fix: handle empty sequences"
```

Use a name you are known by. Anonymous contributions can't be accepted.

If you forgot to sign off:

- the last commit: `git commit --amend --signoff --no-edit`
- several commits on your branch: `git rebase --signoff main`

Then update the pull request with `git push --force-with-lease`.

CI checks every commit of a pull request, except merge commits, and fails when a sign-off is missing or doesn't match the author. To run the same check locally:

```bash
pnpm check:dco origin/main HEAD
```

## Development setup

You need Node.js 22.18 or newer and pnpm 12 (the exact version is in `packageManager` in `package.json`).

```bash
pnpm install
pnpm check
```

`pnpm check` runs the formatter check, lint, type check, tests and the license check, the same as CI.

Tests that need a real browser live in `*.browser.test.ts`, and tests that need ffmpeg in `*.ffmpeg.test.ts`. Both run separately, and need `ffmpeg` and `ffprobe` on your `PATH`:

```bash
pnpm test:browser
```

The command builds the package first, because the projects it renders import the built `kadra-video`, and then runs `kadra browser install`: the first time, it downloads Chrome Headless Shell (about 200 MB unpacked) into your user cache. Set `KADRA_CACHE_DIR` to put it somewhere else.

To look at a project while you change kadra or an example, build the package and run the preview from the repository. It reloads when the example changes; after a change to kadra, run `pnpm build` and start it again:

```bash
pnpm build
node packages/kadra/dist/node/cli/bin.js preview examples/hello-world/index.tsx
```

These tests also render frames of the projects in `examples/` and compare them with the reference frames in `examples/golden/<platform>/`. If your change is meant to alter frames, render new references and look at every changed image before you commit it:

```bash
KADRA_UPDATE_GOLDEN=1 pnpm test:browser
```

CI also follows the quick start of the README in an empty folder: it packs `kadra` as for npm, installs it with npm, and runs the README's scene and `npx kadra render` line. If you change that part of the README, run it locally too; it needs the network:

```bash
pnpm check:quick-start
```

A frame that does not match is written to `out/golden-actual/`; in CI it is uploaded as an artifact of the failed job, which is also how Linux references are made on a Mac.

## Commits and pull requests

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.
- Keep pull requests focused. Tests live next to the code they cover (`*.test.ts`).
- Code, comments and documentation are in English.
- TypeScript is strict. Don't use `any`: take `unknown` and validate it with zod where data enters the program.
- Comments explain why, not what.
- ffmpeg and Chrome run as external processes and are never bundled with the package.
- Code must work on macOS, Linux and Windows: build paths with `node:path` and don't rely on a particular shell.

## Dependencies

Every dependency, dev tools included, must be licensed under MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD or ISC; `pnpm check:licenses` enforces this. GPL, AGPL, MPL and other licenses are not accepted. The rare dev-only exception is allowed by name and license in `scripts/check-licenses.ts`, with the reason next to it. Versions are pinned exactly. Please propose a new dependency in an issue first.

## Releases

A maintainer updates `CHANGELOG.md` and the version in `packages/kadra/package.json`, then pushes a `vX.Y.Z` tag. The Release workflow builds the package and publishes it to npm as a trusted publisher, with provenance; no npm token is kept in the repository or its secrets.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
