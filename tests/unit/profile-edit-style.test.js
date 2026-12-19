// tests/unit/profile-edit-style.test.js —— 资料编辑页排版一致性守卫
// TDesign t-cell 默认行内边距 32rpx、标题/右侧值 32rpx，与页面自定义行（左对齐、28rpx）混排会错位；
// 这里锁定页面级覆盖与自定义行字号，防止后续改动再次出现「字体大小不一致」。
const fs = require('fs');
const path = require('path');

const WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/profile-edit/profile-edit.wxss'),
  'utf8'
);

function rule(selector) {
  const m = WXSS.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('缺少规则: ' + selector);
  return m[1];
}

function fontSizeOf(selector) {
  const m = rule(selector).match(/font-size:\s*([^;]+);/);
  if (!m) throw new Error(selector + ' 缺少 font-size');
  return m[1].trim();
}

describe('资料编辑页排版一致性', () => {
  test('t-cell 覆盖为与自定义行一致的 28rpx 字号与行内边距', () => {
    const page = rule('.edit');
    expect(page).toMatch(/--td-cell-horizontal-padding:\s*0;/);
    expect(page).toMatch(/--td-cell-vertical-padding:\s*22rpx;/);
    expect(page).toMatch(/--td-cell-title-font:\s*28rpx\s*\/\s*44rpx\s+[^;]*sans-serif;/);
    expect(page).toMatch(/--td-cell-note-font-size:\s*28rpx;/);
  });

  test('自定义行标签/输入/文本域统一 28rpx，提示类小字统一 24rpx', () => {
    expect(fontSizeOf('.edit__label')).toBe('28rpx');
    expect(fontSizeOf('.edit__input')).toBe('28rpx');
    expect(fontSizeOf('.edit__textarea')).toBe('28rpx');
    expect(fontSizeOf('.edit__hint')).toBe('24rpx');
    expect(fontSizeOf('.edit__lock')).toBe('24rpx');
    expect(fontSizeOf('.edit__mini-btn')).toBe('24rpx');
  });
});
