import atexit
import threading
import time
import sys
from dataclasses import dataclass, field
from typing import Any

from dashboard_execution import DashboardPipelineExecutionError, DashboardPipelineExecutor
from dashboard_pipeline import create_dashboard_job_plan
from dashboard_resident_pool import DashboardResidentModelPool

def resolve_stage_label(progress: int, stage_labels: list[str]) -> str:
    if not stage_labels:
        return "대기"

    segment_size = 100 / len(stage_labels)
    stage_index = min(len(stage_labels) - 1, int(progress / segment_size))
    return stage_labels[stage_index]


@dataclass
class DashboardJob:
    job_id: str
    file_path: str
    file_name: str
    workflow: dict[str, Any] = field(default_factory=dict)
    plan: dict[str, Any] = field(default_factory=dict)
    progress: int = 0
    stage_label: str = "대기"
    status: str = "idle"
    error: str | None = None
    started_at: float | None = None
    finished_at: float | None = None
    updated_at: float = field(default_factory=time.time)
    preview: dict[str, Any] = field(
        default_factory=lambda: {
            "beforePath": None,
            "afterPath": None,
            "beforeVersion": None,
            "afterVersion": None,
            "sampleTimeSeconds": None,
        }
    )
    stage_details: list[dict[str, Any]] = field(default_factory=list)
    stage_runtime_metrics: dict[str, Any] = field(default_factory=dict)
    _pause_event: threading.Event = field(default_factory=threading.Event, repr=False)
    _stop_event: threading.Event = field(default_factory=threading.Event, repr=False)
    _thread: threading.Thread | None = field(default=None, repr=False)


class DashboardJobService:
    def __init__(self) -> None:
        self._jobs: dict[str, DashboardJob] = {}
        self._lock = threading.Lock()
        self._resident_pool = DashboardResidentModelPool()
        atexit.register(self._resident_pool.shutdown_all)

    def start_job(self, payload: dict[str, Any] | None = None):
        data = payload or {}
        job_id = str(data.get("job_id") or "").strip()
        file_path = str(data.get("file_path") or "").strip()
        file_name = str(data.get("file_name") or "").strip()
        workflow = data.get("workflow") if isinstance(data.get("workflow"), dict) else {}

        if not job_id:
            return False, "dashboard_missing_job_id", None

        if not file_path:
            return False, "dashboard_missing_file_path", None

        try:
            plan = create_dashboard_job_plan(job_id, file_path, workflow)
        except Exception as error:
            return False, "dashboard_job_plan_failed", {
                "job_id": job_id,
                "file_path": file_path,
                "file_name": file_name or file_path,
                "error": str(error),
            }

        with self._lock:
            existing = self._jobs.get(job_id)

            if existing and existing.status in {"running", "paused"}:
                return False, "dashboard_job_already_active", None

            job = DashboardJob(
                job_id=job_id,
                file_path=file_path,
                file_name=file_name or file_path,
                workflow=workflow,
                plan=plan,
                progress=0,
                stage_label="오디오 추출",
                status="running",
            )
            job.started_at = time.time()
            self._jobs[job_id] = job

            worker = threading.Thread(target=self._run_job, args=(job_id,), daemon=True)
            job._thread = worker
            worker.start()

        print(
            f"[DASHBOARD JOB START] job_id={job_id} file={file_name or file_path} "
            f"target={workflow.get('upscaleTarget')} codec={workflow.get('codec')} "
            f"previewInterval={workflow.get('previewInterval')} "
            f"upscaleMode={workflow.get('upscaleEngineMode')} "
            f"interpolation={workflow.get('frameInterpolationEnabled')}",
            file=sys.stderr,
        )

        return True, "dashboard_job_started", self._serialize_job(job)

    def get_job_status(self, payload: dict[str, Any] | None = None):
        job = self._get_job_from_payload(payload)

        if not job:
            return False, "dashboard_job_not_found", None

        return True, "dashboard_job_status", self._serialize_job(job)

    def pause_job(self, payload: dict[str, Any] | None = None):
        job = self._get_job_from_payload(payload)

        if not job:
            return False, "dashboard_job_not_found", None

        with self._lock:
            if job.status == "done":
                return False, "dashboard_job_already_done", self._serialize_job(job)

            if job.status == "failed":
                return False, "dashboard_job_failed", self._serialize_job(job)

            job.status = "paused"
            job.updated_at = time.time()
            job._pause_event.set()

        return True, "dashboard_job_paused", self._serialize_job(job)

    def resume_job(self, payload: dict[str, Any] | None = None):
        job = self._get_job_from_payload(payload)

        if not job:
            return False, "dashboard_job_not_found", None

        with self._lock:
            if job.status != "paused":
                return False, "dashboard_job_not_paused", self._serialize_job(job)

            job.status = "running"
            job.updated_at = time.time()
            job._pause_event.clear()

        return True, "dashboard_job_resumed", self._serialize_job(job)

    def cancel_job(self, payload: dict[str, Any] | None = None):
        job = self._get_job_from_payload(payload)

        if not job:
            return False, "dashboard_job_not_found", None

        with self._lock:
            if job.status in {"done", "failed", "canceled"}:
                return True, "dashboard_job_stopped", self._serialize_job(job)

            job.status = "canceled"
            job.updated_at = time.time()
            job.finished_at = time.time()
            job._stop_event.set()
            job._pause_event.clear()

        return True, "dashboard_job_stopped", self._serialize_job(job)

    def set_resident_model_count(self, payload: dict[str, Any] | None = None):
        data = payload or {}
        real_esrgan_root = str(data.get("real_esrgan_root") or "").strip()
        model_name = str(data.get("model_name") or "").strip() or "realesr-animevideov3"
        target_count = data.get("count", 0)

        return self._resident_pool.reconcile(
            target_count,
            real_esrgan_root=real_esrgan_root,
            model_name=model_name,
        )

    def get_resident_model_status(self, _payload: dict[str, Any] | None = None):
        return True, "dashboard_resident_pool_status", self._resident_pool.get_status()

    def _get_job_from_payload(self, payload: dict[str, Any] | None):
        data = payload or {}
        job_id = str(data.get("job_id") or "").strip()

        if not job_id:
            return None

        with self._lock:
            return self._jobs.get(job_id)

    def _run_job(self, job_id: str):
        with self._lock:
            job = self._jobs.get(job_id)

            if not job:
                return

            stage_labels = [stage.get("label", "") for stage in job.plan.get("stages", [])]

        executor = DashboardPipelineExecutor(
            job._pause_event,
            job._stop_event,
            resident_pool=self._resident_pool,
        )

        def handle_progress(progress_payload: dict[str, Any]):
            with self._lock:
                job = self._jobs.get(job_id)

                if not job:
                    return

                if job._stop_event.is_set():
                    return

                raw_progress = progress_payload.get("progress", job.progress)
                try:
                    progress = float(raw_progress)
                except (TypeError, ValueError):
                    progress = float(job.progress)
                stage_label = str(progress_payload.get("stage_label") or "")
                job.progress = progress
                job.stage_label = stage_label or resolve_stage_label(progress, stage_labels)
                if isinstance(progress_payload.get("preview"), dict):
                    job.preview = {
                        "beforePath": progress_payload["preview"].get("beforePath"),
                        "afterPath": progress_payload["preview"].get("afterPath"),
                        "beforeVersion": progress_payload["preview"].get("beforeVersion"),
                        "afterVersion": progress_payload["preview"].get("afterVersion"),
                        "sampleTimeSeconds": progress_payload["preview"].get("sampleTimeSeconds"),
                    }
                if isinstance(progress_payload.get("stage_details"), list):
                    job.stage_details = progress_payload.get("stage_details") or []
                if isinstance(progress_payload.get("stage_runtime_metrics"), dict):
                    job.stage_runtime_metrics = progress_payload.get("stage_runtime_metrics") or {}
                job.updated_at = time.time()

                running_stage = next(
                    (
                        stage
                        for stage in job.stage_details
                        if isinstance(stage, dict) and stage.get("status") == "running"
                    ),
                    None,
                )
                if running_stage:
                    print(
                        f"[DASHBOARD STAGE] job_id={job_id} stage={job.stage_label} "
                        f"adapter={running_stage.get('adapter')} progress={job.progress:.1f}% "
                        f"phase={job.stage_runtime_metrics.get('phaseLabel')} "
                        f"fps={job.stage_runtime_metrics.get('fps')} "
                        f"currentFrame={job.stage_runtime_metrics.get('currentFrame')} "
                        f"totalFrames={job.stage_runtime_metrics.get('totalFrames')}",
                        file=sys.stderr,
                    )

        try:
            executor.execute(job.plan, handle_progress)

            with self._lock:
                job = self._jobs.get(job_id)

                if not job:
                    return

                if job._stop_event.is_set():
                    job.status = "canceled"
                else:
                    job.progress = 100
                    job.stage_label = "완료"
                    job.status = "done"
                job.finished_at = time.time()
                job.updated_at = time.time()
                print(
                    f"[DASHBOARD JOB DONE] job_id={job_id} status={job.status} progress={job.progress}%",
                    file=sys.stderr,
                )
        except DashboardPipelineExecutionError as error:
            with self._lock:
                job = self._jobs.get(job_id)

                if not job:
                    return

                if error.code == "dashboard_job_canceled":
                    job.status = "canceled"
                else:
                    job.status = "failed"
                    job.error = error.detail
                job.updated_at = time.time()
                job.finished_at = time.time()
                print(
                    f"[DASHBOARD JOB ERROR] job_id={job_id} status={job.status} "
                    f"code={error.code} detail={error.detail}",
                    file=sys.stderr,
                )
        except Exception as error:
            with self._lock:
                job = self._jobs.get(job_id)

                if not job:
                    return

                job.status = "failed"
                job.error = str(error)
                job.updated_at = time.time()
                job.finished_at = time.time()
                print(
                    f"[DASHBOARD JOB EXCEPTION] job_id={job_id} detail={error}",
                    file=sys.stderr,
                )

    def _serialize_job(self, job: DashboardJob):
        return {
            "job_id": job.job_id,
            "file_path": job.file_path,
            "file_name": job.file_name,
            "workflow": job.workflow,
            "plan": job.plan,
            "progress": job.progress,
            "stage_label": job.stage_label,
            "status": job.status,
            "error": job.error,
            "preview": job.preview,
            "stage_details": job.stage_details,
            "stage_runtime_metrics": job.stage_runtime_metrics,
            "started_at": job.started_at,
            "finished_at": job.finished_at,
            "updated_at": job.updated_at,
        }
