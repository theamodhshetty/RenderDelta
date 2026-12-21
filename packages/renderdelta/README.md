# RenderDelta v0.2 alpha

**Change one scene. Reuse the rest.** This experimental Node.js CLI is not
published to npm. It is a local, source-installable tool with no required
account, API key, hosted renderer, or Python dependency. Node 22+, FFmpeg with
libx264, and ffprobe are required. Linux/macOS are target platforms; CI results
must be checked before claiming support.

## Try the built-in demo

From the repository root:

```sh
node packages/renderdelta/bin/renderdelta.mjs --help
cd /tmp && mkdir rd-demo && cd rd-demo
# Replace REPO with the absolute path to your clone:
node REPO/packages/renderdelta/bin/renderdelta.mjs init --demo
node REPO/packages/renderdelta/bin/renderdelta.mjs render
node REPO/packages/renderdelta/bin/renderdelta.mjs render
```

Edit the second scene's color in `renderdelta.json`, then run
`node REPO/packages/renderdelta/bin/renderdelta.mjs verify`. The JSON report
states which scenes rebuilt and why, elapsed build time, and the separate
clean-render equality result. The report distinguishes internal build time, candidate wall time (including setup), and total wall time including verification when requested. The verifier publishes the candidate only if
all decoded frame records match the clean build. Existing output survives errors.

Local install from a clone: `npm install -g ./packages/renderdelta` (writes
to your npm global prefix; an npm publication is deliberately disabled).
Then use `renderdelta --help`. For a no-install path, run the Node executable
directly.

## Remotion (experimental, isolated compositions)

See [the pinned example](../../examples/remotion/README.md). RenderDelta runs
your existing project-installed packages, not remotely supplied commands.
Remotion executes project code with your user permissions, so explicitly pass
`--trust-project` only for a project you trust.

- `init --from scenes.json` validates an explicit scene manifest and creates
  `renderdelta.json` without overwriting an existing file. No arbitrary
  composition decomposition yet.
- `plan` reports prospective per-scene cache hits without rendering.
- `render` creates a silent MP4 with a content-addressed cache in your OS
  cache directory (or `--cache` outside the project).
- `verify` or `render --verify` independently renders the same manifest into
  a fresh temporary cache and compares decoded frame records.

For Remotion, the manifest explicitly names the independent composition IDs,
integer frame counts, props, dependency roots and shared files. Default
`scope: "global"` treats every file in declared roots as shared; use
`"declared"` only when each scene has a correct, complete list of its local
files and all consuming scenes name shared assets. New non-scoped files in
the roots invalidate all scenes. Always list other inputs (including config,
assets, fonts, and any source outside those roots) in `globalDeps` or expand
the roots. The conventional src/ and public/ roots and package and lock files are global automatically. Browser binary,
version, renderer identity, FFmpeg, platform and engine files enter the key.
The lockfile is not proof that a modified node_modules or system font set is
identical; keep the installation and system environment stable or rebuild.

The adapter uses the Remotion programmatic API with fixed render settings; custom CLI config overrides, plugins, webpack customizations, and cross-composition behaviors are not imported. Projects relying on them must not use this adapter unchanged.

**Trust boundary:** we do not discover arbitrary imports, external data, time,
randomness, system fonts, network dependencies, or cross-scene composition
behavior. Do not use the cache for these until the project makes them explicit
and deterministic. A passing verification on one edit does not prove all
future edits safe. The tool may abort on incompatible video streams rather
than silently recompress a mixed timeline.

The cache is serialized with a lock directory. If a process crashes, inspect
the process before removing a stale lock; never remove an active lock.
Only one silent SDR H.264 video stream (normalized to limited-range BT.709), fixed dimensions and integer fps are
supported. Audio mixing, automatic dependency analysis, watch mode and
preview contact sheets are subsequent milestones. We do not claim this alpha
outperforms a native renderer for every edit or machine.

## Tests

`npm test` runs real FFmpeg cold/warm/edit/force comparisons, cache corruption,
lock, invalid configuration, dependency scope, and trust checks. The separate
Remotion integration test uses installed pinned packages and a real browser.
