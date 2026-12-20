// tests/unit/message-page.test.js —— 消息页：列表加载、角标、已读与授权响应
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/message/message.js']);
});
beforeEach(() => {
  global.wx = {
    showToast: jest.fn(),
    navigateTo: jest.fn((o) => o.fail && o.fail()),
    setTabBarBadge: jest.fn((o) => o.fail && o.fail()),
    removeTabBarBadge: jest.fn((o) => o.fail && o.fail()),
    stopPullDownRefresh: jest.fn(),
  };
});
afterEach(() => jest.clearAllMocks());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('pages/message', () => {
  test('onShow 触发加载；onPullDownRefresh 完成后停止刷新', async () => {
    callFunction.mockResolvedValueOnce({ list: [], unread: 0 });
    const ctx = bindConfig(page);
    page.onShow.call(ctx);
    await flush();
    expect(callFunction).toHaveBeenCalledWith('getNotifications');

    callFunction.mockResolvedValueOnce({ list: [], unread: 0 });
    page.onPullDownRefresh.call(ctx);
    await flush();
    expect(wx.stopPullDownRefresh).toHaveBeenCalled();
  });

  test('loadList 防重入、失败静默、成功映射文案/图标/未读数', async () => {
    const ctx = bindConfig(page, { loading: true });
    await page.loadList.call(ctx);
    expect(callFunction).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    ctx.data.loading = false;
    await page.loadList.call(ctx);
    expect(ctx.data.entries).toEqual([]);
    expect(ctx.data.unread).toBe(0);

    callFunction.mockResolvedValueOnce(null);
    await page.loadList.call(ctx);
    expect(ctx.data.loading).toBe(false);

    callFunction.mockResolvedValueOnce({});
    await page.loadList.call(ctx);
    expect(ctx.data.entries).toEqual([]);
    expect(ctx.data.unread).toBe(0);
    expect(wx.removeTabBarBadge).toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({
      list: [
        { _id: 'n1', type: 'like', payload: { nickname: '小鱼' }, read: false },
        { _id: 'n2', type: 'consent_result', payload: { field: 'all', status: 'unknown' }, read: true },
      ],
      unread: 3,
    });
    await page.loadList.call(ctx);
    expect(ctx.data.entries.map((e) => [e._id, e.read, e.icon])).toEqual([
      ['n1', false, 'heart-filled'],
      ['n2', true, 'check-circle'],
    ]);
    expect(ctx.data.entries[1].text).toBe('你的隐私信息申请：已更新');
    expect(ctx.data.unread).toBe(3);
    expect(wx.setTabBarBadge).toHaveBeenCalledWith({ index: 1, text: '3', fail: expect.any(Function) });
  });

  test('syncBadge：未读 0 移除角标，未读 >99 封顶显示 99', () => {
    const ctx = bindConfig(page);
    page.syncBadge.call(ctx, 0);
    expect(wx.removeTabBarBadge).toHaveBeenCalledWith({ index: 1, fail: expect.any(Function) });

    page.syncBadge.call(ctx, 5);
    expect(wx.setTabBarBadge).toHaveBeenLastCalledWith({ index: 1, text: '5', fail: expect.any(Function) });
    page.syncBadge.call(ctx, 150);
    expect(wx.setTabBarBadge).toHaveBeenLastCalledWith({ index: 1, text: '99', fail: expect.any(Function) });
  });

  test('onTapEntry 已读行直接跳转详情（过滤 null）；无 profileId 不跳转', async () => {
    const ctx = bindConfig(page, {
      entries: [{ _id: 'n1', read: true }, { _id: 'n2', read: true }],
      unread: 1,
    });
    await page.onTapEntry.call(ctx, { currentTarget: { dataset: { id: 'n1', profileId: 'p1', read: true } } });
    expect(callFunction).not.toHaveBeenCalled();
    expect(wx.navigateTo).toHaveBeenCalledWith({ url: '/pages/profile-detail/profile-detail?id=p1', fail: expect.any(Function) });

    wx.navigateTo.mockClear();
    await page.onTapEntry.call(ctx, { currentTarget: { dataset: { id: 'n1', profileId: 'null', read: true } } });
    await page.onTapEntry.call(ctx, { currentTarget: { dataset: { id: 'n1', read: true } } });
    expect(wx.navigateTo).not.toHaveBeenCalled();
  });

  test('onTapEntry 未读行标记已读、减未读数并刷新角标', async () => {
    callFunction.mockResolvedValueOnce({ ok: true });
    const ctx = bindConfig(page, {
      entries: [{ _id: 'n1', read: false }, { _id: 'n2', read: false }],
      unread: 2,
    });
    await page.onTapEntry.call(ctx, { currentTarget: { dataset: { id: 'n1', profileId: 'p1', read: false } } });
    expect(callFunction).toHaveBeenCalledWith('markRead', { ids: ['n1'] });
    expect(ctx.data.unread).toBe(1);
    expect(ctx.data.entries.map((e) => e.read)).toEqual([true, false]);
    expect(wx.setTabBarBadge).toHaveBeenLastCalledWith({ index: 1, text: '1', fail: expect.any(Function) });
    expect(wx.navigateTo).toHaveBeenCalledWith(expect.objectContaining({ url: '/pages/profile-detail/profile-detail?id=p1' }));

    callFunction.mockResolvedValueOnce({ ok: true });
    const ctxZero = bindConfig(page, { entries: [{ _id: 'n1', read: false }], unread: 0 });
    await page.onTapEntry.call(ctxZero, { currentTarget: { dataset: { id: 'n1', read: false } } });
    expect(ctxZero.data.unread).toBe(0);
    expect(wx.removeTabBarBadge).toHaveBeenCalledWith({ index: 1, fail: expect.any(Function) });
  });

  test('onRespond：同意/拒绝成功提示并刷新列表；失败提示不刷新', async () => {
    callFunction.mockResolvedValueOnce({ ok: true });
    callFunction.mockResolvedValueOnce({ list: [], unread: 0 });
    const ctx = bindConfig(page);
    await page.onRespond.call(ctx, { currentTarget: { dataset: { consentId: 'c1', action: 'approve' } } });
    expect(callFunction).toHaveBeenNthCalledWith(1, 'respondConsent', { consentId: 'c1', action: 'approve' });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已同意', icon: 'none' });
    expect(callFunction).toHaveBeenNthCalledWith(2, 'getNotifications');
    await flush();

    callFunction.mockResolvedValueOnce({ ok: true });
    callFunction.mockResolvedValueOnce({ list: [], unread: 0 });
    await page.onRespond.call(ctx, { currentTarget: { dataset: { consentId: 'c2', action: 'reject' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已拒绝', icon: 'none' });
    await flush();

    callFunction.mockResolvedValueOnce({ error: 'invalid state' });
    await page.onRespond.call(ctx, { currentTarget: { dataset: { consentId: 'c3', action: 'approve' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败，请稍后再试', icon: 'none' });
    expect(callFunction.mock.calls.filter(([name]) => name === 'respondConsent')).toHaveLength(3);
    expect(callFunction.mock.calls.filter(([name]) => name === 'getNotifications')).toHaveLength(2);

    callFunction.mockResolvedValueOnce(null);
    await page.onRespond.call(ctx, { currentTarget: { dataset: { consentId: 'c4', action: 'reject' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败，请稍后再试', icon: 'none' });
  });
});
