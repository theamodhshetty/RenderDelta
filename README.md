<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/hero-light.svg">
    <img alt="RenderDelta: render only what changed. Illustrative timeline of one rebuilt scene and three reused scenes." src="assets/hero-light.svg" width="100%">
  </picture>
</p>

<p align="center">
  <a href="#watch-the-demo"><strong>Watch the demo</strong></a> ·
  <a href="#try-with-a-coding-agent">Try with your coding agent</a> ·
  <a href="#run-the-v02-alpha-demo">Run the demo</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <a href="https://github.com/theamodhshetty/RenderDelta/actions/workflows/poc.yml"><img alt="FFmpeg proof of concept CI" src="https://github.com/theamodhshetty/RenderDelta/actions/workflows/poc.yml/badge.svg"></a>
  <img alt="Status: early prototype" src="https://img.shields.io/badge/status-early%20prototype-0F766E">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-64748B"></a>
  <img alt="Local-first" src="https://img.shields.io/badge/local--first-no%20API%20keys-64748B">
</p>

# RenderDelta

**Change one scene. Reuse the rest.** Local-first incremental rendering for programmatic video, built for coding agents and the people who use them.

<p align="center"><strong>100.25s → 15.05s</strong> &nbsp; · &nbsp; <strong>8 of 9 scenes reused</strong> &nbsp; · &nbsp; <strong>2,469 identical frames</strong></p>

*One measured edit of an earlier 82.3-second launch-film cut; Apple M3 Pro, 1080p/30 fps, silent video render and assembly. Not a universal speed guarantee.*

## Watch the demo

https://github.com/user-attachments/assets/cb122716-164d-49e4-aed5-1afe9a59bc54

**50 seconds, real build logs.** See the one-scene edit, cache reuse, decoded-frame verification and agent setup. [Read the measured benchmark and its limits](docs/LAUNCH-FILM-BENCHMARK.md).

> **v0.2 alpha (under review):** a source-installable Node CLI, explicit-scene Remotion adapter, optional clean-render verification, watch mode, changed-scene contact sheets and separate audio mixing. The original Python/FFmpeg prototype remains available. All four Linux/macOS CI jobs passed at the tested alpha commit; the project remains experimental. Automatic dependency discovery, advanced audio mixing, transitions and npm publication remain future work.

## Try with a coding agent

Copy this single prompt into Codex, Claude Code, Cursor, or any coding agent with local filesystem and terminal access:

```text
Read https://github.com/theamodhshetty/RenderDelta/tree/dev/v02-cli-remotion and its packages/renderdelta/README.md. Check Node and FFmpeg, then run the alpha CLI's demo command in a new folder. Open the generated review.svg and report cache hits, measured timings and decoded-frame equality. Do not modify my existing projects.
```

The agent can inspect the source, check prerequisites, run the demo and explain the result. No account or service is involved. The alpha is installable from a clone but is not published to npm.

## Run the v0.2 alpha demo

Requires Node 22+, FFmpeg with libx264, and ffprobe. No Python or npm registry dependency is required for the built-in demo.

```bash
git clone -b dev/v02-cli-remotion https://github.com/theamodhshetty/RenderDelta.git
cd RenderDelta
node packages/renderdelta/bin/renderdelta.mjs demo
```

One command performs a cold render, warm render, one-scene edit, independent clean verification and before/after visual review. Its JSON output links to two MP4s, a review SVG and a saved report in an isolated temporary directory. Nothing in your existing project is changed. Use `demo --directory ./rd-demo` to retain the artifacts in a new folder of your choice (existing folders are rejected).

This synthetic smoke test is intentionally tiny; it establishes correctness and first-run usability, not real-world speed. Read the [CLI guide](packages/renderdelta/README.md) and [pinned Remotion fixture](examples/remotion/README.md) for an actual Remotion integration.

## Run the demo (original Python prototype)

Requires Python 3.10+, FFmpeg with libx264, and ffprobe on PATH.

```bash
git clone https://github.com/theamodhshetty/RenderDelta.git
cd RenderDelta/experiments/ffmpeg-poc
python3 -m unittest -v test_render
python3 render.py demo.json --cache .scene-cache --output video.mp4
python3 render.py demo.json --cache .scene-cache --output video.mp4
```

The second build renders zero scenes. Now edit a scene's color in `demo.json` and rerun:

```bash
python3 render.py demo.json --cache .scene-cache --output video.mp4
```

Read the [prototype instructions](experiments/ffmpeg-poc/README.md) for the clean-render comparison, exact limitations and troubleshooting.

## Evidence, not just a speed claim

One observed 9-second synthetic run (three scenes, 640×360, 24 fps) on Linux, Python 3.12 and FFmpeg 7.1.6:

| Build | Time | Scenes rendered |
|:---|---:|---:|
| Cold | 3.366 s | 3 / 3 |
| No change | 0.690 s | 0 / 3 |
| One changed scene | 1.233 s | 1 / 3 |
| Clean render of the edited video | 2.707 s | 3 / 3 |

**2.20× faster** for one changed scene compared with the same edited project rendered cleanly. **All 216 decoded frames matched exactly.** Three integration tests passed. A second run measured 2.04× on the same synthetic edit; see the [two-run benchmark](docs/PROTOTYPE-BENCHMARK.md).

This is one small synthetic measurement, not a forecast for arbitrary projects.

The original prototype also powered a real 82.3-second, nine-scene Remotion launch film on an Apple M3 Pro via its trusted external adapter. A single-scene edit rebuilt one scene in 15.053 s; a clean render of the same edit took 100.247 s (6.66×). All 2,469 decoded video frames matched the separate clean render before a subsequent graphic edit. See [measurement scope](docs/REMOTION-LAUNCH-BENCHMARK.md). This is evidence from the earlier Python prototype, **not a benchmark of the new Node adapter**. Reproduce it using the [published test source](experiments/ffmpeg-poc/test_render.py) and [test log](experiments/ffmpeg-poc/tests.log).

### Direct v0.2 Remotion fixture

The second alpha commit passed its actual Remotion cold/warm/one-edit/clean test on Linux and macOS GitHub runners. The tiny 320×240 fixture reused two of three scenes and matched all 72 decoded frames on both. See [measured results and limitations](docs/V02-MEASUREMENTS.md). At commit `1727b7c`, both CLI and Remotion integration tests also passed on Linux and macOS; [test run](https://github.com/theamodhshetty/RenderDelta/actions/runs/50783343534).

## Why incremental video builds?

Programmatic video can be expensive to render: change a few words, and an entire timeline may render again. RenderDelta aims to turn each trusted, isolated scene into a reusable build artifact.

```text
  Project  →  Dependency plan  →  Cached / dirty scenes
                                  ↓
                      Renderer + media validation
                                  ↓
                         Assemble + review
```

The other half of the problem is trust. An unproven dependency should trigger a rebuild, not silently display stale pixels. We want to make cache invalidation explainable and let an agent inspect precisely the scenes it changed.

## What works vs what's next

| Working prototype | In development |
|---|---|
| Independent silent scenes; direct Remotion adapter tested on a small fixture | Arbitrary timeline decomposition |
| Content-addressed dependency cache | Enforced/discovered dependency scope |
| Compatible SDR H.264 segment assembly; separate local audio mix | Advanced mix and validated transitions |
| Clean-vs-incremental decoded-frame tests; changed-scene contact sheets | Expanded visual QA |
| Source-installable Node CLI, watch mode and runnable fixtures | Package publication and broad production testing |

[Read the architecture and benchmark gates →](docs/ARCHITECTURE.md)

RenderDelta is not another video editor, an AI video generator, or a replacement for existing renderers. It aims to be the incremental build and review layer.

## Contribute

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [architecture](docs/ARCHITECTURE.md). The most valuable early contributions are real programmatic video fixtures, deterministic dependency tests, accurate scene boundary/codec tests, and installation feedback.

- [Report a bug](https://github.com/theamodhshetty/RenderDelta/issues/new/choose)
- [Browse open issues](https://github.com/theamodhshetty/RenderDelta/issues), including [good first issues](https://github.com/theamodhshetty/RenderDelta/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
- [Security reporting](SECURITY.md)

No private media or credentials needed.

## License

MIT. Third-party renderers and codecs retain their own licenses.
