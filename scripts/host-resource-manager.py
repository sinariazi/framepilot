#!/usr/bin/env python3
"""Native macOS resource preparation for the existing local Worker.

A fixed, versioned file protocol over the existing data bind mount; no network
listener, arbitrary shell execution, admin privilege, or swap-file deletion.
Run on the host as the owner. One service only; never run inside Docker.
"""
import argparse
import fcntl
import json
import os
import plistlib
import sys
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import tempfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
NAME = re.compile(r"[a-f0-9-]{36}\.[a-f0-9-]{36}\.request\.json")
MAX_AGE = 90
SAMPLE_INTERVAL = 5
GIB = 2**30
KINDS = {"generate-storyboard", "prepare-media", "render", "render-brand", "regenerate-media"}


def command(*args):
    return subprocess.check_output(args, text=True, timeout=8)


def measure():
    pressure = command("/usr/bin/memory_pressure")
    swap = command("/usr/sbin/sysctl", "vm.swapusage")
    free = re.search(r"System-wide memory free percentage:\s*(\d+)%", pressure)
    used = re.search(r"used\s*=\s*([\d.]+)\s*([KMGTP])", swap)
    if not free or not used:
        raise RuntimeError("Cannot interpret host resource diagnostics")
    return {
        "diskFreeGiB": round(shutil.disk_usage(ROOT).free / GIB, 2),
        "memoryFreePercent": int(free[1]),
        "swapUsedMiB": float(used[1]) * {
            "K": 1 / 1024, "M": 1, "G": 1024, "T": 1048576, "P": 1073741824,
        }[used[2]],
    }


def readiness(sample):
    reasons = []
    if sample["diskFreeGiB"] < 25:
        reasons.append("Host disk free below 25 GiB")
    if sample["memoryFreePercent"] < 25:
        reasons.append("Host memory-pressure free percentage below 25")
    # Swap occupancy alone is not proof of active memory pressure.
    return reasons


def loaded_models():
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open("http://127.0.0.1:11434/api/ps", timeout=4) as response:
        payload = json.load(response)
    if not isinstance(payload.get("models"), list):
        raise RuntimeError("Invalid Ollama model inventory")
    return len(payload["models"])


def read_request(path):
    if not NAME.fullmatch(path.name):
        return None
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "r") as stream:
            info = os.fstat(stream.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_size > 2048
                    or not 0 <= time.time() - info.st_mtime <= MAX_AGE):
                return None
            value = json.load(stream)
        if (value.get("version") != 1
                or value.get("kind") not in KINDS
                or path.name != f'{value.get("jobId")}.{value.get("nonce")}.request.json'):
            return None
        return value
    except (OSError, ValueError, AttributeError):
        return None


def write_response(path, payload):
    fd, temp = tempfile.mkstemp(prefix=".response-", dir=path.parent)
    try:
        with os.fdopen(fd, "w") as stream:
            json.dump(payload, stream, allow_nan=False)
        # Replace a directory entry, never follow a supplied response symlink.
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def prepare():
    # The canonical Ollama adapter uses keep_alive=0. Allow its ordinary
    # unload to complete. Never terminate unrelated or possibly active models.
    sample = measure()
    try:
        count = loaded_models()
        for _ in range(3):
            if not count:
                break
            time.sleep(2)
            count = loaded_models()
    except (OSError, ValueError, RuntimeError) as error:
        # Keep host metrics visible even if the native provider is stopped.
        # Never silently interpret a failed inventory as zero resident models.
        sample = measure()
        return sample, readiness(sample) + [
            "Native Ollama inventory unavailable at 127.0.0.1:11434 ("
            + type(error).__name__ + "); check the local service",
        ]
    sample = measure()
    reasons = readiness(sample)
    if count:
        reasons.append("Ollama still has resident models; release idle models safely")
    return sample, reasons


def serve():
    directory = ROOT / "data" / ".host-resources"
    if (not directory.parent.is_dir() or directory.parent.is_symlink()
            or directory.parent.resolve() != directory.parent):
        raise RuntimeError("Unsafe workspace data directory")
    directory.mkdir(mode=0o700, exist_ok=True)
    if directory.is_symlink() or not directory.is_dir():
        raise RuntimeError("Unsafe host resource directory")
    # Lock outside the media directory so idle operation changes no media.
    lock_path = ROOT / "tmp" / "host-resource-manager.lock"
    with lock_path.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        active = {}
        assertion = None
        print("FramePilot host resource manager ready.", flush=True)
        try:
            while True:
                requests = {}
                for path in directory.glob("*.request.json"):
                    value = read_request(path)
                    if value is not None:
                        requests[path] = value
                if requests and assertion is None:
                    assertion = subprocess.Popen(
                        ["/usr/bin/caffeinate", "-i", "-w", str(os.getpid())],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    )
                if not requests and assertion is not None:
                    assertion.terminate()
                    assertion.wait(timeout=5)
                    assertion = None
                for path in list(active):
                    if path not in requests:
                        # Only our own protocol response; never media or evidence.
                        path.with_name(path.name.replace(".request.", ".response.")).unlink(missing_ok=True)
                        del active[path]
                for path, value in requests.items():
                    first = path not in active
                    if not first and time.monotonic() - active[path] < SAMPLE_INTERVAL:
                        continue
                    response = path.with_name(path.name.replace(".request.", ".response."))
                    try:
                        if first:
                            sample, reasons = prepare()
                        else:
                            sample = measure()
                            reasons = readiness(sample)
                        if assertion is None or assertion.poll() is not None:
                            reasons.append("Idle sleep prevention unavailable")
                    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                        sample, reasons = {}, ["Host diagnostics unavailable: " + type(error).__name__]
                    if not read_request(path):
                        continue
                    write_response(response, {
                        **value, "sampledAt": int(time.time() * 1000),
                        "phase": "preflight" if first else "monitor",
                        "ready": not reasons, "reasons": reasons, "sample": sample,
                    })
                    if first or reasons:
                        print(json.dumps({"jobId": value["jobId"], "ready": not reasons,
                                          "reasons": reasons, "sample": sample}), flush=True)
                    active[path] = time.monotonic()
                time.sleep(1)
        finally:
            if assertion is not None:
                assertion.terminate()
                assertion.wait(timeout=5)


LABEL = "io.framepilot.host-resources"


def launch_agent(install):
    home = Path.home() / "Library" / "LaunchAgents"
    path = home / (LABEL + ".plist")
    domain = f"gui/{os.getuid()}"
    service = domain + "/" + LABEL
    if path.is_symlink():
        raise RuntimeError("Unexpected launch agent symlink")
    program = [sys.executable, "-B", str(Path(__file__).resolve()), "--serve"]
    if path.exists():
        with path.open("rb") as stream:
            old = plistlib.load(stream)
        if old.get("Label") != LABEL or old.get("ProgramArguments", [])[2:] != program[2:]:
            raise RuntimeError("Existing launch agent is not this workspace's service")
        subprocess.run(["/bin/launchctl", "bootout", service], capture_output=True, timeout=15)
    if not install:
        path.unlink(missing_ok=True)
        print("FramePilot host resource manager uninstalled.")
        return
    home.mkdir(parents=True, exist_ok=True)
    log = ROOT / "tmp" / "host-resource-manager.log"
    if log.is_symlink():
        raise RuntimeError("Unexpected host resource log symlink")
    config = {
        "Label": LABEL, "ProgramArguments": program,
        "WorkingDirectory": str(ROOT), "RunAtLoad": True, "KeepAlive": True,
        "ThrottleInterval": 10, "StandardOutPath": str(log),
        "StandardErrorPath": str(log),
    }
    with path.open("wb") as stream:
        plistlib.dump(config, stream)
    os.chmod(path, 0o600)
    subprocess.run(["/bin/launchctl", "bootstrap", domain, str(path)], check=True, timeout=15)
    print("FramePilot host resource manager installed:", service)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--serve", action="store_true")
    mode.add_argument("--install", action="store_true")
    mode.add_argument("--uninstall", action="store_true")
    args = parser.parse_args()
    if command("/usr/bin/uname", "-s").strip() != "Darwin":
        raise RuntimeError("Run on the macOS host")
    if args.install or args.uninstall:
        launch_agent(args.install)
        return 0
    if args.check:
        try:
            sample, reasons = prepare()
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            sample, reasons = {}, ["Host diagnostics unavailable: " + type(error).__name__]
        print(json.dumps({"ready": not reasons, "sample": sample, "reasons": reasons}, indent=2))
        return 0 if not reasons else 1
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    try:
        serve()
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
