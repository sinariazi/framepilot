import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadGatewayApiKey } from "./gateway-credentials.ts";

function withWorkspace(test: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "fp061-credentials-"));
  try {
    test(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("hosted-only credential resolution", () => {
  it("reads a quoted key from the workspace dotenv file", () => {
    withWorkspace((root) => {
      writeFileSync(
        join(root, ".env"),
        '# Local settings\nAI_GATEWAY_API_KEY="gw_test_fixture"\n',
      );
      expect(loadGatewayApiKey(root, {})).toBe("gw_test_fixture");
    });
  });

  it("prefers an explicit process-environment credential", () => {
    withWorkspace((root) => {
      writeFileSync(join(root, ".env"), "AI_GATEWAY_API_KEY=gw_file\n");
      expect(
        loadGatewayApiKey(root, { AI_GATEWAY_API_KEY: "gw_override" }),
      ).toBe("gw_override");
      expect(() => loadGatewayApiKey(root, { AI_GATEWAY_API_KEY: "" })).toThrow(
        "Set AI_GATEWAY_API_KEY",
      );
    });
  });

  it("does not read the committed example as a credential", () => {
    withWorkspace((root) => {
      writeFileSync(
        join(root, ".env.example"),
        "AI_GATEWAY_API_KEY=gw_example",
      );
      expect(() => loadGatewayApiKey(root, {})).toThrow(
        "Set AI_GATEWAY_API_KEY",
      );
    });
  });

  it.each(["gw_private value", '"gw_private"', "your_api_key_here", "gw_xxx"])(
    "rejects malformed or placeholder credentials without echoing them",
    (key) => {
      withWorkspace((root) => {
        expect(() =>
          loadGatewayApiKey(root, { AI_GATEWAY_API_KEY: key }),
        ).toThrow(
          "AI_GATEWAY_API_KEY must contain only the full API secret, not a placeholder or command.",
        );
      });
    },
  );
});
