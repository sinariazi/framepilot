// Compare decoded RGB pixels, not PNG encoding or metadata. Local tiles prevent
// small missing elements from disappearing into a mostly empty global average.
export const limits = Object.freeze({
  pixelDelta: 32,
  mean: 2,
  changedFraction: 0.02,
  tileMean: 12,
  tileChangedFraction: 0.15,
});

function checkImage(bytes, width, height) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    bytes.length !== width * height * 3
  )
    throw new Error("Invalid RGB image dimensions.");
}

export function comparePixels(reference, actual, width, height) {
  checkImage(reference, width, height);
  checkImage(actual, width, height);
  const tiles = Array.from({ length: 64 }, () => ({
    count: 0,
    sum: 0,
    changed: 0,
  }));
  let sum = 0,
    changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const r = Math.abs(reference[i] - actual[i]);
      const g = Math.abs(reference[i + 1] - actual[i + 1]);
      const b = Math.abs(reference[i + 2] - actual[i + 2]);
      const delta = r + g + b;
      const different = Math.max(r, g, b) > limits.pixelDelta ? 1 : 0;
      const tile =
        tiles[Math.floor((y * 8) / height) * 8 + Math.floor((x * 8) / width)];
      tile.count++;
      tile.sum += delta;
      tile.changed += different;
      sum += delta;
      changed += different;
    }
  }
  const mean = sum / (width * height * 3);
  const changedFraction = changed / (width * height);
  const populated = tiles.filter((tile) => tile.count);
  const tileMean = Math.max(
    ...populated.map((tile) => tile.sum / (tile.count * 3)),
  );
  const tileChangedFraction = Math.max(
    ...populated.map((tile) => tile.changed / tile.count),
  );
  return {
    mean,
    changedFraction,
    tileMean,
    tileChangedFraction,
    pass:
      mean <= limits.mean &&
      changedFraction <= limits.changedFraction &&
      tileMean <= limits.tileMean &&
      tileChangedFraction <= limits.tileChangedFraction,
  };
}

// Exclude minor antialiasing and measure meaningful foreground in a row band.
export function foregroundFraction(
  bytes,
  width,
  height,
  background,
  top,
  bottom,
) {
  checkImage(bytes, width, height);
  if (
    !Number.isInteger(top) ||
    !Number.isInteger(bottom) ||
    top < 0 ||
    bottom > height ||
    top >= bottom
  )
    throw new Error("Invalid image band.");
  let count = 0;
  for (let i = top * width * 3; i < bottom * width * 3; i += 3) {
    if (
      Math.max(
        ...background.map((channel, j) => Math.abs(channel - bytes[i + j])),
      ) > limits.pixelDelta
    )
      count++;
  }
  return count / ((bottom - top) * width);
}
