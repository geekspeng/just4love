// tests/unit/theme-tokens.test.js —— 主题色令牌守卫
// 主色必须与 tabBar 选中色一致，且对白色正文/浅色底满足 WCAG AA；
// 自定义 WXSS/JS 不再残留旧的珊瑚粉硬编码（TDesign vendor 除外）。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const APP_WXSS = fs.readFileSync(path.join(ROOT, 'miniprogram/app.wxss'), 'utf8');
const APP_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'miniprogram/app.json'), 'utf8'));

function token(name) {
  const m = APP_WXSS.match(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})'));
  expect(m).toBeTruthy();
  return m[1].toUpperCase();
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('主题令牌：主色与 tabBar 选中色/页面底色一致，且满足 AA 对比度', () => {
  const primary = token('color-primary');
  const light = token('color-primary-light');
  const bg = token('color-bg');
  expect(APP_JSON.tabBar.selectedColor.toUpperCase()).toBe(primary);
  expect(APP_JSON.window.backgroundColor.toUpperCase()).toBe(bg);
  expect(contrast(primary, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  expect(contrast(primary, light)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(primary, bg)).toBeGreaterThanOrEqual(4.5);
});

test('TDesign 禁用态品牌色映射到暖色主题，避免主按钮 loading/disabled 回退默认蓝色', () => {
  const m = APP_WXSS.match(/--td-brand-color-disabled:\s*(#[0-9a-fA-F]{6})/);
  expect(m).toBeTruthy();
  expect(m[1].toUpperCase()).not.toBe('#B5C7FF');
  expect(luminance(m[1])).toBeGreaterThan(luminance(token('color-primary')));
  expect(APP_WXSS).not.toMatch(/--td-brand-color-disabled:\s*var\(--td-primary-color-3\)/);
});

test('自定义样式不再硬编码旧珊瑚粉主题色（TDesign vendor 除外）', () => {
  const oldPattern = /#ff5a5f|#ff7e87|#ff8d96|#ff8a65|#fff1f2|#fff0f1|#ffe9eb|#ffe4e6|#fff5f5|#fff7f8|#fff8f8|#fffafa|rgba\(\s*255\s*,\s*90\s*,\s*95/i;
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'miniprogram_npm' || entry.name === 'assets') continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (/\.(wxss|js|json)$/.test(entry.name)) files.push(abs);
    }
  }
  walk(path.join(ROOT, 'miniprogram'));
  const hits = files.flatMap((file) => {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    return lines.flatMap((line, i) => {
      const m = line.match(oldPattern);
      return m ? [path.relative(ROOT, file) + ':' + (i + 1) + ': ' + m[0]] : [];
    });
  });
  expect(hits).toEqual([]);
});
