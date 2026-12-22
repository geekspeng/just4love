// tests/unit/simple-pages.test.js —— 静态页/二维码页/资料预览页/设置页/启动入口
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(),
  clearLogin: jest.fn(),
  getCachedUser: jest.fn(),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin, clearLogin, getCachedUser } = require('../../miniprogram/utils/auth.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

afterEach(() => {
  jest.clearAllMocks();
});

describe('pages/agreement', () => {
  let agreement;
  beforeAll(() => {
    [agreement] = capturePages(['../../miniprogram/pages/agreement/agreement.js']);
  });
  beforeEach(() => {
    global.wx = { setNavigationBarTitle: jest.fn() };
  });

  test('按 type 展示四种文案并设置标题', () => {
    for (const [type, title] of [['user', '用户协议'], ['privacy', '隐私政策'], ['help', '帮助'], ['about', '关于遇见爱']]) {
      const ctx = bindConfig(agreement);
      agreement.onLoad.call(ctx, { type });
      expect(ctx.data.doc.title).toBe(title);
      expect(ctx.data.doc.paragraphs.length).toBeGreaterThan(0);
      expect(wx.setNavigationBarTitle).toHaveBeenLastCalledWith({ title });
    }
  });

  test('缺省或未知 type 回退用户协议', () => {
    for (const query of [undefined, {}, { type: 'unknown' }]) {
      const ctx = bindConfig(agreement);
      agreement.onLoad.call(ctx, query);
      expect(ctx.data.doc.title).toBe('用户协议');
    }
  });
});

describe('pages/group-qrcode', () => {
  let page;
  beforeAll(() => {
    [page] = capturePages(['../../miniprogram/pages/group-qrcode/group-qrcode.js']);
  });
  beforeEach(() => {
    global.wx = {
      previewImage: jest.fn((o) => o.fail && o.fail()),
      navigateTo: jest.fn((o) => o.fail && o.fail()),
    };
  });

  test('未登录或普通用户不可见且不请求二维码', async () => {
    for (const user of [null, { role: 'normal' }]) {
      ensureLogin.mockResolvedValueOnce(user);
      callFunction.mockClear();
      const ctx = bindConfig(page);
      await page.onShow.call(ctx);
      expect(ctx.data.verified).toBe(false);
      expect(ctx.data.qrFileID).toBeNull();
      expect(callFunction).not.toHaveBeenCalled();
    }
  });

  test.each(['verified', 'admin'])('%s 用户加载群二维码', async (role) => {
    ensureLogin.mockResolvedValueOnce({ role });
    callFunction.mockResolvedValueOnce({ fileID: 'cloud://qr.png' });
    const ctx = bindConfig(page);
    await page.onShow.call(ctx);
    expect(callFunction).toHaveBeenCalledWith('getGroupQr');
    expect(ctx.data.verified).toBe(true);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.qrFileID).toBe('cloud://qr.png');
  });

  test('getGroupQr 无 fileID 时保持 null', async () => {
    ensureLogin.mockResolvedValueOnce({ role: 'verified' });
    callFunction.mockResolvedValueOnce({});
    const ctx = bindConfig(page);
    await page.onShow.call(ctx);
    expect(ctx.data.qrFileID).toBeNull();
  });

  test('预览与去认证入口：空二维码不预览，非空带 fail 兜底', () => {
    const ctx = bindConfig(page, { qrFileID: null });
    page.onPreviewQr.call(ctx);
    expect(wx.previewImage).not.toHaveBeenCalled();

    ctx.data.qrFileID = 'cloud://qr.png';
    page.onPreviewQr.call(ctx);
    expect(wx.previewImage).toHaveBeenCalledWith(expect.objectContaining({ urls: ['cloud://qr.png'] }));

    page.gotoVerify.call(ctx);
    expect(wx.navigateTo).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/verification/verification' }));
  });
});

describe('pages/profile-preview', () => {
  let page;
  beforeAll(() => {
    [page] = capturePages(['../../miniprogram/pages/profile-preview/profile-preview.js']);
  });
  beforeEach(() => {
    global.wx = { showToast: jest.fn() };
  });

  test('优先展示云端资料，实名标记与详情页同口径（verified/admin）', async () => {
    ensureLogin.mockResolvedValueOnce({ role: 'normal', userId: 'u1' });
    callFunction.mockResolvedValueOnce({
      user: { role: 'verified' },
      profile: { userId: 'u1', basic: { nickname: '阿甲' } },
    });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.profile.basic.nickname).toBe('阿甲');
    expect(ctx.data.verified).toBe(true);
  });

  test('云端未返回 user 时回退本地缓存角色：admin 同样显示已实名', async () => {
    ensureLogin.mockResolvedValueOnce({ role: 'admin', userId: 'u2', nickname: '管理员' });
    callFunction.mockResolvedValueOnce({ profile: { userId: 'u2' } });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.verified).toBe(true);
  });

  test('云端失败时用空模板兜底，普通用户不显示实名', async () => {
    ensureLogin.mockResolvedValueOnce({ role: 'normal', userId: 'u2', nickname: '普通用户' });
    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.profile.userId).toBe('u2');
    expect(ctx.data.verified).toBe(false);
  });

  test('ensureLogin 返回 null 也能渲染空模板', async () => {
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce(null);
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.profile).toBeTruthy();
    expect(ctx.data.verified).toBe(false);
  });

  test('预览态点击申请查看：提示这是预览效果，不发起真实授权', () => {
    const ctx = bindConfig(page);
    page.onPreviewConsent.call(ctx);
    expect(wx.showToast).toHaveBeenCalledWith({
      title: '这是预览效果，他人可在详情页向你申请',
      icon: 'none',
    });
  });
});

describe('pages/settings', () => {
  let page;
  beforeAll(() => {
    [page] = capturePages(['../../miniprogram/pages/settings/settings.js']);
  });
  beforeEach(() => {
    global.wx = {
      navigateTo: jest.fn(),
      showModal: jest.fn(),
      showToast: jest.fn(),
      reLaunch: jest.fn(),
    };
  });

  test('分享配置', () => {
    const ret = page.onShareAppMessage.call(bindConfig(page));
    expect(ret.path).toBe('/pages/recommend/recommend');
    expect(ret.title).toContain('遇见爱');
  });

  test('协议类菜单跳转 agreement 对应 type', () => {
    const ctx = bindConfig(page);
    for (const id of ['help', 'about', 'user', 'privacy']) {
      page.onTapMenu.call(ctx, { currentTarget: { dataset: { id } } });
      expect(wx.navigateTo).toHaveBeenLastCalledWith({ url: '/pages/agreement/agreement?type=' + id });
    }
  });

  test('退出登录：取消不处理，确认清理并回遇见页', () => {
    const ctx = bindConfig(page);
    page.onTapMenu.call(ctx, { currentTarget: { dataset: { id: 'logout' } } });
    const opts = wx.showModal.mock.calls[0][0];
    opts.success({ confirm: false });
    expect(clearLogin).not.toHaveBeenCalled();

    page.onTapMenu.call(ctx, { currentTarget: { dataset: { id: 'logout' } } });
    const opts2 = wx.showModal.mock.calls[1][0];
    opts2.success({ confirm: true });
    expect(clearLogin).toHaveBeenCalled();
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已退出', icon: 'success' });
    expect(wx.reLaunch).toHaveBeenCalledWith({ url: '/pages/recommend/recommend' });
  });

  test('注销账号：确认后成功/失败均退出并跳转，取消不调用云函数', async () => {
    const ctx = bindConfig(page);
    page.onTapMenu.call(ctx, { currentTarget: { dataset: { id: 'delete' } } });
    await wx.showModal.mock.calls[0][0].success({ confirm: false });
    expect(callFunction).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ deleted: true });
    page.onTapMenu.call(ctx, { currentTarget: { dataset: { id: 'delete' } } });
    await wx.showModal.mock.calls[1][0].success({ confirm: true });
    expect(callFunction).toHaveBeenCalledWith('deleteAccount');
    expect(clearLogin).toHaveBeenCalled();
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已注销', icon: 'success' });
    expect(wx.reLaunch).toHaveBeenCalledWith({ url: '/pages/recommend/recommend' });

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    page.onTapMenu.call(ctx, { currentTarget: { dataset: { id: 'delete' } } });
    await wx.showModal.mock.calls[2][0].success({ confirm: true });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已退出（注销未完成，可重试）', icon: 'none' });
  });

  test('未识别的菜单项不触发任何动作', () => {
    page.onTapMenu.call(bindConfig(page), { currentTarget: { dataset: { id: 'nope' } } });
    expect(wx.navigateTo).not.toHaveBeenCalled();
    expect(wx.showModal).not.toHaveBeenCalled();
  });
});

describe('app.js', () => {
  function loadApp() {
    let app;
    const previous = global.App;
    global.App = (cfg) => { app = cfg; };
    try {
      jest.isolateModules(() => {
        require('../../miniprogram/app.js');
      });
    } finally {
      global.App = previous;
    }
    return app;
  }

  test('已缓存用户先恢复，后台登录刷新并标记登录完成', async () => {
    global.wx = { cloud: { init: jest.fn() } };
    getCachedUser.mockReturnValueOnce({ userId: 'cached' });
    ensureLogin.mockResolvedValueOnce({ userId: 'fresh' });
    const app = loadApp();
    app.onLaunch.call(app);
    expect(app.globalData.user.userId).toBe('cached');
    expect(wx.cloud.init).toHaveBeenCalledWith(expect.objectContaining({ env: expect.any(String), traceUser: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(app.globalData.user.userId).toBe('fresh');
    expect(app.globalData.loginReady).toBe(true);
  });

  test('无缓存/登录失败时 loginReady 仍置为 true；基础库不支持 wx.cloud 时告警不崩溃', async () => {
    global.wx = {};
    getCachedUser.mockReturnValueOnce(null);
    ensureLogin.mockResolvedValueOnce(null);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const app = loadApp();
    app.onLaunch.call(app);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('wx.cloud'));
    await Promise.resolve();
    await Promise.resolve();
    expect(app.globalData.user).toBeNull();
    expect(app.globalData.loginReady).toBe(true);
    warn.mockRestore();
  });
});
