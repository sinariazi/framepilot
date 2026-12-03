import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fixturePng } from "./png-fixture.ts";
import { decodeIllustrationPng } from "./png-validation.ts";

const ffmpegPath = process.env.FFMPEG_PATH ?? "ffmpeg";
for (const size of [256, 512, 768]) {
  for (const rgba of [false, true]) {
    const input = fixturePng({
      width: size,
      height: size,
      rgba,
      metadata: true,
    });
    const output = await decodeIllustrationPng(input, size, size, {
      ffmpegPath,
    });
    assert.deepEqual(output, fixturePng({ width: size, height: size, rgba }));
    console.log(
      JSON.stringify({
        width: size,
        height: size,
        rgba,
        bytes: output.length,
        sha256: createHash("sha256").update(output).digest("hex"),
      }),
    );
  }
}
console.log("PNG DECODER SMOKE VERIFIED: 6/6 synthetic RGB/RGBA fixtures");
