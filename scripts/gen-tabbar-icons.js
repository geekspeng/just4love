#!/usr/bin/env node
// scripts/gen-tabbar-icons.js —— 生成 just4love tabBar 图标（6 张 PNG，81×81，透明背景）
//
// 纯 Node 实现（仅内置 zlib），无需 Python/Pillow：4× 超采样绘制后盒式降采样得到抗锯齿软边。
// 三个 tab 各两种状态（默认灰 #999999 / 选中暖陶红 #B05248）：
//   - recommend: 心形（双圆 + 三角）
//   - message:   圆角对话框 + 尾巴 + 三个白点
//   - mine:      人形（头 + 肩）
//
// 用法：node scripts/gen-tabbar-icons.js [--out <dir>]
// 正式设计稿替换时保持文件名不变即可。输出确定性：可被单测逐字节复现校验。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 81;
const SS = 4; // 超采样倍数
const DEFAULT_OUT = path.join(__dirname, '..', 'miniprogram', 'assets', 'tabbar');

const COLOR_DEFAULT = [153, 153, 153]; // #999999
const COLOR_SELECTED = [176, 82, 72]; // #B05248 暖陶红
const COLOR_DOT = [255, 255, 255];

function inCircle(x, y, cx, cy, r) {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function side(p, a, b) {
  return (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
}

function inTriangle(x, y, a, b, c) {
  const p = [x, y];
  const d1 = side(p, a, b);
  const d2 = side(p, b, c);
  const d3 = side(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

const SHAPES = {
  recommend(x, y) {
    return (
      inCircle(x, y, 27.5, 31, 16.5) ||
      inCircle(x, y, 53.5, 31, 16.5) ||
      inTriangle(x, y, [11.5, 38], [69.5, 38], [40.5, 68])
    );
  },
  message(x, y) {
    if (inRoundedRect(x, y, 12, 15, 69, 52, 12)) return true;
    return inTriangle(x, y, [24, 48], [24, 67], [43, 50]);
  },
  mine(x, y) {
    if (inCircle(x, y, 40.5, 28, 13.5)) return true;
    if (y > 67.5) return false;
    // 肩部：椭圆上半（中心 40.5,67.5；rx 25.5；ry 27.5）
    const dx = (x - 40.5) / 25.5;
    const dy = (y - 67.5) / 27.5;
    return dx * dx + dy * dy <= 1;
  },
};

const MESSAGE_DOTS = [
  [27, 33.5],
  [40.5, 33.5],
  [54, 33.5],
];
const DOT_RADIUS = 3.2;

function sampleColor(shape, x, y, color) {
  if (!SHAPES[shape](x, y)) return null;
  if (shape === 'message') {
    for (const [cx, cy] of MESSAGE_DOTS) {
      if (inCircle(x, y, cx, cy, DOT_RADIUS)) return COLOR_DOT;
    }
  }
  return color;
}

function renderRgba(shape, color) {
  const out = Buffer.alloc(SIZE * SIZE * 4);
  for (let py = 0; py < SIZE; py++) {
    for (let px = 0; px < SIZE; px++) {
      let hits = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = px + (sx + 0.5) / SS;
          const y = py + (sy + 0.5) / SS;
          const c = sampleColor(shape, x, y, color);
          if (c) {
            hits += 1;
            sumR += c[0];
            sumG += c[1];
            sumB += c[2];
          }
        }
      }
      const o = (py * SIZE + px) * 4;
      if (hits > 0) {
        out[o] = Math.round(sumR / hits);
        out[o + 1] = Math.round(sumG / hits);
        out[o + 2] = Math.round(sumB / hits);
        out[o + 3] = Math.round((hits * 255) / (SS * SS));
      }
    }
  }
  return out;
}

// --- 最小 PNG 编码器（RGBA8，filter=0） ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function parseOut(args) {
  const idx = args.indexOf('--out');
  if (idx >= 0 && args[idx + 1]) return path.resolve(args[idx + 1]);
  return DEFAULT_OUT;
}

function main() {
  const outDir = parseOut(process.argv.slice(2));
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const shape of Object.keys(SHAPES)) {
    for (const active of [false, true]) {
      const name = shape + (active ? '-active' : '');
      const color = active ? COLOR_SELECTED : COLOR_DEFAULT;
      const png = encodePng(SIZE, SIZE, renderRgba(shape, color));
      const file = path.join(outDir, name + '.png');
      fs.writeFileSync(file, png);
      written.push(name + '.png (' + png.length + 'B)');
    }
  }
  console.log('[tabbar-icons] wrote ' + written.length + ' files -> ' + outDir + '\n  ' + written.join('\n  '));
}

main();
