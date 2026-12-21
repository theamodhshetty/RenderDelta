# Direct Remotion alpha measurements

Commit `ea0f6f36bb41aa45ed2a351b23e82940b9ad00d5` passed the actual Remotion integration fixture on Linux and macOS. The test used three independent two-second 320×240 compositions at 12fps, Remotion 4.0.550, Node 22 and local Chrome. It changed a prop in one composition, reused two, and independently verified all 72 decoded frames; unchanged scenes and the altered scene were checked separately.

| Run | Cold | Warm | One edit | Clean edited render | Decoded frames matched |
|---|---:|---:|---:|---:|---:|
| [Linux PR job](https://github.com/theamodhshetty/RenderDelta/actions/runs/50782574706/job/156712425204) | 20.096 s | 0.284 s | 5.289 s | 10.159 s | 72/72 |
| [macOS push job](https://github.com/theamodhshetty/RenderDelta/actions/runs/50782567259/job/156712399544) | 59.809 s | 0.415 s | 11.543 s | 25.139 s | 72/72 |

These are internal render/assembly times from the harness (not all CLI startup/verification overhead); roughly 1.92× and 2.18× on the tiny edited fixture. Cold time includes initial bundler/browser setup. Hardware is GitHub runner-provided, not a controlled benchmark. The real launch video benchmark belongs to the earlier Python adapter, not this new Node version. Re-run the exact test to validate any future change. The expanded alpha adds setup generation, watch, visual review and audio mixing; its CI must pass independently.

The pinned Remotion fixture's initial npm install reported three moderate dependency advisories. Review the audit output and use updated compatible pinned versions if necessary before broader adoption. The core CLI itself has zero runtime npm dependencies.
