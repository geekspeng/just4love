// tests/unit/profile-share.test.js —— 分享嘉宾落地为「嘉宾名片」紧凑卡片
// 分享链接带 mode=card：落地页与遇见列表页一致，只展示 compact 资料卡；
// 点击名片卡直接进入完整嘉宾详情。分享标题为「xx 的嘉宾名片」。
const fs = require('fs');
const path = require('path');

jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(),
  clearLogin: jest.fn(),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const WXML = read('miniprogram/pages/profile-detail/profile-detail.wxml');

let pageConfig;

beforeAll(() => {
  global.Page = (cfg) => { pageConfig = cfg; };
  global.wx = {
    navigateTo: jest.fn(),
    setNavigationBarTitle: jest.fn(),
    showToast: jest.fn(),
  };
  jest.isolateModules(() => {
    require('../../miniprogram/pages/profile-detail/profile-detail.js');
  });
});

function makeCtx() {
  const ctx = {
    data: JSON.parse(JSON.stringify(pageConfig.data)),
    setData(patch) { Object.assign(this.data, patch); },
  };
  for (const key of Object.keys(pageConfig)) {
    if (typeof pageConfig[key] === 'function') ctx[key] = pageConfig[key];
  }
  return ctx;
}

describe('分享嘉宾：落地嘉宾名片页', () => {
  test('onShareAppMessage 指向 mode=card 的嘉宾名片，标题为嘉宾名片', () => {
    const ctx = makeCtx();
    ctx.setData({
      profileId: 'seedprofile01',
      profile: { basic: { nickname: '林晚晴' } },
    });
    const share = pageConfig.onShareAppMessage.call(ctx);
    expect(share.title).toBe('林晚晴 的嘉宾名片');
    expect(share.path).toBe('/pages/profile-detail/profile-detail?id=seedprofile01&mode=card');
    expect(share.imageUrl).toBeUndefined(); // 封面未生成时不带空 imageUrl
  });

  test('分享封面已生成时 onShareAppMessage 返回 imageUrl，避免默认截图为空', () => {
    const ctx = makeCtx();
    ctx.setData({
      profileId: 'seedprofile01',
      profile: { basic: { nickname: '林晚晴' } },
      shareImage: '/tmp/share-cover.png',
    });
    const share = pageConfig.onShareAppMessage.call(ctx);
    expect(share.imageUrl).toBe('/tmp/share-cover.png');
  });

  test('onReady 触发名片封面生成（模板 canvas 就绪后写入 shareImage）', async () => {
    const ctx = makeCtx();
    ctx.setData({
      profileId: 'seedprofile01',
      profile: { basic: { nickname: '林晚晴' } },
    });
    expect(typeof pageConfig.onReady).toBe('function');
    const prev = { ...wx };
    let execCallback;
    const drawingCtx = {
      scale() {},
      fillRect() {},
      save() {},
      restore() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      arcTo() {},
      clip() {},
      fill() {},
      stroke() {},
      fillText() {},
      drawImage() {},
      measureText: (text) => ({ width: String(text).length * 10 }),
    };
    const canvas = { width: 0, height: 0, getContext: () => drawingCtx, createImage: () => ({}) };
    wx.createSelectorQuery = () => ({
      in() {
        return {
          select() {
            return {
              fields() {
                return {
                  exec(cb) { execCallback = () => cb([{ node: canvas }]); },
                };
              },
            };
          },
        };
      },
    });
    wx.canvasToTempFilePath = ({ success }) => success({ tempFilePath: '/tmp/share-cover.png' });

    pageConfig.onReady.call(ctx);
    expect(execCallback).toBeDefined();
    execCallback();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ctx.data.shareImage).toBe('/tmp/share-cover.png');

    Object.assign(wx, prev);
  });

  test('以 mode=card 打开：设置 cardMode 并以嘉宾名片为导航标题', async () => {
    callFunction.mockResolvedValue({ profile: { _id: 'seedprofile01', basic: { nickname: '林晚晴' } } });
    const ctx = makeCtx();
    await pageConfig.onLoad.call(ctx, { id: 'seedprofile01', mode: 'card' });
    expect(ctx.data.cardMode).toBe(true);
    expect(ctx.data.profileId).toBe('seedprofile01');
    expect(wx.setNavigationBarTitle).toHaveBeenCalledWith({ title: '嘉宾名片' });
    expect(callFunction).toHaveBeenCalledWith('getProfileDetail', { profileId: 'seedprofile01' });
    expect(ctx.data.profile.basic.nickname).toBe('林晚晴');
  });

  test('普通详情打开不进入 cardMode', async () => {
    callFunction.mockResolvedValue({ profile: { _id: 'seedprofile01', basic: { nickname: '林晚晴' } } });
    const ctx = makeCtx();
    await pageConfig.onLoad.call(ctx, { id: 'seedprofile01' });
    expect(ctx.data.cardMode).toBe(false);
  });

  test('点击名片卡：直接导航到完整嘉宾详情（不带 mode=card）', () => {
    const ctx = makeCtx();
    ctx.setData({ profileId: 'seedprofile01' });
    pageConfig.onOpenDetail.call(ctx);
    expect(wx.navigateTo).toHaveBeenCalledWith({
      url: '/pages/profile-detail/profile-detail?id=seedprofile01',
    });
  });

  test('模板 cardMode 仅渲染列表同款紧凑资料卡，无提示与查看完整资料按钮', () => {
    const normal = WXML.match(/<block wx:elif="\{\{profile\}\}">([\s\S]*)<\/block>\s*<\/view>\s*$/);
    expect(normal).not.toBeNull();
    const body = normal[1];
    const cardStart = body.indexOf('<block wx:if="{{cardMode}}">');
    const elseStart = body.indexOf('<block wx:else>');
    expect(cardStart).toBeGreaterThanOrEqual(0);
    expect(elseStart).toBeGreaterThan(cardStart);
    const cardBlock = body.slice(cardStart, elseStart);
    expect(cardBlock).toMatch(/<profile-card[\s\S]*compact="\{\{true\}\}"/);
    expect(cardBlock).toMatch(/bind:tap="onOpenDetail"/);
    expect(cardBlock).not.toMatch(/查看完整资料|分享名片仅展示基础资料|detail__card-tip|detail__card-actions/);
    const detailBlock = body.slice(elseStart);
    expect(detailBlock).toMatch(/detail__actions/);
  });

  test('cardMode 下容器追加 detail--card，去掉底部固定操作栏留白', () => {
    expect(WXML).toMatch(/class="container detail \{\{cardMode \? 'detail--card' : ''\}\}"/);
    const WXSS = read('miniprogram/pages/profile-detail/profile-detail.wxss');
    expect(WXSS).toMatch(/\.detail--card\s*\{[^}]*padding-bottom:/);
  });
});
