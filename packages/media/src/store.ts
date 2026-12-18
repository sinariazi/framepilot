import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  AssetSchema,
  IdSchema,
  StoredIllustrationSchema,
  type Asset,
  type StoredIllustrationReceipt,
} from "@framepilot/schemas";
import type { AssetDescription, AssetStore, ResolvedAsset } from "./types.ts";

export const MAX_ASSET_BYTES = 64 * 1024 * 1024;
const MAX_METADATA_BYTES = 16 * 1024;
const extensions: Record<Asset["mimeType"], string> = {
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
};

export class AssetError extends Error {
  constructor(
    readonly code:
      | "INVALID_ID"
      | "INVALID_ASSET"
      | "NOT_FOUND"
      | "UNSAFE_PATH"
      | "CORRUPT"
      | "IO",
    message: string,
  ) {
    super(message);
    this.name = "AssetError";
  }
}
const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const fileName = (asset: Asset) => "content." + extensions[asset.mimeType];

function assertId(id: unknown): asserts id is string {
  if (!IdSchema.safeParse(id).success)
    throw new AssetError("INVALID_ID", "Invalid asset ID.");
}

// Lightweight container signature check only. Duration, dimensions and actual
// decodability must be measured by the trusted producer / FP-012 probe.
export function hasMediaSignature(
  bytes: Uint8Array,
  mime: Asset["mimeType"],
): boolean {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, end: number) => b.toString("ascii", start, end);
  switch (mime) {
    case "audio/wav":
      return (
        b.length >= 44 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE"
      );
    case "audio/mpeg":
      return (
        b.length >= 4 &&
        (ascii(0, 3) === "ID3" ||
          (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0))
      );
    case "audio/ogg":
      return b.length >= 27 && ascii(0, 4) === "OggS";
    case "audio/mp4":
    case "video/mp4":
      return b.length >= 16 && ascii(4, 8) === "ftyp";
    case "image/png":
      return (
        b.length >= 24 &&
        b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      );
    case "image/jpeg":
      return b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/webp":
      return (
        b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP"
      );
  }
}

function missing(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

async function checkDirectory(
  path: string,
  absentCode: "NOT_FOUND" | "IO",
): Promise<void> {
  try {
    const stat = await lstat(path);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (await realpath(path)) !== path
    )
      throw new AssetError(
        "UNSAFE_PATH",
        "Asset directory is not a real directory inside the store.",
      );
  } catch (error) {
    if (error instanceof AssetError) throw error;
    if (missing(error))
      throw new AssetError(absentCode, "Asset directory does not exist.");
    throw new AssetError("IO", "Unable to inspect asset directory.");
  }
}

async function readBounded(path: string, limit: number): Promise<Buffer> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)
      throw new AssetError(
        "UNSAFE_PATH",
        "Asset file must be a regular, unlinked local file.",
      );
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await handle.stat();
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        stat.dev !== info.dev ||
        stat.ino !== info.ino
      )
        throw new AssetError("UNSAFE_PATH", "Asset file changed or is unsafe.");
      if (stat.size < 1 || stat.size > limit)
        throw new AssetError(
          "CORRUPT",
          "Asset file size is outside the permitted range.",
        );
      // Read only the known bounded size, with one extra byte to detect growth.
      const buffer = Buffer.alloc(stat.size + 1);
      let total = 0;
      while (total < buffer.length) {
        const { bytesRead } = await handle.read(
          buffer,
          total,
          buffer.length - total,
          total,
        );
        if (bytesRead === 0) break;
        total += bytesRead;
      }
      if (total !== stat.size)
        throw new AssetError("CORRUPT", "Asset file changed during read.");
      return buffer.subarray(0, total);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error instanceof AssetError) throw error;
    if (missing(error))
      throw new AssetError("NOT_FOUND", "Asset file does not exist.");
    throw new AssetError("IO", "Unable to read asset file.");
  }
}

export class LocalAssetStore implements AssetStore {
  private constructor(readonly root: string) {}

  // dataDir is trusted operator configuration, never generated content.
  static async create(dataDir: string): Promise<LocalAssetStore> {
    if (!isAbsolute(dataDir))
      throw new AssetError("UNSAFE_PATH", "Data directory must be absolute.");
    try {
      await mkdir(resolve(dataDir), { recursive: true, mode: 0o700 });
      const base = await realpath(dataDir);
      const root = join(base, "assets");
      try {
        await mkdir(root, { mode: 0o700 });
      } catch (error) {
        if (!(
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "EEXIST"
        ))
          throw error;
      }
      await checkDirectory(root, "IO");
      return new LocalAssetStore(root);
    } catch (error) {
      if (error instanceof AssetError) throw error;
      throw new AssetError("IO", "Unable to initialize local asset storage.");
    }
  }

  // Open verified existing storage without attempting mkdir, including
  // read-only bind mounts used for isolated qualification.
  static async openExisting(dataDir: string): Promise<LocalAssetStore> {
    if (!isAbsolute(dataDir))
      throw new AssetError("UNSAFE_PATH", "Data directory must be absolute.");
    try {
      const root = join(await realpath(dataDir), "assets");
      await checkDirectory(root, "IO");
      return new LocalAssetStore(root);
    } catch (error) {
      if (error instanceof AssetError) throw error;
      throw new AssetError("IO", "Unable to open existing asset storage.");
    }
  }

  async put(bytes: Uint8Array, description: AssetDescription): Promise<Asset> {
    if (
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength < 1 ||
      bytes.byteLength > MAX_ASSET_BYTES
    )
      throw new AssetError(
        "INVALID_ASSET",
        "Asset bytes exceed the allowed size or are empty.",
      );
    // Own a snapshot so caller mutation cannot change the bytes after hashing.
    const snapshot = Buffer.from(bytes);
    const result = AssetSchema.safeParse({
      ...description,
      schemaVersion: 1,
      id: randomUUID(),
      sha256: hash(snapshot),
      sizeBytes: snapshot.length,
      createdAt: new Date().toISOString(),
    });
    if (!result.success || !hasMediaSignature(snapshot, result.data.mimeType))
      throw new AssetError(
        "INVALID_ASSET",
        "Asset metadata or media signature is invalid.",
      );
    const asset = result.data;
    await checkDirectory(this.root, "IO");
    let stage: string | undefined;
    try {
      stage = await mkdtemp(join(this.root, ".pending-"));
      await writeFile(join(stage, fileName(asset)), snapshot, {
        flag: "wx",
        mode: 0o600,
      });
      await writeFile(
        join(stage, "asset.json"),
        JSON.stringify(asset, null, 2) + "\n",
        { flag: "wx", mode: 0o600 },
      );
      const destination = join(this.root, asset.id);
      // UUIDs are repository-assigned. Refuse even an unlikely existing ID.
      try {
        await lstat(destination);
        throw new AssetError("IO", "Asset ID collision.");
      } catch (error) {
        if (!missing(error)) throw error;
      }
      // Publish the complete directory on the same filesystem in one rename.
      await rename(stage, destination);
      stage = undefined;
      return asset;
    } catch (error) {
      if (error instanceof AssetError) throw error;
      throw new AssetError("IO", "Unable to publish asset.");
    } finally {
      if (stage) await rm(stage, { recursive: true, force: true });
    }
  }

  private async load(
    id: string,
  ): Promise<{ asset: Asset; bytes: Buffer; path: string }> {
    assertId(id);
    await checkDirectory(this.root, "IO");
    const dir = join(this.root, id);
    await checkDirectory(dir, "NOT_FOUND");
    const raw = await readBounded(join(dir, "asset.json"), MAX_METADATA_BYTES);
    let metadata: unknown;
    try {
      metadata = JSON.parse(raw.toString("utf8")) as unknown;
    } catch {
      throw new AssetError("CORRUPT", "Asset metadata is not valid JSON.");
    }
    const result = AssetSchema.safeParse(metadata);
    if (
      !result.success ||
      result.data.id !== id ||
      result.data.sizeBytes > MAX_ASSET_BYTES
    )
      throw new AssetError(
        "CORRUPT",
        "Asset metadata does not match its ID or limits.",
      );
    const asset = result.data;
    const path = join(dir, fileName(asset));
    const bytes = await readBounded(path, MAX_ASSET_BYTES);
    if (
      bytes.length !== asset.sizeBytes ||
      hash(bytes) !== asset.sha256 ||
      !hasMediaSignature(bytes, asset.mimeType)
    )
      throw new AssetError(
        "CORRUPT",
        "Asset content does not match its metadata.",
      );
    return { asset, bytes, path };
  }

  // Explicitly record provenance for a previously verified local asset.
  // Existing asset.json and content bytes remain unchanged.
  async recordIllustration(
    value: StoredIllustrationReceipt,
  ): Promise<StoredIllustrationReceipt> {
    const parsed = StoredIllustrationSchema.safeParse(value);
    if (!parsed.success)
      throw new AssetError("INVALID_ASSET", "Invalid illustration receipt.");
    const receipt = parsed.data;
    const { asset } = await this.load(receipt.asset.id);
    if (!isDeepStrictEqual(asset, receipt.asset))
      throw new AssetError("CORRUPT", "Illustration asset identity mismatch.");
    const dir = join(this.root, asset.id);
    await checkDirectory(dir, "NOT_FOUND");
    const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + "\n");
    if (bytes.length > MAX_METADATA_BYTES)
      throw new AssetError("INVALID_ASSET", "Illustration receipt too large.");
    let stage: string | undefined;
    try {
      stage = await mkdtemp(join(dir, ".receipt-"));
      const path = join(stage, "generation.json");
      await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
      // Same-filesystem hard link publishes a complete file without replacing
      // any existing destination, including a symlink.
      await link(path, join(dir, "generation.json"));
    } catch {
      throw new AssetError("IO", "Unable to publish illustration receipt.");
    } finally {
      if (stage) await rm(stage, { recursive: true, force: true });
    }
    const loaded = await this.readIllustration(asset.id);
    if (!isDeepStrictEqual(loaded, receipt))
      throw new AssetError(
        "CORRUPT",
        "Illustration receipt readback mismatch.",
      );
    return loaded;
  }

  async readIllustration(id: string): Promise<StoredIllustrationReceipt> {
    const { asset } = await this.load(id);
    const raw = await readBounded(
      join(this.root, id, "generation.json"),
      MAX_METADATA_BYTES,
    );
    let value: unknown;
    try {
      value = JSON.parse(raw.toString("utf8")) as unknown;
    } catch {
      throw new AssetError("CORRUPT", "Invalid illustration receipt JSON.");
    }
    const parsed = StoredIllustrationSchema.safeParse(value);
    if (!parsed.success || !isDeepStrictEqual(parsed.data.asset, asset))
      throw new AssetError(
        "CORRUPT",
        "Illustration receipt identity mismatch.",
      );
    return parsed.data;
  }

  async resolve(id: string): Promise<ResolvedAsset> {
    const { asset, path } = await this.load(id);
    return { asset, path };
  }

  async read(id: string): Promise<{ asset: Asset; bytes: Uint8Array }> {
    const { asset, bytes } = await this.load(id);
    return { asset, bytes };
  }
}
