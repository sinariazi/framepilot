// Private qualification adapter; not a production export or publication API.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brandVideoCaptions } from "./brand-captions.ts";

const [input, output, ...extra] = process.argv.slice(2);
if (!input || !output || extra.length)
  throw new Error("Expected fixture props and private output directory.");
const props = JSON.parse(await readFile(input, "utf8")) as {
  plan: unknown;
};
const { srt, vtt } = brandVideoCaptions(props.plan);
for (const [name, content] of [
  ["captions.srt", srt],
  ["captions.vtt", vtt],
] as const)
  await writeFile(join(output, name), content, { flag: "wx", mode: 0o600 });
