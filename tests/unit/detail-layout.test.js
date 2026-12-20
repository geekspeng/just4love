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

  test('无感/心动各自独立的 loading：只转被点击的那个按钮', () => {
    expect(WXML).not.toMatch(/loading="\{\{interacting\}\}"/);
    expect(WXML).toMatch(/loading="\{\{interacting === 'pass'\}\}"[^>]*bind:tap="onPass"/);
    expect(WXML).toMatch(/loading="\{\{interacting === 'like'\}\}"[^>]*bind:tap="onLike"/);
  });

  test('操作栏固定底部，容器为内容预留底部空间', () => {
    const actions = rule('.detail__actions');
    expect(actions).toMatch(/position:\s*fixed;/);
    expect(actions).toMatch(/bottom:\s*0;/);
    expect(rule('.detail')).toMatch(/padding-bottom:/);
  });
});

describe('详情页隐私信息卡布局', () => {
  test('隐私字段卡与通用卡片同宽，移除 t-cell-group theme=card 的额外外边距', () => {
    const block = WXML.match(/<view class="detail__privacy"[\s\S]*?<\/t-cell-group>/);
    expect(block).not.toBeNull();
    // theme="card" 会叠加 32rpx 左右外边距，导致比其他卡片窄一圈
    expect(block[0]).not.toMatch(/theme="card"/);
    expect(block[0]).toMatch(/class="card detail__privacy-card"/);
    const card = rule('.detail__privacy-card');
    expect(card).toMatch(/padding:\s*0;/);
    expect(card).toMatch(/overflow:\s*hidden;/);
  });
});

describe('详情页恋爱 DNA 合并展示', () => {
  test('恋爱 DNA 概要与分析结果合并到资料卡同一区块，详情页不再重复卡片', () => {
    expect(WXML).not.toMatch(/detail__dna/);
    expect(WXML).toMatch(/<profile-card profile="\{\{profile\}\}" verified="\{\{verified\}\}" dna-axes="\{\{dnaAxes\}\}" \/>/);
    expect(WXSS).not.toMatch(/\.detail__dna/);
    expect(WXML).toMatch(/detail__consent-label text-secondary">隐私信息/);
    expect(WXML).not.toMatch(/detail__consent-label text-secondary">恋爱 DNA 分析结果/);
  });
});

describe('详情页私有信息默认隐藏', () => {
  test('隐私明文仅在对应字段获得同意后渲染，不能仅凭 profile.privacy 展示', () => {
    expect(WXML).toMatch(/<block wx:if="\{\{profile\.privacy && \(consents\.contact === 'approved' \|\| consents\.asset === 'approved'\)\}\}">/);
    const card = WXML.match(/<view class="card detail__privacy-card">[\s\S]*?<\/t-cell-group>/);
    expect(card).not.toBeNull();
    expect(card[0]).toMatch(/wx:if="\{\{profile\.privacy\.contact && consents\.contact === 'approved'\}\}"/);
    expect(card[0]).toMatch(/wx:if="\{\{profile\.privacy\.asset && consents\.asset === 'approved'\}\}"/);
    expect(card[0]).not.toMatch(/profile\.privacy\.contact \|\| self/);
    expect(card[0]).not.toMatch(/profile\.privacy\.asset \|\| self/);
  });

  test('隐私授权收敛为单行单入口：一次申请覆盖联系方式/资产信息/恋爱 DNA 分析结果', () => {
    const rows = WXML.match(/class="detail__consent-row"/g) || [];
    expect(rows).toHaveLength(1);
    expect(WXML).toMatch(/隐私信息/);
    expect(WXML).toContain('联系方式、资产信息与恋爱 DNA 分析结果');
    expect(WXML).toMatch(/bind:tap="onRequestConsent" data-field="all"/);
    expect(WXML).not.toMatch(/data-field="contact"/);
    expect(WXML).not.toMatch(/data-field="asset"/);
    expect(WXML).not.toMatch(/data-field="dna"/);
    expect(WXML).toMatch(/loading="\{\{requesting === 'all'\}\}"/);
  });
});
