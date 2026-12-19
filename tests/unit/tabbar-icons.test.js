// tests/unit/tabbar-icons.test.js —— tabBar 图标资源守卫
// 校验 app.json 引用的 6 张图标：存在、81×81 RGBA、≤40KB、主题色正确、有抗锯齿软边，
// 且可由纯 Node 脚本逐字节复现（防止手改二进制或重新引入第三方依赖）。
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const ASSET_DIR = path.join(ROOT, 'miniprogram/assets/tabbar');
const APP_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'miniprogram/app.json'), 'utf8'));

function decodePng(file) {
  const buf = fs.readFileSync(file);
  expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
  let off = 8;
  let ihdr;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = {
        w: data.readUInt32BE(0), h: data.readUInt32BE(4),
        bitDepth: data[8], colorType: data[9], interlace: data[12],
      };
    }
    if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  return { ihdr, raw: zlib.inflateSync(Buffer.concat(idat)), bytes: buf.length };
}

function visiblePixels({ ihdr, raw }) {
  // 生成器统一写 filter=0 的 RGBA 扫描行
  const rowLen = ihdr.w * 4 + 1;
  const pixels = [];
  for (let y = 0; y < ihdr.h; y++) {
    const rowStart = y * rowLen;
    expect(raw[rowStart]).toBe(0);
    for (let x = 0; x < ihdr.w; x++) {
      const i = rowStart + 1 + x * 4;
      const a = raw[i + 3];
      if (a > 0) pixels.push([raw[i], raw[i + 1], raw[i + 2], a]);
    }
  }
  return pixels;
}

function dominantRgb(pixels) {
  const counts = new Map();
  for (const [r, g, b, a] of pixels) {
    if (a < 200) continue;
    const k = r + ',' + g + ',' + b;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  expect(counts.size).toBeGreaterThan(0);
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
}

describe('tabBar 图标资源', () => {
  test('app.json 引用的 6 张图标存在且为 81×81 RGBA，≤40KB', () => {
    const paths = new Set();
    for (const tab of APP_JSON.tabBar.list) {
      paths.add(tab.iconPath);
      paths.add(tab.selectedIconPath);
    }
    expect(paths.size).toBe(6);
    for (const rel of paths) {
      const abs = path.join(ROOT, 'miniprogram', rel);
      expect(fs.existsSync(abs)).toBe(true);
      const png = decodePng(abs);
      expect(png.ihdr).toMatchObject({ w: 81, h: 81, bitDepth: 8, colorType: 6, interlace: 0 });
      expect(png.bytes).toBeLessThanOrEqual(40 * 1024);
      expect(visiblePixels(png).length).toBeGreaterThan(500);
    }
  });

  test('默认灰 #999999 / 选中主题粉 #FF5A5F，且有抗锯齿软边', () => {
    for (const tab of APP_JSON.tabBar.list) {
      const def = decodePng(path.join(ROOT, 'miniprogram', tab.iconPath));
      const act = decodePng(path.join(ROOT, 'miniprogram', tab.selectedIconPath));
      expect(dominantRgb(visiblePixels(def))).toBe('153,153,153');
      expect(dominantRgb(visiblePixels(act))).toBe('255,90,95');
      // 超采样生成：存在半透明边缘像素（非硬边二值 alpha）
      const soft = visiblePixels(act).filter(([, , , a]) => a > 0 && a < 250);
      expect(soft.length).toBeGreaterThan(20);
    }
  });

  test('生成脚本可逐字节复现已提交图标（纯 Node，无第三方依赖）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tabbar-icons-'));
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'scripts/gen-tabbar-icons.js'), '--out', tmp], { stdio: 'pipe' });
      for (const name of ['recommend', 'recommend-active', 'message', 'message-active', 'mine', 'mine-active']) {
        const generated = fs.readFileSync(path.join(tmp, name + '.png'));
        const committed = fs.readFileSync(path.join(ASSET_DIR, name + '.png'));
        expect(generated.equals(committed)).toBe(true);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
