import { createHash } from "node:crypto";

// JSONB does not preserve object key order. Canonicalize recursively before hashing.
// Arrays retain order; strings remain exact (no whitespace/case normalization of narration).
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  if (
    typeof value === "object" &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const record = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(record)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJson(record[key]))
        .join(",") +
      "}"
    );
  }
  throw new Error("Cache values must be finite JSON.");
}
export function artifactHash(value: unknown) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}
export type CacheKind = "speech" | "caption";
export function checkedCacheKey(key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid cache key.");
  return key;
}
