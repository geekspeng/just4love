// tests/unit/album-edit.test.js —— 相册编辑：5 分类槽位、选图上传即时保存、删除
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({ ensureLogin: jest.fn() }));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadImageWithThumb: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin } = require('../../miniprogram/utils/auth.js');
const { uploadImageWithThumb } = require('../../miniprogram/utils/upload.js');
const { ALBUM_CATEGORIES } = require('../../miniprogram/utils/options.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/album-edit/album-edit.js']);
});
beforeEach(() => {
  global.wx = {
    chooseMedia: jest.fn(),
    showLoading: jest.fn(),
    hideLoading: jest.fn(),
    showToast: jest.fn(),
    previewImage: jest.fn(),
    showModal: jest.fn(),
  };
});
afterEach(() => jest.clearAllMocks());

describe('pages/album-edit', () => {
  test('onLoad 将已有相册映射到 5 个指定分类槽位', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    const album = [
      { category: ALBUM_CATEGORIES[1], fileID: 'f1', thumbFileID: 't1' },
      { category: ALBUM_CATEGORIES[3], fileID: 'f3' },
    ];
    callFunction.mockResolvedValueOnce({ profile: { album } });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.userId).toBe('u1');
    expect(ctx.data.album).toEqual(album);
    expect(ctx.data.slots).toEqual(ALBUM_CATEGORIES.map((category) => {
      const hit = album.find((a) => a.category === category);
      return {
        category,
        fileID: hit ? hit.fileID : '',
        thumbFileID: hit ? hit.thumbFileID || '' : '',
      };
    }));
  });

  test('onLoad 无登录/无资料时 userId 空、槽位全空', async () => {
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce({});
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.userId).toBe('');
    expect(ctx.data.slots.every((s) => s.fileID === '')).toBe(true);
  });

  test('onChoose 选图上传成功后替换同分类并持久化（含缩略图）', async () => {
    uploadImageWithThumb.mockResolvedValueOnce({ fileID: 'cloud://new.png', thumbFileID: 'cloud://new-thumb.png' });
    callFunction.mockResolvedValueOnce({ profile: { album: [] } });
    wx.chooseMedia.mockImplementationOnce((o) => o.success({ tempFiles: [{ tempFilePath: '/tmp/a.png' }] }));
    const ctx = bindConfig(page, {
      userId: 'u1',
      album: [{ category: ALBUM_CATEGORIES[0], fileID: 'old' }],
      slots: page.buildSlots([{ category: ALBUM_CATEGORIES[0], fileID: 'old' }]),
    });
    await page.onChoose.call(ctx, { currentTarget: { dataset: { category: ALBUM_CATEGORIES[0] } } });
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadImageWithThumb).toHaveBeenCalledWith('album/u1', '/tmp/a.png');
    expect(wx.showLoading).toHaveBeenCalled();
    expect(wx.hideLoading).toHaveBeenCalled();
    expect(ctx.data.album).toEqual([{
      category: ALBUM_CATEGORIES[0], fileID: 'cloud://new.png', thumbFileID: 'cloud://new-thumb.png',
    }]);
    expect(ctx.data.slots[0].fileID).toBe('cloud://new.png');
    expect(ctx.data.slots[0].thumbFileID).toBe('cloud://new-thumb.png');
    expect(callFunction).toHaveBeenCalledWith('updateProfile', { patch: { album: ctx.data.album } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已保存', icon: 'success' });
  });

  test('onChoose 无 userId 时用 unknown 路径；上传失败提示且不保存', async () => {
    uploadImageWithThumb.mockResolvedValueOnce(null);
    wx.chooseMedia.mockImplementationOnce((o) => o.success({ tempFiles: [{ tempFilePath: '/tmp/b.png' }] }));
    const ctx = bindConfig(page, { userId: '' });
    await page.onChoose.call(ctx, { currentTarget: { dataset: { category: ALBUM_CATEGORIES[2] } } });
    await new Promise((r) => setTimeout(r, 0));
    expect(uploadImageWithThumb).toHaveBeenCalledWith('album/unknown', '/tmp/b.png');
    expect(ctx.data.album).toEqual([]);
    expect(callFunction).not.toHaveBeenCalled();
    expect(wx.showToast).toHaveBeenCalledWith({ title: '上传失败', icon: 'none' });
  });

  test('onPreview 仅已存在分类可预览', () => {
    const album = [{ category: ALBUM_CATEGORIES[0], fileID: 'f0' }, { category: ALBUM_CATEGORIES[2], fileID: 'f2' }];
    const ctx = bindConfig(page, { album });
    page.onPreview.call(ctx, { currentTarget: { dataset: { category: ALBUM_CATEGORIES[0] } } });
    expect(wx.previewImage).toHaveBeenCalledWith({ current: 'f0', urls: ['f0', 'f2'] });
    wx.previewImage.mockClear();
    page.onPreview.call(ctx, { currentTarget: { dataset: { category: ALBUM_CATEGORIES[1] } } });
    expect(wx.previewImage).not.toHaveBeenCalled();
  });

  test('onRemove 二次确认：取消不删，确认删除并保存', async () => {
    const ctx = bindConfig(page, {
      album: [{ category: ALBUM_CATEGORIES[0], fileID: 'f0' }, { category: ALBUM_CATEGORIES[1], fileID: 'f1' }],
    });
    callFunction.mockResolvedValueOnce({ profile: {} });
    wx.showModal.mockImplementationOnce((o) => o.success({ confirm: false }));
    await page.onRemove.call(ctx, { currentTarget: { dataset: { category: ALBUM_CATEGORIES[0] } } });
    expect(ctx.data.album).toHaveLength(2);

    wx.showModal.mockImplementationOnce((o) => o.success({ confirm: true }));
    await page.onRemove.call(ctx, { currentTarget: { dataset: { category: ALBUM_CATEGORIES[0] } } });
    // wait for async success callback microtasks
    await new Promise((r) => setTimeout(r, 0));
    expect(ctx.data.album).toEqual([{ category: ALBUM_CATEGORIES[1], fileID: 'f1' }]);
    expect(callFunction).toHaveBeenCalledWith('updateProfile', { patch: { album: [{ category: ALBUM_CATEGORIES[1], fileID: 'f1' }] } });
  });

  test('persist 失败展示错误或兜底文案', async () => {
    callFunction.mockResolvedValueOnce({ error: 'quota exceeded' });
    const ctx = bindConfig(page);
    await page.persist.call(ctx, []);
    expect(wx.showToast).toHaveBeenCalledWith({ title: 'quota exceeded', icon: 'none' });
    callFunction.mockResolvedValueOnce(null);
    await page.persist.call(ctx, []);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '保存失败', icon: 'none' });
  });

  test('槽位缩略图优先展示 thumbFileID，旧数据回退原图', () => {
    const fs = require('fs');
    const path = require('path');
    const wxml = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/pages/album-edit/album-edit.wxml'), 'utf8');
    expect(wxml).toMatch(/src="\{\{item\.thumbFileID \|\| item\.fileID\}\}"/);
  });
});
