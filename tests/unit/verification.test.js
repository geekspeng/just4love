// tests/unit/verification.test.js —— 我的认证：状态映射、材料上传与提交状态机
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadImage: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { uploadImage } = require('../../miniprogram/utils/upload.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/verification/verification.js']);
});
beforeEach(() => {
  global.wx = {
    showToast: jest.fn(),
    chooseMedia: jest.fn(),
    previewImage: jest.fn((o) => o.fail && o.fail()),
  };
});
afterEach(() => jest.clearAllMocks());

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

const item = (over = {}) => Object.assign({
  type: 'identity', typeText: '身份认证', status: 'none', statusText: '未提交', statusTheme: 'default',
  editable: true, materials: [], shots: [], submitting: false,
}, over);

describe('pages/verification', () => {
  test('onShow 触发加载', () => {
    const ctx = bindConfig(page);
    callFunction.mockResolvedValueOnce({ list: [] });
    page.onShow.call(ctx);
    expect(ctx.data.loading).toBe(true);
  });

  test('loadList 映射状态/类型/可编辑性与已提交材料；防重入与失败提示', async () => {
    callFunction.mockResolvedValueOnce({
      list: [
        { type: 'identity', status: 'none' },
        { type: 'education', status: 'pending', materialFileIDs: ['m1'] },
        { type: 'career', status: 'approved' },
        { type: 'custom', status: 'rejected' },
        { type: 'education', status: 'weird' },
      ],
    });
    const ctx = bindConfig(page);
    const p = page.loadList.call(ctx);
    expect(ctx.data.loading).toBe(true);
    await page.loadList.call(ctx); // loading guard
    await p;
    expect(callFunction).toHaveBeenCalledTimes(1);
    expect(ctx.data.loading).toBe(false);
    const items = ctx.data.items;
    expect(items.map((x) => x.typeText)).toEqual(['身份认证', '学历认证', '职业认证', 'custom', '学历认证']);
    expect(items.map((x) => x.statusText)).toEqual(['未提交', '审核中', '已认证', '已驳回', '未提交']);
    expect(items.map((x) => x.statusTheme)).toEqual(['default', 'warning', 'success', 'danger', 'default']);
    expect(items.map((x) => x.editable)).toEqual([true, false, false, true, false]);
    expect(items[1].materials).toEqual(['m1']);
    expect(items[0].materials).toEqual([]);
    expect(items.every((x) => x.shots.length === 0 && x.submitting === false)).toBe(true);

    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    await page.loadList.call(ctx);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '加载失败，请稍后再试', icon: 'none' });

    callFunction.mockResolvedValueOnce({});
    await page.loadList.call(ctx);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.items).toEqual([]);
  });

  test('onAddShot 校验可编辑与上限，success 逐图上传', async () => {
    const ctx = bindConfig(page, { items: [item(), item({ status: 'pending', editable: false, shots: [] })] });
    page.onAddShot.call(ctx, { currentTarget: { dataset: { idx: '9' } } });
    page.onAddShot.call(ctx, { currentTarget: { dataset: { idx: '1' } } });
    expect(wx.chooseMedia).not.toHaveBeenCalled();

    ctx.data.items[0].shots = [1, 2, 3].map((i) => ({ local: String(i), fileID: '', uploading: false }));
    page.onAddShot.call(ctx, { currentTarget: { dataset: { idx: '0' } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '最多 3 张材料', icon: 'none' });

    uploadImage.mockResolvedValue('cloud://x');
    wx.chooseMedia.mockImplementationOnce((o) => {
      o.success({ tempFiles: [{ tempFilePath: '/tmp/1.png' }] });
      o.fail();
    });
    ctx.data.items[0].shots = [];
    page.onAddShot.call(ctx, { currentTarget: { dataset: { idx: '0' } } });
    expect(wx.chooseMedia).toHaveBeenCalledWith(expect.objectContaining({ count: 3, mediaType: ['image'] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(ctx.data.items[0].shots).toEqual([{ local: '/tmp/1.png', fileID: 'cloud://x', uploading: false }]);
  });

  test('uploadShot 成功/失败/上传中槽位被删均按 local 定位', async () => {
    uploadImage.mockResolvedValueOnce('cloud://v.png');
    const ctx = bindConfig(page, { items: [item()] });
    await page.uploadShot.call(ctx, 0, '/tmp/a.png');
    expect(ctx.data.items[0].shots).toEqual([{ local: '/tmp/a.png', fileID: 'cloud://v.png', uploading: false }]);

    uploadImage.mockResolvedValueOnce('');
    await page.uploadShot.call(ctx, 0, '/tmp/b.png');
    expect(ctx.data.items[0].shots).toEqual([{ local: '/tmp/a.png', fileID: 'cloud://v.png', uploading: false }]);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '材料上传失败', icon: 'none' });

    const d = deferred();
    uploadImage.mockReturnValueOnce(d.promise);
    const p = page.uploadShot.call(ctx, 0, '/tmp/c.png');
    expect(ctx.data.items[0].shots).toHaveLength(2);
    page.onRemoveShot.call(ctx, { currentTarget: { dataset: { idx: 0, local: '/tmp/c.png' } } });
    d.resolve('cloud://late.png');
    await p;
    expect(ctx.data.items[0].shots.map((s) => s.local)).toEqual(['/tmp/a.png']);
  });

  test('onRemoveShot 忽略不存在项，按 local 移除', () => {
    const ctx = bindConfig(page, {
      items: [item({ shots: [{ local: 'a', fileID: '1', uploading: false }, { local: 'b', fileID: '2', uploading: false }] })],
    });
    page.onRemoveShot.call(ctx, { currentTarget: { dataset: { idx: 5, local: 'a' } } });
    expect(ctx.data.items[0].shots).toHaveLength(2);
    page.onRemoveShot.call(ctx, { currentTarget: { dataset: { idx: '0', local: 'a' } } });
    expect(ctx.data.items[0].shots.map((s) => s.local)).toEqual(['b']);
  });

  test('onSubmit 校验：无效项/提交中/上传中/无材料', async () => {
    const ctx = bindConfig(page, {
      items: [
        item({ submitting: true }),
        item({ shots: [{ local: 'a', fileID: '', uploading: true }] }),
        item(),
      ],
    });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 9 } } });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 0 } } });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 1 } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '材料上传中，请稍候', icon: 'none' });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 2 } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '请先上传证明材料', icon: 'none' });
    expect(callFunction).not.toHaveBeenCalled();
  });

  test('onSubmit 成功/重复提交 unchanged/失败映射并刷新列表', async () => {
    const testItem = () => item({ shots: [{ local: 'a', fileID: 'cloud://a', uploading: false }] });
    callFunction.mockResolvedValueOnce({ ok: true });
    callFunction.mockResolvedValueOnce({ list: [] });
    let ctx = bindConfig(page, { items: [testItem()] });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: '0' } } });
    expect(callFunction).toHaveBeenNthCalledWith(1, 'submitVerification', { type: 'identity', materialFileIDs: ['cloud://a'] });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已提交，等待审核', icon: 'none' });
    expect(callFunction).toHaveBeenNthCalledWith(2, 'getMyVerifications');
    await new Promise((r) => setTimeout(r, 0));

    callFunction.mockResolvedValueOnce({ unchanged: true });
    callFunction.mockResolvedValueOnce({ list: [] });
    ctx = bindConfig(page, { items: [testItem()] });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 0 } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '该认证已在审核中', icon: 'none' });
    await new Promise((r) => setTimeout(r, 0));

    callFunction.mockResolvedValueOnce({ error: 'invalid materials' });
    ctx = bindConfig(page, { items: [testItem()] });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 0 } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '材料需为 1-3 张图片', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    ctx = bindConfig(page, { items: [testItem()] });
    await page.onSubmit.call(ctx, { currentTarget: { dataset: { idx: 0 } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '提交失败，请稍后再试', icon: 'none' });
    expect(ctx.data.items[0].submitting).toBe(false);
  });

  test('onPreview 透传当前图与列表', () => {
    page.onPreview.call(bindConfig(page), { currentTarget: { dataset: { url: 'a', urls: ['a', 'b'] } } });
    expect(wx.previewImage).toHaveBeenCalledWith({ urls: ['a', 'b'], current: 'a', fail: expect.any(Function) });
  });
});
