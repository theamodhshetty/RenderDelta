# Remotion integration fixture

Three independent, silent 2-second Remotion compositions. This is intentionally
small and deterministic, not a production benchmark.

Prerequisites: Node 22+, FFmpeg/libx264, ffprobe, and a locally installed Chrome
or Chromium. Install the pinned example dependencies:

```sh
npm ci --omit=dev
export RENDERDELTA_BROWSER="/absolute/path/to/Chrome"
npm test
```

Use an executable path such as `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`
or `/usr/bin/google-chrome`, not an app bundle. No automatic browser install
is performed by RenderDelta.

Generate a manifest from selected composition metadata without writing frame counts by hand (the selected order and independence are your responsibility):

```sh
node ../../packages/renderdelta/bin/renderdelta.mjs init --remotion --entry src/index.tsx --scenes Intro,Diagram,Outro --trust-project --manifest imported.json
```

To try the workflow yourself in this directory (trusted source only):

```sh
node ../../packages/renderdelta/bin/renderdelta.mjs render --trust-project
node ../../packages/renderdelta/bin/renderdelta.mjs render --trust-project
# Edit a single scene's props in renderdelta.json, e.g. diagram.accent.
node ../../packages/renderdelta/bin/renderdelta.mjs verify --trust-project
```

The integration test asserts 3 cold renders, 3 warm cache hits, 1 rebuilt scene
after an explicit prop edit, 2 reused scenes, and exact equality across all 72
decoded frames against a fresh render. It also checks unchanged scenes and
that the edited scene actually differs. Actual passing runner results are
required before reporting an integration result.


## Experimental automatic dependency integration

`npm test` also runs a separate three-composition fixture at `src/auto/index.tsx`.
The test initializes with explicit `--modules A=src/auto/A.tsx,B=src/auto/B.tsx,C=src/auto/C.tsx`, verifies an edit to B and its transitive helper each rebuild
only B (exactly 72 matching decoded frames), verifies a shared theme change rebuilds
all three, checks that a missing declared dependency preserves the last output,
and confirms top-level side effects cause full fresh rendering without cache
hits. Test-only fixture edits are restored in `finally`. The source graph accepts
only the narrow static shape described in the CLI README.
