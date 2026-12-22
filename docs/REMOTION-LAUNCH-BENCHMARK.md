# Launch-film benchmark (original prototype)

A local author build used the original Python/FFmpeg external adapter with Remotion on an Apple M3 Pro. The measured project had nine independent 1080p, 30fps scenes (2,469 frames, 82.3 seconds of silent video). Audio was mixed separately and is excluded from the measurement.

| Build | Scenes rebuilt | Wall time |
|---|---:|---:|
| Initial cold | 9 | 197.788 s |
| One opening-line edit | 1 | 15.053 s |
| Clean render of the same edited project | 9 | 100.247 s |

The incremental edit was 6.66× faster than the corresponding clean build. A separate decoded frame comparison of the two saved silent videos matched 2,469/2,469 frames. The subsequent insertion of the measured numbers into the film changed its graphics, so this comparison does not certify the later cut. A newer 87-second cut has different scene lengths and is not part of this measured result.

This is one measured edit on the earlier Python prototype, not a general performance promise or a benchmark of the new Node v0.2 adapter. The new adapter's own reproducible test lives in `examples/remotion`. Results must be labeled by renderer, source revision, hardware, mode and clean comparison.
