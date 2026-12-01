import assert from "node:assert/strict";
import { test } from "node:test";
import { comparePixels, foregroundFraction } from "./visual-metrics.mjs";

test("identical RGB images pass without error", () => {
  const image = Buffer.alloc(64 * 64 * 3, 240);
  assert.deepEqual(comparePixels(image, image, 64, 64), {
    mean: 0,
    changedFraction: 0,
    tileMean: 0,
    tileChangedFraction: 0,
    pass: true,
  });
});
test("small channel variation passes, while a global shift fails", () => {
  const image = Buffer.alloc(64 * 64 * 3, 240);
  assert.equal(
    comparePixels(image, Buffer.alloc(image.length, 239), 64, 64).pass,
    true,
  );
  assert.equal(
    comparePixels(image, Buffer.alloc(image.length, 220), 64, 64).pass,
    false,
  );
});
test("a missing small local element fails even if global metrics pass", () => {
  const image = Buffer.alloc(64 * 64 * 3, 240);
  const changed = Buffer.from(image);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++)
      changed.fill(0, (y * 64 + x) * 3, (y * 64 + x) * 3 + 3);
  }
  const result = comparePixels(image, changed, 64, 64);
  assert.ok(result.mean < 2 && result.changedFraction < 0.02);
  assert.equal(result.pass, false);
});
test("foreground checks isolate the requested image band", () => {
  const image = Buffer.alloc(8 * 8 * 3, 240);
  image.fill(0, 4 * 8 * 3);
  assert.equal(foregroundFraction(image, 8, 8, [240, 240, 240], 0, 4), 0);
  assert.equal(foregroundFraction(image, 8, 8, [240, 240, 240], 4, 8), 1);
});
test("invalid image dimensions and row bands fail closed", () => {
  assert.throws(() => comparePixels(Buffer.alloc(3), Buffer.alloc(2), 1, 1));
  assert.throws(() =>
    foregroundFraction(Buffer.alloc(3), 1, 1, [0, 0, 0], 0, 2),
  );
});
