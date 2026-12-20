// tests/unit/story-edit-audio.test.js —— 我的故事试听：云文件解析与播放异常复位
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({ ensureLogin: jest.fn() }));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadAudio: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin } = require('../../miniprogram/utils/auth.js');

let pageConfig;
let audio;

beforeAll(() => {
  global.Page = (cfg) => { pageConfig = cfg; };
});

beforeEach(() => {
  callFunction.mockReset();
  ensureLogin.mockReset();
  wx.showToast.mockClear();
  audio = {
    src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
    onEnded: jest.fn(), onError: jest.fn(),
  };
  audio.onEnded.mockImplementation((cb) => { audio.endedCb = cb; });
  audio.onError.mockImplementation((cb) => { audio.errorCb = cb; });
  wx.createInnerAudioContext = jest.fn(() => audio);
  wx.getRecorderManager = jest.fn(() => ({
    onStart: jest.fn(), onStop: jest.fn(), onError: jest.fn(), start: jest.fn(), stop: jest.fn(),
  }));
  wx.cloud.getTempFileURL = jest.fn((opts) => {
    const res = {
      fileList: opts.fileList.map((id) => ({
        fileID: id,
        tempFileURL: 'https://cdn.example/' + id.replace(/^cloud:\/\//, ''),
      })),
    };
    if (typeof opts.success === 'function') opts.success(res);
    return Promise.resolve(res);
  });
  jest.isolateModules(() => {
    require('../../miniprogram/pages/story-edit/story-edit.js');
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

describe('pages/story-edit 语音试听', () => {
  test('点击试听先把云文件解析为临时 URL，关闭静音开关并播放', async () => {
    ensureLogin.mockResolvedValue({ userId: 'u1' });
    callFunction.mockResolvedValue({ profile: { stories: [{ topic: '我的周末', audioFileID: 'cloud://s1.mp3' }] } });
    const ctx = makeCtx();
    await pageConfig.onLoad.call(ctx);
    await pageConfig.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: 0 } } });
    expect(wx.cloud.getTempFileURL).toHaveBeenCalledWith(expect.objectContaining({ fileList: ['cloud://s1.mp3'] }));
    expect(audio.src).toBe('https://cdn.example/s1.mp3');
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(audio.obeyMuteSwitch).toBe(false);
    expect(ctx.data.playingIndex).toBe(0);
    pageConfig.onUnload.call(ctx);
  });

  test('播放失败时复位状态并提示', async () => {
    ensureLogin.mockResolvedValue({ userId: 'u1' });
    callFunction.mockResolvedValue({ profile: { stories: [{ topic: '我的周末', audioFileID: 'cloud://s1.mp3' }] } });
    const ctx = makeCtx();
    await pageConfig.onLoad.call(ctx);
    await pageConfig.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: 0 } } });
    audio.errorCb();
    expect(ctx.data.playingIndex).toBe(-1);
    expect(wx.showToast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('语音播放失败') }));
    pageConfig.onUnload.call(ctx);
  });
});
