import io
import json
import os
import sys
import argparse

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, BASE_DIR)

from dashboard_job_service import DashboardJobService
from dashboard_resident_worker import main as resident_worker_main


def create_core():
    dashboard_job_service = DashboardJobService()

    def handle_request(action: str, payload: dict | None = None):
        payload = payload or {}

        match action:
            case "dashboard_start_job":
                return dashboard_job_service.start_job(payload)
            case "dashboard_get_job_status":
                return dashboard_job_service.get_job_status(payload)
            case "dashboard_pause_job":
                return dashboard_job_service.pause_job(payload)
            case "dashboard_resume_job":
                return dashboard_job_service.resume_job(payload)
            case "dashboard_cancel_job":
                return dashboard_job_service.cancel_job(payload)
            case "dashboard_set_resident_model_count":
                return dashboard_job_service.set_resident_model_count(payload)
            case "dashboard_get_resident_model_status":
                return dashboard_job_service.get_resident_model_status(payload)
            case _:
                return False, f"Unknown action: {action}", None

    return handle_request


if __name__ == "__main__":
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--resident-worker", action="store_true")
    args, _unknown = parser.parse_known_args()

    if args.resident_worker:
        raise SystemExit(resident_worker_main())

    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8")
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")

    handle = create_core()

    for line in sys.stdin:
        msg = json.loads(line)
        try:
            result = handle(msg["action"], msg.get("payload"))
        except Exception as error:
            result = (False, "dashboard_unhandled_python_error", {"error": str(error)})
        sys.stdout.write(json.dumps({
            "id": msg["id"],
            "result": result
        }) + "\n")
        sys.stdout.flush()
