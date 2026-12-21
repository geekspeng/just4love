// tests/unit/audio-player.test.js —— 语音 src 解析（云文件优先下载本地/回退临时 URL/异常）、静音配置与全局单活
const {
  resolveAudioSrc,
  configureAudio,
  claimPlayback,
  releasePlayback,
  stopActivePlayback,
} = require('../../miniprogram/utils/audio-player.js');

const originalWx = global.wx;
afterEach(() => {
  global.wx = originalWx;
});

describe('utils/audio-player resolveAudioSrc', () => {
  test('空值与普通路径原样处理', async () => {
    expect(await resolveAudioSrc('')).toBe('');
    expect(await resolveAudioSrc(null)).toBe('');
    expect(await resolveAudioSrc('https://cdn/a.mp3')).toBe('https://cdn/a.mp3');
    expect(await resolveAudioSrc('/tmp/a.mp3')).toBe('/tmp/a.mp3');
    expect(await resolveAudioSrc(123)).toBe(123);
  });

  test('wx 缺失/cloud 缺失/方法缺失时返回空串', async () => {
    delete global.wx;
    expect(await resolveAudioSrc('cloud://a')).toBe('');
    global.wx = {};
    expect(await resolveAudioSrc('cloud://a')).toBe('');
    global.wx = { cloud: {} };
    expect(await resolveAudioSrc('cloud://a')).toBe('');
  });

  test('云 API 同步抛错被捕获并按失败回退', async () => {
    global.wx = {
      cloud: {
        getTempFileURL: () => { throw new Error('boom'); },
        downloadFile: () => { throw new Error('boom'); },
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('');
  });

  test('callback 成功优先下载为本地临时路径，settled 后忽略后续回调', async () => {
    const downloadFile = jest.fn((opts) => {
      opts.success({ tempFilePath: '/tmp/downloaded.mp3' });
      opts.success({ tempFilePath: '/tmp/late.mp3' });
      opts.fail(new Error('ignored'));
      return { then: undefined };
    });
    const getTempFileURL = jest.fn();
    global.wx = { cloud: { downloadFile, getTempFileURL } };
    expect(await resolveAudioSrc('cloud://a')).toBe('/tmp/downloaded.mp3');
    expect(downloadFile).toHaveBeenCalledWith(expect.objectContaining({
      fileID: 'cloud://a', success: expect.any(Function), fail: expect.any(Function),
    }));
    expect(getTempFileURL).not.toHaveBeenCalled();
  });

  test('downloadFile 失败/空结果时回退 getTempFileURL 临时 URL', async () => {
    global.wx = {
      cloud: {
        downloadFile: jest.fn((opts) => { opts.success({}); return { then: undefined }; }),
        getTempFileURL: jest.fn((opts) => {
          opts.success({ fileList: [{ tempFileURL: 'https://fallback/a.mp3' }] });
          return { then: undefined };
        }),
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('https://fallback/a.mp3');
  });

  test('仅返回 Promise 的实现：优先 downloadFile；空结果回退 getTempFileURL；reject 回退空串', async () => {
    global.wx = {
      cloud: {
        downloadFile: jest.fn(() => Promise.resolve({ tempFilePath: '/tmp/promise.mp3' })),
        getTempFileURL: jest.fn(),
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('/tmp/promise.mp3');

    global.wx = {
      cloud: {
        downloadFile: jest.fn(() => Promise.resolve({})),
        getTempFileURL: jest.fn(() => Promise.resolve({ fileList: [{ tempFileUrl: 'https://promise/a.mp3' }] })),
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('https://promise/a.mp3');

    global.wx = {
      cloud: {
        downloadFile: jest.fn(() => Promise.reject(new Error('no'))),
        getTempFileURL: jest.fn(() => Promise.reject(new Error('no'))),
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('');
  });

  test('downloadFile 与 getTempFileURL 均为空结果时得到空串', async () => {
    global.wx = {
      cloud: {
        downloadFile: jest.fn(() => Promise.resolve({})),
        getTempFileURL: jest.fn(() => Promise.resolve({ fileList: [] })),
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('');
  });

  test('getTempFileURL Promise 失败时安静返回空串', async () => {
    global.wx = {
      cloud: {
        downloadFile: jest.fn(() => Promise.resolve({})),
        getTempFileURL: jest.fn(() => Promise.reject(new Error('no'))),
      },
    };
    expect(await resolveAudioSrc('cloud://a')).toBe('');
  });
});

describe('utils/audio-player configureAudio', () => {
  test('空 context 原样返回；正常关闭静音开关并置满音量', () => {
    expect(configureAudio(null)).toBeNull();
    const audio = {};
    const setInnerAudioOption = jest.fn();
    global.wx = { setInnerAudioOption };
    expect(configureAudio(audio)).toBe(audio);
    expect(audio.obeyMuteSwitch).toBe(false);
    expect(audio.volume).toBe(1);
    expect(setInnerAudioOption).toHaveBeenCalledWith({ obeyMuteSwitch: false, mixWithOther: false });
  });

  test('wx 缺失、方法缺失或调用抛错均不阻断', () => {
    delete global.wx;
    const audio = {};
    expect(configureAudio(audio)).toBe(audio);
    expect(audio.obeyMuteSwitch).toBe(false);

    global.wx = {};
    expect(configureAudio({}).obeyMuteSwitch).toBe(false);

    global.wx = { setInnerAudioOption: () => { throw new Error('unsupported'); } };
    expect(configureAudio({}).obeyMuteSwitch).toBe(false);
  });
});

describe('utils/audio-player claimPlayback/releasePlayback', () => {
  test('单活：不同 owner 抢占时停止上一个；同一 owner 不重复停止', () => {
    const stopA = jest.fn();
    const stopB = jest.fn();
    claimPlayback('A', stopA);
    claimPlayback('A', stopA);
    expect(stopA).not.toHaveBeenCalled();
    claimPlayback('B', stopB);
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(stopB).not.toHaveBeenCalled();

    // release 仅对当前 owner 生效
    releasePlayback('A');
    claimPlayback('B', stopB); // 说明 B 仍为 active，未触发 stop
    expect(stopB).not.toHaveBeenCalled();
    releasePlayback('B');
  });

  test('上一个 stop 抛错被忽略，新 owner 正常接管', () => {
    claimPlayback('A', () => { throw new Error('unmounted'); });
    const stopB = jest.fn();
    expect(() => claimPlayback('B', stopB)).not.toThrow();
    expect(stopB).not.toHaveBeenCalled();
    releasePlayback('B');
  });

  test('无活跃播放时 release 安全', () => {
    expect(() => releasePlayback('nobody')).not.toThrow();
  });
});

describe('utils/audio-player stopActivePlayback', () => {
  test('停止并清空当前活跃播放，重复调用安全', () => {
    const stopA = jest.fn();
    claimPlayback('A', stopA);
    stopActivePlayback();
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(() => stopActivePlayback()).not.toThrow();
    expect(stopA).toHaveBeenCalledTimes(1);

    claimPlayback('C', stopA);
    expect(stopA).toHaveBeenCalledTimes(1);
    releasePlayback('C');
  });

  test('活跃播放 stop 抛错被忽略且状态已清空', () => {
    claimPlayback('D', () => { throw new Error('unmounted'); });
    expect(() => stopActivePlayback()).not.toThrow();
    const stopE = jest.fn();
    claimPlayback('E', stopE);
    stopActivePlayback();
    expect(stopE).toHaveBeenCalledTimes(1);
  });
});
