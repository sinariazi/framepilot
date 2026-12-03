import { crc32, deflateSync } from "node:zlib";

export function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

export function fixturePng(
  options: {
    width?: number;
    height?: number;
    rgba?: boolean;
    filter?: number;
    metadata?: boolean;
    animation?: boolean;
    scanlineDelta?: number;
  } = {},
): Buffer {
  const width = options.width ?? 256;
  const height = options.height ?? 256;
  const channels = options.rgba ? 4 : 3;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = options.rgba ? 6 : 2;
  const stride = width * channels + 1;
  const pixels = Buffer.alloc(stride * height + (options.scanlineDelta ?? 0));
  for (let row = 0; row < height && row * stride < pixels.length; row++) {
    pixels[row * stride] = options.filter ?? 0;
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    ...(options.metadata
      ? [pngChunk("tEXt", Buffer.from("prompt\0private fixture"))]
      : []),
    ...(options.animation ? [pngChunk("acTL", Buffer.alloc(8))] : []),
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
