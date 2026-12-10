import { createHash } from "node:crypto";
import { realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Core, ToolBay } from "./SystemWorkspace.tsx";
import { ServiceRack } from "./CinematicMechanismWorld.tsx";
import { EquipmentHall, StudyScenery } from "./CinematicScenery.tsx";
import { EditorialDeskCharacter } from "./EditorialDeskCharacter.tsx";

const accent = "#70dfe2";
const desk = {
  background: "#fff0d6",
  foreground: "#443334",
  accent: "#387e79",
  appearance: {
    kind: "person",
    expression: "neutral",
    pose: "neutral",
  } as const,
};

function svg(art: ReactNode, viewBox: string) {
  return (
    renderToStaticMarkup(
      createElement(
        "svg",
        { xmlns: "http://www.w3.org/2000/svg", viewBox },
        art,
      ),
    ) + "\n"
  );
}

function assets() {
  return [
    {
      id: "controller",
      source: "packages/video/src/SystemWorkspace.tsx",
      svg: svg(
        createElement(Core, {
          accent,
          awake: true,
          elapsed: 0,
          portrait: false,
        }),
        "-200 -190 400 330",
      ),
    },
    {
      id: "tool",
      source: "packages/video/src/SystemWorkspace.tsx",
      svg: svg(
        createElement(ToolBay, { accent, busy: false, elapsed: 0, done: true }),
        "-150 -175 300 290",
      ),
    },
    {
      id: "service",
      source: "packages/video/src/CinematicMechanismWorld.tsx",
      svg: svg(
        createElement(ServiceRack, {
          accent,
          busy: false,
          elapsed: 0,
          done: true,
        }),
        "-130 -145 260 260",
      ),
    },
    {
      id: "equipment-hall",
      source: "packages/video/src/CinematicScenery.tsx",
      svg: svg(
        createElement(EquipmentHall, { width: 1200, height: 700, accent }),
        "0 0 1200 700",
      ),
    },
    {
      id: "study",
      source: "packages/video/src/CinematicScenery.tsx",
      svg: svg(
        createElement(StudyScenery, { backdrop: "rainy-cafe-v1" }),
        "0 0 1200 700",
      ),
    },
    {
      id: "desk-work",
      source: "packages/video/src/EditorialDeskCharacter.tsx",
      svg: svg(
        createElement(EditorialDeskCharacter, {
          ...desk,
          action: "work",
          progress: 1,
        }),
        "-132 -132 264 264",
      ),
    },
    {
      id: "desk-phone",
      source: "packages/video/src/EditorialDeskCharacter.tsx",
      svg: svg(
        createElement(EditorialDeskCharacter, {
          ...desk,
          action: "phone",
          progress: 1,
        }),
        "-132 -132 264 264",
      ),
    },
  ];
}

describe("HyperFrames reusable artwork export", () => {
  it("renders existing artwork deterministically with local provenance", () => {
    const first = assets();
    expect(assets()).toEqual(first);
    expect(new Set(first.map((asset) => asset.id)).size).toBe(7);
    for (const asset of first) {
      expect(asset.svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
      expect(asset.svg).not.toMatch(
        /<script|<foreignObject|(?:href|src)="https?:/i,
      );
    }
    expect(first.find((asset) => asset.id === "desk-work")?.svg).toContain(
      'data-editorial-desk-action="work"',
    );
    expect(first.find((asset) => asset.id === "desk-phone")?.svg).toContain(
      'data-editorial-desk-action="phone"',
    );
  });

  it("exports only on explicit request to a fresh private tmp directory", () => {
    const requested = process.env.FRAMEPILOT_HYPERFRAMES_ASSET_DIR;
    if (!requested) return;
    const tmp = realpathSync(
      resolve(dirname(fileURLToPath(import.meta.url)), "../../../tmp"),
    );
    const output = realpathSync(requested);
    expect(dirname(output)).toBe(tmp);
    expect(basename(output)).toMatch(/^fp060-hyperframes-assets-[A-Za-z0-9]+$/);
    const manifest = assets().map(({ id, source, svg: markup }) => {
      const file = id + ".svg";
      writeFileSync(join(output, file), markup, { flag: "wx", mode: 0o600 });
      return {
        id,
        file,
        source,
        license: "MIT",
        sha256: createHash("sha256").update(markup).digest("hex"),
      };
    });
    writeFileSync(
      join(output, "manifest.json"),
      JSON.stringify({ version: 1, assets: manifest }, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  });
});
