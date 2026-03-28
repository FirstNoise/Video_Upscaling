from __future__ import annotations

from pathlib import Path
import sys


DEFAULT_EXTENSION = "MKV"
DEFAULT_CODEC = "AV1"
DEFAULT_UPSCALE_TARGET = "1440p"
DEFAULT_PREVIEW_INTERVAL = 10
DEFAULT_ENGINE_MODE = "AI 전용"
DEFAULT_PARALLEL_PROCESS_MODE = "통짜 처리"
DEFAULT_PARALLEL_SEGMENT_COUNT = "2구간"


def sanitize_file_stem(file_name: str) -> str:
    sanitized = "".join(character if character not in '<>:"/\\|?*' else "_" for character in file_name).strip()
    return sanitized or "output"


def normalize_extension(value: str | None) -> str:
    raw = (value or DEFAULT_EXTENSION).strip().upper()
    return raw if raw else DEFAULT_EXTENSION


def normalize_codec(value: str | None) -> str:
    raw = (value or DEFAULT_CODEC).strip().upper()
    return raw if raw else DEFAULT_CODEC


def normalize_upscale_target(value: str | None) -> str:
    raw = (value or DEFAULT_UPSCALE_TARGET).strip()
    return raw if raw else DEFAULT_UPSCALE_TARGET


def normalize_preview_interval(value: str | int | None) -> int:
    try:
        parsed = int(value if value is not None else DEFAULT_PREVIEW_INTERVAL)
    except (TypeError, ValueError):
        return DEFAULT_PREVIEW_INTERVAL

    return min(60, max(1, parsed))


def normalize_engine_mode(value: str | None) -> str:
    raw = (value or DEFAULT_ENGINE_MODE).strip()
    return "AI 전용" if raw in {"AI 우선", "AI 전용"} else DEFAULT_ENGINE_MODE


def normalize_parallel_process_mode(value: str | None) -> str:
    raw = (value or DEFAULT_PARALLEL_PROCESS_MODE).strip()
    return "병렬 복수 처리" if raw == "병렬 복수 처리" else DEFAULT_PARALLEL_PROCESS_MODE


def normalize_parallel_segment_count(value: str | None) -> str:
    raw = (value or DEFAULT_PARALLEL_SEGMENT_COUNT).strip()
    return raw if raw in {"2구간", "3구간", "4구간"} else DEFAULT_PARALLEL_SEGMENT_COUNT


def build_stage_labels(workflow: dict) -> list[str]:
    stages = ["오디오 추출", "업스케일"]

    if workflow.get("frameInterpolationEnabled"):
        stages.append("프레임 보간")

    stages.extend(["최종 인코드", "최종 병합"])
    return stages


def create_dashboard_job_plan(job_id: str, file_path: str, workflow: dict | None = None) -> dict:
    normalized_workflow = dict(workflow or {})
    source_path = Path(file_path)
    source_name = source_path.name
    source_stem = sanitize_file_stem(source_path.stem)
    safe_job_id = sanitize_file_stem(job_id)
    extension = normalize_extension(normalized_workflow.get("extension"))
    codec = normalize_codec(normalized_workflow.get("codec"))
    upscale_target = normalize_upscale_target(normalized_workflow.get("upscaleTarget"))
    preview_interval = normalize_preview_interval(normalized_workflow.get("previewInterval"))
    upscale_engine_mode = normalize_engine_mode(normalized_workflow.get("upscaleEngineMode"))
    interpolation_engine_mode = normalize_engine_mode(normalized_workflow.get("interpolationEngineMode"))
    parallel_process_mode = normalize_parallel_process_mode(normalized_workflow.get("parallelProcessMode"))
    parallel_segment_count = normalize_parallel_segment_count(normalized_workflow.get("parallelSegmentCount"))
    output_directory_raw = normalized_workflow.get("resolvedOutputDirectory") or normalized_workflow.get(
        "outputDirectory"
    )
    app_directory_raw = normalized_workflow.get("appDirectory") or source_path.parent
    runtime_directory_raw = normalized_workflow.get("runtimeDirectory") or app_directory_raw

    output_directory = Path(output_directory_raw).expanduser().resolve()
    app_directory = Path(app_directory_raw).expanduser().resolve()
    runtime_directory = Path(runtime_directory_raw).expanduser().resolve()
    temp_root = runtime_directory / "dashboard-jobs" / safe_job_id
    preview_directory = temp_root / "preview"
    audio_temp_path = temp_root / f"{source_stem}.source_audio.flac"
    output_file_name = f"{source_stem}_{upscale_target}_{codec}.{extension.lower()}"
    output_path = output_directory / output_file_name
    stage_labels = build_stage_labels(normalized_workflow)

    output_directory.mkdir(parents=True, exist_ok=True)
    preview_directory.mkdir(parents=True, exist_ok=True)

    return {
        "job_id": job_id,
        "safeJobId": safe_job_id,
        "source": {
            "path": str(source_path),
            "name": source_name,
            "stem": source_stem,
        },
        "workflow": {
            **normalized_workflow,
            "extension": extension,
            "codec": codec,
            "upscaleTarget": upscale_target,
            "previewInterval": preview_interval,
            "upscaleEngineMode": upscale_engine_mode,
            "interpolationEngineMode": interpolation_engine_mode,
            "parallelProcessMode": parallel_process_mode,
            "parallelSegmentCount": parallel_segment_count,
        },
        "paths": {
            "appDirectory": str(app_directory),
            "runtimeDirectory": str(runtime_directory),
            "outputDirectory": str(output_directory),
            "outputPath": str(output_path),
            "tempRoot": str(temp_root),
            "previewDirectory": str(preview_directory),
            "audioTempPath": str(audio_temp_path),
            "pythonExecutable": sys.executable,
            "realEsrganRoot": str(app_directory / "vendor" / "Real-ESRGAN"),
            "practicalRifeRoot": str(app_directory / "vendor" / "Practical-RIFE"),
        },
        "stages": [{"index": index, "label": label} for index, label in enumerate(stage_labels)],
    }
