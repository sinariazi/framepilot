import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export async function ImportedVideos() {
  const root = join(
    homedir(),
    "Library",
    "Application Support",
    "FramePilot",
    "imported-videos",
  );
  const entries = await readdir(root, { withFileTypes: true }).catch(
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return [];
      throw e;
    },
  );
  const cards = await Promise.all(
    entries
      .filter((e) => e.isDirectory() && /^[a-f0-9]{64}$/.test(e.name))
      .map(async (e) => {
        const meta = JSON.parse(
          await readFile(join(root, e.name, "manifest.json"), "utf8"),
        );
        if (
          meta.version !== 1 ||
          meta.sha256 !== e.name ||
          typeof meta.title !== "string"
        )
          return null;
        const base = "/imported-videos/" + e.name + "/";
        return (
          <article
            key={e.name}
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 24,
              alignItems: "center",
              marginBlock: 20,
            }}
          >
            <video
              controls
              playsInline
              preload="metadata"
              style={{ width: 200, maxWidth: "100%", borderRadius: 10 }}
              src={base + "video.mp4"}
            >
              <track
                kind="captions"
                label="English"
                srcLang="en"
                src={base + "captions.vtt"}
              />
            </video>
            <div>
              <p className="eyebrow">Imported video · Read only</p>
              <h2>{meta.title}</h2>
              <p className="muted">
                Script captions timed by narration segment. Verify against the
                audio before publishing.
              </p>
              <div className="form-actions">
                {["video.mp4", "captions.srt", "captions.vtt"].map((f) => (
                  <a
                    key={f}
                    className="button secondary"
                    href={base + f + "?download=1"}
                    download={f}
                  >
                    Download {f.split(".")[1]?.toUpperCase()}
                  </a>
                ))}
              </div>
            </div>
          </article>
        );
      }),
  );
  return cards.some(Boolean) ? (
    <section aria-label="Imported videos">{cards}</section>
  ) : null;
}
