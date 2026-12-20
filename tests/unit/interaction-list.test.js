// tests/unit/interaction-list.test.js —— 互动列表四类入口（谁看过我/喜欢我的/我心动的/我无感的）
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');

let pageConfig;

beforeAll(() => {
  global.Page = (cfg) => { pageConfig = cfg; };
  global.wx = {
    setNavigationBarTitle: jest.fn(),
    showToast: jest.fn(),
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
});
