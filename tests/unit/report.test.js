// tests/unit/report.test.js —— 举报表单：类型/描述/截图上传并发与提交校验
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadImage: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { uploadImage } = require('../../miniprogram/utils/upload.js');
const { REPORT_TYPES } = require('../../miniprogram/utils/options.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/report/report.js']);
});
beforeEach(() => {
  global.wx = {
    showToast: jest.fn(),
    chooseMedia: jest.fn(),
    navigateBack: jest.fn((o) => o.fail && o.fail()),
  };
});
afterEach(() => jest.clearAllMocks());

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

describe('pages/report', () => {
  test('onLoad 记录 targetId，缺省为空', () => {
    let ctx = bindConfig(page);
    page.onLoad.call(ctx, { id: 'p1' });
    expect(ctx.data.targetId).toBe('p1');
    ctx = bindConfig(page);
    page.onLoad.call(ctx);
    expect(ctx.data.targetId).toBe('');
  });

  test('类型单选与描述输入', () => {
    const ctx = bindConfig(page);
    page.onToggleType.call(ctx, { currentTarget: { dataset: { item: REPORT_TYPES[1] } } });
    expect(ctx.data.selectedType).toBe(REPORT_TYPES[1]);
    expect(ctx.data.types.map((t) => t.on)).toEqual(REPORT_TYPES.map((t) => t === REPORT_TYPES[1]));

    page.onInputDesc.call(ctx, { detail: { value: '  描述  ' } });
    expect(ctx.data.description).toBe('  描述  ');
  });

  test('onAddShot：满 3 张提示；未满调用 chooseMedia 并逐个上传；fail 静默', async () => {
    const full = bindConfig(page, { shots: [1, 2, 3].map((i) => ({ local: String(i), fileID: '', uploading: false })) });
    await page.onAddShot.call(full);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '最多 3 张截图', icon: 'none' });
    expect(wx.chooseMedia).not.toHaveBeenCalled();

    uploadImage.mockResolvedValue('');
    wx.chooseMedia.mockImplementationOnce((o) => {
      o.success({ tempFiles: [{ tempFilePath: '/tmp/1.png' }, { tempFilePath: '/tmp/2.png' }] });
      o.fail();
    });
    const ctx = bindConfig(page);
    await page.onAddShot.call(ctx);
    expect(wx.chooseMedia).toHaveBeenCalledWith(expect.objectContaining({ count: 3, mediaType: ['image'] }));
    await new Promise((r) => setTimeout(r, 0));
    // 上传失败槽位被移除并 toast
    expect(ctx.data.shots).toEqual([]);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '截图上传失败', icon: 'none' });
  });

  test('uploadShot 成功回填 fileID；上传中槽位被删则丢弃结果', async () => {
    uploadImage.mockResolvedValueOnce('cloud://shot.png');
    const ctx = bindConfig(page);
    await page.uploadShot.call(ctx, '/tmp/a.png');
    expect(ctx.data.shots).toEqual([{ local: '/tmp/a.png', fileID: 'cloud://shot.png', uploading: false }]);

    const d = deferred();
    uploadImage.mockReturnValueOnce(d.promise);
    const ctx2 = bindConfig(page);
    const p = page.uploadShot.call(ctx2, '/tmp/b.png');
    expect(ctx2.data.shots).toEqual([{ local: '/tmp/b.png', fileID: '', uploading: true }]);
    page.onRemoveShot.call(ctx2, { currentTarget: { dataset: { index: 0 } } });
    expect(ctx2.data.shots).toEqual([]);
    d.resolve('cloud://late.png');
    await p;
    expect(ctx2.data.shots).toEqual([]);
  });

  test('onRemoveShot / onBack', () => {
    const ctx = bindConfig(page, {
      shots: [{ local: 'a', fileID: 'f1', uploading: false }, { local: 'b', fileID: 'f2', uploading: false }],
    });
    page.onRemoveShot.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(ctx.data.shots.map((s) => s.local)).toEqual(['b']);
    page.onBack.call(ctx);
    expect(wx.navigateBack).toHaveBeenCalled();
  });

  test('onSubmit 校验：重复提交/无类型/无描述/截图上传中', async () => {
    const busy = bindConfig(page, { submitting: true });
    await page.onSubmit.call(busy);
    expect(callFunction).not.toHaveBeenCalled();

    const ctx = bindConfig(page);
    await page.onSubmit.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '请选择举报类型', icon: 'none' });

    ctx.data.selectedType = REPORT_TYPES[0];
    ctx.data.description = '   ';
    await page.onSubmit.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '请填写举报描述', icon: 'none' });

    ctx.data.description = '说明';
    ctx.data.shots = [{ local: 'a', fileID: '', uploading: true }];
    await page.onSubmit.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '截图上传中，请稍候', icon: 'none' });
    expect(callFunction).not.toHaveBeenCalled();
  });

  test('onSubmit 成功提交裁掉描述首尾空白；失败提示并复位 submitting', async () => {
    callFunction.mockResolvedValueOnce({ _id: 'r1' });
    const ctx = bindConfig(page, {
      targetId: 'p1',
      selectedType: REPORT_TYPES[0],
      description: '  说明  ',
      shots: [{ local: 'a', fileID: 'cloud://a', uploading: false }, { local: 'b', fileID: 'cloud://b', uploading: false }],
    });
    await page.onSubmit.call(ctx);
    expect(callFunction).toHaveBeenCalledWith('report', {
      targetId: 'p1',
      type: REPORT_TYPES[0],
      description: '说明',
      screenshotFileIDs: ['cloud://a', 'cloud://b'],
    });
    expect(ctx.data.submitting).toBe(false);
    expect(ctx.data.submitted).toBe(true);

    callFunction.mockResolvedValueOnce({ error: 'invalid type' });
    const ctx2 = bindConfig(page, { selectedType: REPORT_TYPES[0], description: 'x' });
    await page.onSubmit.call(ctx2);
    expect(ctx2.data.submitting).toBe(false);
    expect(ctx2.data.submitted).toBe(false);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '提交失败，请稍后再试', icon: 'none' });
  });
});
