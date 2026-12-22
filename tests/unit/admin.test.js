// tests/unit/admin.test.js —— 管理后台：审核/举报/嘉宾/配置四页签与权限空态
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadImage: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { uploadImage } = require('../../miniprogram/utils/upload.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/admin/admin.js']);
});
beforeEach(() => {
  global.wx = {
    showToast: jest.fn(),
    showModal: jest.fn(),
    chooseMedia: jest.fn(),
    previewImage: jest.fn((o) => o.fail && o.fail()),
  };
});
afterEach(() => jest.clearAllMocks());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('pages/admin', () => {
  test('onLoad 触发 init；getConfig 失败/返回 error 进入无权限态', async () => {
    callFunction.mockResolvedValueOnce({ error: 'forbidden' });
    const ctx = bindConfig(page);
    page.onLoad.call(ctx);
    await flush();
    expect(callFunction).toHaveBeenCalledWith('admin', { action: 'getConfig' });
    expect(ctx.data.forbidden).toBe(true);

    callFunction.mockResolvedValueOnce(null);
    const ctx2 = bindConfig(page);
    await page.init.call(ctx2);
    expect(ctx2.data.forbidden).toBe(true);
  });

  test('init 成功加载配置（含缺省值）并拉取认证列表', async () => {
    callFunction.mockResolvedValueOnce({ quotas: { normal: 8, verified: 20 }, groupQrFileID: 'qr1' });
    callFunction.mockResolvedValueOnce({ list: [] });
    const ctx = bindConfig(page);
    await page.init.call(ctx);
    expect(ctx.data.quotas).toEqual({ normal: 8, verified: 20 });
    expect(ctx.data.groupQrFileID).toBe('qr1');
    expect(callFunction).toHaveBeenLastCalledWith('admin', { action: 'listVerifications' });

    callFunction.mockResolvedValueOnce({});
    callFunction.mockResolvedValueOnce({ error: 'x' });
    const ctx2 = bindConfig(page);
    await page.init.call(ctx2);
    expect(ctx2.data.quotas).toEqual({ normal: 5, verified: 15 });
    expect(ctx2.data.groupQrFileID).toBe('');
  });

  test('onTab 切换页签并按需懒加载，不重复加载已有数据或当前页签', () => {
    const ctx = bindConfig(page, { tab: 'verifications', verifications: [], reports: [], guests: [] });
    ctx.loadVerifications = jest.fn();
    ctx.loadReports = jest.fn();
    ctx.loadGuests = jest.fn();
    page.onTab.call(ctx, { currentTarget: { dataset: { tab: 'verifications' } } });
    expect(ctx.loadVerifications).not.toHaveBeenCalled();

    page.onTab.call(ctx, { currentTarget: { dataset: { tab: 'reports' } } });
    expect(ctx.data.tab).toBe('reports');
    expect(ctx.loadReports).toHaveBeenCalledTimes(1);

    ctx.data.reports = [{ _id: 'r' }];
    page.onTab.call(ctx, { currentTarget: { dataset: { tab: 'guests' } } });
    expect(ctx.loadGuests).toHaveBeenCalledTimes(1);

    page.onTab.call(ctx, { currentTarget: { dataset: { tab: 'config' } } });
    page.onTab.call(ctx, { currentTarget: { dataset: { tab: 'reports' } } });
    expect(ctx.loadReports).toHaveBeenCalledTimes(1);
    page.onTab.call(ctx, { currentTarget: { dataset: { tab: 'verifications' } } });
    expect(ctx.loadVerifications).toHaveBeenCalledTimes(1);
  });

  test('loadVerifications/loadReports/loadGuests 映射状态并在失败时不覆盖旧数据', async () => {
    callFunction.mockResolvedValueOnce({
      list: [{ _id: 'v1', type: 'identity', status: 'pending' }, { _id: 'v2', type: 'other', status: 'approved' }],
    });
    let ctx = bindConfig(page);
    await page.loadVerifications.call(ctx);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.verifications.map((v) => v.typeText)).toEqual(['身份认证', 'other']);

    callFunction.mockResolvedValueOnce({
      list: [
        { _id: 'r1', status: 'pending' },
        { _id: 'r2', status: 'resolved' },
        { _id: 'r3', status: 'ignored' },
        { _id: 'r4', status: 'weird' },
      ],
    });
    await page.loadReports.call(ctx);
    expect(ctx.data.reports.map((r) => [r.statusText, r.statusTheme])).toEqual([
      ['待处理', 'warning'], ['已处置', 'success'], ['已忽略', 'default'], ['待处理', 'warning'],
    ]);

    callFunction.mockResolvedValueOnce({ list: [{ profileId: 'p1', nickname: '甲' }] });
    ctx.data.keyword = '甲';
    await page.loadGuests.call(ctx);
    expect(callFunction).toHaveBeenLastCalledWith('admin', { action: 'listGuests', keyword: '甲' });
    expect(ctx.data.guests).toEqual([{ profileId: 'p1', nickname: '甲' }]);

    ctx.data.verifications = [{ _id: 'keep' }];
    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    await page.loadVerifications.call(ctx);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.verifications).toEqual([{ _id: 'keep' }]);
    expect(ctx.data.reports).toHaveLength(4);
    expect(ctx.data.guests).toHaveLength(1);

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    await page.loadReports.call(ctx);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.reports).toHaveLength(4);
    callFunction.mockResolvedValueOnce(null);
    await page.loadReports.call(ctx);
    expect(ctx.data.loading).toBe(false);

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    await page.loadGuests.call(ctx);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.guests).toHaveLength(1);
    callFunction.mockResolvedValueOnce(null);
    await page.loadGuests.call(ctx);
    expect(ctx.data.loading).toBe(false);

    callFunction.mockResolvedValueOnce({});
    await page.loadVerifications.call(ctx);
    expect(ctx.data.verifications).toEqual([]);
    callFunction.mockResolvedValueOnce({});
    await page.loadReports.call(ctx);
    expect(ctx.data.reports).toEqual([]);
    callFunction.mockResolvedValueOnce({});
    await page.loadGuests.call(ctx);
    expect(ctx.data.guests).toEqual([]);
  });

  test('onReview 成功/失败提示并刷新列表', async () => {
    callFunction.mockResolvedValueOnce({ ok: true });
    const ctx = bindConfig(page);
    ctx.loadVerifications = jest.fn();
    await page.onReview.call(ctx, { currentTarget: { dataset: { id: 'v1', decision: 'approve' } } });
    expect(callFunction).toHaveBeenCalledWith('admin', { action: 'reviewVerification', verificationId: 'v1', decision: 'approve' });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已通过', icon: 'none' });
    expect(ctx.loadVerifications).toHaveBeenCalled();

    callFunction.mockResolvedValueOnce({ ok: true });
    await page.onReview.call(ctx, { currentTarget: { dataset: { id: 'v1', decision: 'reject' } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已驳回', icon: 'none' });

    callFunction.mockResolvedValueOnce({ error: 'invalid state' });
    await page.onReview.call(ctx, { currentTarget: { dataset: { id: 'v1', decision: 'approve' } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '该申请已处理', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    await page.onReview.call(ctx, { currentTarget: { dataset: { id: 'v1', decision: 'approve' } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '操作失败', icon: 'none' });
    expect(ctx.loadVerifications).toHaveBeenCalledTimes(4);
  });

  test('onHandleReport hide 需二次确认；其他动作直接执行', async () => {
    const ctx = bindConfig(page);
    ctx.doHandleReport = jest.fn();

    page.onHandleReport.call(ctx, { currentTarget: { dataset: { id: 'r1', handle: 'hide' } } });
    const modal = wx.showModal.mock.calls[0][0];
    modal.success({ confirm: false });
    expect(ctx.doHandleReport).not.toHaveBeenCalled();
    await modal.success({ confirm: true });
    expect(ctx.doHandleReport).toHaveBeenCalledWith('r1', 'hide');

    await page.onHandleReport.call(ctx, { currentTarget: { dataset: { id: 'r2', handle: 'ignore' } } });
    expect(ctx.doHandleReport).toHaveBeenLastCalledWith('r2', 'ignore');
  });

  test('doHandleReport 成功/失败提示并刷新列表', async () => {
    const ctx = bindConfig(page);
    ctx.loadReports = jest.fn();
    callFunction.mockResolvedValueOnce({ ok: true });
    await page.doHandleReport.call(ctx, 'r1', 'hide');
    expect(callFunction).toHaveBeenCalledWith('admin', { action: 'handleReport', reportId: 'r1', handle: 'hide' });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已隐藏并结单', icon: 'none' });

    callFunction.mockResolvedValueOnce({ ok: true });
    await page.doHandleReport.call(ctx, 'r2', 'ignore');
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已忽略', icon: 'none' });

    callFunction.mockResolvedValueOnce({ error: 'invalid state' });
    await page.doHandleReport.call(ctx, 'r3', 'hide');
    expect(wx.showToast).toHaveBeenCalledWith({ title: '该举报已处理', icon: 'none' });

    callFunction.mockResolvedValueOnce({ error: 'boom' });
    await page.doHandleReport.call(ctx, 'r4', 'ignore');
    expect(wx.showToast).toHaveBeenCalledWith({ title: '操作失败', icon: 'none' });
    expect(ctx.loadReports).toHaveBeenCalledTimes(4);
  });

  test('onKeywordInput 与 onToggleFlag 计算下一状态', () => {
    const ctx = bindConfig(page, { guests: [{ profileId: 'p1', listed: true, forceHidden: false }] });
    ctx.applyFlag = jest.fn();
    page.onKeywordInput.call(ctx, { detail: { value: '张' } });
    expect(ctx.data.keyword).toBe('张');

    page.onToggleFlag.call(ctx, { currentTarget: { dataset: { id: 'missing', field: 'listed' } } });
    expect(ctx.applyFlag).not.toHaveBeenCalled();
    page.onToggleFlag.call(ctx, { currentTarget: { dataset: { id: 'p1', field: 'listed' } } });
    expect(ctx.applyFlag).toHaveBeenLastCalledWith('p1', 'listed', false);
    page.onToggleFlag.call(ctx, { currentTarget: { dataset: { id: 'p1', field: 'forceHidden' } } });
    expect(ctx.applyFlag).toHaveBeenLastCalledWith('p1', 'forceHidden', true);
  });

  test('applyFlag 成功更新目标嘉宾并提示四种动作；失败不改数据', async () => {
    const guests = [{ profileId: 'p1', listed: true, forceHidden: false }, { profileId: 'p2', listed: true, forceHidden: false }];
    const cases = [
      ['listed', true, '已上架', { listed: true, forceHidden: false }],
      ['listed', false, '已下架', { listed: false, forceHidden: false }],
      ['forceHidden', true, '已强制隐藏', { listed: false, forceHidden: true }],
      ['forceHidden', false, '已恢复展示', { listed: false, forceHidden: false }],
    ];
    for (const [field, value, msg, res] of cases) {
      callFunction.mockResolvedValueOnce(res);
      const ctx = bindConfig(page, { guests: guests.map((g) => Object.assign({}, g)) });
      await page.applyFlag.call(ctx, 'p1', field, value);
      expect(callFunction).toHaveBeenLastCalledWith('admin', Object.assign({ action: 'setProfileFlags', profileId: 'p1' }, { [field]: value }));
      expect(ctx.data.guests[0]).toMatchObject(res);
      expect(ctx.data.guests[1]).toEqual(guests[1]);
      expect(wx.showToast).toHaveBeenLastCalledWith({ title: msg, icon: 'none' });
    }

    callFunction.mockResolvedValueOnce({ error: 'nope' });
    const ctx = bindConfig(page, { guests: guests.map((g) => Object.assign({}, g)) });
    await page.applyFlag.call(ctx, 'p1', 'listed', false);
    expect(ctx.data.guests[0].listed).toBe(true);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败', icon: 'none' });
  });

  test('onQuotaInput 仅接受非负数字，其余归零', () => {
    const ctx = bindConfig(page, { quotas: { normal: 5, verified: 15 } });
    page.onQuotaInput.call(ctx, { currentTarget: { dataset: { key: 'normal' } }, detail: { value: '12' } });
    expect(ctx.data.quotas.normal).toBe(12);
    page.onQuotaInput.call(ctx, { currentTarget: { dataset: { key: 'verified' } }, detail: { value: '-3' } });
    expect(ctx.data.quotas.verified).toBe(0);
    page.onQuotaInput.call(ctx, { currentTarget: { dataset: { key: 'verified' } }, detail: { value: 'abc' } });
    expect(ctx.data.quotas.verified).toBe(0);
    page.onQuotaInput.call(ctx, { currentTarget: { dataset: { key: 'normal' } }, detail: { value: '7.5' } });
    expect(ctx.data.quotas.normal).toBe(7.5);
  });

  test('onSaveQuotas 防重入，成功/失败提示', async () => {
    callFunction.mockResolvedValueOnce({ ok: true });
    const ctx = bindConfig(page, { quotas: { normal: 6, verified: 16 } });
    await page.onSaveQuotas.call(ctx);
    expect(callFunction).toHaveBeenCalledWith('admin', { action: 'saveQuotas', normal: 6, verified: 16 });
    expect(ctx.data.savingQuotas).toBe(false);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已保存，立即生效', icon: 'success' });

    callFunction.mockResolvedValueOnce({ error: 'bad quota' });
    await page.onSaveQuotas.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '配额需为非负数字', icon: 'none' });

    const busy = bindConfig(page, { savingQuotas: true });
    await page.onSaveQuotas.call(busy);
    expect(callFunction).toHaveBeenCalledTimes(2);
  });

  test('onChooseQr 上传+保存成功；上传失败/保存失败/重复点击/fail 兜底', async () => {
    const ctx = bindConfig(page, { uploadingQr: true });
    await page.onChooseQr.call(ctx);
    expect(wx.chooseMedia).not.toHaveBeenCalled();

    const okCtx = bindConfig(page, { uploadingQr: false });
    uploadImage.mockResolvedValueOnce('cloud://qr.png');
    callFunction.mockResolvedValueOnce({ ok: true });
    wx.chooseMedia.mockImplementationOnce((o) => {
      o.success({ tempFiles: [{ tempFilePath: '/tmp/qr.png' }] });
      o.fail();
    });
    await page.onChooseQr.call(okCtx);
    await flush();
    expect(uploadImage).toHaveBeenCalledWith('group-qrcode', '/tmp/qr.png');
    expect(callFunction).toHaveBeenCalledWith('admin', { action: 'saveGroupQr', fileID: 'cloud://qr.png' });
    expect(okCtx.data.groupQrFileID).toBe('cloud://qr.png');
    expect(okCtx.data.uploadingQr).toBe(false);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '群二维码已更新', icon: 'success' });

    uploadImage.mockResolvedValueOnce('');
    const failUpload = bindConfig(page, { uploadingQr: false });
    wx.chooseMedia.mockImplementationOnce((o) => o.success({ tempFiles: [{ tempFilePath: '/tmp/x.png' }] }));
    await page.onChooseQr.call(failUpload);
    await flush();
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '图片上传失败', icon: 'none' });

    uploadImage.mockResolvedValueOnce('cloud://qr2.png');
    callFunction.mockResolvedValueOnce({ error: 'save fail' });
    const failSave = bindConfig(page, { uploadingQr: false });
    wx.chooseMedia.mockImplementationOnce((o) => o.success({ tempFiles: [{ tempFilePath: '/tmp/y.png' }] }));
    await page.onChooseQr.call(failSave);
    await flush();
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '保存失败', icon: 'none' });
    expect(failSave.data.groupQrFileID).toBe('');
  });

  test('onPreviewQr 空值不预览；材料预览透传', () => {
    const ctx = bindConfig(page, { groupQrFileID: '' });
    page.onPreviewQr.call(ctx);
    expect(wx.previewImage).not.toHaveBeenCalled();
    ctx.data.groupQrFileID = 'cloud://qr.png';
    page.onPreviewQr.call(ctx);
    expect(wx.previewImage).toHaveBeenCalledWith({ urls: ['cloud://qr.png'], fail: expect.any(Function) });

    page.onPreview.call(ctx, { currentTarget: { dataset: { url: 'u1', urls: ['u1', 'u2'] } } });
    expect(wx.previewImage).toHaveBeenLastCalledWith({ urls: ['u1', 'u2'], current: 'u1', fail: expect.any(Function) });
  });

  test('onRestoreReport 二次确认后恢复展示，成功/失败提示并刷新举报列表', async () => {
    const ctx = bindConfig(page);
    ctx.loadReports = jest.fn();
    ctx.doRestoreReport = jest.fn();

    page.onRestoreReport.call(ctx, { currentTarget: { dataset: { id: 'pB' } } });
    const modal = wx.showModal.mock.calls[0][0];
    expect(modal.title).toBe('恢复资料展示');
    modal.success({ confirm: false });
    expect(ctx.doRestoreReport).not.toHaveBeenCalled();
    await modal.success({ confirm: true });
    expect(ctx.doRestoreReport).toHaveBeenCalledWith('pB');

    callFunction.mockResolvedValueOnce({ profileId: 'pB', listed: true, forceHidden: false });
    await page.doRestoreReport.call(ctx, 'pB');
    expect(callFunction).toHaveBeenLastCalledWith('admin', { action: 'setProfileFlags', profileId: 'pB', forceHidden: false });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已恢复展示', icon: 'none' });
    expect(ctx.loadReports).toHaveBeenCalledTimes(1);

    callFunction.mockResolvedValueOnce({ error: 'not found' });
    await page.doRestoreReport.call(ctx, 'p-missing');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '操作失败', icon: 'none' });
    expect(ctx.loadReports).toHaveBeenCalledTimes(1);

    callFunction.mockResolvedValueOnce(null);
    await page.doRestoreReport.call(ctx, 'p-null');
    expect(ctx.loadReports).toHaveBeenCalledTimes(1);
  });
});