import { createHmac, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdtemp, open, realpath, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { artifactHash, canonicalJson } from "@framepilot/storage";

const MAX_BYTES = 128 * 1024;
const digest = /^[a-f0-9]{64}$/;
const narrationDomain = "framepilot/channel-narration-receipt/v1\0";
const directorDomain = "framepilot/channel-director-receipt/v1\0";
const approvalDomain = "framepilot/channel-video-approval/v1\0";
const qualityDomain = "framepilot/channel-quality-director/v1\0";
const semanticDomain = "framepilot/channel-semantic-director/v1\0";

async function privateDirectory(directory: string) {
  if (!isAbsolute(directory) || (await realpath(directory)) !== directory)
    throw new Error("Private narration receipt directory required.");
  const stat = await lstat(directory);
  if (
    !stat.isDirectory() ||
    (stat.mode & 0o077) !== 0 ||
    (process.getuid && stat.uid !== process.getuid())
  )
    throw new Error("Private narration receipt directory required.");
}

// Internal trusted Worker storage, not a public signing service. HMAC protects
// receipt content under an operator-held 32-byte key. It does not protect
// against a compromised Worker, its OS account, or theft of that key.
export function openNarrationJournal(directory: string, keyInput: Uint8Array) {
  return openJournal(directory, keyInput, narrationDomain);
}

export function openDirectorJournal(directory: string, keyInput: Uint8Array) {
  return openJournal(directory, keyInput, directorDomain);
}

export function openChannelApprovalJournal(
  directory: string,
  keyInput: Uint8Array,
) {
  return openJournal(directory, keyInput, approvalDomain);
}

export function openChannelQualityJournal(
  directory: string,
  keyInput: Uint8Array,
) {
  return openJournal(directory, keyInput, qualityDomain);
}

export function openChannelSemanticJournal(
  directory: string,
  keyInput: Uint8Array,
) {
  return openJournal(directory, keyInput, semanticDomain);
}

async function openJournal(
  directory: string,
  keyInput: Uint8Array,
  domain: string,
) {
  if (keyInput.byteLength !== 32)
    throw new Error("A 32-byte narration receipt key is required.");
  const key = Buffer.from(keyInput);
  await privateDirectory(directory);
  const mac = (payload: string) =>
    createHmac("sha256", key).update(domain).update(payload).digest("hex");
  return {
    async seal(receipt: unknown) {
      await privateDirectory(directory);
      const payload = canonicalJson(receipt);
      const sha256 = artifactHash(receipt);
      const content = Buffer.from(
        canonicalJson({ version: 1, payload, mac: mac(payload) }),
      );
      if (content.length > MAX_BYTES)
        throw new Error("Narration receipt exceeds storage limits.");
      const temporary = await mkdtemp(join(directory, ".pending-"));
      try {
        const path = join(temporary, "receipt.json");
        const fd = await open(path, "wx", 0o600);
        try {
          await fd.writeFile(content);
          await fd.sync();
        } finally {
          await fd.close();
        }
        // Atomic publication without replacing an existing receipt.
        await link(path, join(directory, sha256 + ".json"));
        const parent = await open(directory, "r");
        try {
          await parent.sync();
        } finally {
          await parent.close();
        }
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
      return sha256;
    },
    async read(sha256: string): Promise<unknown> {
      if (!digest.test(sha256))
        throw new Error("Expected narration receipt fingerprint required.");
      await privateDirectory(directory);
      const fd = await open(
        join(directory, sha256 + ".json"),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      let text: string;
      try {
        const stat = await fd.stat();
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          (process.getuid && stat.uid !== process.getuid()) ||
          (stat.mode & 0o077) !== 0 ||
          stat.size < 1 ||
          stat.size > MAX_BYTES
        )
          throw new Error("Invalid private narration receipt file.");
        const bytes = Buffer.alloc(stat.size + 1);
        const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0);
        if (bytesRead !== stat.size)
          throw new Error("Narration receipt changed during read.");
        text = bytes.subarray(0, bytesRead).toString("utf8");
      } finally {
        await fd.close();
      }
      const envelope = JSON.parse(text) as Record<string, unknown>;
      if (
        !envelope ||
        Object.keys(envelope).sort().join(",") !== "mac,payload,version" ||
        envelope.version !== 1 ||
        typeof envelope.payload !== "string" ||
        typeof envelope.mac !== "string" ||
        !digest.test(envelope.mac) ||
        !timingSafeEqual(
          Buffer.from(envelope.mac, "hex"),
          Buffer.from(mac(envelope.payload), "hex"),
        )
      )
        throw new Error("Narration receipt authentication failed.");
      const receipt: unknown = JSON.parse(envelope.payload);
      if (
        canonicalJson(receipt) !== envelope.payload ||
        artifactHash(receipt) !== sha256
      )
        throw new Error("Narration receipt fingerprint mismatch.");
      return receipt;
    },
  };
}
