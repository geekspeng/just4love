// tests/unit/filter-panel-layout.test.js —— 筛选面板下拉浮层与遮蔽层布局守卫
// 点击筛选条后：全屏遮蔽层拦住列表点击（点外部关闭筛选），浮层位于遮蔽层之上；
// 浮层内筛选内容可滚动，操作栏固定在浮层底部，避免「应用筛选/重置」被遮挡。
const fs = require('fs');
const path = require('path');

const WXML = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/components/filter-panel/index.wxml'),
  'utf8'
);
const WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/components/filter-panel/index.wxss'),
  'utf8'
);
const RECOMMEND_WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/recommend/recommend.wxss'),
  'utf8'
);

function rule(selector) {
  const m = WXSS.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('缺少规则: ' + selector);
  return m[1];
}

describe('filter-panel 下拉浮层与遮蔽层布局', () => {
  test('展开态渲染全屏遮蔽层，点击遮蔽层关闭筛选，不使用底部弹层/scroll-view', () => {
    expect(WXML).not.toMatch(/fp__sheet/);
    expect(WXML).not.toMatch(/<scroll-view/);
    expect(WXML).not.toMatch(/onPreventScroll/);
    const mask = WXML.match(/<view\b[^>]*class="fp__mask"[^>]*>/);
    expect(mask).not.toBeNull();
    expect(mask[0]).toMatch(/wx:if="\{\{expanded\}\}"/);
    expect(mask[0]).toMatch(/catchtap="onMaskTap"/);
    expect(mask[0]).toMatch(/catchtouchmove="onMaskTouchMove"/);
    expect(WXML).toMatch(/<view class="[^"]*fp__dropdown[^"]*" wx:if="\{\{expanded\}\}">/);
  });

  test('浮层承载内容区与操作栏，重置 / 应用筛选在内容区之后', () => {
    const dropdownStart = WXML.indexOf('fp__dropdown');
    const bodyStart = WXML.indexOf('<view class="fp__body">');
    const actionsStart = WXML.indexOf('<view class="fp__actions">');
    const pickerStart = WXML.indexOf('<t-picker');
    expect(dropdownStart).toBeGreaterThan(-1);
    expect(bodyStart).toBeGreaterThan(dropdownStart);
    expect(actionsStart).toBeGreaterThan(bodyStart);
    expect(pickerStart).toBeGreaterThan(actionsStart);
    expect(WXML.slice(bodyStart, actionsStart)).toContain('selStoryTopic');
    expect(WXML).not.toContain('selStoryType');
    expect(WXML).not.toContain('故事类型');
    const actions = WXML.slice(actionsStart, pickerStart).match(/<view class="fp__actions">([\s\S]*?)<\/view>/);
    expect(actions).not.toBeNull();
    expect(actions[1]).toMatch(/bind:tap="onReset"[^>]*>重置/);
    expect(actions[1]).toMatch(/bind:tap="onApply"[^>]*>应用筛选/);
  });

  test('遮蔽层全屏固定并位于列表之上，筛选条与浮层在遮蔽层之上保持可点', () => {
    expect(WXSS).not.toMatch(/\.fp__sheet/);
    const root = rule('.fp');
    expect(root).toMatch(/position:\s*relative;/);
    const mask = rule('.fp__mask');
    expect(mask).toMatch(/position:\s*fixed;/);
    expect(mask).toMatch(/top:\s*0;/);
    expect(mask).toMatch(/left:\s*0;/);
    expect(mask).toMatch(/right:\s*0;/);
    expect(mask).toMatch(/bottom:\s*0;/);
    expect(mask).toMatch(/z-index:\s*\d+;/);
    expect(mask).toMatch(/background:\s*rgba\(/);
    const maskZ = Number(mask.match(/z-index:\s*(\d+);/)[1]);
    const dropdown = rule('.fp__dropdown');
    expect(dropdown).toMatch(/position:\s*absolute;/);
    expect(dropdown).toMatch(/top:\s*100%;/);
    expect(dropdown).toMatch(/left:\s*0;/);
    expect(dropdown).toMatch(/right:\s*0;/);
    expect(Number(dropdown.match(/z-index:\s*(\d+);/)[1])).toBeGreaterThan(maskZ);
    expect(dropdown).toMatch(/max-height:\s*\d+vh;/);
    expect(dropdown).toMatch(/display:\s*flex;/);
    expect(dropdown).toMatch(/flex-direction:\s*column;/);
    const bar = rule('.fp__bar');
    expect(bar).toMatch(/position:\s*relative;/);
    expect(Number(bar.match(/z-index:\s*(\d+);/)[1])).toBeGreaterThan(maskZ);
    expect(bar).toMatch(/background:\s*#ffffff;/);
    const body = rule('.fp__body');
    expect(body).toMatch(/flex:\s*1;/);
    expect(body).toMatch(/min-height:\s*0;/);
    expect(body).toMatch(/overflow-y:\s*auto;/);
    const actions = rule('.fp__actions');
    expect(actions).toMatch(/flex-shrink:\s*0;/);
    expect(actions).toMatch(/border-top:/);
    expect(actions).not.toMatch(/position:\s*fixed;/);
  });

  test('遇见页筛选吸顶固定，滚动列表时不随内容滚走且遮住下方卡片', () => {
    const host = RECOMMEND_WXSS.match(/\.recommend__filter\s*\{([^}]*)\}/);
    expect(host).not.toBeNull();
    expect(host[1]).toMatch(/position:\s*sticky;/);
    expect(host[1]).toMatch(/top:\s*0;/);
    expect(host[1]).toMatch(/z-index:\s*\d+;/);
    expect(host[1]).toMatch(/background:/);
    // 全宽不透明底栏覆盖列表滚动缝隙，顶部内边距避免卡片贴住导航栏
    expect(host[1]).toMatch(/margin:\s*0\s+-24rpx\s+0;/);
    expect(host[1]).toMatch(/padding:\s*24rpx\s+24rpx;/);
    expect(RECOMMEND_WXSS).toMatch(/\.recommend\s*\{[^}]*padding-top:\s*0;/);
  });

  test('筛选面板字号统一：标签与选项一致，TDesign chip/tag/按钮按统一字号覆盖', () => {
    expect(rule('.fp__bar-reset')).toMatch(/font-size:\s*26rpx;/);
    expect(rule('.fp__label')).toMatch(/font-size:\s*26rpx;/);
    expect(rule('.fp__picker')).toMatch(/font-size:\s*26rpx;/);
    expect(rule('.fp__dash')).toMatch(/font-size:\s*26rpx;/);
    const root = rule('.fp');
    expect(root).toMatch(/--td-tag-medium-font:[^;]*26rpx/);
    expect(root).toMatch(/--td-button-medium-font:[^;]*28rpx/);
    // 明确使用 medium 尺寸，避免 TDesign 默认值变化导致字号覆盖失效
    expect(WXML).toMatch(/<t-check-tag[^>]*\bsize="medium"/);
    expect(WXML).toMatch(/<t-tag[^>]*\bsize="medium"/);
    expect(WXML).toMatch(/<t-button[^>]*\bsize="medium"/);
  });
});
