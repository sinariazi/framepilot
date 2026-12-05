import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import type { Stats } from "node:fs";
import { join } from "node:path";
import { hasMediaSignature } from "@framepilot/media";
import {
  ExportFileNameSchema,
  FileFingerprintSchema,
  type ExportFileName,
  type FileFingerprint,
} from "@framepilot/schemas";

const chunkSize = 64 * 1024;
export class MediaIntegrityError extends Error {
  constructor() {
    super("Media bytes are missing, unsafe or inconsistent.");
  }
}
export const exportMime: Record<ExportFileName, string> = {
  "video.mp4": "video/mp4",
  "captions.vtt": "text/vtt; charset=utf-8",
  "captions.srt": "text/plain; charset=utf-8",
  "approval.json": "application/json",
  "ffprobe.json": "application/json",
  "manifest.json": "application/json",
  "render-props.json": "application/json",
  "verification.json": "application/json",
};
type ByteRange = { start: number; end: number };
export function selectRange(
  header: string | null,
  size: number,
): ByteRange | null {
  if (header === null) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d{0,16})-(\d{0,16})$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const a = match[1] ? Number(match[1]) : undefined;
  const b = match[2] ? Number(match[2]) : undefined;
  if (
    (a !== undefined && !Number.isSafeInteger(a)) ||
    (b !== undefined && !Number.isSafeInteger(b))
  )
    return null;
  if (a === undefined)
    return b && b > 0 ? { start: Math.max(0, size - b), end: size - 1 } : null;
  if (a >= size || (b !== undefined && b < a)) return null;
  return { start: a, end: Math.min(size - 1, b ?? size - 1) };
}
function responseHeaders(mime: string, hash: string) {
  return new Headers({
    "Content-Type": mime,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    ETag: '"' + hash + '"',
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
}
type RangeSelection =
  | { kind: "unsatisfiable"; response: Response }
  | { kind: "selected"; range: ByteRange; status: 200 | 206 };

function responseRange(
  request: Request,
  size: number,
  headers: Headers,
): RangeSelection {
  const ifRange = request.headers.get("if-range");
  const raw =
    ifRange && ifRange !== headers.get("etag")
      ? null
      : request.headers.get("range");
  const range = selectRange(raw, size);
  if (!range) {
    headers.set("Content-Range", "bytes */" + size);
    headers.delete("Content-Type");
    return {
      kind: "unsatisfiable",
      response: new Response(null, { status: 416, headers }),
    };
  }
  headers.set("Content-Length", String(range.end - range.start + 1));
  if (raw !== null)
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  return { kind: "selected", range, status: raw === null ? 200 : 206 };
}
export function assetResponse(
  request: Request,
  bytes: Uint8Array,
  mime: string,
  hash: string,
): Response {
  const headers = responseHeaders(mime, hash);
  const selection = responseRange(request, bytes.byteLength, headers);
  if (selection.kind === "unsatisfiable") return selection.response;
  const { range, status } = selection;
  // The asset store already verified this bounded in-memory snapshot.
  return new Response(
    Uint8Array.from(bytes.subarray(range.start, range.end + 1)),
    { status, headers },
  );
}
function sameFile(a: Stats, b: Stats) {
  return (
    a.isFile() &&
    b.isFile() &&
    a.nlink === 1 &&
    b.nlink === 1 &&
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs
  );
}
async function safeDirectory(dir: string) {
  const info = await lstat(dir);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (await realpath(dir)) !== dir
  )
    throw new MediaIntegrityError();
}
async function openVerified(
  dataDir: string,
  id: string,
  name: ExportFileName,
  expected: FileFingerprint,
  signal: AbortSignal,
  namespace: "exports" | "brand-exports",
) {
  // dataDir is trusted operator configuration; every child must be real and local.
  let handle: FileHandle | undefined;
  try {
    if (
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(
        id,
      ) ||
      !ExportFileNameSchema.safeParse(name).success
    )
      throw new MediaIntegrityError();
    const fingerprint = FileFingerprintSchema.parse(expected);
    const root = await realpath(dataDir),
      parent = join(root, namespace),
      dir = join(parent, id);
    await safeDirectory(parent);
    await safeDirectory(dir);
    const file = join(dir, name),
      before = await lstat(file);
    if (
      !before.isFile() ||
      before.isSymbolicLink() ||
      before.nlink !== 1 ||
      before.size !== fingerprint.sizeBytes ||
      before.size > (name === "video.mp4" ? 512 * 1024 * 1024 : 2 * 1024 * 1024)
    )
      throw new MediaIntegrityError();
    handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    if (!sameFile(before, await handle.stat())) throw new MediaIntegrityError();
    const hash = createHash("sha256"),
      buf = Buffer.alloc(chunkSize);
    let offset = 0;
    while (offset < before.size) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(
        buf,
        0,
        Math.min(buf.length, before.size - offset),
        offset,
      );
      if (!bytesRead) throw new MediaIntegrityError();
      if (
        offset === 0 &&
        name === "video.mp4" &&
        !hasMediaSignature(buf.subarray(0, bytesRead), "video/mp4")
      )
        throw new MediaIntegrityError();
      hash.update(buf.subarray(0, bytesRead));
      offset += bytesRead;
    }
    if (
      hash.digest("hex") !== fingerprint.sha256 ||
      !sameFile(before, await handle.stat()) ||
      !sameFile(before, await lstat(file))
    )
      throw new MediaIntegrityError();
    await safeDirectory(parent);
    await safeDirectory(dir);
    const verified = handle;
    handle = undefined;
    return { handle: verified, before };
  } catch {
    throw new MediaIntegrityError();
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}
async function streamExport(
  request: Request,
  dataDir: string,
  id: string,
  name: ExportFileName,
  expected: FileFingerprint,
  namespace: "exports" | "brand-exports",
): Promise<Response> {
  const { handle, before } = await openVerified(
    dataDir,
    id,
    name,
    expected,
    request.signal,
    namespace,
  );
  const headers = responseHeaders(exportMime[name], expected.sha256);
  if (name !== "video.mp4" && name !== "captions.vtt")
    headers.set("Content-Disposition", `attachment; filename="${name}"`);
  const selection = responseRange(request, before.size, headers);
  if (selection.kind === "unsatisfiable") {
    await handle.close();
    return selection.response;
  }
  const { range, status } = selection;
  let offset = range.start,
    closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    request.signal.removeEventListener("abort", abort);
    await handle.close().catch(() => {});
  }
  function abort() {
    void close();
  }
  request.signal.addEventListener("abort", abort, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        request.signal.throwIfAborted();
        if (!sameFile(before, await handle.stat()))
          throw new MediaIntegrityError();
        const bytes = new Uint8Array(
          Math.min(chunkSize, range.end - offset + 1),
        );
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, offset);
        if (!bytesRead || !sameFile(before, await handle.stat()))
          throw new MediaIntegrityError();
        offset += bytesRead;
        controller.enqueue(bytes.subarray(0, bytesRead));
        if (offset > range.end) {
          await close();
          controller.close();
        }
      } catch {
        await close();
        controller.error(new MediaIntegrityError());
      }
    },
    cancel: close,
  });
  return new Response(body, { status, headers });
}

export function exportResponse(
  request: Request,
  dataDir: string,
  id: string,
  name: ExportFileName,
  expected: FileFingerprint,
) {
  return streamExport(request, dataDir, id, name, expected, "exports");
}

export function brandExportResponse(
  request: Request,
  dataDir: string,
  id: string,
  name: ExportFileName,
  expected: FileFingerprint,
) {
  return streamExport(request, dataDir, id, name, expected, "brand-exports");
}
