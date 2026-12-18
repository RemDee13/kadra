# Security policy

## Supported versions

kadra is in its 0.x versions. Fixes go into the latest release only, so upgrade to it before you report.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability. Report it privately through [GitHub's private vulnerability reporting](https://github.com/RemDee13/kadra/security/advisories/new) instead, with:

- the kadra version, your operating system, and your Node, ffmpeg and Chrome versions;
- what an attacker controls and what they can reach, with steps or a small project that shows it.

The report stays private until a fix is released. You will be credited in the advisory unless you ask not to be.

## What counts

kadra runs the scenes of a project as code: it bundles them, and Chrome runs them. A project you render can therefore do whatever its code does, so render only projects you trust. Within that, these are in scope:

- the servers kadra starts for renders and for the preview, which are meant to serve only the bundle and the asset roots, and only to the page that holds their token;
- reading media files with ffmpeg and ffprobe, which are meant to open only files kadra serves and only in the formats listed in [docs/media.md](docs/media.md#video);
- installing Chrome, whose download is checked against a pinned SHA-256;
- with `network: 'local'`, a render page that reaches anything but the kadra server of its own site;
- anything in kadra that weakens Chrome's sandbox while it is turned on.

Out of scope are rendering with the sandbox turned off, which [docs/troubleshooting.md](docs/troubleshooting.md) warns about, and vulnerabilities in ffmpeg or Chrome themselves, which belong to their projects.
