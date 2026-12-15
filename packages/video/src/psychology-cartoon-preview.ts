import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  IllustratedChoreographyV1Schema,
  ThemeSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";

async function main() {
  const target = await realpath(process.argv[2] ?? "");
  assert.match(basename(target), /^psychology-cartoon-preview-[A-Za-z0-9_-]+$/);
  assert.equal(basename(dirname(target)), "tmp");
  assert.equal((await readdir(target)).length, 0);
  const theme = ThemeSchema.parse({
    schemaVersion: 1,
    id: "human-paradox-cartoon",
    name: "The Human Paradox — Cartoon",
    background: "#F7EFE3",
    foreground: "#302D2A",
    accent: "#477D70",
    font: "sans",
    visualStyle: "psychology-cartoon-v1",
  });
  const formats: VideoFormat[] = [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ];
  const cards: string[] = [];
  for (const format of formats) {
    for (const stage of [
      "portrait",
      "desk-pause",
      "desk-phone",
      "desk-work",
    ] as const) {
      const source = IllustratedChoreographyV1Schema.parse({
        version: 1,
        revisionId: "fixture-revision",
        sceneId: "fixture-scene",
        audioAssetId: "fixture-audio",
        audioSha256: "a".repeat(64),
        audioDurationMs: 3000,
        fps: 30,
        durationInFrames: 90,
        captions: [
          { id: "a", startMs: 0, endMs: 1500, text: "Fixture: neutral." },
          { id: "b", startMs: 1500, endMs: 3000, text: "Fixture: concerned." },
        ],
        composition: {
          version: 1,
          packVersion: 1,
          title: "Character staging — " + stage,
          layout: "character-story",
          cartoonStage: stage,
          cartoonWorld:
            stage === "portrait"
              ? "character-studio"
              : stage === "desk-pause"
                ? "sunset-study-v1"
                : stage === "desk-phone"
                  ? "rainy-cafe-v1"
                  : "reading-room-v1",
          objects: [
            {
              id: "protagonist",
              kind: "person",
              label: "Person",
              appearance: {
                kind: "person",
                expression: "neutral",
                pose: "neutral",
              },
            },
            stage === "portrait"
              ? { id: "context", kind: "brain", label: "Thoughts" }
              : stage === "desk-work"
                ? { id: "context", kind: "browser", label: "Focus" }
                : { id: "context", kind: "clock", label: "Time" },
          ],
          relationships: [{ from: "protagonist", to: "context" }],
        },
        cues: [
          {
            id: "expression",
            objectId: "protagonist",
            startCaptionId: "b",
            endCaptionId: "b",
            type: "appearance",
            appearance: {
              kind: "person",
              expression: "sad",
              pose: "concerned",
            },
          },
        ],
      });
      for (const frame of [0, 45, 89]) {
        const markup = renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, {
            input: source.composition,
            theme,
            format,
            choreography: source,
            frame,
          }),
        );
        assert(markup.includes('data-psychology-cartoon="2"'));
        const name =
          (format.width > format.height ? "landscape" : "portrait") +
          "-" +
          stage +
          "-" +
          frame +
          ".svg";
        await writeFile(
          join(target, name),
          markup.replace(
            "<svg ",
            '<svg xmlns="http://www.w3.org/2000/svg" width="' +
              format.width +
              '" height="' +
              format.height +
              '" ',
          ),
          { flag: "wx" },
        );
        cards.push(
          '<figure class="' +
            (format.width > format.height ? "landscape" : "portrait") +
            '"><a href="' +
            name +
            '" target="_blank"><img src="' +
            name +
            '" alt="' +
            name +
            '"></a><figcaption>' +
            name +
            "</figcaption></figure>",
        );
      }
    }
  }
  await writeFile(
    resolve(target, "index.html"),
    '<!doctype html><meta charset="utf-8"><title>Psychology story worlds</title><style>body{font:16px system-ui;background:#f1eee8;color:#292724;margin:28px}main{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:20px}figure{background:white;margin:0;padding:12px;min-width:0}figure.landscape{grid-column:span 3}figure.portrait{grid-column:span 2}img{width:100%;height:auto;display:block}figcaption{font-size:14px;padding-top:10px}a{display:block}@media(max-width:850px){figure.landscape{grid-column:span 6}figure.portrait{grid-column:span 3}}</style><h1>Psychology cartoon — full-frame story worlds</h1><p>Actual production renderer, controlled fixture inputs and synthetic timing only. Click any frame to inspect the full-size SVG. Not an AI-generated video or editorial acceptance.</p><main>' +
      cards.join("") +
      "</main>",
    { flag: "wx" },
  );
  console.log(
    JSON.stringify({
      passed: true,
      frames: cards.length,
      actualRenderer: true,
      fixtureOnly: true,
      inference: 0,
      productionMutation: false,
      target,
    }),
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
