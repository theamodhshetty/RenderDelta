# RenderDelta v0.2 alpha

**Change one scene. Reuse the rest.** This experimental Node.js CLI is not
published to npm. It is a local, source-installable tool with no required
account, API key, hosted renderer, or Python dependency. Node 22+, FFmpeg with
libx264, and ffprobe are required. Linux/macOS are target platforms; CI results
must be checked before claiming support.

## Try the built-in demo

From the repository root, run one isolated smoke test:

```sh
node packages/renderdelta/bin/renderdelta.mjs demo
```

This creates an isolated temporary project and cache, renders three scenes, runs a warm build, edits the second scene, verifies every decoded frame against a clean render, and produces a before/after contact sheet. Inspect the JSON paths for `before.mp4`, `after.mp4`, `review.svg` and `report.json`. Use `demo --directory ./rd-demo` for a new named directory; existing directories are refused. Temporary artifacts are kept for review and can be removed after inspection. No global installation, API keys or existing project files are required.

For a hands-on walkthrough of the same workflow:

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
all decoded frame records match the clean build. Exact equality is strict;
a genuinely non-deterministic scene may fail verification, preserving the
previous output. PSNR/SSIM can be useful future diagnostic metrics, not cache
authorization or a replacement for exact same-environment verification. Existing output survives errors.

Local install from a clone: `npm install -g ./packages/renderdelta` (writes
to your npm global prefix; an npm publication is deliberately disabled).
Then use `renderdelta --help`. For a no-install path, run the Node executable
directly.

## Remotion (experimental, isolated compositions)

See [the pinned example](../../examples/remotion/README.md). RenderDelta runs
your existing project-installed packages, not remotely supplied commands.
Remotion executes project code with your user permissions, so explicitly pass
`--trust-project` only for a project you trust.

- `init --from scenes.json` validates an explicit scene manifest. For Remotion,
  `init --remotion --entry src/index.tsx --scenes Intro,Diagram,Outro --trust-project` asks Remotion for the selected compositions’ default
  dimensions, fps and frame counts. It creates a conservative global-scope
  manifest without overwriting an existing one. Composition order and independence
  are user declarations, not inferred. No arbitrary timeline decomposition yet.
- `plan` reports prospective per-scene cache hits without rendering.
- `render` creates a silent MP4 with a content-addressed cache in your OS
  cache directory (or `--cache` outside the project).
- `verify` or `render --verify` independently renders the same manifest into
  a fresh temporary cache and compares decoded frame records. New candidate chunks
  and the last-build state are staged until exact equality passes; on mismatch the
  previous export and cache remain unchanged. It reports up to 20 zero-based
  differing frame indexes and saves the first available pair of mismatch PNGs
  with a maximum absolute RGB difference (when frame size is at most 4K). RGB
  diagnostics do not weaken the strict comparison.
- `watch --trust-project` serially rebuilds after a
  stable declared input change, emitting one JSON report per successful build.
  It polls content hashes, so increase `--interval` on large projects; restart
  after toolchain/environment changes. Ctrl-C stops after the current build.
- `review --before old.mp4 --after new.mp4 --sheet review.svg` compares all
  decoded frames for the same scene layout, reports differences by scene, and
  optionally generates a before/after contact sheet (up to 12 changed scenes,
  first changed frame of each). It does not score creative quality.
- `mix --video silent.mp4 --audio-plan tracks.json --output final.mp4` applies
  independent gain and frame-offset audio tracks, mixes at 48 kHz, limits sample
  peaks, stream-copies the video, and confirms decoded video frames match. See
  the audio plan below.

For Remotion 4.0.550, the default browser is the project-installed, pinned
Chrome Headless Shell. If absent, from the project directory run:

```sh
node --input-type=module -e "import {ensureBrowser} from '@remotion/renderer'; await ensureBrowser({chromeMode:'headless-shell'})"
```

This explicit installation may download the shell; RenderDelta itself never
downloads a browser. `--browser` is optional and only accepts a path resolving
to that same pinned executable. Desktop Chrome and unverified renderer versions
are rejected. Browser mode, reported version, pinned version and executable bytes
enter cache identity. Headless Shell improves reproducibility but does not prove
arbitrary projects deterministic; retain the exact verification gate.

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

**Color contract:** the alpha emits limited-range SDR BT.709 YUV420p/H.264.
Known BT.601 and BT.709 matrices are converted to BT.709; FFmpeg normalizes
range. Legacy untagged YUV is treated as BT.601 matrix with BT.709 primaries
and transfer (an assumption, not detection of the original color space).
Explicit sRGB transfer (IEC 61966-2-1) in supported 8-bit planar YUV is actually converted to BT.709 using FFmpeg colorspace (not merely retagged). Untagged range uses the conventional full-range YUVJ / limited-range YUV assumption. Other non-BT.709 primaries or transfer, unsupported matrices and HDR input
are rejected rather than relabelled. Convert other source color spaces in a
color-managed workflow before use. Renderer input is still restricted to the
silent, same-size, same-frame-rate contract.

**Trust boundary:** we do not discover arbitrary imports, external data, time,
randomness, system fonts, network dependencies, or cross-scene composition
behavior. Prefer vendored local assets/fonts and seeded frame-based inputs; include
their bytes and any configuration in the declared dependency roots. If an
independent scene cannot be made deterministic, set its optional manifest
field `"cache": "never"` to render it fresh every build without publishing a
reusable segment. Mark every affected scene (or use `--force` for a one-shot
full rebuild). This is an explicit opt-out, not automatic detection. Do not
use caching for unknown, undeclared or cross-scene inputs. Watch reacts only
to declared edits, not changes to a remote URL or clock. A passing verification on one edit does not prove all
future edits safe. The tool may abort on incompatible video streams rather
than silently recompress a mixed timeline.

The cache is serialized with a lock directory. If a process crashes, inspect
the process before removing a stale lock; never remove an active lock.
Only one silent SDR H.264 video stream (normalized to limited-range BT.709), fixed dimensions and integer fps are
supported. The audio command is a separate alpha workflow: no dialogue ducking, loudness target, transition-aware crossfades or editing UI yet. Automatic dependency analysis and seamless transitions remain subsequent milestones. We do not claim this alpha
outperforms a native renderer for every edit or machine.

## Separate audio example

Save a file called `tracks.json` next to trusted local recordings:

```json
{
  "tracks": [
    {"file":"narration.wav","offsetFrames":0,"gainDb":-3},
    {"file":"music.wav","offsetFrames":15,"gainDb":-18}
  ]
}
```

Run `renderdelta mix --video renderdelta-out/video.mp4 --audio-plan tracks.json --output renderdelta-out/final.mp4`. The manifest defines the duration; offsets are in video frames, rounded to the nearest sample. Modify audio without disturbing the scene cache. Keep a continuous narration
track across scene boundaries at its timeline offset. Cached visual segments
are silent; the final mixer encodes AAC once, rather than concatenating
AAC-encoded scenes (which can introduce priming/padding at cuts). Gain/limiting
are basic, not a professional mix.

## Tests

`npm test` runs real FFmpeg cold/warm/edit/force comparisons, cache corruption,
lock, invalid configuration, dependency scope, trust checks, full-range color normalization, scene contact sheets, bounded watch, and independent audio mix, including a 24-scene 29fps continuity regression
against one uninterrupted visual composition and cache bypass for volatile scenes. The separate
Remotion integration test uses installed pinned packages and a real browser.
