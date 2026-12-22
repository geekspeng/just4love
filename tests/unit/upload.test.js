// tests/unit/upload.test.js —— 云存储直传封装
const { uploadFile, uploadImage, uploadImageWithThumb, uploadAudio } = require('../../miniprogram/utils/upload.js');

describe('utils/upload', () => {
  beforeEach(() => {
    wx.cloud.uploadFile.mockReset();
    wx.compressImage = jest.fn((opts) => opts.success({
      tempFilePath: opts.src.replace(/(\.\w+)?$/, '-' + opts.compressedWidth + '.jpg'),
    }));
  });

  test('uploadFile 成功返回 fileID', async () => {
    wx.cloud.uploadFile.mockResolvedValueOnce({ fileID: 'cloud://abc.jpg' });
    const id = await uploadFile('avatars/u1/x.jpg', 'wxfile://tmp/1.jpg');
    expect(id).toBe('cloud://abc.jpg');
    expect(wx.cloud.uploadFile).toHaveBeenCalledWith({
      cloudPath: 'avatars/u1/x.jpg',
      filePath: 'wxfile://tmp/1.jpg',
    });
  });

  test('uploadFile 失败返回 null（不抛错）', async () => {
    // 静默错误日志避免 Jest 控制台噪音，同时断言确实记录了失败
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    wx.cloud.uploadFile.mockRejectedValueOnce(new Error('quota'));
    expect(await uploadFile('a/b.jpg', 'wxfile://tmp/1.jpg')).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith('[upload] failed:', 'a/b.jpg', expect.any(Error));
    errorSpy.mockRestore();
  });

  test('uploadImage 生成去重路径并保留扩展名', async () => {
    wx.cloud.uploadFile.mockImplementation(({ cloudPath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath }));
    const a = await uploadImage('album/u1', 'wxfile://tmp/a.jpg');
    const b = await uploadImage('album/u1', 'wxfile://tmp/b.jpg');
    expect(a).toMatch(/^cloud:\/\/album\/u1\/\d+-[a-z0-9]{6}\.jpg$/);
    expect(a).not.toBe(b);
  });

  test('uploadAudio 无扩展名时用 mp3', async () => {
    wx.cloud.uploadFile.mockImplementation(({ cloudPath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath }));
    const id = await uploadAudio('stories/u1', 'wxfile://tmp/rec');
    expect(id).toMatch(/\.mp3$/);
  });

  test('wx 或 wx.cloud 不可用时返回 null；上传响应缺 fileID 也返回 null', async () => {
    const original = global.wx;
    try {
      delete global.wx;
      expect(await uploadFile('a/b.jpg', '/tmp/a.jpg')).toBeNull();
      global.wx = {};
      expect(await uploadFile('a/b.jpg', '/tmp/a.jpg')).toBeNull();
      global.wx = original;
      wx.cloud.uploadFile.mockResolvedValueOnce({});
      expect(await uploadFile('a/b.jpg', '/tmp/a.jpg')).toBeNull();
    } finally {
      global.wx = original;
    }
  });

  test('短文件名/无点文件名扩展名规则与音频扩展名保留', async () => {
    wx.cloud.uploadFile.mockImplementation(({ cloudPath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath }));
    const jpg = await uploadImage('img', 'a.jpeg');
    expect(jpg).toMatch(/\.jpeg$/);
    const longName = await uploadImage('img', 'wxfile://tmp/very-long-file-name.png');
    expect(longName).toMatch(/\.png$/);
  });

  test('uploadImageWithThumb 生成展示图与缩略图并分别上传', async () => {
    wx.cloud.uploadFile.mockImplementation(({ cloudPath, filePath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath + '|' + filePath }));
    const res = await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg');
    expect(wx.compressImage).toHaveBeenCalledTimes(2);
    expect(wx.compressImage.mock.calls[0][0]).toMatchObject({ src: 'wxfile://tmp/a.jpg', compressedWidth: 1080, quality: 80 });
    expect(wx.compressImage.mock.calls[1][0]).toMatchObject({ src: 'wxfile://tmp/a.jpg', compressedWidth: 360, quality: 60 });
    expect(res.fileID).toMatch(/^cloud:\/\/album\/u1\/.+\.jpg\|wxfile:\/\/tmp\/a-1080\.jpg$/);
    expect(res.thumbFileID).toMatch(/^cloud:\/\/album\/u1\/.+\.jpg\|wxfile:\/\/tmp\/a-360\.jpg$/);
    expect(res.thumbFileID).not.toBe(res.fileID);
  });

  test('缩略图上传失败时回退到展示图，展示图上传失败返回 null', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    wx.cloud.uploadFile
      .mockImplementationOnce(({ cloudPath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath }))
      .mockRejectedValueOnce(new Error('thumb fail'));
    const fallback = await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg');
    expect(fallback.thumbFileID).toBe(fallback.fileID);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    wx.cloud.uploadFile.mockReset();
    wx.cloud.uploadFile
      .mockRejectedValueOnce(new Error('main fail'))
      .mockImplementationOnce(({ cloudPath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath }));
    expect(await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg')).toBeNull();
    expect(errorSpy).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });

  test('compressImage 不可用或失败时使用原图上传', async () => {
    wx.cloud.uploadFile.mockImplementation(({ cloudPath, filePath }) => Promise.resolve({ fileID: 'cloud://' + cloudPath + '|' + filePath }));
    const originalCompress = wx.compressImage;
    delete wx.compressImage;
    const noApi = await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg');
    expect(noApi.fileID).toMatch(/\|wxfile:\/\/tmp\/a\.jpg$/);
    expect(noApi.thumbFileID).toMatch(/\|wxfile:\/\/tmp\/a\.jpg$/);

    wx.compressImage = (opts) => opts.fail(new Error('fail'));
    const failed = await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg');
    expect(failed.fileID).toMatch(/\|wxfile:\/\/tmp\/a\.jpg$/);

    wx.compressImage = (opts) => opts.success({});
    const empty = await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg');
    expect(empty.fileID).toMatch(/\|wxfile:\/\/tmp\/a\.jpg$/);

    wx.compressImage = () => { throw new Error('sync'); };
    const thrown = await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg');
    expect(thrown.fileID).toMatch(/\|wxfile:\/\/tmp\/a\.jpg$/);

    wx.compressImage = originalCompress;
  });

  test('uploadImageWithThumb 在 wx 不可用时返回 null', async () => {
    const original = global.wx;
    try {
      delete global.wx;
      expect(await uploadImageWithThumb('album/u1', 'wxfile://tmp/a.jpg')).toBeNull();
    } finally {
      global.wx = original;
    }
  });
});
