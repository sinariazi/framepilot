import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assetResponse,
  exportResponse,
  MediaIntegrityError,
  selectRange,
} from "./media-response.ts";

const id = "12345678-1234-1234-1234-123456789abc";
const url = "http://127.0.0.1:3000/api/v1/exports/" + id + "/files/";
const fingerprint = (bytes: Buffer) => ({
  sizeBytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});
const request = (headers: HeadersInit = {}) =>
  new Request(url + "captions.srt", { headers });

async function fixture(
  run: (root: string, directory: string, bytes: Buffer) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "framepilot-media-response-"));
  try {
    const directory = join(root, "exports", id);
    await mkdir(directory, { recursive: true });
    // Crosses the 64 KiB stream chunk boundary; deterministic bytes, no real media.
    const bytes = Buffer.from(
      "1\n00:00:00,000 --> 00:00:01,000\nTest caption\n\n".repeat(4000),
    );
    await writeFile(join(directory, "captions.srt"), bytes);
    await run(root, directory, bytes);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("media byte ranges", () => {
  it("selects full, bounded, open-ended and suffix ranges", () => {
    expect(selectRange(null, 10)).toEqual({ start: 0, end: 9 });
    expect(selectRange("bytes=2-4", 10)).toEqual({ start: 2, end: 4 });
    expect(selectRange("bytes=8-100", 10)).toEqual({ start: 8, end: 9 });
    expect(selectRange("bytes=8-", 10)).toEqual({ start: 8, end: 9 });
    expect(selectRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(selectRange("bytes=-99", 10)).toEqual({ start: 0, end: 9 });
  });

  it("rejects malformed, multipart, reversed, zero-suffix and unsafe integer ranges", () => {
    for (const header of [
      "",
      "bytes=-",
      "bytes=-0",
      "bytes=10-",
      "bytes=5-4",
      "bytes=0-1,3-4",
      "items=0-1",
      "bytes= 0-1",
      "bytes=9007199254740992-",
      "bytes=0-9007199254740992",
    ]) {
      expect(selectRange(header, 10), header).toBeNull();
    }
  });

  it("returns the exact in-memory byte slice and security headers", async () => {
    const bytes = Buffer.from("0123456789");
    const { sha256 } = fingerprint(bytes);
    const response = assetResponse(
      request({ range: "bytes=2-5" }),
      bytes,
      "audio/wav",
      sha256,
    );
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(response.headers.get("content-length")).toBe("4");
    expect(response.headers.get("etag")).toBe('"' + sha256 + '"');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(await response.text()).toBe("2345");
  });

  it("honors matching If-Range and ignores stale validators", async () => {
    const bytes = Buffer.from("0123456789");
    const { sha256 } = fingerprint(bytes);
    const partial = assetResponse(
      request({ range: "bytes=-2", "if-range": '"' + sha256 + '"' }),
      bytes,
      "audio/wav",
      sha256,
    );
    expect(partial.status).toBe(206);
    expect(await partial.text()).toBe("89");
    const full = assetResponse(
      request({ range: "bytes=99-", "if-range": '"stale"' }),
      bytes,
      "audio/wav",
      sha256,
    );
    expect(full.status).toBe(200);
    expect(full.headers.has("content-range")).toBe(false);
    expect(await full.text()).toBe("0123456789");
  });

  it("returns an empty 416 with total size for unsatisfiable ranges", async () => {
    const bytes = Buffer.from("0123456789");
    const response = assetResponse(
      request({ range: "bytes=10-" }),
      bytes,
      "audio/wav",
      fingerprint(bytes).sha256,
    );
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */10");
    expect(response.headers.has("content-type")).toBe(false);
    expect(await response.text()).toBe("");
  });
});

describe("verified export response", () => {
  it("streams every byte across chunk boundaries with correct attachment metadata", async () =>
    fixture(async (root, _directory, bytes) => {
      const expected = fingerprint(bytes);
      const response = await exportResponse(
        request(),
        root,
        id,
        "captions.srt",
        expected,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-length")).toBe(String(bytes.length));
      expect(response.headers.get("content-disposition")).toBe(
        'attachment; filename="captions.srt"',
      );
      expect(response.headers.get("content-type")).toBe(
        "text/plain; charset=utf-8",
      );
      expect(response.headers.get("etag")).toBe('"' + expected.sha256 + '"');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
    }));

  it("streams a range spanning multiple chunks and handles unsatisfiable ranges", async () =>
    fixture(async (root, _directory, bytes) => {
      const expected = fingerprint(bytes);
      const response = await exportResponse(
        request({ range: "bytes=17-100000" }),
        root,
        id,
        "captions.srt",
        expected,
      );
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe(
        "bytes 17-100000/" + bytes.length,
      );
      expect(response.headers.get("content-length")).toBe("99984");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(
        bytes.subarray(17, 100001),
      );
      const invalid = await exportResponse(
        request({ range: "bytes=" + bytes.length + "-" }),
        root,
        id,
        "captions.srt",
        expected,
      );
      expect(invalid.status).toBe(416);
      expect(await invalid.text()).toBe("");
    }));

  it("rejects changed bytes of the same length and inconsistent recorded size", async () =>
    fixture(async (root, directory, bytes) => {
      const expected = fingerprint(bytes);
      await expect(
        exportResponse(request(), root, id, "captions.srt", {
          ...expected,
          sizeBytes: bytes.length + 1,
        }),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
      const changed = Buffer.from(bytes);
      changed[0] = 90;
      await writeFile(join(directory, "captions.srt"), changed);
      await expect(
        exportResponse(
          request({ range: "bytes=1-2" }),
          root,
          id,
          "captions.srt",
          expected,
        ),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
    }));

  it("rejects symlink and hard-link artifacts even when their bytes match", async () =>
    fixture(async (root, directory, bytes) => {
      const file = join(directory, "captions.srt");
      const other = join(root, "outside.srt");
      await writeFile(other, bytes);
      await rm(file);
      await symlink(other, file);
      await expect(
        exportResponse(request(), root, id, "captions.srt", fingerprint(bytes)),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
      await rm(file);
      await link(other, file);
      await expect(
        exportResponse(request(), root, id, "captions.srt", fingerprint(bytes)),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
    }));

  it("rejects path traversal, missing files and invalid MP4 signatures", async () =>
    fixture(async (root, directory, bytes) => {
      const expected = fingerprint(bytes);
      await expect(
        exportResponse(request(), root, "../outside", "captions.srt", expected),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
      await expect(
        exportResponse(request(), root, id, "captions.vtt", expected),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
      await writeFile(join(directory, "video.mp4"), bytes);
      await expect(
        exportResponse(request(), root, id, "video.mp4", expected),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
    }));

  it("rejects a pre-aborted request before serving file bytes", async () =>
    fixture(async (root, _directory, bytes) => {
      const signal = AbortSignal.abort();
      await expect(
        exportResponse(
          new Request(url + "captions.srt", { signal }),
          root,
          id,
          "captions.srt",
          fingerprint(bytes),
        ),
      ).rejects.toBeInstanceOf(MediaIntegrityError);
    }));

  it("supports stream cancellation without changing the published file", async () =>
    fixture(async (root, _directory, bytes) => {
      const expected = fingerprint(bytes);
      const response = await exportResponse(
        request(),
        root,
        id,
        "captions.srt",
        expected,
      );
      const reader = response.body!.getReader();
      const first = await reader.read();
      expect(first.done).toBe(false);
      expect(first.value?.length).toBeGreaterThan(0);
      await reader.cancel();
      reader.releaseLock();
      const next = await exportResponse(
        request(),
        root,
        id,
        "captions.srt",
        expected,
      );
      expect(Buffer.from(await next.arrayBuffer())).toEqual(bytes);
    }));
});
