// tests/unit/profile-detail.test.js —— 嘉宾详情：加载状态、封面生成、登录重试与全部操作
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(),
  clearLogin: jest.fn(),
}));
jest.mock('../../miniprogram/utils/share-cover.js', () => ({ generateShareCover: jest.fn() }));
jest.mock('../../miniprogram/utils/passed-cache.js', () => ({
  markPassed: jest.fn(),
  clearPassed: jest.fn(),
}));
jest.mock('../../miniprogram/utils/liked-cache.js', () => ({
  markLiked: jest.fn(),
  clearLiked: jest.fn(),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin, clearLogin } = require('../../miniprogram/utils/auth.js');
const { generateShareCover } = require('../../miniprogram/utils/share-cover.js');
const { markPassed, clearPassed } = require('../../miniprogram/utils/passed-cache.js');
const { markLiked, clearLiked } = require('../../miniprogram/utils/liked-cache.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/profile-detail/profile-detail.js']);
});

beforeEach(() => {
  callFunction.mockReset();
  ensureLogin.mockReset();
  clearLogin.mockReset();
  generateShareCover.mockReset();
  markPassed.mockReset();
  clearPassed.mockReset();
  markLiked.mockReset();
  clearLiked.mockReset();
  global.wx = {
    showToast: jest.fn(),
    showModal: jest.fn(),
    navigateBack: jest.fn((o) => o && o.fail && o.fail()),
    navigateTo: jest.fn(),
    setNavigationBarTitle: jest.fn(),
    setClipboardData: jest.fn((o) => o && o.fail && o.fail()),
  };
});
afterEach(() => jest.useRealTimers());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('profile-detail 加载与视图模型', () => {
  test('onLoad：无 id 直接 notFound；card 模式设置导航标题', async () => {
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx, {});
    expect(ctx.data.notFound).toBe(true);
    expect(callFunction).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ profile: { basic: {} } });
    const card = bindConfig(page);
    await page.onLoad.call(card, { id: 'p1', mode: 'card' });
    expect(card.data.profileId).toBe('p1');
    expect(card.data.cardMode).toBe(true);
    expect(wx.setNavigationBarTitle).toHaveBeenCalledWith({ title: '嘉宾名片' });
  });

  test('loadDetail 成功：计算匹配视图、DNA 轴与授权状态，并清理错误态', async () => {
    const ctx = bindConfig(page, { notFound: true, loadError: true });
    callFunction.mockResolvedValueOnce({
      profile: {
        basic: { nickname: '甲' },
        dna: { type: 'ENTJ' },
        dnaDetail: { axes: { EI: { E: 3 } } },
      },
      verified: true,
      self: true,
      quota: 4,
      consents: { contact: 'approved', asset: 'approved', dna: 'approved' },
      match: { score: 80, tagScore: null, compatScore: null },
    });
    await page.loadDetail.call(ctx, 'p1');
    expect(ctx.data.notFound).toBe(false);
    expect(ctx.data.loadError).toBe(false);
    expect(ctx.data.verified).toBe(true);
    expect(ctx.data.self).toBe(true);
    expect(ctx.data.quota).toBe(4);
    expect(ctx.data.consentStatus).toBe('approved');
    expect(ctx.data.matchView).toEqual({
      score: 80, tagLine: '标签重合：暂无数据', dnaLine: 'DNA 契合：暂无数据',
    });
    expect(ctx.data.dnaAxes[0].text).toBe('外向 E 3 · 内向 I 0');
    expect(ctx.data.dnaAxes[3].text).toBe('判断 J 0 · 感知 P 0');
  });

  test('loadDetail 匹配分数完整时拼出类型；无 DNA 时只要求联系方式/资产；非 approved 状态映射', async () => {
    const ctx = bindConfig(page);
    callFunction.mockResolvedValueOnce({
      profile: { basic: {}, dna: null },
      consents: { contact: 'approved', asset: 'approved', dna: 'rejected' },
      match: { score: 70, tagScore: 50, compatScore: 60, myType: 'ENFP', theirType: 'INTJ' },
    });
    await page.loadDetail.call(ctx, 'p2');
    expect(ctx.data.matchView).toEqual({
      score: 70,
      tagLine: '标签重合：50%',
      dnaLine: 'DNA 契合：60%（ENFP × INTJ）',
    });
    expect(ctx.data.dnaAxes).toEqual([]);
    expect(ctx.data.consentStatus).toBe('approved');

    for (const [consents, expected] of [
      [{ contact: 'pending', asset: 'none' }, 'pending'],
      [{ contact: 'rejected', asset: 'none' }, 'rejected'],
      [{ contact: 'revoked', asset: 'none' }, 'revoked'],
      [{ contact: 'none', asset: 'none' }, 'none'],
      [undefined, 'none'],
    ]) {
      callFunction.mockResolvedValueOnce({ profile: { basic: { guestNo: 'J1' } }, consents });
      await page.loadDetail.call(ctx, 'p2');
      expect(ctx.data.consentStatus).toBe(expected);
    }
  });

  test('loadDetail 大模型推荐分：展示推荐理由并隐藏规则明细；无理由时用兜底文案', async () => {
    const ctx = bindConfig(page);
    callFunction.mockResolvedValueOnce({
      profile: { basic: {} },
      match: { score: 91, source: 'llm', reason: '三观契合、兴趣相近', tagScore: null, compatScore: null },
    });
    await page.loadDetail.call(ctx, 'p-llm');
    expect(ctx.data.matchView).toEqual({
      score: 91, tagLine: '推荐理由：三观契合、兴趣相近', dnaLine: '',
    });

    callFunction.mockResolvedValueOnce({
      profile: { basic: {} },
      match: { score: 85, source: 'llm', reason: '' },
    });
    await page.loadDetail.call(ctx, 'p-llm');
    expect(ctx.data.matchView).toEqual({
      score: 85, tagLine: '大模型综合推荐', dnaLine: '',
    });
  });

  test('loadDetail 空匹配/缺省字段保持安全默认；dnaDetail 无 axes 时为空数组', async () => {
    const ctx = bindConfig(page);
    callFunction.mockResolvedValueOnce({
      profile: { basic: {}, dnaDetail: {} },
      match: { score: null },
      consents: { contact: 'none', asset: 'none', dna: 'none' },
    });
    await page.loadDetail.call(ctx, 'p3');
    expect(ctx.data.matchView).toBeNull();
    expect(ctx.data.dnaAxes).toEqual([]);
    expect(ctx.data.verified).toBe(false);
    expect(ctx.data.self).toBe(false);
    expect(ctx.data.quota).toBeNull();

    callFunction.mockResolvedValueOnce({ profile: { basic: {} } });
    await page.loadDetail.call(ctx, 'p3');
    expect(ctx.data.match).toBeNull();
    expect(ctx.data.matchView).toBeNull();
    expect(ctx.data.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });
    expect(ctx.data.consentStatus).toBe('none');

    // consents 缺失具体字段时按 none 兜底
    callFunction.mockResolvedValueOnce({
      profile: { basic: {}, dna: { type: 'INTJ' } },
      consents: { contact: 'approved', asset: 'none' },
    });
    await page.loadDetail.call(ctx, 'p3');
    expect(ctx.data.consentStatus).toBe('none');
    expect(ctx.data.consents).toEqual({ contact: 'approved', asset: 'none' });
  });

  test('loadDetail 错误分支：云失败/需登录/配额耗尽/不存在/缺 profile', async () => {
    const ctx = bindConfig(page);
    callFunction.mockResolvedValueOnce(null);
    await page.loadDetail.call(ctx, 'p1');
    expect(ctx.data.loadError).toBe(true);

    callFunction.mockResolvedValueOnce({ error: 'login required' });
    await page.loadDetail.call(ctx, 'p1');
    expect(ctx.data.needLogin).toBe(true);

    callFunction.mockResolvedValueOnce({ error: 'quota exceeded', quota: 10 });
    await page.loadDetail.call(ctx, 'p1');
    expect(ctx.data.quotaExceeded).toBe(true);
    expect(ctx.data.quota).toBe(10);

    const ctx2 = bindConfig(page);
    callFunction.mockResolvedValueOnce({ error: 'quota exceeded' });
    await page.loadDetail.call(ctx2, 'p1');
    expect(ctx2.data.quotaExceeded).toBe(true);
    expect(ctx2.data.quota).toBeNull();

    callFunction.mockResolvedValueOnce({ error: 'not found' });
    await page.loadDetail.call(ctx2, 'p1');
    expect(ctx2.data.notFound).toBe(true);

    callFunction.mockResolvedValueOnce({ profile: null });
    await page.loadDetail.call(ctx2, 'p1');
    expect(ctx2.data.notFound).toBe(true);
  });

  test('onRetryLoad 清除错误态并重载当前资料', () => {
    const ctx = bindConfig(page, { loadError: true, profileId: 'p9' });
    ctx.loadDetail = jest.fn();
    page.onRetryLoad.call(ctx);
    expect(ctx.data.loadError).toBe(false);
    expect(ctx.loadDetail).toHaveBeenCalledWith('p9');
  });
});

describe('profile-detail 分享封面', () => {
  test('未 ready 或无资料时不生成；generate 空路径回退重试；异常复位缓存 key', async () => {
    const ctx = bindConfig(page, { profile: { basic: {} } });
    page.prepareShareImage.call(ctx);
    expect(generateShareCover).not.toHaveBeenCalled();

    ctx._shareReady = true;
    ctx.data.profile = null;
    page.prepareShareImage.call(ctx);
    expect(generateShareCover).not.toHaveBeenCalled();

    ctx.data.profile = { basic: { avatarFileID: 'a' } };
    ctx.data.profileId = 'p1';
    generateShareCover.mockResolvedValueOnce('');
    page.prepareShareImage.call(ctx);
    await flush();
    expect(ctx._shareKey).toBe('');
    expect(ctx.data.shareImage).toBe('');

    generateShareCover.mockRejectedValueOnce(new Error('canvas fail'));
    page.prepareShareImage.call(ctx);
    await flush();
    expect(ctx._shareKey).toBe('');

    generateShareCover.mockResolvedValueOnce('tmp/cover.png');
    page.prepareShareImage.call(ctx);
    await flush();
    expect(ctx.data.shareImage).toBe('tmp/cover.png');
    // 同一 key 命中缓存，不重复绘制
    generateShareCover.mockClear();
    page.prepareShareImage.call(ctx);
    expect(generateShareCover).not.toHaveBeenCalled();
  });

  test('封面生成期间资料变化：旧成功/空路径/异常均不覆盖新 key', async () => {
    const deferreds = [];
    generateShareCover.mockImplementation(() => new Promise((resolve, reject) => {
      deferreds.push({ resolve, reject });
    }));
    for (const variant of ['success', 'empty', 'reject']) {
      deferreds.length = 0;
      const ctx = bindConfig(page, {
        profileId: 'p1',
        profile: { basic: { avatarFileID: 'a1' } },
      });
      ctx._shareReady = true;
      page.prepareShareImage.call(ctx);
      ctx.data.profile = { basic: { avatarFileID: 'a2' } };
      page.prepareShareImage.call(ctx);
      const key2 = ctx._shareKey;
      if (variant === 'success') deferreds[0].resolve('old.png');
      if (variant === 'empty') deferreds[0].resolve('');
      if (variant === 'reject') deferreds[0].reject(new Error('late'));
      await flush();
      expect(ctx.data.shareImage).toBe('');
      expect(ctx._shareKey).toBe(key2);
      deferreds[1].resolve('final.png');
      await flush();
      expect(ctx.data.shareImage).toBe('final.png');
    }
  });

  test('onReady 触发首次封面生成', () => {
    generateShareCover.mockResolvedValueOnce('');
    const ctx = bindConfig(page, { profileId: 'p1', profile: { basic: {} } });
    page.onReady.call(ctx);
    expect(ctx._shareReady).toBe(true);
    expect(generateShareCover).toHaveBeenCalledWith(ctx, ctx.data.profile, false);
  });

  test('封面缓存 key 在 profileId 缺失时回退 _id 与空值，并区分已实名状态', async () => {
    generateShareCover.mockResolvedValueOnce('a.png');
    const ctx = bindConfig(page, {
      profileId: '',
      profile: { _id: 'p9' },
      verified: true,
    });
    ctx._shareReady = true;
    page.prepareShareImage.call(ctx);
    await flush();
    expect(ctx._shareKey).toBe('p9|1|');
    expect(generateShareCover).toHaveBeenCalledWith(ctx, ctx.data.profile, true);

    generateShareCover.mockResolvedValueOnce('b.png');
    const ctx2 = bindConfig(page, { profileId: '', profile: {} });
    ctx2._shareReady = true;
    page.prepareShareImage.call(ctx2);
    await flush();
    expect(ctx2._shareKey).toBe('|0|');
  });

  test('onShareAppMessage 输出名片路径与封面，无资料时昵称兜底；onOpenDetail 跳转详情', () => {
    const ctx = bindConfig(page, {
      profileId: 'p1',
      profile: { basic: { nickname: '小鱼' } },
      shareImage: 'tmp/share.png',
    });
    expect(page.onShareAppMessage.call(ctx)).toEqual({
      title: '小鱼 的嘉宾名片',
      path: '/pages/profile-detail/profile-detail?id=p1&mode=card',
      imageUrl: 'tmp/share.png',
    });

    const empty = bindConfig(page, { profileId: 'p2', profile: { basic: {} } });
    expect(page.onShareAppMessage.call(empty)).toEqual({
      title: '遇见爱 的嘉宾名片',
      path: '/pages/profile-detail/profile-detail?id=p2&mode=card',
    });

    page.onOpenDetail.call(empty);
    expect(wx.navigateTo).toHaveBeenCalledWith({
      url: '/pages/profile-detail/profile-detail?id=p2',
    });
  });
});

describe('profile-detail 登录重试与操作', () => {
  test('onLoginRetry：已登录直接重载；失败后强刷重建档', async () => {
    const ctx = bindConfig(page, { profileId: 'p1', needLogin: true });
    ctx.loadDetail = jest.fn().mockResolvedValue(undefined);
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    await page.onLoginRetry.call(ctx);
    expect(ctx.data.needLogin).toBe(false);
    expect(clearLogin).not.toHaveBeenCalled();
    expect(ctx.loadDetail).toHaveBeenCalledTimes(1);

    const ctx2 = bindConfig(page, { profileId: 'p1', needLogin: true });
    let calls2 = 0;
    ctx2.loadDetail = jest.fn().mockImplementation(async () => {
      calls2 += 1;
      ctx2.data.needLogin = calls2 === 1;
    });
    ensureLogin
      .mockResolvedValueOnce({ userId: 'u1' })
      .mockResolvedValueOnce({ userId: 'u2' });
    await page.onLoginRetry.call(ctx2);
    expect(clearLogin).toHaveBeenCalledTimes(1);
    expect(ctx2.loadDetail).toHaveBeenCalledTimes(2);
    expect(ctx2.data.needLogin).toBe(false);
    expect(wx.showToast).not.toHaveBeenCalled();

    const ctx3 = bindConfig(page, { profileId: 'p1', needLogin: true });
    clearLogin.mockClear();
    ctx3.loadDetail = jest.fn().mockResolvedValue(undefined);
    ensureLogin.mockReset().mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await page.onLoginRetry.call(ctx3);
    expect(clearLogin).toHaveBeenCalledTimes(1);
    expect(ctx3.loadDetail).toHaveBeenCalledTimes(1);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '登录失败，请稍后再试', icon: 'none' });
  });

  test('onLoginRetry：强刷登录成功会再次加载详情', async () => {
    const ctx = bindConfig(page, { profileId: 'p1', needLogin: true });
    let calls = 0;
    ctx.loadDetail = jest.fn().mockImplementation(async () => {
      calls += 1;
      ctx.data.needLogin = calls === 1;
    });
    ensureLogin.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 'u2' });
    await page.onLoginRetry.call(ctx);
    expect(clearLogin).toHaveBeenCalledTimes(1);
    expect(ctx.loadDetail).toHaveBeenCalledTimes(2);
    expect(ctx.data.needLogin).toBe(false);
    expect(wx.showToast).not.toHaveBeenCalled();
  });

  test('onLike：进行中拦截；失败提示；互配弹窗确认/取消分别处理', async () => {
    const busy = bindConfig(page, { interacting: 'pass' });
    await page.onLike.call(busy);
    expect(callFunction).not.toHaveBeenCalled();

    const ctx = bindConfig(page, { profileId: 'p1', interacting: '' });
    callFunction.mockResolvedValueOnce(null);
    await page.onLike.call(ctx);
    expect(ctx.data.interacting).toBe('');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败，请稍后再试', icon: 'none' });

    callFunction.mockResolvedValueOnce({ error: 'x' });
    await page.onLike.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败，请稍后再试', icon: 'none' });

    callFunction.mockResolvedValueOnce({ matched: false });
    await page.onLike.call(ctx);
    expect(clearPassed).toHaveBeenCalledWith('p1');
    expect(markLiked).toHaveBeenCalledWith('p1');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已心动，互相心动即匹配', icon: 'none' });

    ctx.onRequestConsent = jest.fn();
    wx.showModal.mockImplementationOnce((opts) => opts.success({ confirm: true }));
    callFunction.mockResolvedValueOnce({ matched: true });
    await page.onLike.call(ctx);
    expect(wx.showModal).toHaveBeenCalledWith(expect.objectContaining({ title: '匹配成功！' }));
    expect(ctx.onRequestConsent).toHaveBeenCalledWith('all');

    wx.showModal.mockImplementationOnce((opts) => opts.success({ confirm: false }));
    callFunction.mockResolvedValueOnce({ matched: true });
    ctx.onRequestConsent.mockClear();
    await page.onLike.call(ctx);
    expect(ctx.onRequestConsent).not.toHaveBeenCalled();
  });

  test('onPass：进行中拦截；失败提示不标记缓存', async () => {
    jest.useFakeTimers();
    const busy = bindConfig(page, { interacting: 'like' });
    await page.onPass.call(busy);
    expect(callFunction).not.toHaveBeenCalled();

    const ctx = bindConfig(page, { profileId: 'p1', interacting: '' });
    callFunction.mockResolvedValueOnce({ error: 'x' });
    await page.onPass.call(ctx);
    expect(ctx.data.interacting).toBe('');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败，请稍后再试', icon: 'none' });
    expect(markPassed).not.toHaveBeenCalled();
    expect(clearLiked).not.toHaveBeenCalled();
    jest.advanceTimersByTime(600);
    expect(wx.navigateBack).not.toHaveBeenCalled();
  });

  test('onPass：成功标记缓存、提示并在 600ms 后返回列表', async () => {
    jest.useFakeTimers();
    const ctx = bindConfig(page, { profileId: 'p1', interacting: '' });
    callFunction.mockResolvedValueOnce({ matched: false });
    await page.onPass.call(ctx);
    expect(callFunction).toHaveBeenCalledWith('interact', { targetProfileId: 'p1', type: 'pass' });
    expect(ctx.data.interacting).toBe('');
    expect(markPassed).toHaveBeenCalledWith('p1');
    expect(clearLiked).toHaveBeenCalledWith('p1');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已无感', icon: 'none' });
    expect(wx.navigateBack).not.toHaveBeenCalled();
    jest.advanceTimersByTime(599);
    expect(wx.navigateBack).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(wx.navigateBack).toHaveBeenCalledWith({ fail: expect.any(Function) });
  });

  test('onChat：已解锁展示并复制微信号/手机号；未解锁或缺少联系方式提示', () => {
    const ctx = bindConfig(page, {
      profile: { privacy: { contact: { wechat: 'wx1' } } },
    });
    wx.showModal.mockImplementationOnce((opts) => {
      expect(opts.content).toBe('微信号：wx1\n手机号：未填写');
      expect(opts.confirmText).toBe('复制微信号');
      opts.success({ confirm: true });
    });
    page.onChat.call(ctx);
    expect(wx.setClipboardData).toHaveBeenCalledWith({ data: 'wx1', fail: expect.any(Function) });

    const phoneCtx = bindConfig(page, {
      profile: { privacy: { contact: { phone: '13800000000' } } },
    });
    wx.setClipboardData.mockClear();
    wx.showModal.mockImplementationOnce((opts) => {
      expect(opts.content).toBe('微信号：未填写\n手机号：13800000000');
      expect(opts.confirmText).toBe('复制手机号');
      opts.success({ confirm: false });
    });
    page.onChat.call(phoneCtx);
    expect(wx.setClipboardData).not.toHaveBeenCalled();

    const none = bindConfig(page, { profile: null });
    page.onChat.call(none);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '互相心动后可申请查看联系方式', icon: 'none' });
  });

  test('onRequestConsent：防重入、失败两类提示、pending 默认与 approved 重载', async () => {
    const busy = bindConfig(page, { requesting: 'all' });
    await page.onRequestConsent.call(busy);
    expect(callFunction).not.toHaveBeenCalled();

    const ctx = bindConfig(page, { profileId: 'p1', requesting: '', profile: { dna: {} } });
    ctx.loadDetail = jest.fn().mockResolvedValue(undefined);
    callFunction.mockResolvedValueOnce({ error: 'cannot request self' });
    await page.onRequestConsent.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '自己的资料无需申请', icon: 'none' });

    callFunction.mockResolvedValueOnce({ error: 'other' });
    await page.onRequestConsent.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '申请失败，请稍后再试', icon: 'none' });

    callFunction.mockResolvedValueOnce({});
    await page.onRequestConsent.call(ctx);
    expect(ctx.data.consents).toEqual({ contact: 'pending', asset: 'pending', dna: 'pending' });
    expect(ctx.data.consentStatus).toBe('pending');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已发送申请，等待对方同意', icon: 'none' });
    expect(ctx.loadDetail).not.toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ status: 'approved' });
    await page.onRequestConsent.call(ctx);
    expect(ctx.data.consentStatus).toBe('approved');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '对方已同意，已解锁', icon: 'none' });
    expect(ctx.loadDetail).toHaveBeenCalledWith('p1');

    // 无 DNA 资料时审批状态只统计联系方式/资产
    const noDna = bindConfig(page, { profileId: 'p2', requesting: '', profile: {} });
    noDna.loadDetail = jest.fn().mockResolvedValue(undefined);
    callFunction.mockResolvedValueOnce({ status: 'approved' });
    await page.onRequestConsent.call(noDna);
    expect(noDna.data.consentStatus).toBe('approved');
  });

  test('onReport 跳转举报页', () => {
    const ctx = bindConfig(page, { profileId: 'p1' });
    page.onReport.call(ctx);
    expect(wx.navigateTo).toHaveBeenCalledWith({ url: '/pages/report/report?id=p1' });
  });
});
