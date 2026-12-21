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
  <a href="#run-the-demo">Run the demo</a> ·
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

## Try with a coding agent

**Copy the prompt below into Claude Code, Codex, Cursor, or any coding agent with a terminal.** No RenderDelta account, API key or hosted rendering service required.

```text
Run the RenderDelta demo from https://github.com/theamodhshetty/RenderDelta in a fresh clone. Follow AGENTS.md, test it before editing, then change one scene and compare cached vs clean output. Show me timings and frame equality. Leave my existing projects untouched.
```

> **Early prototype:** the runnable main branch uses Python and FFmpeg, with independent silent video scenes and an explicit external-renderer adapter. The experimental Node/Remotion v0.2 alpha is in [draft PR #4](https://github.com/theamodhshetty/RenderDelta/pull/4); it is not an npm release.

## Run the demo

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

This is one small synthetic measurement, not a forecast for arbitrary projects or a real Remotion benchmark. Reproduce it using the [published test source](experiments/ffmpeg-poc/test_render.py) and [test log](experiments/ffmpeg-poc/tests.log).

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
| Independent silent scenes | Native Remotion adapter |
| Content-addressed dependency cache | Enforced/discovered dependency scope |
| Compatible H.264 segment assembly | Separate audio and validated transitions |
| Clean-vs-incremental decoded-frame tests | Changed-scene visual feedback |
| Local CLI and runnable fixtures | Pinned npm installation and multi-platform validation |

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
