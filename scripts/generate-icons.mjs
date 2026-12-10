#!/usr/bin/env node
/**
 * Generates the 180×180 apple-touch-icon from the same geometry as icon.svg.
 * No image libraries: the PNG is composed and deflated directly so the asset is
 * reproducible from source in any environment.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const SIZE = 180;
const SS = 4; // supersampling factor for anti-aliasing
const W = SIZE * SS;

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inRoundedSquare(x, y, size, radius) {
  const dx = Math.max(radius - x, 0, x - (size - radius));
  const dy = Math.max(radius - y, 0, y - (size - radius));
  return Math.hypot(dx, dy) <= radius;
}

const marks = [
  [90, 50, 50, 130],
  [90, 50, 130, 130],
  [66, 106, 114, 106],
];
const stroke = 7.5;

const pixels = Buffer.alloc(W * W * 4);

for (let y = 0; y < W; y += 1) {
  for (let x = 0; x < W; x += 1) {
    const u = (x + 0.5) / SS;
    const v = (y + 0.5) / SS;
    const index = (y * W + x) * 4;

    if (!inRoundedSquare(u, v, SIZE, 40)) {
      pixels[index + 3] = 0;
      continue;
    }

    // Deep black with a faint top-light gradient.
    const light = Math.max(0, 1 - v / SIZE) ** 2 * 10;
    let r = 5 + light;
    let g = 5 + light;
    let b = 6 + light * 1.15;

    for (const [ax, ay, bx, by] of marks) {
      const d = distanceToSegment(u, v, ax, ay, bx, by);
      const coverage = Math.max(0, Math.min(1, stroke / 2 + 0.5 - d));
      if (coverage > 0) {
        const shade = 0.72 + 0.28 * (1 - v / SIZE);
        r = r * (1 - coverage) + 242 * shade * coverage;
        g = g * (1 - coverage) + 244 * shade * coverage;
        b = b * (1 - coverage) + 248 * shade * coverage;
      }
    }

    pixels[index] = Math.round(r);
    pixels[index + 1] = Math.round(g);
    pixels[index + 2] = Math.round(b);
    pixels[index + 3] = 255;
  }
}

// Downsample to the final size with a box filter.
const out = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let sy = 0; sy < SS; sy += 1) {
      for (let sx = 0; sx < SS; sx += 1) {
        const i = ((y * SS + sy) * W + (x * SS + sx)) * 4;
        r += pixels[i];
        g += pixels[i + 1];
        b += pixels[i + 2];
        a += pixels[i + 3];
      }
    }
    const count = SS * SS;
    const i = (y * SIZE + x) * 4;
    out[i] = Math.round(r / count);
    out[i + 1] = Math.round(g / count);
    out[i + 2] = Math.round(b / count);
    out[i + 3] = Math.round(a / count);
  }
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 6; // RGBA
header[10] = 0;
header[11] = 0;
header[12] = 0;

const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y += 1) {
  raw[y * (SIZE * 4 + 1)] = 0; // filter: none
  out.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

writeFileSync(new URL('../public/icons/apple-touch-icon.png', import.meta.url), png);
console.log(`apple-touch-icon.png written (${png.length} bytes)`);
