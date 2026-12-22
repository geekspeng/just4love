// tests/unit/profile-card-layout.test.js —— 遇见列表紧凑卡片「已心动」标识布局守卫
// 「已心动」不再和实名/匹配度挤在标题行，而是作为独立高亮标识放在卡片左上角。
const fs = require('fs');
const path = require('path');

const WXML = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/components/profile-card/index.wxml'),
  'utf8'
);
const WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/components/profile-card/index.wxss'),
  'utf8'
);

function rule(selector) {
  const m = WXSS.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('缺少规则: ' + selector);
  return m[1];
}

describe('profile-card 紧凑卡片「已心动」左上角标识', () => {
  test('标识独立于标题行，位于紧凑卡片内容最前（左上角）', () => {
    const compactStart = WXML.indexOf('{{compact}}');
    const compactEnd = WXML.indexOf('<view wx:else');
    const compact = WXML.slice(compactStart, compactEnd);
    const cornerPos = compact.indexOf('<view wx:if="{{liked}}" class="pcc__liked-corner"');
    const topPos = compact.indexOf('pcc__top');
    const titleRowStart = compact.indexOf('pcc__title-row');
    const titleRowEnd = compact.indexOf('</view>', titleRowStart);
    expect(cornerPos).toBeGreaterThan(-1);
    expect(cornerPos).toBeLessThan(topPos);
    expect(compact.slice(titleRowStart, titleRowEnd)).not.toContain('已心动');
    expect(compact.slice(titleRowStart, titleRowEnd)).not.toContain('pcc__badge--liked');
    const corner = compact.slice(cornerPos, topPos);
    expect(corner).toContain('已心动');
  });

  test('左上角标识使用高对比实心主题色与较大字号，视觉上比原勋章更醒目', () => {
    const corner = rule('.pcc__liked-corner');
    expect(corner).toMatch(/display:\s*inline-flex;/);
    expect(corner).toMatch(/background:\s*linear-gradient\([^;]*var\(--color-primary/);
    expect(corner).toMatch(/color:\s*#ffffff;/);
    expect(corner).toMatch(/font-size:\s*(2[4-9]|[3-9]\d)rpx;/);
    expect(corner).toMatch(/font-weight:\s*(600|700|bold);/);
    expect(corner).toMatch(/border-radius:\s*999rpx;/);
    expect(corner).toMatch(/margin-bottom:\s*\d+rpx;/);
    expect(WXSS).not.toMatch(/\.pcc__badge--liked\s*\{/);
  });
});
