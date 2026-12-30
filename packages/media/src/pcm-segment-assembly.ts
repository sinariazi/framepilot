import { inspectPcmWav } from "./wav.ts";
import { MAX_ASSET_BYTES } from "./store.ts";

// Assembly is sample-exact; never reuse an old scene's measured timestamps.
// Pad with silence to the next integer millisecond plus 100 ms between clips.
export function assemblePcmSegments(clips: readonly Uint8Array[]) {
  if (!clips.length || clips.length > 36)
    throw new Error("Invalid speech segment count.");
  const parts: Buffer[] = [];
  const offsetsMs: number[] = [];
  let frames = 0;
  for (const [index, bytes] of clips.entries()) {
    const pcm = inspectPcmWav(bytes);
    if (pcm.sampleRate !== 24000 || !pcm.peak || pcm.peak >= 32767)
      throw new Error("Invalid speech segment PCM.");
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (index) {
      const silence = ((24 - (frames % 24)) % 24) + 2400;
      parts.push(Buffer.alloc(silence * 2));
      frames += silence;
    }
    offsetsMs.push(frames / 24);
    for (let off = 12; off < b.length;) {
      const size = b.readUInt32LE(off + 4);
      if (b.toString("ascii", off, off + 4) === "data") {
        parts.push(b.subarray(off + 8, off + 8 + size));
        break;
      }
      off += 8 + size + (size % 2);
    }
    frames += pcm.frames;
    if (44 + frames * 2 > MAX_ASSET_BYTES)
      throw new Error("Speech assembly exceeds asset limit.");
  }
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + frames * 2, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(frames * 2, 40);
  const bytes = Buffer.concat([header, ...parts]);
  return { bytes, offsetsMs, durationMs: inspectPcmWav(bytes).durationMs };
}
