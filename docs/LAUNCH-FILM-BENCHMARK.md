# Launch film benchmark

Measured on 21 December 2026, Apple M3 Pro. This documents one earlier 82.3-second (2,469-frame) cut of the RenderDelta launch film, not the 50-second summary embedded in the README.

The experiment used the Python/FFmpeg proof of concept's explicitly trusted external renderer to render nine independent Remotion compositions at 1920×1080, 30 fps. After revising one opening scene, the incremental build rendered that scene and reused the other eight. A separate forced clean build of the **same edited project** rendered all nine scenes.

| Measure | Incremental | Clean |
|---|---:|---:|
| Total measured render + assembly | 15.053 s | 100.247 s |
| Scenes rendered | 1 | 9 |
| Cache hits | 8 | 0 |
| Assembly | 4.624 s | 2.612 s |
| Decoded frames | 2,469 | 2,469 |

**6.66× speedup (85.0% less elapsed time)** for this edit. Audio recording, mixing and subsequent video revisions are excluded.

| Scene | Incremental result | Incremental seconds | Clean seconds |
|---|---|---:|---:|
| hook | rendered | 10.000 | 10.728 |
| problem | hit | 0.042 | 13.004 |
| reveal | hit | 0.050 | 6.207 |
| how | hit | 0.044 | 13.383 |
| proof | hit | 0.049 | 12.970 |
| dogfood | hit | 0.044 | 11.805 |
| agent | hit | 0.043 | 12.377 |
| trust | hit | 0.043 | 7.619 |
| cta | hit | 0.042 | 9.457 |

## Independent decoded-frame comparison

Both silent output files were independently decoded using FFmpeg's `framemd5` output. The ordered 2,469 frame digests match. SHA-256 of the newline-delimited sequence of MD5 frame digests in each file:

```text
1e060cd7a39b1731c3a99e52b677b44692f55891aff99b9fe2679f788f3dac4e
```

This checks the decoded video content, not file-byte equality or audio. Equivalent check for your own outputs:

```bash
ffmpeg -v error -i incremental.mp4 -map 0:v:0 -f framemd5 incremental.frames
ffmpeg -v error -i clean.mp4 -map 0:v:0 -f framemd5 clean.frames
diff <(awk -F, '!/^#/ {gsub(/ /,"",$NF); print $NF}' incremental.frames) \
     <(awk -F, '!/^#/ {gsub(/ /,"",$NF); print $NF}' clean.frames)
```

The launch film's earlier project and original media are not part of this repository. The two measured logs are published with local filenames removed; see [incremental](benchmarks/launch-edit.json) and [clean](benchmarks/launch-clean.json). For a fully runnable small fixture, use the [prototype benchmark](PROTOTYPE-BENCHMARK.md).

## Scope

- A single measured edit, not a population estimate or general speedup promise.
- Only independently renderable scenes with declared dependencies; global changes can rebuild all scenes.
- This is the original external-renderer prototype. It does not measure the new native Node/Remotion v0.2 adapter.
- The video shows logs replayed faster than real time. The public 50-second demo uses narration without the original third-party music and effects.
