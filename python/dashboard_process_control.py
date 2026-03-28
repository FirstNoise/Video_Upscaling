import ctypes
import os
import signal
import subprocess
from typing import Optional


PROCESS_TERMINATE = 0x0001
PROCESS_SUSPEND_RESUME = 0x0800


def _open_process(pid: int, desired_access: int):
    kernel32 = ctypes.windll.kernel32
    kernel32.OpenProcess.argtypes = [ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32]
    kernel32.OpenProcess.restype = ctypes.c_void_p
    return kernel32.OpenProcess(desired_access, False, pid)


def _close_handle(handle):
    if handle:
        ctypes.windll.kernel32.CloseHandle(handle)


def suspend_process(pid: int) -> bool:
    if os.name != "nt":
        return False

    handle = _open_process(pid, PROCESS_SUSPEND_RESUME)

    if not handle:
        return False

    try:
        ntdll = ctypes.windll.ntdll
        ntdll.NtSuspendProcess.argtypes = [ctypes.c_void_p]
        status = ntdll.NtSuspendProcess(handle)
        return status == 0
    finally:
        _close_handle(handle)


def resume_process(pid: int) -> bool:
    if os.name != "nt":
        return False

    handle = _open_process(pid, PROCESS_SUSPEND_RESUME)

    if not handle:
        return False

    try:
        ntdll = ctypes.windll.ntdll
        ntdll.NtResumeProcess.argtypes = [ctypes.c_void_p]
        status = ntdll.NtResumeProcess(handle)
        return status == 0
    finally:
        _close_handle(handle)


def terminate_process(process: Optional[subprocess.Popen]) -> None:
    if not process or process.poll() is not None:
        return

    try:
        if os.name == "nt":
            process.terminate()
        else:
            process.send_signal(signal.SIGTERM)
    except Exception:
        try:
            process.kill()
        except Exception:
            return
