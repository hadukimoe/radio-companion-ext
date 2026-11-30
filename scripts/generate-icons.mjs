import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 48, 128];
const OUT_DIR = path.resolve(process.cwd(), 'public', 'icons');

function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function renderIconRgba(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      // Rounded-square SDF
      const half = size / 2 - radius - 0.5;
      const dx = Math.max(Math.abs(x - cx) - half, 0);
      const dy = Math.max(Math.abs(y - cy) - half, 0);
      const dist = Math.hypot(dx, dy) - radius;

      if (dist > 0.6) {
        pixels[idx] = 0;
        pixels[idx + 1] = 0;
        pixels[idx + 2] = 0;
        pixels[idx + 3] = 0;
        continue;
      }

      const alpha = dist < -0.6 ? 255 : Math.round((0.6 - dist) / 1.2 * 255);

      // Gradient blue background (#0066CC -> #0099EE)
      const t = (x + y) / (2 * (size - 1));
      let r = Math.round(0 * (1 - t) + 12 * t);
      let g = Math.round(98 * (1 - t) + 158 * t);
      let b = Math.round(204 * (1 - t) + 238 * t);

      // Draw radio wave motif in white (center dot + two arcs)
      const rx = (x - cx) / size;
      const ry = (y - (cy + size * 0.1)) / size;
      const radDist = Math.hypot(rx, ry);
      const inUpperArc = ry <= 0.08 && Math.abs(rx) <= radDist * 0.92;
      const isCenterDot = radDist <= 0.11;
      const isInnerWave = inUpperArc && Math.abs(radDist - 0.24) <= 0.055;
      const isOuterWave = inUpperArc && Math.abs(radDist - 0.39) <= 0.055;

      if (isCenterDot || isInnerWave || isOuterWave) {
        r = 255;
        g = 255;
        b = 255;
      }

      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = alpha;
    }
  }

  return pixels;
}

function encodePng(size, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc(size * (stride + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const size of SIZES) {
  const rgba = renderIconRgba(size);
  const png = encodePng(size, rgba);
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);

  // Verify IHDR dimensions
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  if (w !== size || h !== size) {
    throw new Error(`Icon dimension mismatch for ${outPath}: got ${w}x${h}`);
  }
  console.log(`Generated ${outPath} (${w}x${h})`);
}
