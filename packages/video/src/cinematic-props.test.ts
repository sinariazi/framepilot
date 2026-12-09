import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { channelEditorialAssets } from "@framepilot/schemas";
import { ChannelSemanticObject } from "./ChannelSemanticObject.tsx";

describe("registered editorial prop artwork", () => {
  for (const kind of Object.keys(
    channelEditorialAssets,
  ) as (keyof typeof channelEditorialAssets)[]) {
    it("renders registered " + kind, () => {
      const props = {
        kind,
        background: "#101E30",
        foreground: "#E4EDF5",
        accent: "#6ED4DF",
      };
      const render = () =>
        renderToStaticMarkup(
          createElement(
            "svg",
            null,
            createElement(ChannelSemanticObject, props),
          ),
        );
      const markup = render();
      expect(markup).toContain(`data-editorial-asset="${kind}"`);
      expect(markup).not.toMatch(/NaN|Infinity|<image|<script/);
      expect(render()).toEqual(markup);
    });
  }
});
