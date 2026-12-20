// tests/unit/last-row-divider.test.js —— 卡片内最后一行不应再有底部分隔线
// 被卡片大圆角边框包裹时，末行底部的横线会形成多余的一道线；这里锁住各页末行去线处理。
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');
}

describe('卡片末行不重复显示分隔线', () => {
  test('设置页：t-cell 菜单最后一项关闭 bordered', () => {
    const wxml = read('miniprogram/pages/settings/settings.wxml');
    const cell = wxml.match(/<t-cell\s+wx:for="\{\{menus\}\}"[\s\S]*?\/>/);
    expect(cell).not.toBeNull();
    expect(cell[0]).toMatch(/bordered="\{\{index < menus\.length - 1\}\}"/);
  });

  test('资料编辑页：吸烟/喝酒/打牌卡片最后一项关闭 bordered', () => {
    const wxml = read('miniprogram/pages/profile-edit/profile-edit.wxml');
    const cell = wxml.match(/<t-cell title="打牌"[\s\S]*?\/>/);
    expect(cell).not.toBeNull();
    expect(cell[0]).toMatch(/bordered="\{\{false\}\}"/);
  });

  test('资料编辑页：个性签名行后即使有锁定提示也不显示底部分隔线', () => {
    const wxml = read('miniprogram/pages/profile-edit/profile-edit.wxml');
    const wxss = read('miniprogram/pages/profile-edit/profile-edit.wxss');
    expect(wxml).toMatch(/<view class="edit__row edit__row--last">\s*<text class="edit__label">个性签名<\/text>/);
    expect(wxss).toMatch(/\.edit__row--last\s*\{[^}]*border-bottom:\s*none;/);
  });

  test('自定义卡片列表保留已有的末行去线规则', () => {
    const mine = read('miniprogram/pages/mine/mine.wxss');
    const album = read('miniprogram/pages/album-edit/album-edit.wxss');
    const card = read('miniprogram/components/profile-card/index.wxss');
    expect(mine).toMatch(/\.mine__menu:last-child\s*\{[^}]*border-bottom:\s*none;/);
    expect(album).toMatch(/\.album__row:last-child\s*\{[^}]*border-bottom:\s*none;/);
    expect(card).toMatch(/\.pc__story:last-child\s*\{[^}]*border-bottom:\s*none;/);
    expect(card).toMatch(/\.pc__dna-axis:last-child\s*\{[^}]*border-bottom:\s*none;/);
  });
});
