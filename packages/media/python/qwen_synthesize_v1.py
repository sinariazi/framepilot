#!/usr/bin/env python3
"""Offline, bounded Qwen3-TTS adapter. One model load per batch."""
import gc
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import wave
from pathlib import Path

SNAPSHOT = "37e955a1deb861c088ae5f3a67043185f3d1a60c"
REFERENCE_SHA = "a6002dc2acdf4fc1b67945234110bc7a3313b7aaa4749f216fbbeee8d2794e78"
REFERENCE_TEXT = (
    "Imagine you are building an application that suddenly becomes popular. "
    "Thousands of users are sending requests every second and your database "
    "is struggling to keep up."
)
MAX_WORDS = 32
CACHE_BYTES = 512 * 1024**2
RATE = 24000
# Preserve the previous maximum possible active swap (4096 + 1024 MiB).
# Growth alone is not evidence of dangerous host memory pressure.
MAX_ACTIVE_SWAP_MIB = 5120


def segments(text):
    """Preserve every token; prefer sentence boundaries, bound long sentences."""
    if not isinstance(text, str) or not text.strip() or len(text) > 2400:
        raise ValueError("Invalid narration")
    words = text.split()
    if any(len(w) > 240 for w in words):
        raise ValueError("Unbounded word")
    result = []
    remaining = words[:]
    while remaining:
        limit = min(MAX_WORDS, len(remaining))
        if limit < len(remaining):
            for i in range(limit, 0, -1):
                if re.search(r'[.!?][”"’\')\]]*$', remaining[i - 1]):
                    limit = i
                    break
            else:
                for i in range(limit, 0, -1):
                    if remaining[i - 1].endswith((",", ";", ":")):
                        limit = i
                        break
        result.append(" ".join(remaining[:limit]))
        del remaining[:limit]
    return result


def measure(directory):
    pressure = subprocess.check_output(
        ["/usr/bin/memory_pressure", "-Q"], text=True, timeout=5
    )
    swap = subprocess.check_output(
        ["/usr/sbin/sysctl", "vm.swapusage"], text=True, timeout=5
    )
    free = re.search(r"System-wide memory free percentage:\s*(\d+)%", pressure)
    used = re.search(r"used\s*=\s*([\d.]+)\s*([KMGT])", swap)
    if not free or not used:
        raise RuntimeError("Host resource diagnostics unavailable")
    mib = float(used[1]) * {"K": 1 / 1024, "M": 1, "G": 1024, "T": 1048576}[used[2]]
    return int(free[1]), mib, shutil.disk_usage(directory).free / 2**30


class QwenStop(RuntimeError):
    """Fixed exit protocol; no private request text or paths."""
    def __init__(self, code):
        super().__init__(f"Qwen stopped (code {code})")
        self.code = code


def baseline_code(sample):
    free, swap, disk = sample
    if free < 25:
        return 71
    if swap > 4096:
        return 70
    if disk < 25:
        return 72
    return None


def budget_code(sample, initial):
    # The initial reading remains part of telemetry, not a relative kill limit.
    free, swap, disk = sample
    if free < 25:
        return 76
    if swap > MAX_ACTIVE_SWAP_MIB:
        return 75
    if disk < 25:
        return 77
    return None


def over_budget(sample, initial):
    return budget_code(sample, initial) is not None


def resource_report(initial, sample, peak):
    # Fixed allowlisted numeric telemetry (no private paths or narration).
    print(f"Qwen resources: baseline={initial[1]:.2f} swap={sample[1]:.2f} peak={peak:.2f} free={sample[0]} disk={sample[2]:.2f}", file=sys.stderr, flush=True)


def guard(directory, initial, stop, peak):
    bad = 0
    last_code = None
    while not stop.wait(2):
        try:
            sample = measure(directory)
            peak[0] = max(peak[0], sample[1])
            code = budget_code(sample, initial)
            bad = bad + 1 if code and code == last_code else int(code is not None)
            last_code = code
            if code:
                resource_report(initial, sample, peak[0])
        except Exception:
            code, bad = 74, 2
        if bad >= 2:
            print(f"Qwen resource stop: {code}", file=sys.stderr, flush=True)
            os._exit(code)


def checked_baseline(directory):
    ollama = shutil.which("ollama")
    try:
        if not ollama:
            raise RuntimeError("Missing Ollama")
        loaded = subprocess.check_output(
            [ollama, "ps"], text=True, timeout=12
        ).strip().splitlines()
        initial = measure(directory)
    except Exception as error:
        raise QwenStop(74) from error
    if len(loaded) != 1:
        raise QwenStop(73)
    code = baseline_code(initial)
    if code:
        raise QwenStop(code)
    return initial


def validate_request(data):
    if not isinstance(data, list) or not 1 <= len(data) <= 120:
        raise ValueError("Invalid speech batch")
    grouped = []
    for entry in data:
        if not isinstance(entry, dict) or set(entry) != {"text"}:
            raise ValueError("Invalid speech entry")
        grouped.append(segments(entry["text"]))
    return grouped


def generate(model_path, reference, grouped, out):
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.utils import load_model
    from mlx_audio.utils import load_audio

    mx.set_cache_limit(CACHE_BYTES)
    model = load_model(str(model_path))
    gc.collect()
    mx.clear_cache()
    ref = load_audio(str(reference), sample_rate=RATE)
    if not isinstance(ref, mx.array):
        ref = mx.array(ref)
    mx.eval(ref)
    if int(model.sample_rate) != RATE:
        raise RuntimeError("Unexpected sample rate")
    for index, parts in enumerate(grouped):
        dest = out / f"{index:03d}.wav"
        pending = out / f"{index:03d}.partial"
        with wave.open(str(pending), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            for part_index, text in enumerate(parts):
                print(f"Qwen scene {index + 1}, segment {part_index + 1}", file=sys.stderr, flush=True)
                chunks = []
                for result in model.generate(
                    text=text, ref_audio=ref, ref_text=REFERENCE_TEXT,
                    lang_code="en", speed=1.0, stream=False,
                ):
                    mx.eval(result.audio)
                    a = np.asarray(result.audio, dtype=np.float32).reshape(-1).copy()
                    if not a.size or not np.isfinite(a).all():
                        raise RuntimeError("Invalid samples")
                    chunks.append(a)
                    del result, a
                if not chunks:
                    raise RuntimeError("Missing samples")
                samples = np.concatenate(chunks)
                peak = float(np.max(np.abs(samples)))
                if not 0 < peak < 1:
                    raise RuntimeError("Silent or clipped samples")
                if part_index:
                    w.writeframes(b"\0\0" * (RATE // 10))
                w.writeframes(np.round(samples * 32767).astype("<i2").tobytes())
                del chunks, samples
                gc.collect()
                mx.clear_cache()
        pending.replace(dest)


def main():
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        raise RuntimeError("Qwen requires native Apple Silicon")
    import fcntl

    os.umask(0o077)
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
                      HF_HUB_DISABLE_TELEMETRY="1")
    checking = len(sys.argv) == 5 and sys.argv[1] == "--check"
    if checking:
        model_path, reference, out = map(Path, sys.argv[2:])
        grouped = None
    else:
        model_path, reference, request, out = map(Path, sys.argv[1:])
        grouped = validate_request(json.loads(request.read_text()))
    try:
        if model_path.name != SNAPSHOT or not model_path.is_dir():
            raise ValueError("Unapproved model snapshot")
        if hashlib.sha256(reference.read_bytes()).hexdigest() != REFERENCE_SHA:
            raise ValueError("Unapproved reference")
    except (OSError, ValueError) as error:
        raise QwenStop(80) from error
    # Cross-process lock; released on exit, including forced cancellation.
    lock_dir = Path.home() / "Library/Application Support/FramePilot"
    lock_dir.mkdir(parents=True, exist_ok=True)
    with (lock_dir / "qwen-narration.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise QwenStop(73) from error
        initial = checked_baseline(out)
        if checking:
            print("Qwen prerequisites and starting resource limits passed.")
            return
        stop = threading.Event()
        peak = [initial[1]]
        monitor = threading.Thread(target=guard, args=(out, initial, stop, peak), daemon=True)
        monitor.start()
        try:
            generate(model_path, reference, grouped, out)
            try:
                sample = measure(out)
                peak[0] = max(peak[0], sample[1])
                resource_report(initial, sample, peak[0])
                code = budget_code(sample, initial)
            except Exception as error:
                raise QwenStop(74) from error
            if code:
                raise QwenStop(code)
        finally:
            stop.set()
            monitor.join(timeout=12)


if __name__ == "__main__":
    try:
        main()
    except QwenStop as error:
        print(f"Qwen synthesis stopped: {error.code}", file=sys.stderr)
        sys.exit(error.code)
    except Exception as error:
        # Do not log request content or private paths.
        print(f"Qwen synthesis stopped: {type(error).__name__}", file=sys.stderr)
        sys.exit(1)
