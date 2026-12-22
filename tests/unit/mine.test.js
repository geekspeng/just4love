// tests/unit/mine.test.js —— 「我的」页登录态、资料概览、登录引导与菜单分发
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(),
  getCachedUser: jest.fn(),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin, getCachedUser } = require('../../miniprogram/utils/auth.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/mine/mine.js']);
});
beforeEach(() => {
  global.wx = {
    navigateTo: jest.fn(),
    showToast: jest.fn(),
  };
});
afterEach(() => jest.clearAllMocks());

describe('pages/mine', () => {
  test('onShow 先用缓存用户渲染，再用登录结果刷新角色菜单，并拉取资料概览', async () => {
    const cached = { userId: 'u1', role: 'normal', guestNo: 'J1' };
    let resolveLogin;
    const loginPromise = new Promise((r) => { resolveLogin = r; });
    getCachedUser.mockReturnValueOnce(cached);
    ensureLogin.mockReturnValueOnce(loginPromise);
    callFunction.mockResolvedValueOnce({
      profile: { basic: { nickname: '小鱼', signature: '认真生活', avatarFileID: 'cloud://a', avatarThumbFileID: 'cloud://thumb', avatarThumbFileID: 'cloud://thumb' } },
    });
    const ctx = bindConfig(page);
    const p = page.onShow.call(ctx);
    expect(ctx.data.user).toEqual(cached);
    expect(ctx.data.menus.some((m) => m.id === 'admin')).toBe(false);

    resolveLogin({ userId: 'u1', role: 'admin' });
    await p;
    expect(ctx.data.user.role).toBe('admin');
    expect(ctx.data.menuGroups[2].menus.map((m) => m.id)).toEqual(['verify', 'group', 'admin']);
    expect(ctx.data.menus.some((m) => m.id === 'admin')).toBe(true);
    expect(ctx.data.profileSummary).toEqual({
      nickname: '小鱼', signature: '认真生活', avatarFileID: 'cloud://a', avatarThumbFileID: 'cloud://thumb',
    });
  });

  test('onShow 登录失败保持未登录；资料缺字段时概览补空串；无 profile 不覆盖', async () => {
    getCachedUser.mockReturnValueOnce(null);
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce({ profile: { basic: {} } });
    const ctx = bindConfig(page);
    await page.onShow.call(ctx);
    expect(ctx.data.user).toBeNull();
    expect(ctx.data.profileSummary).toEqual({ nickname: '', signature: '', avatarFileID: '', avatarThumbFileID: '' });

    getCachedUser.mockReturnValueOnce(null);
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce({ profile: { user: 'x' } });
    const ctx2 = bindConfig(page);
    await page.onShow.call(ctx2);
    expect(ctx2.data.profileSummary).toBeNull();

    getCachedUser.mockReturnValueOnce(null);
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    await page.onShow.call(ctx2);
    expect(ctx2.data.profileSummary).toBeNull();
  });

  test('onTapProfile 已登录进编辑资料；未登录先提示再静默登录并刷新菜单', async () => {
    let ctx = bindConfig(page, { user: { userId: 'u1', role: 'normal' } });
    page.onTapProfile.call(ctx);
    expect(wx.navigateTo).toHaveBeenCalledWith({ url: '/pages/profile-edit/profile-edit' });

    ensureLogin.mockResolvedValueOnce({ userId: 'u2', role: 'admin' });
    ctx = bindConfig(page, { user: null });
    page.onTapProfile.call(ctx);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '登录中…', icon: 'none' });
    await Promise.resolve();
    expect(ctx.data.user).toEqual({ userId: 'u2', role: 'admin' });
    expect(ctx.data.menus.some((m) => m.id === 'admin')).toBe(true);
    expect(ctx.data.menuGroups[2].menus.map((m) => m.id)).toEqual(['verify', 'group', 'admin']);
  });

  test('onTapProfile 未登录登录失败给出云环境配置提示', async () => {
    ensureLogin.mockResolvedValueOnce(null);
    const ctx = bindConfig(page, { user: null });
    page.onTapProfile.call(ctx);
    await Promise.resolve();
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '登录失败，请检查云环境配置', icon: 'none' });
    expect(ctx.data.user).toBeNull();
  });

  test('所有已接通菜单入口跳转对应页面，未接通入口提示即将上线', () => {
    const wires = {
      edit: '/pages/profile-edit/profile-edit',
      album: '/pages/album-edit/album-edit',
      story: '/pages/story-edit/story-edit',
      tags: '/pages/tags-edit/tags-edit',
      preview: '/pages/profile-preview/profile-preview',
      dna: '/pages/dna/dna',
      verify: '/pages/verification/verification',
      group: '/pages/group-qrcode/group-qrcode',
      admin: '/pages/admin/admin',
      settings: '/pages/settings/settings',
    };
    const ctx = bindConfig(page);
    for (const [id, url] of Object.entries(wires)) {
      page.onTapMenu.call(ctx, { currentTarget: { dataset: { id } } });
      expect(wx.navigateTo).toHaveBeenLastCalledWith({ url });
    }
    page.onTapMenu.call(ctx, { currentTarget: { dataset: { id: 'coming-soon' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '即将上线', icon: 'none' });
  });

  test('「我的」头像优先用缩略图，旧数据回退原图', () => {
    const fs = require('fs');
    const path = require('path');
    const wxml = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/pages/mine/mine.wxml'), 'utf8');
    expect(wxml).toMatch(/profileSummary\.avatarThumbFileID \|\| profileSummary\.avatarFileID/);
  });
});
