# Community feedback: long-form rendering correctness

This is a focused alpha hardening plan, not a wider Remotion compatibility claim.
Thanks to [Adam King (Diet Coke Dev)](https://github.com/orgs/remotion-dev/discussions/14495#discussioncomment-20603384) for highlighting practical edge cases.

| Edge case | Current approach | Next gate |
|---|---|---|
| Audio seams / encoder delay | Cache silent normalized H.264; mix continuous local 48 kHz tracks at frame-based offsets; one final AAC encode. Validate stream start, duration and decoded-video identity. | Test a longer real documentary with narration spanning cuts, varied scene lengths, delayed tracks and independently checked waveform continuity. |
| Hidden assets / fonts / CSS | Hash local bytes, lockfile, source roots, shared declared dependencies, browser and toolchain identity. Explicit `"cache":"never"` rerenders an independent volatile scene without retaining a reusable segment. | Conservative module/asset dependency discovery, deterministic local font/remote asset snapshot workflow and explicit diagnostics. Unknown dependencies must rebuild or fail closed; no network fetch by default. |
| Verification across browser/GPU versions | Exact decoded-frame equality in one pinned environment, toolchain changes invalidate cache. Do not reuse across machines on perceptual similarity. | Optional software-renderer verification and PSNR/SSIM as **diagnostic-only** metrics; keep strict mode authoritative for publication. Add reproducibility fixtures across platforms. |

## Regression coverage

`node --test packages/renderdelta/test/continuity.test.mjs` builds a synthetic
24-scene video at integer 29 fps with non-integral samples per frame. The
continuous final audio decode is compared by SHA-256 against an independently
built single-composition video of equal duration. A one-scene visual edit must
reuse 23 scenes and match a fresh build exactly; a gain-only edit must preserve
all 24 visual cache hits while changing the audio hash. The volatile scene
test validates that opting out does not store or reuse a durable cached
segment. The core tests additionally change shared CSS/font bytes without
renaming the file, change the lockfile and change the tool identity.

These fixtures demonstrate the supported CLI path, not independent Remotion
timeline decomposition, arbitrary source determinism, fractional video
frame rates, or professional mastering. See [the alpha guide](../packages/renderdelta/README.md).
