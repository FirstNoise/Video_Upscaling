# Next Thread Handoff

## Project Context
- Workspace: [D:\Video_Upscaling](/D:/Video_Upscaling)
- Main Python files:
  - [dashboard_execution.py](/D:/Video_Upscaling/python/dashboard_execution.py)
  - [dashboard_adapters.py](/D:/Video_Upscaling/python/dashboard_adapters.py)
  - [dashboard_job_service.py](/D:/Video_Upscaling/python/dashboard_job_service.py)
  - [inference_realesrgan_video.py](/D:/Video_Upscaling/python/vendor/Real-ESRGAN/inference_realesrgan_video.py)
- Current Real-ESRGAN path is back on the subprocess-based execution route.
- A later in-process persistent-worker experiment failed and was rolled back.

## User Constraints And Collaboration Notes
- Do not blame the user environment without hard evidence.
- `.vscode/settings.json` and the project `.venv` are valid.
- The user strongly dislikes:
  - silent fallbacks
  - arbitrary policy changes
  - edits started while they are still testing or still posting logs
- If the user says they are testing, wait.
- If a change regresses behavior, say so plainly.

## What Is Already Fixed
- Wrong target interpretation fixed:
  - `4K`, `1440p` etc are now treated as target heights, not fixed x4/x3 multipliers.
  - `outscale = target_height / source_height`
- Final NVENC encode path fixed:
  - `format=yuv420p` / `-pix_fmt yuv420p` added before NVENC encode
- Full pipeline completes:
  - audio extract
  - upscale
  - final encode
  - final mux
- Real-time `After` preview works during processing.
- `Before` preview metadata persistence was fixed in [dashboard_job_service.py](/D:/Video_Upscaling/python/dashboard_job_service.py)
  - `beforeVersion`
  - `afterVersion`
  - `sampleTimeSeconds`
- GPU panel smoothing was improved, though it is still not perfect.

## Current Technical State

### Current Active Real-ESRGAN Route
- [dashboard_adapters.py](/D:/Video_Upscaling/python/dashboard_adapters.py) now uses:
  - `executor.run_python_script_with_progress(...)`
- This is the restored subprocess route.

### Preview State
- Real-time `Before/After` comparison is mostly working again.
- The preview model is still fundamentally designed around one whole video being processed as one unit.

### Final Output State
- Final files are written correctly into:
  - [Upscaling-done](/D:/Video_Upscaling/Upscaling-done)

## Important Failed Experiment
- An in-process Real-ESRGAN execution path was attempted to avoid repeated import cost.
- That path changed:
  - [dashboard_execution.py](/D:/Video_Upscaling/python/dashboard_execution.py)
  - [dashboard_adapters.py](/D:/Video_Upscaling/python/dashboard_adapters.py)
  - [inference_realesrgan_video.py](/D:/Video_Upscaling/python/vendor/Real-ESRGAN/inference_realesrgan_video.py)
- It caused the job to stop after:
  - `AI 런타임 캐시 불러오는 중`
  - `AI 런타임 캐시 로드 완료`
- The user explicitly requested rollback.
- That rollback has already been applied.

## Measured Performance Findings

### Low-Res Sample: 688p -> 4K
- Model: `RealESRGAN_x4plus_anime_6B`
- Best tested low-res path used:
  - `tile=0`
- Measured results:
  - actual inference around `3.2~3.5 fps`
  - upscale process total about `72s`
- Detailed breakdown from logs:
  - about `26s` = module import + model prep + reader/writer setup
  - about `42s` = actual inference
  - close/flush cost was negligible

### High-Res Sample: ~1504p -> 4K
- Model: `RealESRGAN_x4plus_anime_6B`
- Much slower than the 688p case
- Total runtime for a 6-second clip was still in the multi-minute range
- VRAM usage often stayed around `5~6GB`

### Real Anime Episode
- Example:
  - `Luv Wave 第一話.mp4`
  - 27:30
  - 480p
  - about `41032 frames`
- At around `3~4 fps`, ETA around `3 hours` is mathematically consistent.
- The user and another AI discussed this and concluded:
  - this speed is not necessarily "broken"
  - it may actually be reasonably optimized for this class of workload
  - VRAM `5~6GB` with `6B` may already represent a decent utilization pattern

## Quality Findings

### RealESRGAN_x4plus_anime_6B
- Some scenes do get noticeably sharper.
- But difficult regions often get smeared rather than truly restored.
- More importantly:
  - older anime's intentionally soft, dreamy, hazy art style is sometimes misinterpreted
  - body outlines can become overly blended into the background
- So `6B` is not automatically "quality mode" in all anime cases.

### animevideo3
- Previously used much less VRAM:
  - often total around `2.5~3GB`
- It is lighter and may be better suited to parallel chunk processing.
- User wants it reconsidered, not as a fallback, but as a deliberate speed-oriented strategy.

## Key Strategic Conclusion Agreed In Discussion
- Do not stay fixated on the heavy `6B` model.
- Reconsider `realesr-animevideov3` as the main speed-oriented path.
- Because VRAM usage with `animevideo3` was so low, there is room to process multiple video segments in parallel.

## Proposed Next Direction

### 1. Add Processing Mode Choice In UI
- Add a new workflow option in the sidebar:
  - `직렬 처리`
  - `병렬 분할 처리`
- This should be explicit and user-selectable.

### 2. First Parallel Strategy: 2-Segment Split
- Do not jump immediately to many parallel chunks.
- Start with:
  - split one video into 2 segments
  - upscale both in parallel
  - rejoin and validate sync + output integrity
- Example concept:
  - for a long video, split roughly half-and-half

### 3. Use animevideo3 For The Parallel Experiment
- The current most likely useful experiment is:
  - `realesr-animevideov3`
  - `tile=0`
  - `2 segments in parallel`
- Reason:
  - low VRAM footprint
  - more room for concurrency
  - total wall-clock time may drop more than trying to force `6B` harder

### 4. Preview Design For Parallel Mode
- Current preview system assumes a single video being processed as one unit.
- In parallel mode, do not try to preview all segments at once.
- The discussed practical approach:
  - show real-time preview for only one representative segment
  - likely the first segment
- So in parallel mode, the real-time `Before/After` panel can represent segment 1 only.

### 5. Tile Policy Must Be Re-Decided For animevideo3
- Do not reuse the `6B` tile policy.
- Suggested starting experiment:
  - `animevideo3 + tile=0 + serial`
  - then `animevideo3 + tile=0 + 2-segment parallel`
- Only introduce tile if actual multi-process memory pressure requires it.

## What The Next GPT Should Do First
1. Do not try another in-process persistent worker right away.
2. Keep the current subprocess path stable.
3. Implement a new processing-mode concept:
   - serial
   - parallel split
4. Start with a 2-segment parallel prototype using `animevideo3`.
5. Keep preview simple in parallel mode:
   - segment 1 live preview only
6. Validate:
   - output concat correctness
   - audio sync
   - preview stability
   - wall-clock improvement

## What Not To Do
- Do not reintroduce the broken in-process Real-ESRGAN path without a very controlled redesign.
- Do not silently switch models behind the user's back.
- Do not present speculation as fact.
- Do not continue editing while the user is still in the middle of testing unless they explicitly ask.

## One-Line Summary
- The next real step is not "make 6B heavier/faster", but:
  - add `serial vs parallel split` mode,
  - prototype `animevideo3 + tile=0 + 2-segment parallel`,
  - and adapt preview/UI around that mode deliberately.
