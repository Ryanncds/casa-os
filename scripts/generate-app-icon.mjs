import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 1024;

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // Filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const inv = 1 - alpha;
  buf[idx] = Math.round(buf[idx] * inv + r * alpha);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
  buf[idx + 3] = 255;
}

const rgba = Buffer.alloc(SIZE * SIZE * 4);

// Architectural CASA Monogram Geometry (centered in 1024x1024)
const segments = [
  [512, 240, 232, 464], // Roof left
  [512, 240, 792, 464], // Roof right
  [272, 434, 272, 768], // Left wall
  [752, 434, 752, 768], // Right wall
  [272, 768, 752, 768], // Foundation base
];
const strokeHalf = 34;
const feather = 2.5;
const dotX = 512;
const dotY = 588;
const dotRadius = 62;

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const idx = (y * SIZE + x) * 4;
    // Obsidian #09090B background
    rgba[idx] = 9;
    rgba[idx + 1] = 9;
    rgba[idx + 2] = 11;
    rgba[idx + 3] = 255;

    // Subtle hairline architectural inner frame
    const borderDist = Math.min(x, SIZE - 1 - x, y, SIZE - 1 - y);
    if (borderDist >= 48 && borderDist <= 51) {
      blendPixel(rgba, idx, 242, 242, 240, 0.04);
    }

    // Crisp Alabaster House Frame (#F5F4F0)
    let minStrokeDist = Infinity;
    for (const [ax, ay, bx, by] of segments) {
      const d = distToSegment(x, y, ax, ay, bx, by);
      if (d < minStrokeDist) minStrokeDist = d;
    }

    if (minStrokeDist <= strokeHalf + feather) {
      const alpha = 1 - smoothstep(strokeHalf - feather, strokeHalf + feather, minStrokeDist);
      blendPixel(rgba, idx, 245, 244, 240, alpha);
    }

    // Warm Amber Hearth Point (#F59E0B)
    const dotDist = Math.hypot(x - dotX, y - dotY);
    if (dotDist <= dotRadius + feather) {
      const alpha = 1 - smoothstep(dotRadius - feather, dotRadius + feather, dotDist);
      blendPixel(rgba, idx, 245, 158, 11, alpha);
    }
  }
}

const outPath = path.resolve(process.cwd(), 'public', 'app-icon.png');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, encodePng(SIZE, SIZE, rgba));
console.log(`Generated ${outPath} (${fs.statSync(outPath).size} bytes)`);
