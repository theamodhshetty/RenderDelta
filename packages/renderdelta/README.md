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
  `init --remotion --entry src/index.tsx --scenes Intro,Diagram,Outro --trust-project
  --browser /path/to/Chrome` asks Remotion for the selected compositions’ default
  dimensions, fps and frame counts. It creates a conservative global-scope
  manifest without overwriting an existing one. Composition order and independence
  are user declarations, not inferred. The optional `--modules` mapping enables
  the experimental static dependency scope below. No arbitrary timeline decomposition yet.
- `plan` reports prospective per-scene cache hits without rendering.
- `render` creates a silent MP4 with a content-addressed cache in your OS
  cache directory (or `--cache` outside the project).
- `verify` or `render --verify` independently renders the same manifest into
  a fresh temporary cache and compares decoded frame records.
- `watch --trust-project --browser /path/to/Chrome` serially rebuilds after a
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

For Remotion, the manifest explicitly names the independent composition IDs,
integer frame counts, props, dependency roots and shared files. Default
`scope: "global"` treats every file in declared roots as shared. It is the
conservative supported path for general trusted projects.

### Experimental static dependency scope

For narrowly structured independent compositions, provide an explicit binding
between each composition ID and source module. Never infer the module from its
name alone:

```sh
renderdelta init --remotion --entry src/auto/index.tsx --scenes A,B,C --modules A=src/auto/A.tsx,B=src/auto/B.tsx,C=src/auto/C.tsx --trust-project
```

The manifest gets `scope: "auto"` and a project-relative `module` per scene.
This opt-in checks a static root containing directly imported, statically
registered Composition elements; follows supported local imports recursively;
and scopes only files exclusive to one scene. All shared, unspecified, asset,
config and lock files stay global. An edited scene or an exclusive transitive
helper can then reuse the other scenes. `plan` and build reports include
`dependencyScope` and `scopeReason`.

This is intentionally a **narrow experimental subset**, not arbitrary JavaScript
or webpack dependency analysis. Currently checked against Remotion bundler
4.0.550's default resolution, with the trusted project's installed Babel parser
7.x. No packages are downloaded by RenderDelta, and the CLI still has no runtime
npm dependencies. Top-level effects, computed/dynamic imports, unknown package
imports, external URLs, custom resolution, ambiguous filenames, unsupported
entry patterns, or unavailable/unverified parser/renderer fall back to global
scope and render all affected Remotion scenes fresh **without durable cache
reuse**. Watch refuses unverified automatic scope because it cannot guarantee
detection of unknown input changes. This is stricter than explicitly choosing
global mode. The existing `scope: "declared"` now validates exclusive
dependencies against the same opt-in module graph and rejects missing declared
dependencies. Legacy declarations without verified mappings render fresh rather
than guessing. See [the integration fixture](../../examples/remotion/README.md).

Always list other inputs (including config, assets, fonts, and any source
outside the roots) in `globalDeps` or expand the roots. Conventional src/ and
public/ roots and package and lock files are global automatically. Browser binary,
version, renderer identity, FFmpeg, platform and engine files enter the key.
The lockfile is not proof that a modified node_modules or system font set is
identical; keep the installation and system environment stable or rebuild.

The adapter uses the Remotion programmatic API with fixed render settings; custom CLI config overrides, plugins, webpack customizations, and cross-composition behaviors are not imported. Projects relying on them must not use this adapter unchanged.

**Color contract:** the alpha emits limited-range SDR BT.709 YUV420p/H.264.
Known BT.601 and BT.709 matrices are converted to BT.709; FFmpeg normalizes
range. Legacy untagged YUV is treated as BT.601 matrix with BT.709 primaries
and transfer (an assumption, not detection of the original color space).
Explicit non-BT.709 primaries or transfer, unsupported matrices and HDR input
are rejected rather than relabelled. Convert other source color spaces in a
color-managed workflow before use. Renderer input is still restricted to the
silent, same-size, same-frame-rate contract.

**Trust boundary:** the checked static graph does not prove arbitrary runtime isolation or determinism. We do not discover arbitrary imports, external data, time,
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

## Explicit timeline-aware scenes (experimental)

A standalone composition's `useCurrentFrame()` is local to that composition.
If it needs a project-wide clock, progress denominator or chapter order, set
`"timeline": true` on that Remotion scene. Its props then include the reserved
`renderDeltaTimeline` object:

- `index` (zero-based), `startFrame` (zero-based), `sceneFrames`
- `totalFrames`, `sceneCount`, `scenes` (ordered IDs, starts, lengths)

For example, use `renderDeltaTimeline.startFrame + useCurrentFrame()` for an
absolute frame counter. The complete ordered layout enters that scene's cache
key, so insertion, reordering, or duration changes rebuild contextual scenes.
Other independent scenes retain their usual keys. Ordinary content edits that
do not affect timing do not invalidate the timeline input. Do not set
`renderDeltaTimeline` yourself in manifest props.

This is **not** decomposition of an arbitrary Remotion root timeline or
support for overlapping `TransitionSeries` scenes. Keep those effects in a
single independent composition or use the original renderer. Metadata tied
to sibling durations may consume these explicit inputs, but automatic
discovery of arbitrary sibling state is not provided. When a dependency is
unknown, disable caching instead of assuming isolation. The integration test
checks a real repositioned composition against a clean render.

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
