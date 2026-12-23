# RenderDelta contributor guidance

RenderDelta is an early local-first incremental build system for programmatic video. Read `README.md`, `docs/ARCHITECTURE.md`, and `CONTRIBUTING.md` before changes.

## For coding agents

- The original Python/FFmpeg proof of concept remains in `experiments/ffmpeg-poc`. `packages/renderdelta` is the source-installable v0.2 Node alpha. Read its README and the explicit trust boundary before using the Remotion adapter.
- Run `cd packages/renderdelta && npm test`; the actual Remotion integration lives in `examples/remotion` and needs pinned local dependencies and Remotion’s explicitly installed Chrome Headless Shell. Only claim support or performance once the relevant test has passed. The CLI is private and must not be npm-published.
- Run `cd experiments/ffmpeg-poc && python3 -m unittest -v test_render`. Use a clean temporary/cache path for experiments. Preserve source assets and existing output on failure.
- Cache correctness takes priority over hit rate. Unknown global, time, media, or runtime dependencies must rebuild or fail closed. Sampled checks are evidence, not proof of arbitrary determinism.
- Preserve integer frame counts, stream compatibility, exact timing and reproducible clean-vs-incremental comparisons.
- Keep dependencies minimal and pinned; no credentials, mandatory AI services, telemetry, external uploads, hidden shell commands, or unsupported marketing claims.
- A performance claim must compare the same edited project, quality/profile and hardware; separate synthetic evidence from real production tests. Report failures and limitations explicitly.
- Do not publish packages, release, or post externally from contributor tasks.
