import { open, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
export const dynamic = "force-dynamic";
export async function GET(
  req: Request,
  ctx: { params: Promise<{ digest: string; file: string }> },
) {
  const { digest, file } = await ctx.params;
  const mime =
    file === "video.mp4"
      ? "video/mp4"
      : file === "captions.srt"
        ? "application/x-subrip; charset=utf-8"
        : file === "captions.vtt"
          ? "text/vtt; charset=utf-8"
          : null;
  const missing = () => new Response(null, { status: 404 });
  if (!mime || !/^[a-f0-9]{64}$/.test(digest)) return missing();
  const root = join(
    homedir(),
    "Library",
    "Application Support",
    "FramePilot",
    "imported-videos",
  );
  const path = join(root, digest, file);
  if ((await realpath(path).catch(() => null)) !== path) return missing();
  const handle = await open(path, "r").catch(() => null);
  if (!handle) return missing();
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size) {
      await handle.close();
      return missing();
    }
    const size = stat.size;
    let start = 0,
      end = size - 1;
    const range = req.headers.get("range");
    if (range !== null) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m?.[1]) {
        start = Number(m[1]);
        if (m[2]) end = Math.min(end, Number(m[2]));
      } else if (m?.[2]) start = Math.max(0, size - Number(m[2]));
      else start = size;
      if (start > end) {
        await handle.close();
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": "bytes */" + size },
        });
      }
    }
    const attachment = new URL(req.url).searchParams.has("download");
    const headers = new Headers({
      "Content-Type": mime,
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      "Content-Disposition":
        (attachment ? "attachment" : "inline") + '; filename="' + file + '"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    if (range)
      headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
    if (req.method === "HEAD") {
      await handle.close();
      return new Response(null, { headers, status: range ? 206 : 200 });
    }
    return new Response(
      Readable.toWeb(
        handle.createReadStream({ start, end }),
      ) as ReadableStream<Uint8Array>,
      { headers, status: range ? 206 : 200 },
    );
  } catch (e) {
    await handle.close();
    throw e;
  }
}
