"""Single-request local Kokoro adapter; paths are supplied by trusted Node code."""
import json
import os
import sys
import wave
from pathlib import Path

# Explicit CPU inference, no implicit cloud provider or model download.
os.environ["ONNX_PROVIDER"] = "CPUExecutionProvider"

def main():
    import numpy as np
    from kokoro_onnx import Kokoro

    model, voices, request_file, output = map(Path, sys.argv[1:])
    request = json.loads(request_file.read_text(encoding="utf-8"))
    text = request["text"]
    voice = request["voiceId"]
    speed = request["speed"]
    if not isinstance(text, str) or not text.strip() or len(text) > 2400:
        raise ValueError("Invalid text")
    if voice not in {"af_sarah", "af_heart", "am_michael"} or not 0.75 <= speed <= 1.25:
        raise ValueError("Invalid voice or speed")
    if request["language"] not in {"en", "en-us"}:
        raise ValueError("Unsupported language")
    if not model.is_file() or not voices.is_file():
        raise ValueError("Missing local model or voices")
    kokoro = Kokoro(str(model), str(voices))
    samples, rate = kokoro.create(text, voice=voice, speed=speed, lang="en-us")
    samples = np.asarray(samples)
    if samples.ndim != 1 or samples.size == 0 or not np.isfinite(samples).all():
        raise ValueError("Invalid generated audio")
    if rate != 24000 or samples.size > rate * 1800:
        raise ValueError("Invalid generated sample rate or duration")
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    if not np.any(pcm):
        raise ValueError("Generated audio is silent")
    with wave.open(str(output), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(pcm.tobytes())

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Do not echo private narration, raw traceback, or arbitrary model output.
        print("Kokoro synthesis failed: " + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
