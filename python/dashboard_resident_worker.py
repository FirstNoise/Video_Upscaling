from __future__ import annotations

import json
import os
import gc
import queue
import signal
import subprocess
import sys
import threading
import time
import warnings
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace


DEFAULT_REALESRGAN_MODEL = "realesr-animevideov3"
DEFAULT_REALESRGAN_TILE = 0


def emit_stdout(payload: dict):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def emit_stderr(message: str):
    print(message, file=sys.stderr, flush=True)


@dataclass
class ActiveUpscaleJob:
    cancel_event: threading.Event
    reader: object | None = None
    writer: object | None = None

    def request_cancel(self):
        self.cancel_event.set()
        self._terminate_stream(getattr(self.reader, "stream_reader", None))
        self._terminate_stream(getattr(self.writer, "stream_writer", None))

    def _terminate_stream(self, process):
        if process is None:
            return

        for handle_name in ("stdin", "stdout", "stderr"):
            handle = getattr(process, handle_name, None)
            if handle is None:
                continue
            try:
                handle.close()
            except Exception:
                pass

        if process.poll() is not None:
            return

        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)


def release_runtime_vram(realesrgan_video):
    torch_module = getattr(realesrgan_video, "torch", None)
    if torch_module is None:
        return

    cuda_module = getattr(torch_module, "cuda", None)
    if cuda_module is None or not callable(getattr(cuda_module, "is_available", None)):
        return

    try:
        if not cuda_module.is_available():
            return
    except Exception:
        return

    try:
        synchronize = getattr(cuda_module, "synchronize", None)
        if callable(synchronize):
            synchronize()
    except Exception:
        pass

    gc.collect()

    try:
        empty_cache = getattr(cuda_module, "empty_cache", None)
        if callable(empty_cache):
            empty_cache()
    except Exception:
        pass

    try:
        ipc_collect = getattr(cuda_module, "ipc_collect", None)
        if callable(ipc_collect):
            ipc_collect()
    except Exception:
        pass


def load_realesrgan_runtime(model_name: str, real_esrgan_root: str):
    runtime_root = Path(real_esrgan_root).resolve()
    if not runtime_root.exists():
        raise FileNotFoundError("resident_realesrgan_root_missing")

    runtime_root_str = str(runtime_root)
    if runtime_root_str not in sys.path:
        sys.path.insert(0, runtime_root_str)

    emit_stderr(f"[RESIDENT MODEL] phase=module-import-start model={model_name}")
    import_started_at = time.perf_counter()

    import inference_realesrgan_video as realesrgan_video

    realesrgan_video.dashboard_log = emit_stderr
    realesrgan_video.load_runtime_modules()

    with warnings.catch_warnings():
        warnings.simplefilter("default")
        from basicsr.archs.rrdbnet_arch import RRDBNet
        from realesrgan import RealESRGANer
        from realesrgan.archs.srvgg_arch import SRVGGNetCompact

    emit_stderr(
        f"[RESIDENT MODEL] phase=module-import-done model={model_name} "
        f"elapsed={time.perf_counter() - import_started_at:.3f}s"
    )

    model_name = model_name.split(".pth")[0]
    if model_name == "RealESRGAN_x4plus":
        model = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=23, num_grow_ch=32, scale=4)
        netscale = 4
    elif model_name == "RealESRNet_x4plus":
        model = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=23, num_grow_ch=32, scale=4)
        netscale = 4
    elif model_name == "RealESRGAN_x4plus_anime_6B":
        model = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=6, num_grow_ch=32, scale=4)
        netscale = 4
    elif model_name == "RealESRGAN_x2plus":
        model = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=23, num_grow_ch=32, scale=2)
        netscale = 2
    elif model_name == "realesr-animevideov3":
        model = SRVGGNetCompact(num_in_ch=3, num_out_ch=3, num_feat=64, num_conv=16, upscale=4, act_type="prelu")
        netscale = 4
    elif model_name == "realesr-general-x4v3":
        model = SRVGGNetCompact(num_in_ch=3, num_out_ch=3, num_feat=64, num_conv=32, upscale=4, act_type="prelu")
        netscale = 4
    else:
        raise ValueError("resident_model_not_supported")

    model_path = runtime_root / "weights" / f"{model_name}.pth"
    if not model_path.exists():
        raise FileNotFoundError("resident_model_weight_missing")

    upsampler = RealESRGANer(
        scale=netscale,
        model_path=str(model_path),
        dni_weight=None,
        model=model,
        tile=DEFAULT_REALESRGAN_TILE,
        tile_pad=10,
        pre_pad=0,
        half=True,
        device=None,
    )
    return realesrgan_video, upsampler


def build_runtime_args(payload: dict):
    return SimpleNamespace(
        input=str(payload["input_path"]),
        output=str(Path(payload["output_path"]).parent),
        model_name=str(payload.get("model_name") or DEFAULT_REALESRGAN_MODEL),
        denoise_strength=0.5,
        outscale=float(payload["outscale"]),
        suffix=str(payload.get("suffix") or "dashboard-ai"),
        tile=int(payload.get("tile") or 0),
        tile_pad=10,
        pre_pad=0,
        face_enhance=False,
        fp32=False,
        fps=None,
        ffmpeg_bin=str(payload["ffmpeg_bin"]),
        extract_frame_first=False,
        num_process_per_gpu=1,
        output_ext="mkv",
        video_codec="libx264rgb",
        video_crf="0",
        video_preset="ultrafast",
        video_pix_fmt="rgb24",
        dashboard_preview_dir=str(payload.get("preview_dir") or ""),
        dashboard_preview_interval_seconds=int(payload.get("preview_interval_seconds") or 0),
        alpha_upsampler="realesrgan",
        ext="auto",
        video_name=Path(payload["input_path"]).stem,
    )


def run_upscale_job(
    realesrgan_video,
    upsampler,
    payload: dict,
    active_job: ActiveUpscaleJob | None = None,
):
    args = build_runtime_args(payload)
    output_path = Path(payload["output_path"])
    output_path.parent.mkdir(parents=True, exist_ok=True)

    reader = None
    writer = None
    was_canceled = False

    try:
        reader = realesrgan_video.Reader(args, total_workers=1, worker_idx=0)
        if active_job is not None:
            active_job.reader = reader
        audio = reader.get_audio()
        height, width = reader.get_resolution()
        fps = reader.get_fps()
        writer = realesrgan_video.Writer(args, audio, height, width, str(output_path), fps)
        if active_job is not None:
            active_job.writer = writer

        preview_dir = Path(args.dashboard_preview_dir) if args.dashboard_preview_dir else None
        preview_interval_seconds = max(0, int(args.dashboard_preview_interval_seconds))
        processed_frames = 0
        total_frames = max(1, len(reader))
        last_frame_report_at = time.monotonic()
        next_preview_second = preview_interval_seconds if preview_interval_seconds > 0 else None
        next_preview_frame = (
            max(1, int(round(float(next_preview_second) * float(fps))))
            if next_preview_second is not None and fps and fps > 0
            else None
        )
        emit_stderr(f"[DASHBOARD FRAME] current=0 total={total_frames}")

        if preview_dir is not None:
            preview_dir.mkdir(parents=True, exist_ok=True)

        while True:
            if active_job is not None and active_job.cancel_event.is_set():
                was_canceled = True
                raise RuntimeError("dashboard_job_canceled")

            img = reader.get_frame()
            if img is None:
                break

            if active_job is not None and active_job.cancel_event.is_set():
                was_canceled = True
                raise RuntimeError("dashboard_job_canceled")

            try:
                output, _ = upsampler.enhance(img, outscale=args.outscale)
            except RuntimeError as error:
                raise RuntimeError(f"resident_upscale_runtime_error:{error}") from error

            if active_job is not None and active_job.cancel_event.is_set():
                was_canceled = True
                raise RuntimeError("dashboard_job_canceled")

            writer.write_frame(output)
            processed_frames += 1
            now = time.monotonic()
            if now - last_frame_report_at >= 1.0 or processed_frames >= total_frames:
                emit_stderr(f"[DASHBOARD FRAME] current={processed_frames} total={total_frames}")
                last_frame_report_at = now

            if (
                preview_dir is not None
                and next_preview_second is not None
                and next_preview_frame is not None
                and processed_frames >= next_preview_frame
            ):
                preview_path = preview_dir / f"{output_path.stem}-live-{next_preview_second:04d}.jpg"
                realesrgan_video.cv2.imwrite(str(preview_path), output)
                emit_stderr(f"[DASHBOARD PREVIEW] second={next_preview_second} path={preview_path}")
                next_preview_second += preview_interval_seconds
                next_preview_frame = max(1, int(round(float(next_preview_second) * float(fps))))

        return str(output_path)
    finally:
        if reader is not None:
            try:
                if not was_canceled:
                    reader.close()
            finally:
                pass

        if writer is not None:
            try:
                if not was_canceled:
                    writer.close()
            finally:
                pass

        if active_job is not None:
            active_job.reader = None
            active_job.writer = None

        release_runtime_vram(realesrgan_video)

        if was_canceled:
            try:
                output_path.unlink(missing_ok=True)
            except Exception:
                pass


def run_resident_worker(model_name: str, real_esrgan_root: str, worker_id: int):
    stop_event = threading.Event()
    command_queue: queue.Queue[dict] = queue.Queue()
    result_queue: queue.Queue[dict] = queue.Queue()
    active_job: ActiveUpscaleJob | None = None
    active_job_thread: threading.Thread | None = None

    def handle_signal(_signum, _frame):
        stop_event.set()

    signal.signal(signal.SIGTERM, handle_signal)
    if hasattr(signal, "SIGINT"):
        signal.signal(signal.SIGINT, handle_signal)

    realesrgan_video, upsampler = load_realesrgan_runtime(model_name, real_esrgan_root)
    emit_stdout(
        {
            "status": "ready",
            "workerId": worker_id,
            "modelName": model_name,
            "device": str(getattr(upsampler, "device", "unknown")),
        }
    )

    def read_commands():
        for raw_line in sys.stdin:
            if stop_event.is_set():
                break

            line = raw_line.strip()
            if not line:
                continue

            try:
                command_queue.put(json.loads(line))
            except json.JSONDecodeError:
                emit_stderr("[RESIDENT MODEL] invalid-command")

    threading.Thread(target=read_commands, daemon=True).start()

    def start_job(command_id: str, payload: dict):
        nonlocal active_job, active_job_thread
        active_job = ActiveUpscaleJob(cancel_event=threading.Event())

        def run_job():
            try:
                output_path = run_upscale_job(
                    realesrgan_video,
                    upsampler,
                    payload,
                    active_job=active_job,
                )
                result_queue.put({"id": command_id, "status": "done", "outputPath": output_path})
            except Exception as error:
                if str(error) == "dashboard_job_canceled":
                    result_queue.put({"id": command_id, "status": "canceled"})
                else:
                    result_queue.put({"id": command_id, "status": "error", "error": str(error)})

        active_job_thread = threading.Thread(target=run_job, daemon=True)
        active_job_thread.start()

    while not stop_event.is_set():
        try:
            job_result = result_queue.get_nowait()
        except queue.Empty:
            job_result = None

        if job_result is not None:
            emit_stdout(job_result)
            active_job = None
            active_job_thread = None
            continue

        try:
            message = command_queue.get(timeout=0.1)
        except queue.Empty:
            continue

        command_id = message.get("id")
        action = message.get("action")
        payload = message.get("payload") or {}

        if action == "shutdown":
            if active_job is not None:
                active_job.request_cancel()
            break

        if action == "cancel_current":
            if active_job is not None:
                active_job.request_cancel()
            continue

        if action != "run_upscale":
            emit_stdout({"id": command_id, "status": "error", "error": "resident_unknown_action"})
            continue

        if active_job_thread is not None and active_job_thread.is_alive():
            emit_stdout({"id": command_id, "status": "error", "error": "resident_worker_busy"})
            continue

        start_job(command_id, payload)

    emit_stderr(f"[RESIDENT MODEL] phase=shutdown worker={worker_id} model={model_name}")


def main():
    model_name = os.environ.get("DASHBOARD_RESIDENT_MODEL_NAME", DEFAULT_REALESRGAN_MODEL)
    real_esrgan_root = os.environ.get("DASHBOARD_REALESRGAN_ROOT", "").strip()
    worker_id_raw = os.environ.get("DASHBOARD_RESIDENT_WORKER_ID", "0").strip()

    try:
        worker_id = int(worker_id_raw)
    except ValueError:
        worker_id = 0

    if not real_esrgan_root:
        emit_stdout({"status": "error", "error": "resident_realesrgan_root_missing"})
        return 1

    try:
        run_resident_worker(model_name, real_esrgan_root, worker_id)
        return 0
    except Exception as error:
        emit_stdout(
            {
                "status": "error",
                "workerId": worker_id,
                "modelName": model_name,
                "error": str(error),
            }
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
