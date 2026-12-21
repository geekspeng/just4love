// tests/unit/profile-detail-actions.test.js —— 详情页心动/无感按钮状态、无感后列表同步、互配统一隐私申请
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(), clearLogin: jest.fn(),
}));
jest.mock('../../miniprogram/utils/share-cover.js', () => ({
  generateShareCover: jest.fn(() => Promise.resolve('')),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');

let detailConfig;
let recommendConfig;

beforeAll(() => {
  const pages = [];
  global.Page = (cfg) => { pages.push(cfg); };
  global.wx = {
    showToast: jest.fn(),
    showModal: jest.fn(),
    navigateBack: jest.fn(),
    navigateTo: jest.fn(),
    stopPullDownRefresh: jest.fn(),
    setNavigationBarTitle: jest.fn(),
  };
  jest.isolateModules(() => {
    require('../../miniprogram/pages/profile-detail/profile-detail.js');
    require('../../miniprogram/pages/recommend/recommend.js');
  });
  detailConfig = pages[0];
  recommendConfig = pages[1];
});

beforeEach(() => {
  callFunction.mockReset();
  wx.showToast.mockClear();
  wx.navigateBack.mockClear();
  wx.showModal.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

function makeCtx(config, overrides) {
  const ctx = {
    data: Object.assign({}, JSON.parse(JSON.stringify(config.data)), overrides || {}),
    setData(patch) { Object.assign(this.data, patch); },
  };
  for (const key of Object.keys(config)) {
    if (typeof config[key] === 'function') ctx[key] = config[key];
  }
  return ctx;
}

describe('pages/profile-detail 心动/无感', () => {
  test('onPass：仅无感进入 loading（interacting=pass），成功后本地标记并返回，遇见列表不再显示', async () => {
    jest.useFakeTimers();
    const recCtx = makeCtx(recommendConfig, { list: [{ _id: 'p1' }, { _id: 'p2' }] });
    const ctx = makeCtx(detailConfig, { profileId: 'p1', profile: { _id: 'p1' }, interacting: '' });
    let resolve;
    callFunction.mockReturnValueOnce(new Promise((r) => { resolve = r; }));

    const pending = detailConfig.onPass.call(ctx);
    expect(ctx.data.interacting).toBe('pass');
    expect(callFunction).toHaveBeenCalledWith('interact', { targetProfileId: 'p1', type: 'pass' });

    resolve({ matched: false });
    await pending;
    expect(ctx.data.interacting).toBe('');
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已无感', icon: 'none' });
    expect(wx.navigateBack).not.toHaveBeenCalled();
    jest.advanceTimersByTime(600);
    expect(wx.navigateBack).toHaveBeenCalled();

    recommendConfig.onShow.call(recCtx);
    expect(recCtx.data.list.map((p) => p._id)).toEqual(['p2']);
    jest.useRealTimers();
  });

  test('onLike：仅心动进入 loading（interacting=like），进行中无感操作被互斥拦截', async () => {
    const ctx = makeCtx(detailConfig, { profileId: 'p2', profile: { _id: 'p2' }, interacting: '' });
    let resolve;
    callFunction.mockReturnValueOnce(new Promise((r) => { resolve = r; }));

    const pending = detailConfig.onLike.call(ctx);
    expect(ctx.data.interacting).toBe('like');
    const calls = callFunction.mock.calls.length;
    await detailConfig.onPass.call(ctx);
    expect(callFunction.mock.calls.length).toBe(calls);

    resolve({ matched: false });
    await pending;
    expect(ctx.data.interacting).toBe('');
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已心动，互相心动即匹配', icon: 'none' });
  });

  test('本地心动覆盖同步到遇见列表：详情心动后 onShow 标为已心动，无感后清除', async () => {
    const recCtx = makeCtx(recommendConfig, {
      list: [{ _id: 'p1', liked: false }, { _id: 'p2', liked: false }],
    });
    const ctx = makeCtx(detailConfig, { profileId: 'p1', profile: { _id: 'p1' }, interacting: '' });
    callFunction.mockResolvedValueOnce({ matched: false });
    await detailConfig.onLike.call(ctx);
    recommendConfig.onShow.call(recCtx);
    expect(recCtx.data.list.find((p) => p._id === 'p1').liked).toBe(true);

    jest.useFakeTimers();
    callFunction.mockResolvedValueOnce({ matched: false });
    await detailConfig.onPass.call(ctx);
    jest.advanceTimersByTime(600);
    recommendConfig.onShow.call(recCtx);
    expect(recCtx.data.list.map((p) => p._id)).toEqual(['p2']);
  });

  test('互配成功弹窗确认 → 一次申请统一隐私授权 field=all，三项状态同步 pending', async () => {
    const ctx = makeCtx(detailConfig, {
      profileId: 'p2', profile: { _id: 'p2', dna: { type: 'ESTJ' } }, interacting: '', requesting: '',
    });
    wx.showModal.mockImplementation((opts) => { opts.success({ confirm: true }); });
    callFunction
      .mockResolvedValueOnce({ matched: true })
      .mockResolvedValueOnce({ status: 'pending' });

    await detailConfig.onLike.call(ctx);
    await new Promise((r) => setTimeout(r, 0));
    expect(callFunction).toHaveBeenLastCalledWith('requestConsent', { ownerProfileId: 'p2', field: 'all' });
    expect(ctx.data.consents).toEqual({ contact: 'pending', asset: 'pending', dna: 'pending' });
    expect(ctx.data.consentStatus).toBe('pending');
  });
});
