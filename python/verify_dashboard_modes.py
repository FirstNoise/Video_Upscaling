from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from dashboard_job_service import DashboardJobService


def wait_until_complete(service: DashboardJobService, job_id: str, timeout_seconds: int = 900) -> dict:
    started_at = time.time()

    while time.time() - started_at < timeout_seconds:
        ok, _message, payload = service.get_job_status({"job_id": job_id})
        if not ok or not payload:
            raise RuntimeError(f"job_status_unavailable:{job_id}")

        if payload["status"] in {"done", "failed", "canceled"}:
            return payload

        time.sleep(1)

    raise TimeoutError(f"job_timeout:{job_id}")


def run_mode_verification(sample_path: str) -> list[dict]:
    service = DashboardJobService()
    app_directory = Path(__file__).resolve().parent
    output_directory = app_directory / "out"

    test_cases = [
        {
            "job_id": "verify-ai-only",
            "workflow": {
                "audioMode": "현상 유지",
                "upscaleTarget": "720p",
                "frameInterpolationEnabled": True,
                "upscaleEngineMode": "AI 전용",
                "interpolationEngineMode": "AI 전용",
                "frameTarget": "60",
                "extension": "MKV",
                "codec": "AV1",
                "previewInterval": "10",
                "resolvedOutputDirectory": str(output_directory),
                "appDirectory": str(app_directory),
            },
        },
        {
            "job_id": "verify-ai-only-repeat",
            "workflow": {
                "audioMode": "현상 유지",
                "upscaleTarget": "720p",
                "frameInterpolationEnabled": True,
                "upscaleEngineMode": "AI 전용",
                "interpolationEngineMode": "AI 전용",
                "frameTarget": "60",
                "extension": "MKV",
                "codec": "AV1",
                "previewInterval": "10",
                "resolvedOutputDirectory": str(output_directory),
                "appDirectory": str(app_directory),
            },
        },
    ]

    results: list[dict] = []

    for test_case in test_cases:
        ok, message, payload = service.start_job(
            {
                "job_id": test_case["job_id"],
                "file_path": sample_path,
                "file_name": Path(sample_path).name,
                "workflow": test_case["workflow"],
            }
        )
        if not ok or not payload:
            raise RuntimeError(f"job_start_failed:{test_case['job_id']}:{message}")

        completed_payload = wait_until_complete(service, test_case["job_id"])
        results.append(
            {
                "job_id": test_case["job_id"],
                "status": completed_payload["status"],
                "error": completed_payload["error"],
                "stage_details": completed_payload["stage_details"],
                "output_path": completed_payload["plan"]["paths"]["outputPath"],
                "preview": completed_payload["preview"],
            }
        )

    return results


def main() -> int:
    if len(sys.argv) < 2:
        raise SystemExit("usage: verify_dashboard_modes.py <sample-video-path>")

    sample_path = sys.argv[1]
    results = run_mode_verification(sample_path)
    print(json.dumps(results, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
