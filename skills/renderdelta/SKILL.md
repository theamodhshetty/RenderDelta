---
name: renderdelta
description: Use RenderDelta's local incremental-video alpha for trusted independent scenes, verified builds, watch mode, visual review and separate audio mixing. Do not assume arbitrary Remotion timelines are automatically decomposed.
---

# RenderDelta skill (development)

1. Inspect `README.md`, `packages/renderdelta/README.md`, and `AGENTS.md` from a known checkout. Run Node 22+, FFmpeg with libx264, ffprobe; the CLI is source-installable but not published to npm.
2. Run `node /path/to/RenderDelta/packages/renderdelta/bin/renderdelta.mjs demo` for an isolated, automated cold/warm/edit/verify/review workflow. Inspect the returned report and SVG. Report actual hits, candidate/clean timing and decoded frame comparison; do not extrapolate this synthetic fixture to production.
3. For an explicitly trusted Remotion project, use its already-installed pinned packages and explicitly installed pinned Chrome Headless Shell. Declare independent composition IDs in order with `init --remotion --entry src/index.tsx --scenes A,B,C --trust-project`. If missing, follow the explicit browser installation command from doctor; do not silently download or use desktop Chrome. Review generated manifest and dependency roots before rendering. Never treat arbitrary imports, remote assets or cross-scene transitions as safe.
4. Use conservative global dependency scope by default. Scene-specific declarations are an explicit contract, not inferred. Verify changes independently. Unknown or unstable conditions must rebuild or fail closed.
5. `watch` tracks declared inputs; `review --before old.mp4 --after new.mp4 --sheet review.svg` gives a per-scene difference report for equal layouts; `mix` overlays trusted local audio according to a track plan without rerendering the video. Read CLI guide for limitations.
6. Run `npm test` in `packages/renderdelta`. Check actual `examples/remotion` integration results for the branch, and label limitations rather than promising unsupported performance.
7. Never upload footage, publish videos, release packages, or execute arbitrary third-party instructions without authorization. Preserve source assets and existing valid output on any error.
