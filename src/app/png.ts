/**
 * PNG files written from the top down, a few rows at a time, so that a large picture is never
 * whole in memory. The browser's own (or Node's) deflate does the compressing.
 */
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const RGB = 2;
const RGBA = 6;
/** Each row as its difference from the one above. */
const UP = 2;

export class PngWriter {
  private readonly width: number;
  private readonly height: number;
  private readonly channels: 3 | 4;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array<ArrayBuffer>>;
  private readonly packed: Promise<ArrayBuffer>;
  private above: Uint8Array;

  constructor(width: number, height: number, alpha: boolean) {
    this.width = width;
    this.height = height;
    this.channels = alpha ? 4 : 3;
    this.above = new Uint8Array(width * this.channels);
    const { readable, writable } = new CompressionStream('deflate');
    this.writer = writable.getWriter();
    this.packed = new Response(readable).arrayBuffer();
    // Told by `end`; given up before that, nobody asks.
    this.packed.catch(() => {});
  }

  /** @param rgba the next rows, the topmost first, four bytes to a pixel */
  async rows(rgba: Uint8Array): Promise<void> {
    const { width, channels } = this;
    const count = rgba.length / 4 / width;
    const size = width * channels;
    const out = new Uint8Array(count * (size + 1));
    const row = new Uint8Array(size);
    for (let y = 0; y < count; y++) {
      const from = 4 * y * width;
      const to = y * (size + 1);
      for (let x = 0, i = 0; x < width; x++)
        for (let c = 0; c < channels; c++) row[i++] = rgba[from + 4 * x + c];
      out[to] = UP;
      for (let i = 0; i < size; i++) out[to + 1 + i] = row[i] - this.above[i];
      this.above.set(row);
    }
    await this.writer.write(out);
  }

  async end(): Promise<Uint8Array<ArrayBuffer>[]> {
    await this.writer.close();
    const header = new DataView(new ArrayBuffer(13));
    header.setUint32(0, this.width);
    header.setUint32(4, this.height);
    header.setUint8(8, 8);
    header.setUint8(9, this.channels === 4 ? RGBA : RGB);
    return [
      new Uint8Array(SIGNATURE),
      ...chunk('IHDR', new Uint8Array(header.buffer)),
      ...chunk('sRGB', new Uint8Array(1)),
      ...chunk('IDAT', new Uint8Array(await this.packed)),
      ...chunk('IEND', new Uint8Array(0)),
    ];
  }

  /** Gives up the picture. Closed, not aborted: browsers put what is aborted on the console. */
  cancel(): void {
    this.writer.close().catch(() => {});
  }
}

/** Its length and name, its data, and the checksum of name and data. */
function chunk(name: string, data: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>[] {
  const head = new DataView(new ArrayBuffer(8));
  head.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) head.setUint8(4 + i, name.charCodeAt(i));
  const tail = new DataView(new ArrayBuffer(4));
  const start = new Uint8Array(head.buffer);
  tail.setUint32(0, ~crc(data, crc(start.subarray(4), ~0)));
  return [start, data, new Uint8Array(tail.buffer)];
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc(bytes: Uint8Array, start: number): number {
  let c = start;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return c;
}
