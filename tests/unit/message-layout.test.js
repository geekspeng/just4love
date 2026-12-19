// tests/unit/message-layout.test.js —— 消息页授权操作行布局守卫
// TDesign t-button 内部原生 button 默认宽 184px；若不重置 width，授权请求行的
// 「同意/拒绝」两个按钮会把 flex:1 的正文挤到 0 宽（逐字竖排）并溢出卡片。
const fs = require('fs');
const path = require('path');

const WXML = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/message/message.wxml'),
  'utf8'
);
const WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/message/message.wxss'),
  'utf8'
);

function rule(selector) {
  const m = WXSS.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('缺少规则: ' + selector);
  return m[1];
}

describe('消息页授权操作行布局', () => {
  test('同意/拒绝按钮通过 custom-style 重置原生 button 固定宽度', () => {
    const buttons = WXML.match(/<t-button[^>]*data-action="(?:approve|reject)"[^>]*>/g) || [];
    expect(buttons).toHaveLength(2);
    for (const btn of buttons) {
      expect(btn).toMatch(/custom-style="[^"]*width:\s*auto;[^"]*min-width:\s*0;[^"]*"/);
    }
  });

  test('操作行不参与收缩，避免挤压正文', () => {
    const actions = rule('.message__actions');
    expect(actions).toMatch(/flex-shrink:\s*0;/);
    expect(actions).toMatch(/margin-left:\s*\d+rpx;/);
  });
});
