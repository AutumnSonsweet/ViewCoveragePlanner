/** Reading the PNG files the page writes: 8 bits, not interlaced, every row filtered by "up". */
import { crc32, inflateSync } from 'node:zlib';

export interface Picture {
  width: number;
  height: number;
  channels: number;
  pixels: Uint8Array;
}

export function readPng(bytes: Buffer): Picture {
  if (bytes.toString('latin1', 1, 4) !== 'PNG') throw new Error('no PNG');
  const parts: Record<string, Buffer> = {};
  for (let at = 8; at < bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const name = bytes.toString('latin1', at + 4, at + 8);
    parts[name] = bytes.subarray(at + 8, at + 8 + length);
    const sum = crc32(bytes.subarray(at + 4, at + 8 + length));
    if (sum !== bytes.readUInt32BE(at + 8 + length)) throw new Error(`${name}: checksum`);
    at += 12 + length;
  }
  const [width, height] = [parts.IHDR.readUInt32BE(0), parts.IHDR.readUInt32BE(4)];
  const channels = parts.IHDR[9] === 6 ? 4 : 3;
  const data = inflateSync(parts.IDAT);
  const size = width * channels;
  if (data.length !== height * (size + 1)) throw new Error('size');
  const pixels = new Uint8Array(height * size);
  for (let y = 0; y < height; y++) {
    if (data[y * (size + 1)] !== 2) throw new Error('filter');
    for (let i = 0; i < size; i++)
      pixels[y * size + i] =
        data[y * (size + 1) + 1 + i] + (y > 0 ? pixels[(y - 1) * size + i] : 0);
  }
  return { width, height, channels, pixels };
}
