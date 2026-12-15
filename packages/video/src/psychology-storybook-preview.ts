import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import {
  essayBeats,
  essayFixture,
  essayTheme,
} from "./psychology-storybook-fixtures.ts";
async function main() {
  const target = await realpath(process.argv[2] ?? "");
  assert.match(
    basename(target),
    /^psychology-storybook-preview-[A-Za-z0-9_-]+$/,
  );
  assert.equal(basename(dirname(target)), "tmp");
  assert.equal((await readdir(target)).length, 0);
  const cards: string[] = [];
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    for (const [index, beat] of essayBeats.entries()) {
      for (const frame of [0, 45]) {
        const markup = renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, {
            input: beat.composition,
            theme: essayTheme,
            format,
            choreography: essayFixture(index),
            frame,
          }),
        );
        assert(markup.includes('data-psychology-storybook="1"'));
        const orientation =
          format.width > format.height ? "landscape" : "portrait";
        const name = orientation + "-" + (index + 1) + "-" + frame + ".svg";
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
        if (frame === 0)
          cards.push(
            '<figure class="' +
              orientation +
              '"><a href="' +
              name +
              '" target="_blank"><img src="' +
              name +
              '" alt="' +
              beat.composition.title +
              '"></a><figcaption><strong>' +
              (index + 1) +
              ". " +
              beat.composition.title +
              "</strong><p>" +
              beat.narration +
              '</p><a href="' +
              orientation +
              "-" +
              (index + 1) +
              '-45.svg">Inspect measured-expression fixture</a></figcaption></figure>',
          );
      }
    }
  }
  await writeFile(
    join(target, "storyboard.json"),
    JSON.stringify({ fixtureOnly: true, beats: essayBeats }, null, 2),
    { flag: "wx" },
  );
  await writeFile(
    join(target, "index.html"),
    '<!doctype html><meta charset="utf-8"><title>Illustrated essay fixture</title><style>body{font:16px system-ui;margin:28px;background:#f0ede6;color:#302d2a}main{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:20px}figure{background:white;margin:0;padding:12px;min-width:0}figure.landscape{grid-column:span 3}figure.portrait{grid-column:span 2}img{width:100%;height:auto;display:block}figcaption{padding:10px 0}p{line-height:1.45}@media(max-width:850px){figure.landscape{grid-column:span 6}figure.portrait{grid-column:span 3}}</style><h1>The Human Paradox — illustrated essay</h1><p>Six consecutive original engineering fixture scenes. Actual renderer, fixed story and synthetic timing; not AI-generated or an accepted final style.</p><main>' +
      cards.join("") +
      "</main>",
    { flag: "wx" },
  );
  console.log(
    JSON.stringify({
      passed: true,
      scenes: essayBeats.length,
      frames: 24,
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
