// tests/unit/interaction-list.test.js —— 互动列表四类入口（谁看过我/喜欢我的/我心动的/我无感的）
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/liked-cache.js', () => ({ clearLiked: jest.fn() }));
jest.mock('../../miniprogram/utils/passed-cache.js', () => ({ clearPassed: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { clearLiked } = require('../../miniprogram/utils/liked-cache.js');
const { clearPassed } = require('../../miniprogram/utils/passed-cache.js');

let pageConfig;

beforeAll(() => {
  global.Page = (cfg) => { pageConfig = cfg; };
  global.wx = {
    setNavigationBarTitle: jest.fn(),
    showToast: jest.fn(),
    showModal: jest.fn(),
    navigateTo: jest.fn(),
  };
  jest.isolateModules(() => {
    require('../../miniprogram/pages/interaction-list/interaction-list.js');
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('pages/interaction-list', () => {
  test('四类入口标题、副标题、已匹配标签与空态文案', async () => {
    const cases = [
      { type: 'view', title: '谁看过我', empty: '还没有人查看过你，完善资料更受关注', subs: ['查看了你的资料', '查看了你的资料'], showMatch: [false, false] },
      { type: 'like', title: '喜欢我的', empty: '还没有人心动你，再等等', subs: ['互相心动，已匹配', '对你心动了'], showMatch: [true, false] },
      { type: 'liked', title: '我心动的', empty: '还没有心动的人，去遇见看看吧', subs: ['互相心动，已匹配', '你已心动，等待对方回应'], showMatch: [true, false] },
      { type: 'passed', title: '我无感的', empty: '还没有无感的嘉宾', subs: ['已标记无感', '已标记无感'], showMatch: [false, false] },
    ];
    for (const c of cases) {
      callFunction.mockResolvedValueOnce({
        list: [
          { profileId: 'p1', nickname: '甲', matched: true },
          { profileId: 'p2', nickname: '乙', matched: false },
        ],
      });
      wx.setNavigationBarTitle.mockClear();
      const ctx = makeCtx();
      pageConfig.onLoad.call(ctx, { type: c.type });
      await flush();
      expect(callFunction).toHaveBeenCalledWith('getInteractions', { type: c.type });
      expect(ctx.data.type).toBe(c.type);
      expect(ctx.data.title).toBe(c.title);
      expect(wx.setNavigationBarTitle).toHaveBeenCalledWith({ title: c.title });
      expect(ctx.data.emptyDesc).toBe(c.empty);
      expect(ctx.data.list.map((i) => i.subtitle)).toEqual(c.subs);
      expect(ctx.data.list.map((i) => i.showMatch)).toEqual(c.showMatch);
      expect(ctx.data.removable).toBe(c.type === 'liked' || c.type === 'passed');
      if (ctx.data.removable) expect(ctx.data.removeTip).toBeTruthy();
      else expect(ctx.data.removeTip).toBe('');
    }
  });

  test('非法 type 兜底为谁看过我', async () => {
    callFunction.mockResolvedValueOnce({ list: [] });
    const ctx = makeCtx();
    pageConfig.onLoad.call(ctx, { type: 'wave' });
    await flush();
    expect(ctx.data.type).toBe('view');
    expect(ctx.data.title).toBe('谁看过我');
  });

  test('onLoad 缺省 options 使用默认 type', async () => {
    callFunction.mockResolvedValueOnce({ list: [] });
    const ctx = makeCtx();
    pageConfig.onLoad.call(ctx);
    await flush();
    expect(ctx.data.type).toBe('view');
    expect(callFunction).toHaveBeenLastCalledWith('getInteractions', { type: 'view' });
  });

  test('loadList 加载中防重入，失败提示且不覆盖旧列表', async () => {
    callFunction.mockClear();
    wx.showToast.mockClear();
    const ctx = makeCtx();
    ctx.data.loading = true;
    await pageConfig.loadList.call(ctx, 'view');
    expect(callFunction).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    ctx.data.loading = false;
    ctx.data.list = [{ profileId: 'old' }];
    await pageConfig.loadList.call(ctx, 'view');
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.list).toEqual([{ profileId: 'old' }]);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '加载失败，请稍后再试', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    await pageConfig.loadList.call(ctx, 'like');
    expect(wx.showToast).toHaveBeenCalledTimes(2);
  });

  test('loadList 空列表兜底为空数组', async () => {
    callFunction.mockResolvedValueOnce({});
    const ctx = makeCtx();
    await pageConfig.loadList.call(ctx, 'passed');
    expect(ctx.data.list).toEqual([]);
  });

  test('onTapItem 有 id 跳转详情并带 fail 兜底，无 id 忽略', () => {
    wx.navigateTo.mockImplementation((o) => o.fail && o.fail());
    pageConfig.onTapItem.call(makeCtx(), { currentTarget: { dataset: { id: 'p1' } } });
    expect(wx.navigateTo).toHaveBeenLastCalledWith({
      url: '/pages/profile-detail/profile-detail?id=p1',
      fail: expect.any(Function),
    });
    wx.navigateTo.mockClear();
    pageConfig.onTapItem.call(makeCtx(), { currentTarget: { dataset: {} } });
    expect(wx.navigateTo).not.toHaveBeenCalled();
  });

  test('onTapRemove：无 id/非可移除类型/移除进行中均忽略', () => {
    wx.showModal.mockClear();
    pageConfig.onTapRemove.call(makeCtx(), { currentTarget: { dataset: {} } });
    const view = makeCtx();
    view.data.type = 'view';
    pageConfig.onTapRemove.call(view, { currentTarget: { dataset: { id: 'p1' } } });
    const busy = makeCtx();
    busy.data.type = 'liked';
    busy.data.removingId = 'p2';
    pageConfig.onTapRemove.call(busy, { currentTarget: { dataset: { id: 'p1' } } });
    expect(wx.showModal).not.toHaveBeenCalled();
  });

  test('onTapRemove：取消不调用云函数；确认触发移除并清缓存、过滤列表', async () => {
    callFunction.mockClear();
    clearLiked.mockReset();
    wx.showToast.mockClear();
    wx.showModal.mockImplementationOnce((opts) => opts.success({ confirm: false }));
    const ctx = makeCtx();
    ctx.data.type = 'liked';
    ctx.data.removeTip = '确认移除？';
    pageConfig.onTapRemove.call(ctx, { currentTarget: { dataset: { id: 'p1' } } });
    expect(wx.showModal).toHaveBeenCalledWith(expect.objectContaining({
      title: '移除确认', content: '确认移除？', confirmText: '移除',
    }));
    expect(callFunction).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ removed: true });
    wx.showModal.mockImplementationOnce((opts) => opts.success({ confirm: true }));
    ctx.data.list = [{ profileId: 'p1' }, { profileId: 'p2' }];
    pageConfig.onTapRemove.call(ctx, { currentTarget: { dataset: { id: 'p1' } } });
    await flush();
    expect(callFunction).toHaveBeenCalledWith('interact', { targetProfileId: 'p1', type: 'remove' });
    expect(clearLiked).toHaveBeenCalledWith('p1');
    expect(clearPassed).not.toHaveBeenCalled();
    expect(ctx.data.list).toEqual([{ profileId: 'p2' }]);
    expect(ctx.data.removingId).toBe('');
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已移除', icon: 'none' });
  });

  test('removeItem：无感列表走 clearPassed；失败提示且不移除；进行中防重入', async () => {
    callFunction.mockClear();
    clearLiked.mockReset();
    clearPassed.mockReset();
    wx.showToast.mockClear();
    const busy = makeCtx();
    busy.data.removingId = 'p0';
    await pageConfig.removeItem.call(busy, 'p1', 'passed');
    expect(callFunction).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ removed: true });
    const made = makeCtx();
    made.data.type = 'passed';
    made.data.list = [{ profileId: 'p1' }, { profileId: 'p2' }];
    await pageConfig.removeItem.call(made, 'p1', 'passed');
    expect(clearPassed).toHaveBeenCalledWith('p1');
    expect(clearLiked).not.toHaveBeenCalled();
    expect(made.data.list).toEqual([{ profileId: 'p2' }]);

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    wx.showToast.mockClear();
    const failed = makeCtx();
    failed.data.list = [{ profileId: 'p1' }];
    await pageConfig.removeItem.call(failed, 'p1', 'liked');
    expect(failed.data.removingId).toBe('');
    expect(failed.data.list).toEqual([{ profileId: 'p1' }]);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '移除失败，请稍后再试', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    await pageConfig.removeItem.call(failed, 'p1', 'liked');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '移除失败，请稍后再试', icon: 'none' });
  });

  test('onTapRemove 成功后不重新加载并保留其它条目；缺少 removeTip 时使用兜底文案', async () => {
    callFunction.mockClear();
    wx.showModal.mockClear();
    wx.showModal.mockImplementationOnce((opts) => opts.success({ confirm: true }));
    callFunction.mockResolvedValueOnce({ removed: true });
    const ctx = makeCtx();
    ctx.data.type = 'passed';
    ctx.data.removeTip = '';
    ctx.data.list = [{ profileId: 'p1' }];
    pageConfig.onTapRemove.call(ctx, { currentTarget: { dataset: { id: 'p1' } } });
    await flush();
    expect(wx.showModal).toHaveBeenCalledWith(expect.objectContaining({ content: '确定移除这位嘉宾？' }));
    expect(ctx.data.list).toEqual([]);
    expect(callFunction).toHaveBeenCalledTimes(1);
  });

  test('可移除列表使用左滑露出移除操作，右滑留给系统返回；非可移除类型禁用滑动', () => {
    const fs = require('fs');
    const path = require('path');
    const root = path.resolve(__dirname, '../../miniprogram/pages/interaction-list');
    const wxml = fs.readFileSync(root + '/interaction-list.wxml', 'utf8');
    const wxss = fs.readFileSync(root + '/interaction-list.wxss', 'utf8');
    const json = JSON.parse(fs.readFileSync(root + '/interaction-list.json', 'utf8'));
    expect(json.usingComponents['t-swipe-cell']).toBe('tdesign-miniprogram/swipe-cell/swipe-cell');
    expect(wxml).toMatch(/<t-swipe-cell[\s\S]*disabled="\{\{!removable\}\}"/);
    expect(wxml).toMatch(/slot="right"/);
    expect(wxml).toMatch(/class="ilist__swipe-action[^"]*"[\s\S]*data-id="\{\{item\.profileId\}\}"[\s\S]*catchtap="onTapRemove"/);
    expect(wxml).not.toContain('ilist__remove');
    expect(wxml).toContain('向左滑动条目可移除');
    expect(wxml).toMatch(/image="\{\{item\.avatarThumbFileID \|\| item\.avatarFileID\}\}"/);
    expect(wxss).toMatch(/\.ilist__swipe\s*\{[^}]*display:\s*block;/);
    expect(wxss).toMatch(/\.ilist__swipe-action\s*\{[^}]*height:\s*100%;/);
    expect(wxss).toMatch(/\.ilist__swipe-action\s*\{[^}]*background:/);
  });
});
