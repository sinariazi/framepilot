import { LIMITS } from "@framepilot/schemas";

export function inspectPcmWav(bytes: Uint8Array) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fail = () => {
    throw new Error("Invalid or unsupported PCM WAV.");
  };
  if (
    b.length < 44 ||
    b.toString("ascii", 0, 4) !== "RIFF" ||
    b.toString("ascii", 8, 12) !== "WAVE" ||
    b.readUInt32LE(4) + 8 !== b.length
  )
    return fail();
  let sampleRate = 0,
    channels = 0,
    bitsPerSample = 0,
    blockAlign = 0,
    dataSize = -1,
    dataOffset = 0;
  let foundFormat = false;
  for (let offset = 12; offset < b.length;) {
    if (offset + 8 > b.length) return fail();
    const id = b.toString("ascii", offset, offset + 4);
    const size = b.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end + (size % 2) > b.length) return fail();
    if (id === "fmt ") {
      if (foundFormat || size < 16 || b.readUInt16LE(start) !== 1)
        return fail();
      foundFormat = true;
      channels = b.readUInt16LE(start + 2);
      sampleRate = b.readUInt32LE(start + 4);
      blockAlign = b.readUInt16LE(start + 12);
      bitsPerSample = b.readUInt16LE(start + 14);
      if (
        channels !== 1 ||
        bitsPerSample !== 16 ||
        sampleRate < 8000 ||
        sampleRate > 96000 ||
        blockAlign !== 2 ||
        b.readUInt32LE(start + 8) !== sampleRate * blockAlign
      )
        return fail();
    } else if (id === "data") {
      if (dataSize !== -1) return fail();
      dataSize = size;
      dataOffset = start;
    }
    offset = end + (size % 2);
  }
  if (!foundFormat || dataSize <= 0 || dataSize % blockAlign !== 0)
    return fail();
  const frames = dataSize / blockAlign;
  const durationMs = Math.ceil((frames * 1000) / sampleRate);
  if (durationMs > LIMITS.maxVideoSeconds * 1000) return fail();
  let peak = 0;
  for (let offset = dataOffset; offset < dataOffset + dataSize; offset += 2)
    peak = Math.max(peak, Math.abs(b.readInt16LE(offset)));
  return { sampleRate, channels, bitsPerSample, frames, durationMs, peak };
}
