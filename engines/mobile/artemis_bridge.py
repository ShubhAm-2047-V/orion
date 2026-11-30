"""
Google ARTEMIS Bridge for Orion Mobile Engine.
Connects Orion's natural-language mobile tasks to the local Google ARTEMIS
autonomous Android UI agent (`e:\\orion\\artemis`) over ADB.
"""
import os
import shutil
import subprocess
from typing import Dict, Any, List, Optional

ORION_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ARTEMIS_DIR = os.path.join(ORION_ROOT, "artemis")
ARTEMIS_PYTHON = os.path.join(ARTEMIS_DIR, ".venv", "Scripts", "python.exe")
ARTEMIS_EXE = os.path.join(ARTEMIS_DIR, ".venv", "Scripts", "artemis.exe")

KNOWN_ADB_DIRS = [
    os.path.join(ORION_ROOT, "ORION", "GreenMind al", "android-sdk", "platform-tools"),
    os.path.join(ORION_ROOT, "ORION", "App Decoder", "platform-tools"),
    os.path.expandvars(r"%LOCALAPPDATA%\Android\Sdk\platform-tools"),
]


def find_adb_executable() -> Optional[str]:
    """Finds adb.exe on PATH or in known local Android SDK folders."""
    adb_in_path = shutil.which("adb")
    if adb_in_path:
        return adb_in_path
    for d in KNOWN_ADB_DIRS:
        candidate = os.path.join(d, "adb.exe")
        if os.path.isfile(candidate):
            return candidate
    return None


def _build_env() -> Dict[str, str]:
    """Builds subprocess environment with local ADB platform-tools on PATH."""
    env = os.environ.copy()
    adb_exe = find_adb_executable()
    if adb_exe:
        adb_dir = os.path.dirname(adb_exe)
        env["PATH"] = adb_dir + os.pathsep + env.get("PATH", "")
    env["PYTHONIOENCODING"] = "utf-8"
    return env


class ArtemisBridge:
    """Executes autonomous Android UI tasks via Google ARTEMIS CLI."""

    def is_installed(self) -> bool:
        return os.path.isdir(ARTEMIS_DIR) and (
            os.path.isfile(ARTEMIS_EXE) or os.path.isfile(ARTEMIS_PYTHON)
        )

    def get_connected_devices(self) -> List[Dict[str, str]]:
        """Returns a list of connected ADB devices [{serial, state}]."""
        adb_exe = find_adb_executable()
        if not adb_exe:
            return []
        try:
            proc = subprocess.run(
                [adb_exe, "devices"],
                capture_output=True,
                text=True,
                timeout=10,
                env=_build_env(),
            )
            devices: List[Dict[str, str]] = []
            for line in (proc.stdout or "").splitlines()[1:]:
                line = line.strip()
                if not line:
                    continue
                parts = line.split()
                if len(parts) >= 2:
                    devices.append({"serial": parts[0], "state": parts[1]})
            return devices
        except Exception:
            return []

    def run_task(
        self,
        goal: str,
        profile: str = "flash",
        device_serial: Optional[str] = None,
        timeout_sec: int = 300,
    ) -> Dict[str, Any]:
        """Runs an autonomous natural-language task on the connected Android phone."""
        if not self.is_installed():
            return {
                "success": False,
                "message": "ARTEMIS is not installed in e:\\orion\\artemis\\.venv yet.",
            }

        adb_exe = find_adb_executable()
        if not adb_exe:
            return {
                "success": False,
                "message": "ADB (Android Debug Bridge) was not found on this PC.",
            }

        devices = self.get_connected_devices()
        online_devices = [d for d in devices if d.get("state") == "device"]
        if not online_devices:
            if devices:
                return {
                    "success": False,
                    "devices": devices,
                    "message": (
                        f"Android device detected ({devices[0]['serial']}) with state "
                        f"'{devices[0]['state']}'. Please unlock your phone and accept the "
                        "USB Debugging RSA prompt."
                    ),
                }
            return {
                "success": False,
                "devices": [],
                "message": (
                    "No Android phone or emulator is connected via ADB. "
                    "Enable USB Debugging (or Wireless Debugging) on your Android phone and connect it to this PC."
                ),
            }

        cmd = (
            [ARTEMIS_EXE]
            if os.path.isfile(ARTEMIS_EXE)
            else [ARTEMIS_PYTHON, "-m", "artemis.interfaces.cli.main"]
        )
        cmd.extend(["run", goal, "--profile", profile])
        if device_serial:
            cmd.extend(["--device", device_serial])

        try:
            proc = subprocess.run(
                cmd,
                cwd=ARTEMIS_DIR,
                env=_build_env(),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout_sec,
            )
            output = (proc.stdout or "").strip()
            err_out = (proc.stderr or "").strip()
            ok = proc.returncode == 0
            summary = output[-1500:] if output else (err_out[-1000:] if err_out else "Task finished.")
            return {
                "success": ok,
                "returncode": proc.returncode,
                "device": device_serial or online_devices[0]["serial"],
                "message": (
                    f"ARTEMIS completed '{goal}' on device {device_serial or online_devices[0]['serial']}.\n{summary}"
                    if ok
                    else f"ARTEMIS failed (code {proc.returncode}): {summary}"
                ),
                "stdout": output,
                "stderr": err_out,
            }
        except subprocess.TimeoutExpired:
            return {
                "success": False,
                "message": f"ARTEMIS task timed out after {timeout_sec}s while executing '{goal}'.",
            }
        except Exception as e:
            return {
                "success": False,
                "message": f"ARTEMIS execution error: {e}",
            }

 