from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, wait, FIRST_EXCEPTION
from dataclasses import dataclass
from pathlib import Path
import re
import time
from typing import Iterable


@dataclass(frozen=True)
class StageResult:
    video_path: str
    audio_path: str | None = None
    preview_path: str | None = None


class DashboardStageAdapter:
    adapter_kind = "base"

    def execute(self, executor, context: dict) -> StageResult:
        raise NotImplementedError


LIVE_PREVIEW_PATTERN = re.compile(
    r"\[DASHBOARD PREVIEW\]\s+second=(?P<second>\d+)\s+path=(?P<path>.+)"
)
FRAME_PROGRESS_PATTERN = re.compile(
    r"\[DASHBOARD FRAME\]\s+current=(?P<current>\d+)\s+total=(?P<total>\d+)"
)
TQDM_PERCENT_PATTERN = re.compile(r"(?P<percent>\d{1,3})%\|")
TQDM_FRACTION_PATTERN = re.compile(r"(?P<current>\d+)\s*/\s*(?P<total>\d+)")


def _extract_frame_progress_metrics(line: str) -> dict | None:
    frame_match = FRAME_PROGRESS_PATTERN.search(line)
    if not frame_match:
        return None

    try:
        current_frame = int(frame_match.group("current"))
        total_frames = int(frame_match.group("total"))
    except ValueError:
        return None

    if total_frames <= 0:
        return None

    current_frame = min(max(current_frame, 0), total_frames)
    return {
        "currentFrame": current_frame,
        "totalFrames": total_frames,
        "progress": current_frame / total_frames,
    }


def _extract_progress_fraction(line: str) -> float | None:
    frame_metrics = _extract_frame_progress_metrics(line)
    if frame_metrics is not None:
        return float(frame_metrics["progress"])

    fraction_match = TQDM_FRACTION_PATTERN.search(line)
    if fraction_match:
        try:
            current = int(fraction_match.group("current"))
            total = int(fraction_match.group("total"))
        except ValueError:
            return None
        if total <= 0:
            return None
        return min(max(current / total, 0.0), 1.0)

    percent_match = TQDM_PERCENT_PATTERN.search(line)
    if percent_match:
        try:
            percent = int(percent_match.group("percent"))
        except ValueError:
            return None
        return min(max(percent / 100.0, 0.0), 1.0)

    return None


def _extract_ffmpeg_time_seconds(line: str) -> float | None:
    if line.startswith("out_time_ms="):
        try:
            out_time_ms = int(line.split("=", 1)[1].strip())
        except ValueError:
            return None

        return max(0.0, out_time_ms / 1_000_000)

    if line.startswith("out_time="):
        raw_value = line.split("=", 1)[1].strip()
        parts = raw_value.split(":")
        if len(parts) != 3:
            return None

        try:
            hours = int(parts[0])
            minutes = int(parts[1])
            seconds = float(parts[2])
        except ValueError:
            return None

        return max(0.0, hours * 3600 + minutes * 60 + seconds)

    return None


def _extract_ffmpeg_progress_fraction(line: str, duration_seconds: float | None) -> float | None:
    if not duration_seconds or duration_seconds <= 0:
        return None

    if line.startswith("out_time_ms="):
        try:
            out_time_ms = int(line.split("=", 1)[1].strip())
        except ValueError:
            return None

        return min(max((out_time_ms / 1_000_000) / duration_seconds, 0.0), 1.0)

    if line.startswith("out_time="):
        raw_value = line.split("=", 1)[1].strip()
        parts = raw_value.split(":")
        if len(parts) != 3:
            return None

        try:
            hours = int(parts[0])
            minutes = int(parts[1])
            seconds = float(parts[2])
        except ValueError:
            return None

        total_seconds = hours * 3600 + minutes * 60 + seconds
        return min(max(total_seconds / duration_seconds, 0.0), 1.0)

    if line == "progress=end":
        return 1.0

    return None


def _find_latest_file(paths: Iterable[Path], suffixes: tuple[str, ...]) -> str | None:
    candidates = [
        path
        for path in paths
        if path.is_file() and path.suffix.lower() in suffixes
    ]

    if not candidates:
        return None

    latest = max(candidates, key=lambda item: item.stat().st_mtime)
    return str(latest)


def _capture_live_preview_pair(executor, context: dict, processed_video_path: str, processed_seconds: float | None):
    if processed_seconds is None or processed_seconds <= 0:
        return

    preview_interval_seconds = max(1, int(context.get("preview_interval_seconds") or 10))
    sample_second = int(processed_seconds // preview_interval_seconds) * preview_interval_seconds

    if sample_second < preview_interval_seconds:
        return

    last_sample_second = context.get("preview_sample_second")
    if isinstance(last_sample_second, (int, float)) and sample_second <= last_sample_second:
        return

    preview_base_dir = Path(context["preview_directory"])
    before_preview_path = executor.generate_preview(
        context["source_path"],
        f"before-{sample_second}",
        preview_base_dir=preview_base_dir,
        capture_seconds=sample_second,
    )
    after_preview_path = executor.generate_preview(
        processed_video_path,
        f"{context['stage_label']}-{sample_second}",
        preview_base_dir=preview_base_dir,
        capture_seconds=sample_second,
    )

    if before_preview_path:
        context["before_preview_path"] = before_preview_path

    if after_preview_path:
        context["live_after_preview_path"] = after_preview_path

    if before_preview_path or after_preview_path:
        context["preview_sample_second"] = sample_second
        context["preview_revision"] = int(context.get("preview_revision") or 0) + 1


def _capture_live_preview_with_after_path(
    executor,
    context: dict,
    sample_second: int | float | None,
    after_preview_path: str | None,
):
    if sample_second is None:
        return

    try:
        normalized_second = int(sample_second)
    except (TypeError, ValueError):
        return

    preview_interval_seconds = max(1, int(context.get("preview_interval_seconds") or 10))
    if normalized_second < preview_interval_seconds:
        return

    last_sample_second = context.get("preview_sample_second")
    if isinstance(last_sample_second, (int, float)) and normalized_second <= last_sample_second:
        return

    preview_base_dir = Path(context["preview_directory"])
    before_preview_path = executor.generate_preview(
        context["source_path"],
        f"before-{normalized_second}",
        preview_base_dir=preview_base_dir,
        capture_seconds=normalized_second,
    )

    if before_preview_path:
        context["before_preview_path"] = before_preview_path

    if after_preview_path:
        context["live_after_preview_path"] = after_preview_path

    if before_preview_path or after_preview_path:
        context["preview_sample_second"] = normalized_second
        context["preview_revision"] = int(context.get("preview_revision") or 0) + 1


def _generate_stage_preview(executor, context: dict, video_path: str) -> str | None:
    preview_directory = context.get("preview_directory")
    preview_base_dir = Path(preview_directory) if preview_directory else None
    return executor.generate_preview(
        video_path,
        context["stage_label"],
        preview_base_dir=preview_base_dir,
        capture_seconds=context.get("preview_interval_seconds"),
    )


class AudioExtractAdapter(DashboardStageAdapter):
    adapter_kind = "ffmpeg-audio-extract"

    def execute(self, executor, context: dict) -> StageResult:
        if not context.get("has_audio"):
            return StageResult(
                video_path=context["working_video_path"],
                audio_path=None,
                preview_path=_generate_stage_preview(executor, context, context["working_video_path"]),
            )

        audio_temp_path = context["audio_temp_path"]
        duration_seconds = executor.probe_duration_seconds(context["source_path"])
        report_stage_progress = context.get("report_stage_progress")

        def progress_handler(line: str, stream_name: str):
            if stream_name != "stderr" or not callable(report_stage_progress):
                return

            progress = _extract_ffmpeg_progress_fraction(line, duration_seconds)
            if progress is not None:
                runtime_metrics = {}
                processed_seconds = _extract_ffmpeg_time_seconds(line)
                if processed_seconds is not None:
                    runtime_metrics["processedSeconds"] = processed_seconds
                report_stage_progress(progress, runtime_metrics)

        executor.run_ffmpeg_command(
            [
                executor.ffmpeg_path,
                "-y",
                "-i",
                context["source_path"],
                "-vn",
                "-map",
                "0:a:0",
                "-c:a",
                "flac",
                audio_temp_path,
            ],
            progress_handler=progress_handler,
        )
        return StageResult(
            video_path=context["working_video_path"],
            audio_path=audio_temp_path,
            preview_path=_generate_stage_preview(executor, context, context["working_video_path"]),
        )


class RealEsrganUpscaleAdapter(DashboardStageAdapter):
    adapter_kind = "realesrgan-video"

    def _resolve_single_output_file(self, output_dir: Path, fallback_name: Path) -> str:
        preferred_output = output_dir / f"{fallback_name.stem}_dashboard-ai.mkv"
        if preferred_output.exists():
            return str(preferred_output)

        latest = _find_latest_file(output_dir.glob("*"), (".mp4", ".mkv", ".mov", ".avi"))
        if not latest:
            raise FileNotFoundError("realesrgan_output_missing")

        return latest

    def _build_realesrgan_arguments(
        self,
        executor,
        context: dict,
        input_path: str,
        output_dir: Path,
        model_name: str,
        outscale: str,
        tile_size: str,
        suffix: str,
        preview_directory: Path | None,
        preview_enabled: bool,
    ) -> list[str]:
        arguments = [
            "-i",
            input_path,
            "-o",
            str(output_dir),
            "-n",
            model_name,
            "-s",
            outscale,
            "-t",
            tile_size,
            "--suffix",
            suffix,
            "--output_ext",
            "mkv",
            "--video_codec",
            "libx264rgb",
            "--video_crf",
            "0",
            "--video_preset",
            "ultrafast",
            "--video_pix_fmt",
            "rgb24",
            "--ffmpeg_bin",
            str(executor.ffmpeg_path or "ffmpeg"),
        ]

        if preview_enabled and preview_directory is not None:
            arguments.extend(
                [
                    "--dashboard_preview_dir",
                    str(preview_directory),
                    "--dashboard_preview_interval_seconds",
                    str(max(1, int(context.get("preview_interval_seconds") or 10))),
                ]
            )

        return arguments

    def _run_single_upscale(
        self,
        executor,
        context: dict,
        input_path: str,
        output_dir: Path,
        progress_callback,
        *,
        suffix: str = "dashboard-ai",
        preview_enabled: bool = True,
        preview_directory: Path | None = None,
        command_label: str = "inference_realesrgan_video.py",
        parallel_execution: bool = False,
        prepared_config: dict | None = None,
    ) -> str:
        real_esrgan_root = Path(context["real_esrgan_root"])
        script_path = real_esrgan_root / "inference_realesrgan_video.py"
        prepared = prepared_config or {}
        model_name = prepared.get("model_name") or executor.resolve_realesrgan_model(
            str(real_esrgan_root),
            context["workflow"].get("upscaleTarget"),
        )
        model_path = real_esrgan_root / "weights" / f"{model_name}.pth"

        if not script_path.exists() or not model_path.exists():
            raise FileNotFoundError("realesrgan_script_or_model_missing")

        output_dir.mkdir(parents=True, exist_ok=True)
        output_file = output_dir / f"{Path(input_path).stem}_{suffix}.mkv"
        source_width = prepared.get("source_width")
        source_height = prepared.get("source_height")
        if source_width is None or source_height is None:
            source_width, source_height = executor.probe_video_resolution(input_path)
        tile_size = prepared.get("tile_size") or executor.resolve_realesrgan_tile(
            input_path,
            context["workflow"].get("upscaleTarget"),
            model_name,
        )
        outscale = prepared.get("outscale") or executor.resolve_realesrgan_scale(
            input_path,
            context["workflow"].get("upscaleTarget"),
        )
        effective_preview_directory = preview_directory
        if preview_enabled and effective_preview_directory is None:
            effective_preview_directory = Path(context["preview_directory"])
        if effective_preview_directory is not None:
            effective_preview_directory.mkdir(parents=True, exist_ok=True)

        def handle_progress(line: str, stream_name: str):
            if callable(progress_callback):
                progress_callback(line, stream_name, str(output_file))

        executor._log(
            f"[PIPELINE AI PREPARE] stage={context.get('stage_label')} input={input_path} "
            f"output_dir={output_dir} source={source_width}x{source_height} outscale={outscale} "
            f"model={model_name} tile={tile_size}"
        )

        arguments = self._build_realesrgan_arguments(
            executor,
            context,
            input_path,
            output_dir,
            model_name,
            outscale,
            tile_size,
            suffix,
            effective_preview_directory,
            preview_enabled,
        )

        resident_payload = {
            "input_path": input_path,
            "output_path": str(output_file),
            "model_name": model_name,
            "outscale": outscale,
            "tile": tile_size,
            "ffmpeg_bin": str(executor.ffmpeg_path or "ffmpeg"),
            "preview_dir": str(effective_preview_directory) if effective_preview_directory is not None else "",
            "preview_interval_seconds": max(1, int(context.get("preview_interval_seconds") or 10))
            if preview_enabled
            else 0,
            "suffix": suffix,
        }

        if executor.can_use_resident_realesrgan():
            executor.run_resident_realesrgan_job(
                resident_payload,
                progress_handler=lambda line, stream_name: handle_progress(line, stream_name),
                parallel_execution=parallel_execution,
            )
        elif parallel_execution:
            executor.run_python_script_with_progress_parallel(
                str(script_path),
                arguments,
                cwd=str(real_esrgan_root),
                progress_handler=lambda line, stream_name: handle_progress(line, stream_name),
                command_label=command_label,
            )
        else:
            executor.run_python_script_with_progress(
                str(script_path),
                arguments,
                cwd=str(real_esrgan_root),
                progress_handler=lambda line, stream_name: handle_progress(line, stream_name),
            )

        return self._resolve_single_output_file(output_dir, Path(input_path))

    def _run_parallel_upscale(self, executor, context: dict) -> str:
        report_stage_progress = context.get("report_stage_progress")
        preview_directory = Path(context["preview_directory"])
        preview_directory.mkdir(parents=True, exist_ok=True)
        segment_count = executor.normalize_parallel_segment_count(
            context["workflow"].get("parallelSegmentCount")
        )
        real_esrgan_root = Path(context["real_esrgan_root"])
        model_name = executor.resolve_realesrgan_model(
            str(real_esrgan_root),
            context["workflow"].get("upscaleTarget"),
        )
        model_path = real_esrgan_root / "weights" / f"{model_name}.pth"
        script_path = real_esrgan_root / "inference_realesrgan_video.py"
        if not script_path.exists() or not model_path.exists():
            raise FileNotFoundError("realesrgan_script_or_model_missing")
        source_width, source_height = executor.probe_video_resolution(context["working_video_path"])
        tile_size = executor.resolve_realesrgan_tile(
            context["working_video_path"],
            context["workflow"].get("upscaleTarget"),
            model_name,
        )
        outscale = executor.resolve_realesrgan_scale(
            context["working_video_path"],
            context["workflow"].get("upscaleTarget"),
        )
        prepared_config = {
            "model_name": model_name,
            "source_width": source_width,
            "source_height": source_height,
            "tile_size": tile_size,
            "outscale": outscale,
        }
        segments = executor.split_video_for_parallel_upscale(
            context["working_video_path"],
            context["temp_root"],
            segment_count,
        )
        parallel_output_root = Path(context["temp_root"]) / "realesrgan-parallel-out"
        parallel_output_root.mkdir(parents=True, exist_ok=True)
        representative_index = 0
        stage_started_at = time.monotonic()

        def build_segment_progress_handler(segment: dict):
            segment_index = segment["index"]
            segment_output_dir = parallel_output_root / f"segment-{segment_index + 1:02d}"

            def handle(line: str, stream_name: str, output_file: str):
                preview_match = LIVE_PREVIEW_PATTERN.search(line)
                if preview_match and segment_index == representative_index:
                    preview_path = preview_match.group("path").strip()
                    try:
                        sample_second = int(preview_match.group("second"))
                    except ValueError:
                        sample_second = None
                    _capture_live_preview_with_after_path(
                        executor,
                        context,
                        sample_second,
                        preview_path if preview_path else None,
                    )
                    return

                if stream_name != "stderr":
                    return

                frame_metrics = _extract_frame_progress_metrics(line)
                if frame_metrics is None:
                    return

                if segment_index != representative_index or not callable(report_stage_progress):
                    return

                current_frame = int(frame_metrics["currentFrame"])
                total_frames = int(frame_metrics["totalFrames"])
                elapsed_seconds = max(time.monotonic() - stage_started_at, 0.001)
                representative_fps = current_frame / elapsed_seconds if current_frame > 0 else None
                runtime_metrics = {
                    "phaseLabel": f"병렬 {segment_count}구간 · AI 업스케일 처리 중",
                    "currentFrame": current_frame,
                    "totalFrames": total_frames,
                }
                if representative_fps:
                    runtime_metrics["fps"] = representative_fps
                    remaining_frames = max(total_frames - current_frame, 0)
                    runtime_metrics["remainingLabel"] = time.strftime(
                        "%H:%M:%S",
                        time.gmtime(max(0, int(remaining_frames / representative_fps))),
                    )
                report_stage_progress(float(frame_metrics["progress"]), runtime_metrics)

            return handle, segment_output_dir

        futures = []
        with ThreadPoolExecutor(max_workers=segment_count) as pool:
            for segment in segments:
                progress_handler, segment_output_dir = build_segment_progress_handler(segment)
                futures.append(
                    pool.submit(
                        self._run_single_upscale,
                        executor,
                        context,
                        segment["path"],
                        segment_output_dir,
                        progress_handler,
                        suffix="dashboard-ai",
                        preview_enabled=segment["index"] == representative_index,
                        preview_directory=preview_directory if segment["index"] == representative_index else None,
                        command_label=f"inference_realesrgan_video.py:segment-{segment['index'] + 1}",
                        parallel_execution=True,
                        prepared_config=prepared_config,
                    )
                )

            done, not_done = wait(futures, return_when=FIRST_EXCEPTION)
            first_error = next((future.exception() for future in done if future.exception()), None)
            if first_error is not None:
                for future in not_done:
                    future.cancel()
                if isinstance(first_error, Exception):
                    raise first_error
                raise RuntimeError("parallel_upscale_failed")

        sorted_output_paths = [future.result() for future in futures]
        concat_output_path = parallel_output_root / f"{Path(context['working_video_path']).stem}_dashboard-ai-parallel.mkv"
        executor.concat_video_segments(sorted_output_paths, str(concat_output_path))
        return str(concat_output_path)

    def execute(self, executor, context: dict) -> StageResult:
        report_stage_progress = context.get("report_stage_progress")
        source_duration_seconds = context.get("source_duration_seconds")
        first_progress_logged = False
        last_reported_progress = 0.0
        stage_started_at = time.monotonic()

        def single_progress_handler(line: str, stream_name: str, output_file: str):
            nonlocal first_progress_logged, last_reported_progress
            if not callable(report_stage_progress):
                return

            preview_match = LIVE_PREVIEW_PATTERN.search(line)
            if preview_match:
                preview_path = preview_match.group("path").strip()
                try:
                    sample_second = int(preview_match.group("second"))
                except ValueError:
                    sample_second = None
                _capture_live_preview_with_after_path(
                    executor,
                    context,
                    sample_second,
                    preview_path if preview_path else None,
                )
                return

            if stream_name != "stderr":
                return

            frame_metrics = _extract_frame_progress_metrics(line)
            if frame_metrics is None:
                return

            progress = float(frame_metrics["progress"])
            last_reported_progress = progress
            if not first_progress_logged:
                first_progress_logged = True
                executor._log(
                    f"[PIPELINE AI FIRST PROGRESS] stage={context.get('stage_label')} "
                    f"output={output_file}"
                )
            processed_seconds = (
                float(progress) * float(source_duration_seconds)
                if source_duration_seconds is not None
                else None
            )
            current_frame = int(frame_metrics["currentFrame"])
            total_frames = int(frame_metrics["totalFrames"])
            elapsed_seconds = max(time.monotonic() - stage_started_at, 0.001)
            aggregate_fps = current_frame / elapsed_seconds if current_frame > 0 else None
            runtime_metrics = {
                "phaseLabel": "AI 업스케일 처리 중",
                "currentFrame": current_frame,
                "totalFrames": total_frames,
                "aiOutputPath": str(output_file),
            }
            if processed_seconds is not None:
                runtime_metrics["processedSeconds"] = processed_seconds
            if aggregate_fps:
                runtime_metrics["fps"] = aggregate_fps
                remaining_frames = max(total_frames - current_frame, 0)
                runtime_metrics["remainingLabel"] = time.strftime(
                    "%H:%M:%S",
                    time.gmtime(max(0, int(remaining_frames / aggregate_fps))),
                )
            _capture_live_preview_pair(executor, context, str(output_file), processed_seconds)
            report_stage_progress(progress, runtime_metrics)

        parallel_process_mode = context["workflow"].get("parallelProcessMode")
        segment_count = executor.normalize_parallel_segment_count(
            context["workflow"].get("parallelSegmentCount")
        )
        if parallel_process_mode == "병렬 복수 처리" and segment_count > 1:
            output_file = self._run_parallel_upscale(executor, context)
        else:
            output_dir = Path(context["temp_root"]) / "realesrgan-out"
            output_file = self._run_single_upscale(
                executor,
                context,
                context["working_video_path"],
                output_dir,
                single_progress_handler,
            )

        return StageResult(
            video_path=output_file,
            audio_path=context.get("audio_path"),
            preview_path=_generate_stage_preview(executor, context, output_file),
        )


class PracticalRifeAdapter(DashboardStageAdapter):
    adapter_kind = "practical-rife-video"

    def execute(self, executor, context: dict) -> StageResult:
        practical_rife_root = Path(context["practical_rife_root"])
        script_path = practical_rife_root / "inference_video.py"
        model_dir = practical_rife_root / "train_log"

        if not script_path.exists() or not model_dir.exists():
            raise FileNotFoundError("practical_rife_script_or_model_missing")

        output_path = Path(context["temp_root"]) / f"{context['source_stem']}.practical-rife.mp4"

        arguments = [
            "--video",
            context["working_video_path"],
            "--output",
            str(output_path),
            "--model",
            str(model_dir),
            "--multi",
            executor.resolve_rife_multi(context["workflow"].get("frameTarget")),
        ]

        if executor.should_use_rife_half_precision():
            arguments.append("--fp16")

        report_stage_progress = context.get("report_stage_progress")
        source_duration_seconds = context.get("source_duration_seconds")

        def progress_handler(line: str, stream_name: str):
            if stream_name != "stderr" or not callable(report_stage_progress):
                return

            progress = _extract_progress_fraction(line)
            if progress is None:
                return

            runtime_metrics = {}
            processed_seconds = (
                float(progress) * float(source_duration_seconds)
                if source_duration_seconds is not None
                else None
            )
            if processed_seconds is not None:
                runtime_metrics["processedSeconds"] = processed_seconds
            _capture_live_preview_pair(executor, context, str(output_path), processed_seconds)
            report_stage_progress(progress, runtime_metrics)

        executor.run_python_inline_with_progress(
            (
                "import runpy, sys; "
                "import numpy as np; "
                "np.float = float; "
                "np.int = int; "
                "np.bool = bool; "
                "script_path = sys.argv[1]; "
                "sys.argv = [script_path, *sys.argv[2:]]; "
                "runpy.run_path(script_path, run_name='__main__')"
            ),
            [str(script_path), *arguments],
            cwd=str(practical_rife_root),
            progress_handler=progress_handler,
        )

        if not output_path.exists():
            raise FileNotFoundError("practical_rife_output_missing")

        return StageResult(
            video_path=str(output_path),
            audio_path=context.get("audio_path"),
            preview_path=_generate_stage_preview(executor, context, str(output_path)),
        )


class FinalEncodeAdapter(DashboardStageAdapter):
    adapter_kind = "ffmpeg-final-encode"

    def execute(self, executor, context: dict) -> StageResult:
        final_output_path = context["output_path"]
        duration_seconds = executor.probe_duration_seconds(context["working_video_path"])
        report_stage_progress = context.get("report_stage_progress")
        audio_path = context.get("audio_path")

        def progress_handler(line: str, stream_name: str):
            if stream_name != "stderr" or not callable(report_stage_progress):
                return

            progress = _extract_ffmpeg_progress_fraction(line, duration_seconds)
            if progress is not None:
                runtime_metrics = {}
                processed_seconds = _extract_ffmpeg_time_seconds(line)
                if processed_seconds is not None:
                    runtime_metrics["processedSeconds"] = processed_seconds
                    _capture_live_preview_pair(executor, context, final_output_path, processed_seconds)
                report_stage_progress(progress, runtime_metrics)

        final_command = [
            executor.ffmpeg_path,
            "-y",
            "-i",
            context["working_video_path"],
        ]

        if context.get("has_audio") and audio_path:
            final_command.extend(["-i", audio_path])

        final_command.extend(
            [
                "-map",
                "0:v:0",
                "-vf",
                executor.build_scale_filter(
                    context["workflow"].get("upscaleTarget"),
                    context["workflow"].get("codec"),
                ),
            ]
        )

        if context.get("has_audio") and audio_path:
            final_command.extend(["-map", "1:a:0", "-c:a", "copy", "-shortest"])

        final_command.extend(["-pix_fmt", "yuv420p"])
        final_command.extend(executor.build_codec_arguments(context["workflow"].get("codec")))
        final_command.append(final_output_path)
        executor.run_ffmpeg_command(final_command, progress_handler=progress_handler)

        return StageResult(
            video_path=final_output_path,
            audio_path=context.get("audio_path"),
            preview_path=_generate_stage_preview(executor, context, final_output_path),
        )


class FinalMuxAdapter(DashboardStageAdapter):
    adapter_kind = "ffmpeg-final-mux"

    def execute(self, executor, context: dict) -> StageResult:
        return StageResult(
            video_path=context["output_path"],
            audio_path=context.get("audio_path"),
            preview_path=_generate_stage_preview(executor, context, context["output_path"]),
        )


def create_pipeline_adapters(workflow: dict) -> list[DashboardStageAdapter]:
    adapters: list[DashboardStageAdapter] = [
        AudioExtractAdapter(),
        RealEsrganUpscaleAdapter(),
    ]

    if workflow.get("frameInterpolationEnabled"):
        adapters.append(PracticalRifeAdapter())

    adapters.append(FinalEncodeAdapter())
    adapters.append(FinalMuxAdapter())
    return adapters
