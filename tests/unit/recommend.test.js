// tests/unit/recommend.test.js —— 【遇见】页列表加载、筛选重查、分页与已无感剔除
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/passed-cache.js', () => ({ isPassed: jest.fn() }));
jest.mock('../../miniprogram/utils/liked-cache.js', () => ({ resolveLiked: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { isPassed } = require('../../miniprogram/utils/passed-cache.js');
const { resolveLiked } = require('../../miniprogram/utils/liked-cache.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/recommend/recommend.js']);
});
beforeEach(() => {
  global.wx = { navigateTo: jest.fn(), stopPullDownRefresh: jest.fn() };
  resolveLiked.mockImplementation((id, serverLiked) => !!serverLiked);
});
afterEach(() => jest.clearAllMocks());

describe('pages/recommend', () => {
  test('onLoad 拉取第 1 页；onPullDownRefresh 完成后停止刷新', async () => {
    callFunction.mockResolvedValueOnce({ list: [{ _id: 'p1' }], page: 1, hasMore: true });
    const ctx = bindConfig(page);
    page.onLoad.call(ctx);
    await new Promise((r) => setTimeout(r, 0));
    expect(callFunction).toHaveBeenCalledWith('listProfiles', { filter: {}, page: 1, pageSize: 10 });
    expect(ctx.data.list).toEqual([{ _id: 'p1' }]);

    callFunction.mockResolvedValueOnce({ list: [], page: 1, hasMore: false });
    page.onPullDownRefresh.call(ctx);
    await new Promise((r) => setTimeout(r, 0));
    expect(wx.stopPullDownRefresh).toHaveBeenCalled();
  });

  test('onShow 空列表直接返回；已无感嘉宾被即时剔除；无变化不重复 setData', () => {
    const empty = bindConfig(page);
    page.onShow.call(empty);
    expect(isPassed).not.toHaveBeenCalled();
    expect(resolveLiked).not.toHaveBeenCalled();

    isPassed.mockImplementation((id) => id === 'p2');
    const ctx = bindConfig(page, { list: [{ _id: 'p1' }, { _id: 'p2' }] });
    page.onShow.call(ctx);
    expect(ctx.data.list).toEqual([{ _id: 'p1' }]);

    isPassed.mockReturnValue(false);
    const unchanged = bindConfig(page, { list: [{ _id: 'p3' }] });
    const origSetData = unchanged.setData;
    unchanged.setData = jest.fn(origSetData);
    page.onShow.call(unchanged);
    expect(unchanged.setData).not.toHaveBeenCalled();
    expect(unchanged.data.list).toEqual([{ _id: 'p3' }]);
  });

  test('onShow 同步本地心动覆盖：标记为已心动、清除已心动，未覆盖保留服务端值', () => {
    isPassed.mockReturnValue(false);
    resolveLiked.mockImplementation((id, serverLiked) => {
      if (id === 'p1') return true;
      if (id === 'p2') return false;
      return !!serverLiked;
    });
    const ctx = bindConfig(page, {
      list: [
        { _id: 'p1', liked: false },
        { _id: 'p2', liked: true },
        { _id: 'p3', liked: false },
      ],
    });
    page.onShow.call(ctx);
    expect(resolveLiked).toHaveBeenCalledWith('p1', false);
    expect(ctx.data.list).toEqual([
      { _id: 'p1', liked: true },
      { _id: 'p2', liked: false },
      { _id: 'p3', liked: false },
    ]);
  });

  test('onReachBottom 受 hasMore 与 loading 门控，否则加载下一页', () => {
    const ctx = bindConfig(page, { hasMore: false, loading: false, page: 2 });
    ctx.loadList = jest.fn();
    page.onReachBottom.call(ctx);
    expect(ctx.loadList).not.toHaveBeenCalled();

    ctx.data.hasMore = true;
    ctx.data.loading = true;
    page.onReachBottom.call(ctx);
    expect(ctx.loadList).not.toHaveBeenCalled();

    ctx.data.loading = false;
    page.onReachBottom.call(ctx);
    expect(ctx.loadList).toHaveBeenCalledWith(3);
  });

  test('loadList 防重入返回原页码；force 放行并发并作废旧请求结果', async () => {
    const guarded = bindConfig(page, { loading: true });
    expect(await page.loadList.call(guarded, 2)).toBe(2);
    expect(callFunction).not.toHaveBeenCalled();

    let resolveOld;
    let resolveNew;
    callFunction
      .mockImplementationOnce(() => new Promise((r) => { resolveOld = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveNew = r; }));
    const ctx = bindConfig(page, { loading: true });
    const oldCall = page.loadList.call(ctx, 2, true);
    const newCall = page.loadList.call(ctx, 1, true);
    resolveNew({ list: [{ _id: 'new' }], page: 1, hasMore: true });
    await newCall;
    expect(ctx.data.list).toEqual([{ _id: 'new' }]);
    resolveOld({ list: [{ _id: 'old' }], page: 2, hasMore: true });
    expect(await oldCall).toBe(2);
    expect(ctx.data.list).toEqual([{ _id: 'new' }]);
    expect(ctx.data.page).toBe(1);
  });

  test('loadList 失败/空响应返回错误态；第 1 页覆盖列表、后续页追加', async () => {
    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    const ctx = bindConfig(page, { list: [{ _id: 'old' }], page: 1, hasMore: true });
    expect(await page.loadList.call(ctx, 1)).toBe(1);
    expect(ctx.data.loadError).toBe(true);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.list).toEqual([{ _id: 'old' }]);

    callFunction.mockResolvedValueOnce(null);
    expect(await page.loadList.call(ctx, 2)).toBe(2);
    expect(ctx.data.loadError).toBe(true);
    expect(ctx.data.list).toEqual([{ _id: 'old' }]);

    callFunction.mockResolvedValueOnce({ list: [{ _id: 'p1' }], page: 1, hasMore: true });
    expect(await page.loadList.call(ctx, 1)).toBe(1);
    expect(ctx.data.list).toEqual([{ _id: 'p1' }]);
    expect(ctx.data.hasMore).toBe(true);

    callFunction.mockResolvedValueOnce({ list: [{ _id: 'p2' }], page: 2, hasMore: false });
    expect(await page.loadList.call(ctx, 2)).toBe(2);
    expect(ctx.data.list).toEqual([{ _id: 'p1' }, { _id: 'p2' }]);
    expect(ctx.data.loadError).toBe(false);
    expect(ctx.data.page).toBe(2);
    expect(ctx.data.hasMore).toBe(false);
  });

  test('onFilterChange 应用筛选回第 1 页强制重查；缺省 detail 兜底空筛选', () => {
    const ctx = bindConfig(page);
    ctx.loadList = jest.fn();
    page.onFilterChange.call(ctx, { detail: { filter: { gender: 'female' } } });
    expect(ctx.data.filter).toEqual({ gender: 'female' });
    expect(ctx.loadList).toHaveBeenCalledWith(1, true);

    page.onFilterChange.call(ctx, {});
    expect(ctx.data.filter).toEqual({});
    expect(ctx.loadList).toHaveBeenLastCalledWith(1, true);
  });

  test('onCardTap 有 _id 跳转详情，缺 _id 忽略', () => {
    const ctx = bindConfig(page);
    page.onCardTap.call(ctx, { detail: { profile: { _id: 'p1' } } });
    expect(wx.navigateTo).toHaveBeenCalledWith({ url: '/pages/profile-detail/profile-detail?id=p1' });

    wx.navigateTo.mockClear();
    page.onCardTap.call(ctx, { detail: { profile: { nickname: '无 id' } } });
    page.onCardTap.call(ctx, { detail: {} });
    expect(wx.navigateTo).not.toHaveBeenCalled();
  });
});
