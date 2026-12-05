import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ObjectAnimationPlanSchema,
  ObjectDiagramPropsSchema,
  ThemeSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { ObjectDiagramVisual } from "./ObjectDiagramVisual.tsx";
import { compileObjectAnimation } from "./object-animation-engine.ts";
import agent from "../../../examples/object-diagram-agent.json";
import distributed from "../../../examples/object-diagram-distributed.json";
import themeInput from "../../../examples/theme.json";

const light = ThemeSchema.parse(themeInput);
const dark = ThemeSchema.parse({
  ...light,
  id: "animation-dark",
  name: "Animation dark",
  background: "#101923",
  foreground: "#ECF3FA",
  accent: "#56C6D9",
});
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
const durationInFrames = 150;
const output = process.env.FP057_CAPTURE_DIR;
const captures = [0, 37, 45, 59, 74, 89, 105, 149];

describe("native-size animation browser fixtures", () => {
  for (const [fixture, from, to, label] of [
    [agent, "browser", "api", "agent"],
    [distributed, "worker", "database", "distributed"],
  ] as const) {
    for (const format of formats) {
      const orientation =
        format.width > format.height ? "landscape" : "portrait";
      const name = label + "-" + orientation;
      it("prepares actual renderer frames: " + name, () => {
        const diagram = ObjectDiagramPropsSchema.parse(fixture);
        const theme = orientation === "landscape" ? light : dark;
        const plan = ObjectAnimationPlanSchema.parse({
          animationVersion: 1,
          durationInFrames,
          events: [
            {
              id: "enter-source",
              type: "enter",
              nodeId: from,
              startFrame: 0,
              endFrame: 15,
            },
            {
              id: "enter-target",
              type: "enter",
              nodeId: to,
              startFrame: 15,
              endFrame: 30,
            },
            {
              id: "draw",
              type: "draw",
              from,
              to,
              startFrame: 30,
              endFrame: 45,
            },
            {
              id: "request",
              type: "packet",
              from,
              to,
              startFrame: 45,
              endFrame: 75,
            },
            {
              id: "move",
              type: "move",
              nodeId: to,
              direction: "up",
              startFrame: 45,
              endFrame: 75,
            },
            {
              id: "highlight",
              type: "highlight",
              nodeId: to,
              startFrame: 45,
              endFrame: 75,
            },
            {
              id: "response",
              type: "packet",
              from: to,
              to: from,
              startFrame: 75,
              endFrame: 105,
            },
            {
              id: "pulse",
              type: "pulse",
              nodeId: from,
              startFrame: 75,
              endFrame: 105,
            },
            {
              id: "exit",
              type: "exit",
              nodeId: from,
              startFrame: 120,
              endFrame: 135,
            },
          ],
        });
        const engine = compileObjectAnimation(
          { diagram, plan },
          format,
          durationInFrames,
        );
        const render = (frame: number) =>
          renderToStaticMarkup(
            createElement(ObjectDiagramVisual, {
              diagram,
              theme,
              format,
              frame,
              durationInFrames,
              animationPlan: plan,
            }),
          );
        const records = captures.map((frame) => {
          const markup = render(frame);
          const state = engine.at(frame);
          expect(markup).toContain('data-animation-plan="1"');
          expect(state.nodes).toHaveLength(diagram.nodes.length);
          expect(state.edges).toHaveLength(diagram.edges.length);
          if (output) {
            const html =
              '<!doctype html><html><head><meta charset="utf-8">' +
              "<style>html,body{margin:0;padding:0;overflow:hidden}" +
              "#stage{position:relative;overflow:hidden;" +
              `width:${format.width}px;height:${format.height}px}</style>` +
              '</head><body><main id="stage">' +
              markup +
              "</main></body></html>";
            writeFileSync(join(output, name + "-" + frame + ".html"), html);
          }
          return state;
        });
        const request = records[3]!.edges.find((edge) => edge.packet);
        const response = records[5]!.edges.find((edge) => edge.packet);
        expect(request?.packet?.eventId).toBe("request");
        expect(response?.packet?.eventId).toBe("response");
        const earlier = render(59);
        render(149);
        expect(render(59)).toBe(earlier);
        if (output) {
          const record = {
            name,
            format,
            groups: diagram.groups.length,
            records,
          };
          writeFileSync(
            join(output, name + ".json"),
            JSON.stringify(record, null, 2) + "\n",
          );
        }
      });
    }
  }
});
