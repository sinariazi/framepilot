import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { crc32, inflateSync } from "node:zlib";

const run = promisify(execFile);
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_DIMENSION = 768;

type FailureCode =
  | "INVALID_IMAGE"
  | "INVALID_INPUT"
  | "UNAVAILABLE"
  | "ABORTED"
  | "TIMEOUT"
  | "IO";

export class IllustrationError extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message);
    this.name = "IllustrationError";
  }
}

function invalid(): never {
  throw new IllustrationError(
    "INVALID_IMAGE",
    "Invalid, unsupported or mismatched illustration PNG.",
  );
}

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new IllustrationError(
      "ABORTED",
      "Illustration validation cancelled.",
    );
}

// Narrow initial output format: non-interlaced, 8-bit RGB/RGBA PNG.
// Strip ancillary metadata before passing bytes to the external decoder.
export function sanitizeIllustrationPng(
  bytes: Uint8Array,
  width: number,
  height: number,
): Buffer {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 256 ||
    height < 256 ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION ||
    width % 64 !== 0 ||
    height % 64 !== 0 ||
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength < 57 ||
    bytes.byteLength > MAX_BYTES
  )
    return invalid();

  const input = Buffer.from(bytes);
  if (!input.subarray(0, 8).equals(SIGNATURE)) return invalid();

  const kept = [SIGNATURE];
  const compressed: Buffer[] = [];
  let channels = 0;
  let offset = 8;
  let ended = false;
  let dataEnded = false;
  let chunks = 0;

  while (offset < input.length) {
    if (++chunks > 4096 || input.length - offset < 12) return invalid();
    const length = input.readUInt32BE(offset);
    const end = offset + length + 12;
    if (end > input.length) return invalid();
    const type = input.toString("latin1", offset + 4, offset + 8);
    const data = input.subarray(offset + 8, end - 4);
    if (
      !/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type) ||
      crc32(input.subarray(offset + 4, end - 4)) !== input.readUInt32BE(end - 4)
    )
      return invalid();

    if (chunks === 1) {
      if (
        type !== "IHDR" ||
        length !== 13 ||
        data.readUInt32BE(0) !== width ||
        data.readUInt32BE(4) !== height ||
        data[8] !== 8 ||
        (data[9] !== 2 && data[9] !== 6) ||
        data[10] !== 0 ||
        data[11] !== 0 ||
        data[12] !== 0
      )
        return invalid();
      channels = data[9] === 2 ? 3 : 4;
      kept.push(input.subarray(offset, end));
    } else if (type === "IDAT") {
      if (dataEnded) return invalid();
      compressed.push(data);
      kept.push(input.subarray(offset, end));
    } else if (type === "IEND") {
      if (length !== 0 || !compressed.length || end !== input.length)
        return invalid();
      kept.push(input.subarray(offset, end));
      ended = true;
    } else {
      // Reject animation, alternate transparency and unknown critical chunks.
      // Other ancillary chunks are discarded without decoding their contents.
      if (
        /^[A-Z]/.test(type) ||
        ["acTL", "fcTL", "fdAT", "tRNS"].includes(type)
      )
        return invalid();
      if (compressed.length) dataEnded = true;
    }
    offset = end;
  }

  if (!ended) return invalid();
  const stride = width * channels + 1;
  const expected = stride * height;
  let scanlines: Buffer;
  try {
    scanlines = inflateSync(Buffer.concat(compressed), {
      maxOutputLength: expected,
    });
  } catch {
    return invalid();
  }
  if (scanlines.length !== expected) return invalid();
  for (let row = 0; row < height; row++)
    if (scanlines[row * stride]! > 4) return invalid();

  return Buffer.concat(kept);
}

export async function decodeIllustrationPng(
  bytes: Uint8Array,
  width: number,
  height: number,
  options: { ffmpegPath: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<Buffer> {
  const { signal, ffmpegPath } = options;
  const timeoutMs = options.timeoutMs ?? 30000;
  checkAbort(signal);
  if (
    !ffmpegPath.trim() ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1000 ||
    timeoutMs > 120000
  )
    throw new IllustrationError(
      "INVALID_INPUT",
      "Invalid decoder configuration.",
    );

  const clean = sanitizeIllustrationPng(bytes, width, height);
  checkAbort(signal);
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), "framepilot-png-"));
    const path = join(dir, "image.png");
    await writeFile(path, clean, { flag: "wx", mode: 0o600 });
    checkAbort(signal);
    const { stdout } = await run(
      ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-v",
        "error",
        "-xerror",
        "-protocol_whitelist",
        "file",
        "-f",
        "png_pipe",
        "-threads",
        "1",
        "-max_pixels",
        String(MAX_DIMENSION * MAX_DIMENSION),
        "-err_detect",
        "explode",
        "-i",
        path,
        "-map",
        "0:v:0",
        "-frames:v",
        "2",
        "-threads",
        "1",
        "-pix_fmt",
        "rgba",
        "-f",
        "rawvideo",
        "pipe:1",
      ],
      {
        encoding: "buffer",
        signal,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: width * height * 4 + 65536,
        windowsHide: true,
      },
    );
    checkAbort(signal);
    if (stdout.length !== width * height * 4) return invalid();
    return clean;
  } catch (error) {
    checkAbort(signal);
    if (error instanceof IllustrationError) throw error;
    const info = error as {
      code?: string;
      killed?: boolean;
      signal?: string;
    };
    if (info.code === "ENOENT" || info.code === "EACCES")
      throw new IllustrationError("UNAVAILABLE", "FFmpeg is unavailable.");
    if (info.killed && info.signal === "SIGKILL")
      throw new IllustrationError("TIMEOUT", "PNG decoder timed out.");
    if (!dir)
      throw new IllustrationError("IO", "Unable to initialize PNG validation.");
    return invalid();
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
