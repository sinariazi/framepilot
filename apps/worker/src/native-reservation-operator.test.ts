import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nativeRunnerConfig } from "./native-illustration-runner.ts";
import {
  createNativeOwnerRecord,
  readNativeOwnerRecord,
  requireNativeOperator,
} from "./native-reservation-operator.ts";

async function exercise(
  run: (
    dir: string,
    config: ReturnType<typeof nativeRunnerConfig>,
  ) => Promise<void>,
) {
  const dir = await mkdtemp(join(tmpdir(), "fp-native-owner-"));
  try {
    const dataDir = join(dir, "data");
    await mkdir(dataDir);
    const config = nativeRunnerConfig({
      FP_NATIVE_ILLUSTRATION_ENABLED: "1",
      FP_NATIVE_DATABASE_URL: "postgresql://test:fixture@127.0.0.1:5433/test",
      FP_NATIVE_DATA_DIR: dataDir,
    });
    await run(dir, config);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("native operator ownership records", () => {
  it("requires separate explicit opt-in", () => {
    expect(() => requireNativeOperator({})).toThrow("disabled");
    expect(() =>
      requireNativeOperator({ FP_NATIVE_OPERATOR_ENABLED: "0" }),
    ).toThrow("disabled");
    expect(() =>
      requireNativeOperator({ FP_NATIVE_OPERATOR_ENABLED: "1" }),
    ).not.toThrow();
  });

  it("creates an owner-only immutable record without credentials", async () => {
    await exercise(async (dir, config) => {
      const file = join(dir, "owner.json");
      const token = await createNativeOwnerRecord(config, file);
      expect(await readNativeOwnerRecord(config, file)).toBe(token);
      const bytes = await readFile(file);
      expect(bytes.toString()).not.toContain("fixture");
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      await expect(createNativeOwnerRecord(config, file)).rejects.toThrow();
      expect(await readFile(file)).toEqual(bytes);
    });
  });

  it("rejects a mismatched database or data-root binding", async () => {
    await exercise(async (dir, config) => {
      const file = join(dir, "owner.json");
      await createNativeOwnerRecord(config, file);
      const other = join(dir, "other");
      await mkdir(other);
      await expect(
        readNativeOwnerRecord({ ...config, dataDir: other }, file),
      ).rejects.toThrow("binding mismatch");
      await expect(
        readNativeOwnerRecord(
          {
            ...config,
            databaseUrl: config.databaseUrl.replace(":5433/", ":5434/"),
          },
          file,
        ),
      ).rejects.toThrow("binding mismatch");
    });
  });

  it("rejects symlinks, exposed permissions and records inside media data", async () => {
    await exercise(async (dir, config) => {
      const file = join(dir, "owner.json");
      const link = join(dir, "link.json");
      await createNativeOwnerRecord(config, file);
      await symlink(file, link);
      await expect(readNativeOwnerRecord(config, link)).rejects.toThrow();
      await chmod(file, 0o644);
      await expect(readNativeOwnerRecord(config, file)).rejects.toThrow(
        "owner-only",
      );
      await expect(
        createNativeOwnerRecord(config, join(config.dataDir, "owner.json")),
      ).rejects.toThrow();
      const exposed = join(dir, "exposed");
      await mkdir(exposed);
      await chmod(exposed, 0o755);
      await expect(
        createNativeOwnerRecord(config, join(exposed, "owner.json")),
      ).rejects.toThrow("owner-only");
    });
  });
});
