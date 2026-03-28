from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


DEFAULT_REALESRGAN_MODEL = "realesr-animevideov3"


@dataclass
class ResidentWorker:
    worker_id: int
    process: subprocess.Popen
    model_name: str
    stdout_queue: queue.Queue[dict[str, Any]] = field(default_factory=queue.Queue)
    ready: bool = False
    busy: bool = False
    progress_handler: Any = None


class DashboardResidentModelPool:
    def __init__(self) -> None:
        self._workers: list[ResidentWorker] = []
        self._lock = threading.Lock()
        self._condition = threading.Condition(self._lock)
        self._next_worker_id = 1
        self._target_count = 0
        self._real_esrgan_root = ""
        self._model_name = DEFAULT_REALESRGAN_MODEL
        self._refill_thread: threading.Thread | None = None

    def get_status(self):
        with self._lock:
            self._prune_dead_workers_locked()
            return self._build_status_locked()

    def reconcile(self, target_count: int, *, real_esrgan_root: str, model_name: str = DEFAULT_REALESRGAN_MODEL):
        try:
            normalized_target = int(target_count)
        except (TypeError, ValueError):
            normalized_target = 0

        normalized_target = min(5, max(0, normalized_target))
        self._target_count = normalized_target
        self._real_esrgan_root = real_esrgan_root
        self._model_name = model_name

        with self._lock:
            self._prune_dead_workers_locked()
            current_count = len(self._workers)

            if normalized_target == current_count:
                return True, "dashboard_resident_pool_unchanged", self._build_status_locked()

            if normalized_target == 0:
                workers_to_stop = list(reversed(self._workers))
                self._workers = []
            elif normalized_target < current_count:
                workers_to_stop = list(reversed(self._workers[normalized_target:]))
                self._workers = self._workers[:normalized_target]
            else:
                workers_to_stop = []

        for worker in workers_to_stop:
            self._stop_worker(worker)

        with self._lock:
            self._prune_dead_workers_locked()
            current_count = len(self._workers)

        if normalized_target > current_count:
            try:
                for _ in range(normalized_target - current_count):
                    worker = self._spawn_worker(real_esrgan_root=real_esrgan_root, model_name=model_name)
                    with self._condition:
                        self._workers.append(worker)
                        self._condition.notify_all()
            except Exception as error:
                return False, "dashboard_resident_pool_spawn_failed", {
                    **self.get_status(),
                    "error": str(error),
                    "targetCount": normalized_target,
                }

        return True, "dashboard_resident_pool_reconciled", {
            **self.get_status(),
            "targetCount": normalized_target,
        }

    def execute_upscale(
        self,
        payload: dict[str, Any],
        progress_handler=None,
        timeout_seconds: int = 30 * 60,
        on_acquired=None,
        stop_event=None,
    ):
        worker = self._acquire_worker()
        command_id = f"resident-job-{int(time.time() * 1000)}-{worker.worker_id}"
        cancel_requested = False

        try:
            worker.progress_handler = progress_handler
            if callable(on_acquired):
                on_acquired(worker)
            command = {
                "id": command_id,
                "action": "run_upscale",
                "payload": payload,
            }

            if worker.process.stdin is None:
                raise RuntimeError("resident_worker_stdin_missing")

            worker.process.stdin.write(json.dumps(command, ensure_ascii=False) + "\n")
            worker.process.stdin.flush()

            while True:
                try:
                    response = worker.stdout_queue.get(timeout=1)
                except queue.Empty:
                    if stop_event is not None and stop_event.is_set():
                        if not cancel_requested:
                            cancel_requested = True
                            self._send_command(
                                worker,
                                {
                                    "id": command_id,
                                    "action": "cancel_current",
                                },
                            )

                    if worker.process.poll() is not None:
                        raise RuntimeError("resident_worker_terminated")

                    timeout_seconds -= 1
                    if timeout_seconds <= 0:
                        raise RuntimeError("resident_worker_job_timeout")
                    continue

                if response.get("id") != command_id:
                    continue

                status = response.get("status")
                if status == "done":
                    return response
                if status == "canceled":
                    raise RuntimeError("dashboard_job_canceled")

                raise RuntimeError(response.get("error") or "resident_worker_job_failed")
        finally:
            self._release_worker(worker)

    def shutdown_all(self):
        with self._condition:
            workers = list(reversed(self._workers))
            self._workers = []
            self._target_count = 0
            self._condition.notify_all()

        for worker in workers:
            self._stop_worker(worker)

    def _acquire_worker(self):
        with self._condition:
            deadline = time.time() + 180
            while True:
                self._prune_dead_workers_locked()
                for worker in self._workers:
                    if worker.ready and not worker.busy and worker.process.poll() is None:
                        worker.busy = True
                        return worker

                remaining = deadline - time.time()
                if remaining <= 0:
                    raise RuntimeError("resident_worker_unavailable")
                self._condition.wait(timeout=min(1.0, remaining))

    def _release_worker(self, worker: ResidentWorker):
        should_refill = False
        with self._condition:
            worker.progress_handler = None
            if worker.process.poll() is None:
                worker.busy = False
            else:
                self._workers = [candidate for candidate in self._workers if candidate.worker_id != worker.worker_id]
                should_refill = self._target_count > len(self._workers)
            self._condition.notify_all()

        if should_refill:
            self._ensure_target_async()

    def _spawn_worker(self, *, real_esrgan_root: str, model_name: str):
        if not real_esrgan_root:
            raise RuntimeError("resident_realesrgan_root_missing")

        worker_id = self._next_worker_id
        self._next_worker_id += 1

        ready_queue: queue.Queue[dict[str, Any]] = queue.Queue()
        env = {
            **os.environ,
            "PYTHONIOENCODING": "utf-8",
            "PYTHONUTF8": "1",
            "DASHBOARD_RESIDENT_WORKER_ID": str(worker_id),
            "DASHBOARD_RESIDENT_MODEL_NAME": model_name,
            "DASHBOARD_REALESRGAN_ROOT": real_esrgan_root,
        }

        process = subprocess.Popen(
            self._build_worker_command(),
            cwd=str(Path(real_esrgan_root).resolve().parent),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )

        if process.stdin is None or process.stdout is None or process.stderr is None:
            raise RuntimeError("resident_worker_stdio_missing")

        worker = ResidentWorker(worker_id=worker_id, process=process, model_name=model_name)

        threading.Thread(
            target=self._consume_stdout,
            args=(process.stdout, ready_queue, worker),
            daemon=True,
        ).start()
        threading.Thread(
            target=self._forward_stderr,
            args=(process.stderr, worker),
            daemon=True,
        ).start()

        try:
            ready_payload = ready_queue.get(timeout=180)
        except queue.Empty as error:
            self._stop_process(process)
            raise RuntimeError("resident_worker_ready_timeout") from error

        if ready_payload.get("status") != "ready":
            self._stop_process(process)
            raise RuntimeError(ready_payload.get("error") or "resident_worker_ready_failed")

        worker.ready = True
        return worker

    def _consume_stdout(self, stream, ready_queue: queue.Queue, worker: ResidentWorker):
        for raw_line in stream:
            line = raw_line.strip()
            if not line:
                continue

            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                print(f"[RESIDENT MODEL STDOUT] worker={worker.worker_id} raw={line}", file=sys.stderr, flush=True)
                continue

            status = payload.get("status")
            if status in {"ready", "error"} and "id" not in payload:
                ready_queue.put(payload)
            elif status in {"done", "error", "canceled"} and payload.get("id"):
                worker.stdout_queue.put(payload)
            else:
                print(
                    f"[RESIDENT MODEL STDOUT] worker={worker.worker_id} payload={payload}",
                    file=sys.stderr,
                    flush=True,
                )

    def _forward_stderr(self, stream, worker: ResidentWorker):
        buffer = ""
        while True:
            char = stream.read(1)
            if char == "":
                if buffer.strip():
                    line = buffer.strip()
                    print(f"[RESIDENT MODEL STDERR] worker={worker.worker_id} {line}", file=sys.stderr, flush=True)
                    handler = worker.progress_handler
                    if callable(handler):
                        handler(line, "stderr")
                break

            if char in {"\n", "\r"}:
                line = buffer.strip()
                buffer = ""
                if not line:
                    continue
                print(f"[RESIDENT MODEL STDERR] worker={worker.worker_id} {line}", file=sys.stderr, flush=True)
                handler = worker.progress_handler
                if callable(handler):
                    handler(line, "stderr")
            else:
                buffer += char

    def _stop_worker(self, worker: ResidentWorker):
        if worker.process.poll() is not None:
            return

        self._send_command(
            worker,
            {
                "id": f"resident-shutdown-{worker.worker_id}-{int(time.time() * 1000)}",
                "action": "shutdown",
            },
        )
        self._stop_process(worker.process)

    def _stop_process(self, process: subprocess.Popen):
        if process.poll() is not None:
            return

        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)

    def _prune_dead_workers_locked(self):
        self._workers = [worker for worker in self._workers if worker.process.poll() is None]

    def _send_command(self, worker: ResidentWorker, command: dict[str, Any]):
        if worker.process.poll() is not None or worker.process.stdin is None:
            return

        worker.process.stdin.write(json.dumps(command, ensure_ascii=False) + "\n")
        worker.process.stdin.flush()

    def _build_status_locked(self):
        return {
            "activeCount": len(self._workers),
            "workerIds": [worker.worker_id for worker in self._workers],
            "modelName": self._workers[0].model_name if self._workers else DEFAULT_REALESRGAN_MODEL,
        }

    def _build_worker_command(self):
        if getattr(sys, "frozen", False):
            return [sys.executable, "--resident-worker"]

        dashboard_start_path = Path(__file__).resolve().parent / "dashboard_start.py"
        return [sys.executable, "-u", str(dashboard_start_path), "--resident-worker"]

    def _ensure_target_async(self):
        with self._lock:
            if self._refill_thread and self._refill_thread.is_alive():
                return

            target_count = self._target_count
            real_esrgan_root = self._real_esrgan_root
            model_name = self._model_name
            if target_count <= len(self._workers) or not real_esrgan_root:
                return

            self._refill_thread = threading.Thread(
                target=self.reconcile,
                args=(target_count,),
                kwargs={
                    "real_esrgan_root": real_esrgan_root,
                    "model_name": model_name,
                },
                daemon=True,
            )
            self._refill_thread.start()
