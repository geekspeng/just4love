// tests/unit/detail-layout.test.js —— 详情页底部操作栏布局守卫
// TDesign t-button 内部原生 button 默认宽 184px；详情页三个操作按钮需 block + 宽度重置，
// 否则在等宽 flex 布局中互相挤压/溢出；操作栏固定底部并给内容留出安全区。
const fs = require('fs');
const path = require('path');

const WXML = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/profile-detail/profile-detail.wxml'),
  'utf8'
);
const WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/profile-detail/profile-detail.wxss'),
  'utf8'
);

function rule(selector) {
  const m = WXSS.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('缺少规则: ' + selector);
  return m[1];
}

describe('详情页底部操作栏布局', () => {
  test('无感/聊天/心动按钮等宽铺满并重置原生 button 固定宽度', () => {
    const block = WXML.match(/<view class="detail__actions"[\s\S]*?<\/view>/);
    expect(block).not.toBeNull();
    const buttons = block[0].match(/<t-button[\s>][\s\S]*?<\/t-button>/g) || block[0].match(/<t-button[\s>][^>]*\/>/g) || [];
    expect(buttons).toHaveLength(3);
    for (const btn of buttons) {
      expect(btn).toMatch(/\bblock\b/);
      expect(btn).toMatch(/custom-style="[^"]*width:\s*100%;[^"]*min-width:\s*0;[^"]*"/);
    }
  });

  test('操作栏固定底部，容器为内容预留底部空间', () => {
    const actions = rule('.detail__actions');
    expect(actions).toMatch(/position:\s*fixed;/);
    expect(actions).toMatch(/bottom:\s*0;/);
    expect(rule('.detail')).toMatch(/padding-bottom:/);
  });
});
