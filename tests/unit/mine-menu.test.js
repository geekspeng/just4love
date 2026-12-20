// tests/unit/mine-menu.test.js —— 「我的」页分组菜单与互动入口（谁看过我/喜欢我的）
// 互动入口从消息页迁到「我的」，并按组渲染（互动 / 我的资料 / 认证与服务 / 其他）；
// 管理员在「认证与服务」组追加「管理后台」。消息页不再保留入口。
const fs = require('fs');
const path = require('path');

jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(),
  getCachedUser: jest.fn(),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin, getCachedUser } = require('../../miniprogram/utils/auth.js');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pageConfig;

beforeAll(() => {
  global.Page = (cfg) => { pageConfig = cfg; };
  global.wx = {
    navigateTo: jest.fn(),
    showToast: jest.fn(),
    setNavigationBarTitle: jest.fn(),
  };
  jest.isolateModules(() => {
    require('../../miniprogram/pages/mine/mine.js');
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

describe('pages/mine 分组菜单', () => {
  test('普通用户：三组四区块按顺序，互动入口在首位', () => {
    expect(pageConfig.data.menuGroups.map((g) => g.title)).toEqual([
      '互动', '我的资料', '认证与服务', '其他',
    ]);
    expect(pageConfig.data.menuGroups.map((g) => g.menus.map((m) => m.id))).toEqual([
      ['view', 'like', 'liked', 'passed'],
      ['edit', 'album', 'story', 'tags', 'preview', 'dna'],
      ['verify', 'group'],
      ['settings'],
    ]);
    expect(pageConfig.data.menuGroups[0].menus.map((m) => m.label)).toEqual([
      '谁看过我', '喜欢我的', '我心动的', '我无感的',
    ]);
    // 扁平 menus 与分组展平顺序一致，供既有测试/页面兼容消费
    expect(pageConfig.data.menus.map((m) => m.id)).toEqual([
      'view', 'like', 'liked', 'passed', 'edit', 'album', 'story', 'tags', 'preview', 'dna', 'verify', 'group', 'settings',
    ]);
  });

  test('admin：「管理后台」仅管理员出现在认证与服务组内', async () => {
    const admin = { role: 'admin', guestNo: 'J0042' };
    getCachedUser.mockReturnValue(admin);
    ensureLogin.mockResolvedValue(admin);
    callFunction.mockResolvedValue({ profile: { basic: {} } });
    const ctx = makeCtx();
    await pageConfig.onShow.call(ctx);
    const groups = ctx.data.menuGroups.map((g) => g.menus.map((m) => m.id));
    expect(groups[2]).toEqual(['verify', 'group', 'admin']);
    expect(ctx.data.menus.map((m) => m.id)).toEqual([
      'view', 'like', 'liked', 'passed', 'edit', 'album', 'story', 'tags', 'preview', 'dna', 'verify', 'group', 'admin', 'settings',
    ]);
  });

  test('谁看过我/喜欢我的/我心动的/我无感的均分发到 interaction-list 对应 type', () => {
    for (const type of ['view', 'like', 'liked', 'passed']) {
      wx.navigateTo.mockClear();
      pageConfig.onTapMenu.call(makeCtx(), { currentTarget: { dataset: { id: type } } });
      expect(wx.navigateTo).toHaveBeenCalledWith({
        url: '/pages/interaction-list/interaction-list?type=' + type,
      });
    }
  });

  test('模板按 menuGroups 分组渲染，消息页不再保留互动入口', () => {
    const mineWxml = read('miniprogram/pages/mine/mine.wxml');
    expect(mineWxml).toMatch(/wx:for="\{\{menuGroups\}\}"/);
    expect(mineWxml).toMatch(/wx:for="\{\{group\.menus\}\}"/);
    expect(mineWxml).toMatch(/\{\{group\.title\}\}/);

    const messageWxml = read('miniprogram/pages/message/message.wxml');
    const messageJs = read('miniprogram/pages/message/message.js');
    expect(messageWxml).not.toMatch(/谁看过我|喜欢我的|onOpenInteractions|message__entries/);
    expect(messageJs).not.toMatch(/onOpenInteractions|message__entries/);
  });
});
