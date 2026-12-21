# Incremental video renderer (local proof of concept)

Build video with an AI coding agent or a human; render only the scenes affected by
the edit. No AI service, API key, account, network or server is used by the
renderer. It runs with Python 3.10+ and FFmpeg with libx264, including ffprobe
on PATH. Windows has not been tested; paths are designed for macOS/Linux.
Use a dedicated project directory and install dependencies yourself if missing.

## Quick start

    python3 render.py demo.json --cache .scene-cache --output video.mp4
    python3 render.py demo.json --cache .scene-cache --output video.mp4

The first call renders three scenes; the next renders none. Edit only the
last scene color in demo.json and run the same command: only the last scene
is encoded. The final output is a 9-second video; this is a synthetic
demonstration, not the user's documentary or a production-quality template.

The stdout JSON gives each scene's ID, content key, status, seconds, frame count,
total elapsed time, hits/misses and assembly time. The program returns 1 on
failure and does not replace a prior final output unless the new one validates.

## Scene manifest

    {
      "video": {"width": 1080, "height": 1920, "fps": 24},
      "scenes": [
        {"id": "intro", "kind": "color", "color": "204870", "frames": 72},
        {"id": "story", "kind": "image", "source": "art/scene.png", "frames": 120},
        {"id": "outro", "kind": "testsrc", "frames": 48}
      ]
    }

A scene's frame count is authoritative: seconds = frames/fps. Use unique
stable IDs. A changed source image, scene config, frame count, overall format,
tool binary/version, or renderer code invalidates that scene. Scene order is
only used when assembling; moving existing scenes does not encode them again.
The ID is part of the fingerprint, so renaming a scene deliberately invalidates
it. Images are stretched to the canvas in this prototype: crop/pad explicitly
in an external scene renderer for production.

### Custom renderer adapter

For Remotion, Blender, a Python renderer, or your own animation renderer, make
a local adapter which accepts the output filename and emits a silent video for
just that scene. Example manifest entry:

    {"id":"map","kind":"external","frames":120,
     "argv":["python3","render_map.py","{output}","{frames}","{fps}","{width}","{height}"],
     "deps":["render_map.py","assets/map.svg","scene-data.json","package-lock.json"]}

Run with **--allow-external** only after reviewing the manifest and adapter.
Arguments are an explicit array executed without a shell. Placeholders must be
whole arguments. External commands are arbitrary trusted user code, not a
sandbox. They run in the manifest's directory. All declared dependencies must
be local regular files underneath that directory. This cannot automatically
discover imports, assets, fonts, environment variables, transitive code, renderer
package versions or network dependencies. Include every relevant input,
lockfile, adapter, shared code/font asset and renderer version in deps; use a
generated deterministic dependency manifest if dependencies are large. If
uncertain, err on the side of invalidating more scenes, or use --force and a
new cache. Never enable external commands from unreviewed third-party manifests.

All outputs are normalized to H.264 yuv420p, exact dimensions, integer fps,
no B-frames and a common clock. Cache entries are SHA-256 content-addressed
and checksum-verified. New scene files and metadata are individually published
by atomic rename; final assembly is stream-copy concat followed by a frame/
duration/stream validation and atomic replacement. Incompatible codec
configuration is rejected before assembly. One renderer process per project/
cache is expected; no multiwriter locking, eviction or cache GC is provided.

## Verify before adopting

    python3 -m unittest -v test_render

Tests exercise cold render, warm reuse, one changed scene, full clean baseline,
decoded-frame equality, untouched frame equality, asset hashing, corrupted-cache
recovery, invalid manifests, and trusted/untrusted external commands. Stdlib only.

The short-scene test (verified with FFmpeg 9.1) feeds a trusted adapter 11 RGB
frames at 12 fps when the manifest requires 12. It checks for a frame-count
error, verifies the previous export is unchanged, then restores the missing
frame and compares the cached render with a clean render frame by frame.

For any real project:
    python3 render.py project.json --cache .scene-cache --output incremental.mp4 --allow-external
    python3 render.py project.json --cache .fresh-cache --output full.mp4 --force --allow-external
    ffmpeg -v error -i incremental.mp4 -f framemd5 incremental.frames
    ffmpeg -v error -i full.mp4 -f framemd5 full.frames
    diff incremental.frames full.frames

Drop --allow-external for built-in scenes. Compare decoded hashes, timings and
frame counts; do not trust encoded file bytes to be identical. A mismatched
frame hash may mean undeclared dependencies, nondeterministic animation, a
boundary/codec issue, or other bug. Stop and investigate.

## Current limits

- Silent video only. External sources with audio or extra streams are rejected.
  Whole-project sound design, continuous music/narration, captions, premixing,
  fades and audio/video sync are future work. For an experiment, mux a separately
  rendered audio master only after checking exact duration; no bundled audio mux.
- Scene-isolated rendering. Cross-scene transitions and global timeline
  animations require merging scenes into one renderable chunk or declaring both
  sides/timing as dependencies. This isn't an automatic dependency-aware
  adapter for arbitrary Remotion projects.
- Deterministic renderers and declared inputs are essential. No auto discovery of
  dependencies, remote asset retrieval, preview UI, hardware tuning, parallel
  scheduling, cloud jobs, or production crash-recovery/concurrency guarantees.
- Output assembly still takes time; actual speedup depends on complexity, scene
  distribution and decoding validation. Measurements below are a small demo,
  not a guarantee of 10x rendering or a substitute for Mac testing.
- External commands may access your machine; only run your own audited adapter
  and manifests. No shell interpolation, but no security sandbox.

## Observed test run (Linux cloud, Python 3.12, FFmpeg 7.1.6)

Three integration tests passed in 22.305 s. Synthetic demo: 640x360,
24 fps, 3 x 72 frames, total 216 frames. Cold: 3.366 s (3 renders).
Warm: 0.690 s (0 renders). One changed scene: 1.233 s (1 render, 2 hits).
Fresh full render of edited video: 2.707 s (3 renders). Incremental and fresh
decoded frames matched exactly; unchanged first 144 frames also matched the
original. Approximately 54% less wall-clock time for this one-scene edit versus
the same edited video rendered cold, not a general speed guarantee.
