from __future__ import annotations

import os
import glob
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_EXCEPTION
from pathlib import Path
from typing import Callable

from dashboard_adapters import create_pipeline_adapters

from dashboard_process_control import resume_process, suspend_process, terminate_process


ProgressCallback = Callable[[dict], None]


CODEC_ARGUMENTS = {
    "AV1": ["-c:v", "av1_nvenc", "-preset", "p5"],
    "H264": ["-c:v", "h264_nvenc", "-preset", "p5"],
    "H265": ["-c:v", "hevc_nvenc", "-preset", "p5"],
}

UPSCALE_TARGET_HEIGHTS = {
    "720P": 720,
    "1080P": 1080,
    "1440P": 1440,
    "4K": 2160,
}

DEFAULT_REALESRGAN_MODEL = "realesr-animevideov3"
DEFAULT_REALESRGAN_TILE = "0"


class DashboardPipelineExecutionError(Exception):
    def __init__(self, code: str, detail: str | None = None):
        super().__init__(code)
        self.code = code
        self.detail = detail or code


class DashboardPipelineExecutor:
    def __init__(self, pause_event, stop_event, resident_pool=None):
        self._pause_event = pause_event
        self._stop_event = stop_event
        self._resident_pool = resident_pool
        self._active_process: subprocess.Popen | None = None
        self._parallel_processes: set[subprocess.Popen] = set()
        self._is_process_suspended = False
        self.ffmpeg_path: str | None = None
        self.ffprobe_path: str | None = None
        self.python_executable: str = sys.executable
        self._parallel_lock = threading.Lock()

    def _log(self, message: str):
        print(message, file=sys.stderr)

    def _merge_runtime_metrics(self, runtime_context: dict | None, updates: dict | None):
        if not runtime_context or not updates:
            return

        merged = dict(runtime_context.get("stage_runtime_metrics") or {})
        merged.update({key: value for key, value in updates.items() if value is not None})
        runtime_context["stage_runtime_metrics"] = merged

    def execute(self, plan: dict, on_progress: ProgressCallback | None = None):
        ffmpeg_path = self._resolve_media_tool("ffmpeg")
        ffprobe_path = self._resolve_media_tool("ffprobe")

        if not ffmpeg_path:
            raise DashboardPipelineExecutionError("ffmpeg_not_found")

        if not ffprobe_path:
            raise DashboardPipelineExecutionError("ffprobe_not_found")

        paths = plan["paths"]
        workflow = plan["workflow"]
        source_path = plan["source"]["path"]
        self.ffmpeg_path = ffmpeg_path
        self.ffprobe_path = ffprobe_path
        self.python_executable = paths.get("pythonExecutable") or sys.executable
        temp_root = Path(paths["tempRoot"])
        output_path = Path(paths["outputPath"])
        audio_temp_path = Path(paths["audioTempPath"])
        preview_directory = Path(paths["previewDirectory"])
        stages = [stage["label"] for stage in plan.get("stages", [])]

        temp_root.mkdir(parents=True, exist_ok=True)
        preview_directory.mkdir(parents=True, exist_ok=True)
        output_path.parent.mkdir(parents=True, exist_ok=True)

        has_audio = self._probe_has_audio(ffprobe_path, source_path)
        adapters = create_pipeline_adapters(workflow)
        self._log(
            f"[PIPELINE EXECUTE] job_id={plan.get('job_id')} source={source_path} "
            f"has_audio={has_audio} stages={','.join(stages)}",
        )
        stage_states: list[dict] = []
        stage_meta = [
            {
                "label": stage.get("label"),
                "status": "pending",
                "adapter": getattr(adapter, "adapter_kind", "unknown"),
                "previewPath": None,
            }
            for stage, adapter in zip(plan.get("stages", []), adapters)
        ]
        runtime_context = {
            "plan": plan,
            "workflow": workflow,
            "source_path": source_path,
            "source_stem": plan["source"]["stem"],
            "temp_root": str(temp_root),
            "output_path": str(output_path),
            "audio_temp_path": str(audio_temp_path),
            "preview_directory": str(preview_directory),
            "working_video_path": source_path,
            "audio_path": None,
            "has_audio": has_audio,
            "preview_interval_seconds": workflow.get("previewInterval"),
            "source_duration_seconds": self.probe_duration_seconds(source_path),
            "live_after_preview_path": None,
            "preview_revision": 0,
            "real_esrgan_root": paths.get("realEsrganRoot"),
            "practical_rife_root": paths.get("practicalRifeRoot"),
            "before_preview_path": None,
            "stage_runtime_metrics": {},
        }

        try:
            for stage_index, adapter in enumerate(adapters):
                stage_label = stages[stage_index] if stage_index < len(stages) else f"단계 {stage_index + 1}"
                stage_started_at = time.perf_counter()
                self._log(
                    f"[PIPELINE STAGE START] job_id={plan.get('job_id')} index={stage_index} "
                    f"stage={stage_label} adapter={getattr(adapter, 'adapter_kind', 'unknown')}",
                )
                stage_meta[stage_index]["status"] = "running"
                stage_meta[stage_index]["startedAt"] = time.time()
                runtime_context["stage_runtime_metrics"] = {
                    "stageStartedAt": stage_meta[stage_index]["startedAt"],
                    "phaseLabel": f"{stage_label} 준비 중",
                }
                self._emit_progress(stage_index, stages, on_progress, stage_meta, stage_states, runtime_context)

                def report_stage_progress(stage_progress: float, stage_runtime_metrics: dict | None = None):
                    self._merge_runtime_metrics(runtime_context, stage_runtime_metrics)
                    self._emit_progress(
                        stage_index,
                        stages,
                        on_progress,
                        stage_meta,
                        stage_states,
                        runtime_context,
                        stage_progress=stage_progress,
                    )

                runtime_context["stage_index"] = stage_index
                runtime_context["stage_label"] = stage_label
                runtime_context["report_stage_progress"] = report_stage_progress

                result = adapter.execute(
                    self,
                    runtime_context,
                )

                runtime_context["working_video_path"] = result.video_path
                runtime_context["audio_path"] = result.audio_path
                stage_meta[stage_index]["status"] = "done"
                stage_meta[stage_index]["previewPath"] = result.preview_path
                stage_meta[stage_index]["videoPath"] = result.video_path
                stage_meta[stage_index]["elapsedSeconds"] = round(time.perf_counter() - stage_started_at, 3)
                self._merge_runtime_metrics(
                    runtime_context,
                    {
                        "phaseLabel": f"{stage_label} 완료",
                        "stageElapsedSeconds": stage_meta[stage_index]["elapsedSeconds"],
                    },
                )
                stage_states.append(
                    {
                        "label": stage_label,
                        "adapter": stage_meta[stage_index]["adapter"],
                        "previewPath": result.preview_path,
                        "videoPath": result.video_path,
                    }
                )
                self._log(
                    f"[PIPELINE STAGE DONE] job_id={plan.get('job_id')} index={stage_index} "
                    f"stage={stage_label} output={result.video_path} preview={result.preview_path}",
                )
                self._emit_progress(stage_index + 1, stages, on_progress, stage_meta, stage_states, runtime_context)
        finally:
            if self._stop_event.is_set():
                shutil.rmtree(temp_root, ignore_errors=True)
            elif temp_root.exists():
                for child in temp_root.iterdir():
                    if child == preview_directory:
                        continue

                    if child.is_dir():
                        shutil.rmtree(child, ignore_errors=True)
                    else:
                        try:
                            child.unlink()
                        except FileNotFoundError:
                            pass
                        except Exception:
                            continue

    def _emit_progress(
        self,
        stage_index: int,
        stage_labels: list[str],
        on_progress: ProgressCallback | None,
        stage_meta: list[dict] | None = None,
        stage_states: list[dict] | None = None,
        runtime_context: dict | None = None,
        stage_progress: float = 0.0,
    ):
        if not on_progress or not stage_labels:
            return

        total_stages = len(stage_labels)
        bounded_index = min(max(stage_index, 0), total_stages - 1)
        bounded_stage_progress = min(max(stage_progress, 0.0), 0.99)
        is_terminal_progress = stage_index >= total_stages
        effective_stage_progress = 1.0 if is_terminal_progress else bounded_stage_progress
        progress = ((stage_index + effective_stage_progress) / total_stages) * 100
        on_progress(
            {
                "progress": progress,
                "overall_progress": progress,
                "stage_label": stage_labels[bounded_index],
                "stage_index": bounded_index,
                "total_stages": total_stages,
                "stage_progress": effective_stage_progress * 100,
                "preview": {
                    "beforePath": runtime_context.get("before_preview_path") if runtime_context else None,
                    "afterPath": (
                        runtime_context.get("live_after_preview_path")
                        if runtime_context and runtime_context.get("live_after_preview_path")
                        else next(
                            (
                                stage.get("previewPath")
                                for stage in reversed(stage_states or [])
                                if stage.get("previewPath")
                                and runtime_context
                                and stage.get("videoPath") != runtime_context.get("source_path")
                            ),
                            None,
                        )
                    ),
                    "beforeVersion": runtime_context.get("preview_revision") if runtime_context else None,
                    "afterVersion": runtime_context.get("preview_revision") if runtime_context else None,
                    "sampleTimeSeconds": runtime_context.get("preview_sample_second") if runtime_context else None,
                },
                "stage_details": list(stage_meta or []),
                "stage_runtime_metrics": dict(runtime_context.get("stage_runtime_metrics") or {})
                if runtime_context
                else {},
            }
        )

    def _probe_has_audio(self, ffprobe_path: str, source_path: str) -> bool:
        command = [
            ffprobe_path,
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=index",
            "-of",
            "csv=p=0",
            source_path,
        ]

        result = subprocess.run(command, capture_output=True, text=True, creationflags=self._creation_flags())
        return bool(result.stdout.strip())

    def probe_duration_seconds(self, source_path: str) -> float | None:
        if not self.ffprobe_path:
            return None

        command = [
            self.ffprobe_path,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            source_path,
        ]

        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                creationflags=self._creation_flags(),
            )
        except Exception:
            return None

        if result.returncode != 0:
            return None

        try:
            duration = float((result.stdout or "").strip())
        except (TypeError, ValueError):
            return None

        return duration if duration > 0 else None

    def probe_video_resolution(self, source_path: str) -> tuple[int | None, int | None]:
        if not self.ffprobe_path:
            return None, None

        command = [
            self.ffprobe_path,
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "csv=p=0:s=x",
            source_path,
        ]

        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                creationflags=self._creation_flags(),
            )
        except Exception:
            return None, None

        if result.returncode != 0:
            return None, None

        raw = (result.stdout or "").strip()
        if "x" not in raw:
            return None, None

        try:
            width_raw, height_raw = raw.split("x", 1)
            width = int(width_raw)
            height = int(height_raw)
        except (TypeError, ValueError):
            return None, None

        return (width if width > 0 else None, height if height > 0 else None)

    def _resolve_media_tool(self, tool_name: str) -> str | None:
        direct = shutil.which(tool_name)
        if direct:
            return direct

        env_bin = os.environ.get("FFMPEG_BIN")
        if env_bin:
            candidate = Path(env_bin) / f"{tool_name}.exe"
            if candidate.exists():
                return str(candidate)

        local_app_data = os.environ.get("LOCALAPPDATA")
        candidate_patterns = []

        if local_app_data:
            candidate_patterns.append(
                os.path.join(
                    local_app_data,
                    "Microsoft",
                    "WinGet",
                    "Packages",
                    "*FFmpeg*",
                    "*",
                    "bin",
                    f"{tool_name}.exe",
                )
            )
            candidate_patterns.append(
                os.path.join(local_app_data, "Programs", "*FFmpeg*", "bin", f"{tool_name}.exe")
            )

        program_files = os.environ.get("ProgramFiles")
        if program_files:
            candidate_patterns.append(os.path.join(program_files, "FFmpeg", "bin", f"{tool_name}.exe"))

        for pattern in candidate_patterns:
            matches = glob.glob(pattern)
            if matches:
                return matches[0]

        return None

    def run_ffmpeg_command(self, command: list[str], progress_handler=None):
        self._log(
            f"[PIPELINE FFMPEG] tool=ffmpeg mode={'progress' if callable(progress_handler) else 'plain'} "
            f"command={' '.join(map(str, command[1:7]))}",
        )
        command_to_run = command

        if callable(progress_handler):
            command_to_run = [
                command[0],
                "-v",
                "error",
                "-nostats",
                "-progress",
                "pipe:2",
                *command[1:],
            ]

        self._run_command(command_to_run, progress_handler=progress_handler)

    def _sync_pause_state(self):
        managed_processes = []
        if self._active_process and self._active_process.poll() is None:
            managed_processes.append(self._active_process)

        with self._parallel_lock:
            managed_processes.extend(
                process for process in self._parallel_processes if process and process.poll() is None
            )

        if not managed_processes:
            return

        if self._pause_event.is_set() and not self._is_process_suspended:
            suspended_any = False
            for process in managed_processes:
                if suspend_process(process.pid):
                    suspended_any = True
            if suspended_any:
                self._is_process_suspended = True
        elif not self._pause_event.is_set() and self._is_process_suspended:
            resumed_any = False
            for process in managed_processes:
                if resume_process(process.pid):
                    resumed_any = True
            if resumed_any:
                self._is_process_suspended = False

    def build_scale_filter(self, upscale_target: str | None, codec: str | None = None) -> str:
        normalized = (upscale_target or "").strip().upper()
        target_height = UPSCALE_TARGET_HEIGHTS.get(normalized, 1440)
        filter_chain = [f"scale=-2:{target_height}:flags=lanczos"]

        normalized_codec = (codec or "").strip().upper()
        if normalized_codec in {"AV1", "H264", "H265"}:
            # NVENC does not accept the rgb24 intermediate stream directly.
            # Convert explicitly before the final hardware encode so the pipeline
            # can finish end-to-end with a deterministic pixel format.
            filter_chain.append("format=yuv420p")

        return ",".join(filter_chain)

    def build_codec_arguments(self, codec: str | None) -> list[str]:
        normalized = (codec or "").strip().upper()
        return CODEC_ARGUMENTS.get(normalized, CODEC_ARGUMENTS["AV1"])

    def normalize_frame_target(self, frame_target: str | None) -> int:
        try:
            value = int((frame_target or "60").strip())
        except (TypeError, ValueError, AttributeError):
            value = 60

        return min(60, max(30, value))

    def resolve_realesrgan_scale(self, source_path: str, upscale_target: str | None) -> str:
        normalized = (upscale_target or "").strip().upper()
        target_height = UPSCALE_TARGET_HEIGHTS.get(normalized)

        if not target_height:
            return "4"

        _, source_height = self.probe_video_resolution(source_path)
        if not source_height or source_height <= 0:
            return "4"

        return f"{target_height / source_height:.4f}"

    def resolve_realesrgan_model(self, app_root: str | None, upscale_target: str | None) -> str:
        # Current baseline policy:
        # observe real runtime characteristics with animevideo3 first,
        # without mixing 6B-specific branching into ETA/VRAM measurements.
        del upscale_target

        if app_root:
            default_weight = Path(app_root) / "weights" / f"{DEFAULT_REALESRGAN_MODEL}.pth"
            if default_weight.exists():
                return DEFAULT_REALESRGAN_MODEL

        return DEFAULT_REALESRGAN_MODEL

    def resolve_realesrgan_tile(
        self,
        source_path: str,
        upscale_target: str | None,
        model_name: str,
    ) -> str:
        del source_path, upscale_target, model_name
        return DEFAULT_REALESRGAN_TILE

    def resolve_rife_multi(self, frame_target: str | None) -> str:
        target = self.normalize_frame_target(frame_target)
        return "4" if target >= 50 else "2"

    def normalize_parallel_segment_count(self, raw_value: str | None) -> int:
        raw = (raw_value or "").strip()
        if raw.endswith("구간"):
            raw = raw[:-2]

        try:
            parsed = int(raw)
        except (TypeError, ValueError):
            parsed = 2

        return min(4, max(2, parsed))

    def should_use_rife_half_precision(self) -> bool:
        return True

    def _creation_flags(self) -> int:
        return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0

    def register_parallel_process(self, process: subprocess.Popen):
        with self._parallel_lock:
            self._parallel_processes.add(process)

    def unregister_parallel_process(self, process: subprocess.Popen):
        with self._parallel_lock:
            self._parallel_processes.discard(process)

    def _read_log_tail(self, stderr_handle, stderr_path: str | None) -> str:
        try:
            if stderr_handle:
                stderr_handle.flush()
                stderr_handle.seek(0)
                content = stderr_handle.read()
            elif stderr_path and os.path.exists(stderr_path):
                with open(stderr_path, "r", encoding="utf-8", errors="replace") as handle:
                    content = handle.read()
            else:
                content = ""
        except Exception:
            return ""

        lines = [line.strip() for line in content.splitlines() if line.strip()]
        return "\n".join(lines[-20:])

    def _run_isolated_command(self, command: list[str], cwd: str | None = None):
        if self._stop_event.is_set():
            raise DashboardPipelineExecutionError("dashboard_job_canceled")

        try:
            result = subprocess.run(
                command,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                text=True,
                creationflags=self._creation_flags(),
                cwd=cwd,
                check=False,
            )
        except FileNotFoundError as error:
            raise DashboardPipelineExecutionError("command_not_found", str(error)) from error
        except Exception as error:
            raise DashboardPipelineExecutionError("command_start_failed", str(error)) from error

        if result.returncode != 0:
            raise DashboardPipelineExecutionError("stage_command_failed", "command_failed")

    def run_python_script(self, script_path: str, arguments: list[str], cwd: str | None = None):
        command = [self.python_executable, "-u", script_path, *arguments]
        self._run_command(command, cwd=cwd)

    def run_python_script_with_progress(
        self,
        script_path: str,
        arguments: list[str],
        cwd: str | None = None,
        progress_handler=None,
    ):
        self._log(
            f"[PIPELINE PYTHON] mode=script script={script_path} cwd={cwd}",
        )
        command = [self.python_executable, "-u", script_path, *arguments]
        self._run_interactive_command(
            command,
            cwd=cwd,
            progress_handler=progress_handler,
            command_label=Path(script_path).name,
        )

    def can_use_resident_realesrgan(self) -> bool:
        if self._resident_pool is None:
            return False

        status = self._resident_pool.get_status()
        return int(status.get("activeCount") or 0) > 0

    def run_resident_realesrgan_job(self, payload: dict, progress_handler=None, parallel_execution: bool = False):
        if self._resident_pool is None:
            raise DashboardPipelineExecutionError("resident_pool_unavailable")

        process_holder: dict[str, subprocess.Popen | None] = {"process": None}
        registered_parallel = False

        def handle_acquired(worker):
            nonlocal registered_parallel
            process_holder["process"] = worker.process
            if parallel_execution:
                self.register_parallel_process(worker.process)
                registered_parallel = True
            else:
                self._active_process = worker.process

        try:
            response = self._resident_pool.execute_upscale(
                payload,
                progress_handler=progress_handler,
                on_acquired=handle_acquired,
                stop_event=self._stop_event,
            )
            output_path = response.get("outputPath")
            if not output_path:
                raise DashboardPipelineExecutionError("resident_worker_missing_output")
            return str(output_path)
        except RuntimeError as error:
            raise DashboardPipelineExecutionError("resident_worker_failed", str(error)) from error
        finally:
            process = process_holder["process"]
            if process is not None:
                if parallel_execution and registered_parallel:
                    self.unregister_parallel_process(process)
                elif self._active_process is process:
                    self._active_process = None

    def run_python_inline(self, code: str, arguments: list[str], cwd: str | None = None):
        command = [self.python_executable, "-u", "-c", code, *arguments]
        self._run_command(command, cwd=cwd)

    def run_python_inline_with_progress(self, code: str, arguments: list[str], cwd: str | None = None, progress_handler=None):
        script_hint = arguments[0] if arguments else "<inline>"
        self._log(
            f"[PIPELINE PYTHON] mode=inline script={script_hint} cwd={cwd}",
        )
        command = [self.python_executable, "-u", "-c", code, *arguments]
        self._run_interactive_command(
            command,
            cwd=cwd,
            progress_handler=progress_handler,
            command_label=Path(script_hint).name if script_hint else "<inline>",
        )

    def generate_preview(
        self,
        video_path: str,
        stage_label: str,
        preview_base_dir: Path | None = None,
        capture_seconds: float | int | None = None,
    ) -> str | None:
        if not self.ffmpeg_path:
            return None

        preview_directory = preview_base_dir or (Path(video_path).parent / "preview-cache")
        preview_directory.mkdir(parents=True, exist_ok=True)
        safe_label = "".join(character if character.isalnum() else "-" for character in stage_label).strip("-")
        preview_path = preview_directory / f"{Path(video_path).stem}-{safe_label or 'preview'}.jpg"
        duration_seconds = self.probe_duration_seconds(video_path)

        latest_frame_mode = capture_seconds == "latest"

        if latest_frame_mode:
            capture_second = max((duration_seconds or 0.0) - 0.1, 0.0)
        else:
            try:
                requested_capture_seconds = float(capture_seconds if capture_seconds is not None else 1.0)
            except (TypeError, ValueError):
                requested_capture_seconds = 1.0

            requested_capture_seconds = max(0.0, requested_capture_seconds)

            if duration_seconds and duration_seconds > 0:
                capture_second = min(requested_capture_seconds, max(duration_seconds - 0.25, 0.0))
            else:
                capture_second = requested_capture_seconds

        capture_timestamp = f"{capture_second:.3f}"

        try:
            self._log(
                f"[PIPELINE FFMPEG] tool=ffmpeg mode=plain command=-y -ss {capture_timestamp} -i {video_path} -frames:v"
            )
            self._run_isolated_command(
                [
                    self.ffmpeg_path,
                    "-y",
                    "-ss",
                    capture_timestamp,
                    "-i",
                    video_path,
                    "-frames:v",
                    "1",
                    "-q:v",
                    "2",
                    str(preview_path),
                ]
            )
        except DashboardPipelineExecutionError:
            return None

        return str(preview_path)

    def split_video_for_parallel_upscale(
        self,
        source_path: str,
        temp_root: str,
        segment_count: int,
    ) -> list[dict]:
        duration_seconds = self.probe_duration_seconds(source_path)
        if not duration_seconds or duration_seconds <= 0:
            raise DashboardPipelineExecutionError("parallel_split_duration_unavailable")

        segment_root = Path(temp_root) / "parallel-segments"
        segment_root.mkdir(parents=True, exist_ok=True)
        segment_duration = duration_seconds / float(segment_count)
        segments: list[dict] = []

        for index in range(segment_count):
            start_seconds = segment_duration * index
            if index == segment_count - 1:
                clip_duration = max(duration_seconds - start_seconds, 0.001)
            else:
                clip_duration = max(segment_duration, 0.001)

            output_path = segment_root / f"segment-{index + 1:02d}.mkv"
            command = [
                self.ffmpeg_path,
                "-y",
                "-i",
                source_path,
                "-ss",
                f"{start_seconds:.6f}",
                "-t",
                f"{clip_duration:.6f}",
                "-an",
                "-c:v",
                "libx264rgb",
                "-crf",
                "0",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "rgb24",
                str(output_path),
            ]
            self._log(
                f"[PIPELINE PARALLEL SPLIT] index={index + 1}/{segment_count} "
                f"start={start_seconds:.3f}s duration={clip_duration:.3f}s output={output_path}"
            )
            self.run_ffmpeg_command(command)
            segments.append(
                {
                    "index": index,
                    "path": str(output_path),
                    "startSeconds": start_seconds,
                    "durationSeconds": clip_duration,
                }
            )

        return segments

    def concat_video_segments(self, segment_paths: list[str], output_path: str):
        concat_root = Path(output_path).parent
        concat_root.mkdir(parents=True, exist_ok=True)
        concat_manifest = concat_root / "concat-inputs.txt"
        concat_manifest.write_text(
            "".join(f"file '{Path(path).as_posix()}'\n" for path in segment_paths),
            encoding="utf-8",
        )
        self._log(
            f"[PIPELINE PARALLEL CONCAT] segments={len(segment_paths)} output={output_path}"
        )
        self.run_ffmpeg_command(
            [
                self.ffmpeg_path,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_manifest),
                "-c",
                "copy",
                output_path,
            ]
        )

    def run_python_script_with_progress_parallel(
        self,
        script_path: str,
        arguments: list[str],
        cwd: str | None = None,
        progress_handler=None,
        command_label: str | None = None,
    ):
        if self._stop_event.is_set():
            raise DashboardPipelineExecutionError("dashboard_job_canceled")

        stderr_lines = deque(maxlen=40)
        stdout_lines = deque(maxlen=20)
        last_output_at = time.time()
        process_started_at = time.perf_counter()
        first_output_logged = False
        command = [self.python_executable, "-u", script_path, *arguments]

        try:
            process = subprocess.Popen(
                command,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=0,
                creationflags=self._creation_flags(),
                cwd=cwd,
            )
        except FileNotFoundError as error:
            raise DashboardPipelineExecutionError("command_not_found", str(error)) from error
        except Exception as error:
            raise DashboardPipelineExecutionError("command_start_failed", str(error)) from error

        self.register_parallel_process(process)

        def consume_stream(stream, bucket, stream_name):
            nonlocal last_output_at, first_output_logged
            buffer = ""
            try:
                while True:
                    chunk = stream.read(1)
                    if chunk == "":
                        final_line = buffer.strip()
                        if final_line:
                            bucket.append(final_line)
                            last_output_at = time.time()
                            if not first_output_logged:
                                first_output_logged = True
                                startup_elapsed = time.perf_counter() - process_started_at
                                self._log(
                                    f"[PIPELINE PROCESS READY] label={command_label or command[0]} "
                                    f"first_output_after={startup_elapsed:.3f}s stream={stream_name}"
                                )
                            self._log(f"[PIPELINE STREAM:{stream_name.upper()}] {final_line}")
                            if callable(progress_handler):
                                progress_handler(final_line, stream_name)
                        break

                    if chunk in {"\n", "\r"}:
                        line = buffer.strip()
                        buffer = ""
                        if not line:
                            continue
                        bucket.append(line)
                        last_output_at = time.time()
                        if not first_output_logged:
                            first_output_logged = True
                            startup_elapsed = time.perf_counter() - process_started_at
                            self._log(
                                f"[PIPELINE PROCESS READY] label={command_label or command[0]} "
                                f"first_output_after={startup_elapsed:.3f}s stream={stream_name}"
                            )
                        self._log(f"[PIPELINE STREAM:{stream_name.upper()}] {line}")
                        if callable(progress_handler):
                            progress_handler(line, stream_name)
                    else:
                        buffer += chunk
            finally:
                try:
                    stream.close()
                except Exception:
                    pass

        stdout_thread = threading.Thread(
            target=consume_stream,
            args=(process.stdout, stdout_lines, "stdout"),
            daemon=True,
        )
        stderr_thread = threading.Thread(
            target=consume_stream,
            args=(process.stderr, stderr_lines, "stderr"),
            daemon=True,
        )
        stdout_thread.start()
        stderr_thread.start()

        try:
            while True:
                if self._stop_event.is_set():
                    terminate_process(process)
                    raise DashboardPipelineExecutionError("dashboard_job_canceled")

                self._sync_pause_state()

                if process.poll() is not None:
                    break

                if time.time() - last_output_at >= 10:
                    self._log(
                        f"[PIPELINE HEARTBEAT] process_running pid={process.pid} "
                        f"silence_seconds={int(time.time() - last_output_at)} cwd={cwd or ''}"
                    )
                    last_output_at = time.time()

                time.sleep(0.1)

            stdout_thread.join(timeout=1)
            stderr_thread.join(timeout=1)

            if process.returncode != 0:
                combined = [*stderr_lines, *stdout_lines]
                detail = "\n".join([line for line in combined if line.strip()][-20:])
                raise DashboardPipelineExecutionError("stage_command_failed", detail or "command_failed")
            self._log(
                f"[PIPELINE PROCESS DONE] label={command_label or command[0]} "
                f"elapsed={(time.perf_counter() - process_started_at):.3f}s"
            )
        finally:
            self.unregister_parallel_process(process)
            self._is_process_suspended = False

    def _run_command(self, command: list[str], cwd: str | None = None, progress_handler=None):
        if self._stop_event.is_set():
            raise DashboardPipelineExecutionError("dashboard_job_canceled")

        stderr_path = None
        stderr_handle = None
        stderr_lines = deque(maxlen=40)
        stderr_thread = None

        def consume_stderr(stream):
            buffer = ""
            try:
                while True:
                    chunk = stream.read(1)
                    if chunk == "":
                        final_line = buffer.strip()
                        if final_line:
                            stderr_lines.append(final_line)
                            if callable(progress_handler):
                                progress_handler(final_line, "stderr")
                        break

                    if chunk in {"\n", "\r"}:
                        line = buffer.strip()
                        buffer = ""
                        if not line:
                            continue
                        stderr_lines.append(line)
                        if callable(progress_handler):
                            progress_handler(line, "stderr")
                    else:
                        buffer += chunk
            finally:
                try:
                    stream.close()
                except Exception:
                    pass

        try:
            if not callable(progress_handler):
                temp_log = tempfile.NamedTemporaryFile(delete=False, suffix=".dashboard.log")
                stderr_path = temp_log.name
                temp_log.close()
                stderr_handle = open(stderr_path, "w+", encoding="utf-8", errors="replace")

            self._active_process = subprocess.Popen(
                command,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE if callable(progress_handler) else stderr_handle,
                text=True,
                bufsize=0,
                creationflags=self._creation_flags(),
                cwd=cwd,
            )
            if callable(progress_handler):
                stderr_thread = threading.Thread(
                    target=consume_stderr,
                    args=(self._active_process.stderr,),
                    daemon=True,
                )
                stderr_thread.start()
        except FileNotFoundError as error:
            raise DashboardPipelineExecutionError("command_not_found", str(error)) from error
        except Exception as error:
            if stderr_handle:
                stderr_handle.close()
            if stderr_path and os.path.exists(stderr_path):
                os.unlink(stderr_path)
            raise DashboardPipelineExecutionError("command_start_failed", str(error)) from error

        try:
            while True:
                if self._stop_event.is_set():
                    terminate_process(self._active_process)
                    raise DashboardPipelineExecutionError("dashboard_job_canceled")

                self._sync_pause_state()

                if self._active_process.poll() is not None:
                    break

                time.sleep(0.1)

            if self._active_process.returncode != 0:
                if stderr_thread:
                    stderr_thread.join(timeout=1)
                detail = (
                    "\n".join([line for line in stderr_lines if line.strip()][-20:])
                    if callable(progress_handler)
                    else self._read_log_tail(stderr_handle, stderr_path)
                )
                raise DashboardPipelineExecutionError("stage_command_failed", detail or "command_failed")
        finally:
            if stderr_thread:
                stderr_thread.join(timeout=1)
            if stderr_handle:
                stderr_handle.close()
            if stderr_path and os.path.exists(stderr_path):
                os.unlink(stderr_path)
            self._active_process = None
            self._is_process_suspended = False

    def _run_interactive_command(
        self,
        command: list[str],
        cwd: str | None = None,
        progress_handler=None,
        command_label: str | None = None,
    ):
        if self._stop_event.is_set():
            raise DashboardPipelineExecutionError("dashboard_job_canceled")

        stderr_lines = deque(maxlen=40)
        stdout_lines = deque(maxlen=20)
        last_output_at = time.time()
        process_started_at = time.perf_counter()
        first_output_logged = False

        try:
            self._active_process = subprocess.Popen(
                command,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                bufsize=0,
                creationflags=self._creation_flags(),
                cwd=cwd,
            )
        except FileNotFoundError as error:
            raise DashboardPipelineExecutionError("command_not_found", str(error)) from error
        except Exception as error:
            raise DashboardPipelineExecutionError("command_start_failed", str(error)) from error

        def consume_stream(stream, bucket, stream_name):
            nonlocal last_output_at, first_output_logged
            buffer = ""
            try:
                while True:
                    chunk = stream.read(1)
                    if chunk == "":
                        final_line = buffer.strip()
                        if final_line:
                            bucket.append(final_line)
                            last_output_at = time.time()
                            if not first_output_logged:
                                first_output_logged = True
                                startup_elapsed = time.perf_counter() - process_started_at
                                self._log(
                                    f"[PIPELINE PROCESS READY] label={command_label or command[0]} "
                                    f"first_output_after={startup_elapsed:.3f}s stream={stream_name}"
                                )
                            self._log(f"[PIPELINE STREAM:{stream_name.upper()}] {final_line}")
                            if callable(progress_handler):
                                progress_handler(final_line, stream_name)
                        break

                    if chunk in {"\n", "\r"}:
                        line = buffer.strip()
                        buffer = ""
                        if not line:
                            continue
                        bucket.append(line)
                        last_output_at = time.time()
                        if not first_output_logged:
                            first_output_logged = True
                            startup_elapsed = time.perf_counter() - process_started_at
                            self._log(
                                f"[PIPELINE PROCESS READY] label={command_label or command[0]} "
                                f"first_output_after={startup_elapsed:.3f}s stream={stream_name}"
                            )
                        self._log(f"[PIPELINE STREAM:{stream_name.upper()}] {line}")
                        if callable(progress_handler):
                            progress_handler(line, stream_name)
                    else:
                        buffer += chunk
            finally:
                try:
                    stream.close()
                except Exception:
                    pass

        stdout_thread = threading.Thread(
            target=consume_stream,
            args=(self._active_process.stdout, stdout_lines, "stdout"),
            daemon=True,
        )
        stderr_thread = threading.Thread(
            target=consume_stream,
            args=(self._active_process.stderr, stderr_lines, "stderr"),
            daemon=True,
        )
        stdout_thread.start()
        stderr_thread.start()

        try:
            while True:
                if self._stop_event.is_set():
                    terminate_process(self._active_process)
                    raise DashboardPipelineExecutionError("dashboard_job_canceled")

                self._sync_pause_state()

                if self._active_process.poll() is not None:
                    break

                if time.time() - last_output_at >= 10:
                    self._log(
                        f"[PIPELINE HEARTBEAT] process_running pid={self._active_process.pid} "
                        f"silence_seconds={int(time.time() - last_output_at)} cwd={cwd or ''}"
                    )
                    last_output_at = time.time()

                time.sleep(0.1)

            stdout_thread.join(timeout=1)
            stderr_thread.join(timeout=1)

            if self._active_process.returncode != 0:
                combined = [*stderr_lines, *stdout_lines]
                detail = "\n".join([line for line in combined if line.strip()][-20:])
                raise DashboardPipelineExecutionError("stage_command_failed", detail or "command_failed")
            self._log(
                f"[PIPELINE PROCESS DONE] label={command_label or command[0]} "
                f"elapsed={(time.perf_counter() - process_started_at):.3f}s"
            )
        finally:
            self._active_process = None
            self._is_process_suspended = False
