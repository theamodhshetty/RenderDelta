# Remotion integration fixture

Three independent, silent 2-second Remotion compositions. This is intentionally
small and deterministic, not a production benchmark.

Prerequisites: Node 22+, FFmpeg/libx264, ffprobe, and Remotion's pinned Chrome Headless Shell. Install the example dependencies and explicitly provision the shell:

```sh
npm ci --omit=dev
node --input-type=module -e "import {ensureBrowser} from '@remotion/renderer'; await ensureBrowser({chromeMode:'headless-shell'})"
npm test
```

RenderDelta resolves the project-installed shell by default and never silently downloads a browser.
An explicit `--browser` must resolve to the same pinned executable, not desktop Chrome.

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

A separate test renders 41 text-heavy PNG frames three times using this shell, compares every decoded RGB hash, and fails on any difference. This is a determinism fixture, not evidence that all projects are deterministic.
