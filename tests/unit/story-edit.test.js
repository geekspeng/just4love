// tests/unit/story-edit.test.js —— 我的故事：加载、录音、话题选择、播放状态机与持久化
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({ ensureLogin: jest.fn() }));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadAudio: jest.fn() }));
jest.mock('../../miniprogram/utils/audio-player.js', () => ({
  resolveAudioSrc: jest.fn(),
  configureAudio: jest.fn(),
  claimPlayback: jest.fn(),
  releasePlayback: jest.fn(),
}));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin } = require('../../miniprogram/utils/auth.js');
const { uploadAudio } = require('../../miniprogram/utils/upload.js');
const {
  resolveAudioSrc, configureAudio, claimPlayback, releasePlayback,
} = require('../../miniprogram/utils/audio-player.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/story-edit/story-edit.js']);
});

function makeAudio(withError) {
  const audio = {
    stop: jest.fn(),
    play: jest.fn(),
    destroy: jest.fn(),
    src: '',
    onEnded: jest.fn((cb) => { audio._ended = cb; }),
  };
  if (withError !== false) audio.onError = jest.fn((cb) => { audio._error = cb; });
  return audio;
}

function makeRecorder() {
  const rec = {
    start: jest.fn(),
    stop: jest.fn(),
    onStart: jest.fn((cb) => { rec._start = cb; }),
    onStop: jest.fn((cb) => { rec._stop = cb; }),
    onError: jest.fn((cb) => { rec._error = cb; }),
  };
  return rec;
}

let audio;
let recorder;
beforeEach(() => {
  audio = makeAudio();
  recorder = makeRecorder();
  global.wx = {
    createInnerAudioContext: jest.fn(() => audio),
    getRecorderManager: jest.fn(() => recorder),
    showToast: jest.fn(),
    showLoading: jest.fn(),
    hideLoading: jest.fn(),
  };
});
afterEach(() => jest.resetAllMocks());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('pages/story-edit', () => {
  test('onLoad 登录并加载故事、初始化录音器与播放器（无 onError 也能兼容）', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    callFunction.mockResolvedValueOnce({
      profile: {
        voiceIntroFileID: 'cloud://intro.mp3',
        stories: [{ topic: '旅行', audioFileID: 'cloud://a' }],
      },
    });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.userId).toBe('u1');
    expect(ctx.data.voiceIntroFileID).toBe('cloud://intro.mp3');
    expect(ctx.data.stories).toEqual([{ topic: '旅行', audioFileID: 'cloud://a' }]);
    expect(configureAudio).toHaveBeenCalledWith(audio);
    expect(ctx._audio).toBe(audio);
    expect(ctx._recorder).toBe(recorder);

    ctx.data.playingIndex = 0;
    ctx.data.introPlaying = true;
    audio._ended();
    expect(ctx.data.playingIndex).toBe(-1);
    expect(ctx.data.introPlaying).toBe(false);
    expect(releasePlayback).toHaveBeenCalledWith(ctx);
    audio._error();
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });
    expect(ctx.data.introPlaying).toBe(false);

    audio = makeAudio(false);
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce({ error: 'internal error' });
    const ctx2 = bindConfig(page, { stories: [{ topic: '旧', audioFileID: 'a' }] });
    await page.onLoad.call(ctx2);
    expect(ctx2.data.userId).toBe('');
    expect(ctx2.data.stories).toEqual([{ topic: '旧', audioFileID: 'a' }]);

    ensureLogin.mockResolvedValueOnce({ userId: 'u2' });
    callFunction.mockResolvedValueOnce({ profile: {} });
    const ctx3 = bindConfig(page, {
      stories: [{ topic: '旧', audioFileID: 'a' }],
      voiceIntroFileID: 'cloud://old.mp3',
    });
    await page.onLoad.call(ctx3);
    expect(ctx3.data.stories).toEqual([]);
    expect(ctx3.data.voiceIntroFileID).toBe('');
  });

  test('播放器过期回调（切了 _audio）不再修改页面状态', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    callFunction.mockResolvedValueOnce({ profile: { stories: [] } });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    ctx._audio = makeAudio();
    ctx.setData = jest.fn();
    audio._ended();
    audio._error();
    expect(ctx.setData).not.toHaveBeenCalled();
    expect(wx.showToast).not.toHaveBeenCalled();
  });

  test('录音器回调：onStop 按目标转交故事/自我介绍，onError 复位并提示', () => {
    const ctx = bindConfig(page, { recordingIndex: 1, recordingIntro: false });
    ctx.handleRecorded = jest.fn();
    ctx.handleIntroRecorded = jest.fn();
    ctx._recordingTarget = 2;
    page.initRecorder.call(ctx);
    recorder._start();
    recorder._stop({ tempFilePath: 'wxfile://a.mp3' });
    expect(ctx.handleRecorded).toHaveBeenCalledWith(2, 'wxfile://a.mp3');
    recorder._stop(null);
    expect(ctx.handleRecorded).toHaveBeenLastCalledWith(2, null);

    ctx._recordingTarget = 'intro';
    recorder._stop({ tempFilePath: 'wxfile://intro.mp3' });
    expect(ctx.handleIntroRecorded).toHaveBeenCalledWith('wxfile://intro.mp3');

    ctx.data.recordingIntro = true;
    recorder._error();
    expect(ctx.data.recordingIndex).toBe(-1);
    expect(ctx.data.recordingIntro).toBe(false);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '录音失败', icon: 'none' });
  });

  test('onUnload：作废播放令牌并释放全局占用，录音中停止并标记卸载，销毁音频', () => {
    const ctx = bindConfig(page, { recordingIndex: 1, recordingIntro: false });
    ctx._recorder = { stop: jest.fn() };
    ctx._audio = { destroy: jest.fn() };
    ctx._playToken = 3;
    page.onUnload.call(ctx);
    expect(ctx._playToken).toBe(4);
    expect(releasePlayback).toHaveBeenCalledWith(ctx);
    expect(ctx._unloaded).toBe(true);
    expect(ctx._recorder.stop).toHaveBeenCalled();
    expect(ctx._audio).toBeNull();

    const introRec = bindConfig(page, { recordingIndex: -1, recordingIntro: true });
    introRec._recorder = { stop: jest.fn() };
    page.onUnload.call(introRec);
    expect(introRec._recorder.stop).toHaveBeenCalled();
    expect(introRec._unloaded).toBe(true);

    const idle = bindConfig(page, { recordingIndex: -1, recordingIntro: false });
    idle._recorder = { stop: jest.fn() };
    page.onUnload.call(idle);
    expect(idle._recorder.stop).not.toHaveBeenCalled();
    expect(idle._unloaded).toBeUndefined();
    expect(idle._playToken).toBe(1);
  });

  test('onAddStory 最多 5 条', () => {
    const ctx = bindConfig(page, { stories: [] });
    page.onAddStory.call(ctx);
    expect(ctx.data.stories).toEqual([{ topic: '', audioFileID: '' }]);
    const full = bindConfig(page, { stories: [1, 2, 3, 4, 5].map(() => ({ topic: '' })) });
    page.onAddStory.call(full);
    expect(full.data.stories).toHaveLength(5);
  });

  test('话题选择：打开/确认去重/同槽可重选/取消/外部显隐同步', () => {
    const ctx = bindConfig(page, {
      stories: [{ topic: '旅行', audioFileID: '' }, { topic: '美食', audioFileID: '' }, { topic: '', audioFileID: '' }],
      topicIndex: 2,
    });
    page.onOpenTopic.call(ctx, { currentTarget: { dataset: { index: '1' } } });
    expect(ctx.data.topicIndex).toBe(1);
    expect(ctx.data.topicValue).toEqual(['美食']);
    expect(ctx.data.topicVisible).toBe(true);

    page.onOpenTopic.call(ctx, { currentTarget: { dataset: { index: '2' } } });
    expect(ctx.data.topicValue).toEqual([]);

    ctx.data.topicIndex = 0;
    page.onTopicConfirm.call(ctx, { detail: { value: ['美食'] } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '该话题已选择', icon: 'none' });
    expect(ctx.data.topicVisible).toBe(true);
    expect(ctx.data.stories[0].topic).toBe('旅行');

    page.onTopicConfirm.call(ctx, { detail: { value: ['旅行'] } });
    expect(ctx.data.stories[0].topic).toBe('旅行');
    expect(ctx.data.topicVisible).toBe(false);

    ctx.data.topicIndex = 2;
    page.onTopicConfirm.call(ctx, { detail: { value: ['运动'] } });
    expect(ctx.data.stories[2].topic).toBe('运动');
    page.onTopicConfirm.call(ctx, { detail: {} });
    expect(ctx.data.stories[2].topic).toBeUndefined();

    page.onTopicCancel.call(ctx);
    expect(ctx.data.topicVisible).toBe(false);
    page.onTopicVisibleChange.call(ctx, { detail: { visible: true } });
    expect(ctx.data.topicVisible).toBe(true);
    page.onTopicVisibleChange.call(ctx, { detail: { visible: false } });
    expect(ctx.data.topicVisible).toBe(false);
    page.onTopicVisibleChange.call(ctx, {});
    expect(ctx.data.topicVisible).toBe(false);
  });

  test('录音开始/停止的前置校验与参数', () => {
    const ctx = bindConfig(page, {
      stories: [{ topic: '', audioFileID: '' }, { topic: '旅行', audioFileID: '' }],
      recordingIndex: 0,
      recordingIntro: false,
    });
    ctx._recorder = recorder;
    page.onTapRecord.call(ctx, { currentTarget: { dataset: { index: '1' } } });
    expect(recorder.start).not.toHaveBeenCalled();

    ctx.data.recordingIndex = -1;
    page.onTapRecord.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '请先选择话题', icon: 'none' });
    expect(recorder.start).not.toHaveBeenCalled();

    page.onTapRecord.call(ctx, { currentTarget: { dataset: { index: '1' } } });
    expect(ctx._recordingTarget).toBe(1);
    expect(ctx.data.recordingIndex).toBe(1);
    expect(recorder.start).toHaveBeenCalledWith({ duration: 60000, format: 'mp3' });

    page.onTapStop.call(ctx);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    ctx.data.recordingIndex = -1;
    page.onTapStop.call(ctx);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
  });

  test('自我介绍录音：录制中拒绝重复开始、开始/停止、录制中阻止故事录音', () => {
    const ctx = bindConfig(page, {
      stories: [{ topic: '旅行', audioFileID: '' }],
      recordingIndex: -1,
      recordingIntro: false,
    });
    ctx._recorder = recorder;
    page.onTapIntroRecord.call(ctx);
    expect(ctx._recordingTarget).toBe('intro');
    expect(ctx.data.recordingIntro).toBe(true);
    expect(recorder.start).toHaveBeenCalledWith({ duration: 60000, format: 'mp3' });

    recorder.start.mockClear();
    page.onTapIntroRecord.call(ctx);
    expect(recorder.start).not.toHaveBeenCalled();
    page.onTapRecord.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(recorder.start).not.toHaveBeenCalled();

    page.onTapStop.call(ctx);
    expect(recorder.stop).toHaveBeenCalledTimes(1);

    ctx.data.recordingIntro = false;
    page.onTapStop.call(ctx);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
  });

  test('handleRecorded：卸载、缺参、上传失败与成功上传后持久化', async () => {
    const ctx = bindConfig(page, {
      userId: 'u1',
      stories: [{ topic: '旅行', audioFileID: '' }],
    });
    ctx._audio = audio;
    ctx._unloaded = true;
    ctx.persist = jest.fn();
    await page.handleRecorded.call(ctx, 0, 'wxfile://a.mp3');
    expect(uploadAudio).not.toHaveBeenCalled();

    ctx._unloaded = false;
    ctx.data.recordingIntro = true;
    await page.handleRecorded.call(ctx, null, 'wxfile://a.mp3');
    expect(ctx.data.recordingIntro).toBe(false);
    await page.handleRecorded.call(ctx, null, 'wxfile://a.mp3');
    await page.handleRecorded.call(ctx, 0, '');
    expect(uploadAudio).not.toHaveBeenCalled();

    uploadAudio.mockResolvedValueOnce(null);
    await page.handleRecorded.call(ctx, 0, 'wxfile://a.mp3');
    expect(wx.showLoading).toHaveBeenCalledWith({ title: '上传中' });
    expect(wx.hideLoading).toHaveBeenCalled();
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '上传失败', icon: 'none' });
    expect(ctx.persist).not.toHaveBeenCalled();

    uploadAudio.mockResolvedValueOnce('cloud://s.mp3');
    ctx.data.playingIndex = 0;
    ctx.data.introPlaying = true;
    await page.handleRecorded.call(ctx, 0, 'wxfile://a.mp3');
    expect(uploadAudio).toHaveBeenLastCalledWith('stories/u1', 'wxfile://a.mp3');
    expect(ctx.data.stories[0].audioFileID).toBe('cloud://s.mp3');
    expect(ctx.data.playingIndex).toBe(-1);
    expect(ctx.data.introPlaying).toBe(false);
    expect(audio.stop).toHaveBeenCalled();
    expect(ctx.persist).toHaveBeenCalled();

    const anon = bindConfig(page, { userId: '', stories: [{ topic: '旅行' }] });
    anon.persist = jest.fn();
    uploadAudio.mockResolvedValueOnce('cloud://b.mp3');
    await page.handleRecorded.call(anon, 0, 'wxfile://b.mp3');
    expect(uploadAudio).toHaveBeenLastCalledWith('stories/unknown', 'wxfile://b.mp3');
  });

  test('handleIntroRecorded：卸载、空文件、上传失败与成功写入 voiceIntroFileID', async () => {
    const ctx = bindConfig(page, { userId: 'u1', recordingIntro: false, voiceIntroFileID: '' });
    ctx._unloaded = true;
    ctx.persistIntro = jest.fn();
    await page.handleIntroRecorded.call(ctx, 'wxfile://i.mp3');
    expect(uploadAudio).not.toHaveBeenCalled();

    ctx._unloaded = false;
    ctx.data.recordingIntro = true;
    await page.handleIntroRecorded.call(ctx, '');
    expect(ctx.data.recordingIntro).toBe(false);
    expect(uploadAudio).not.toHaveBeenCalled();
    expect(ctx.persistIntro).not.toHaveBeenCalled();

    ctx.data.recordingIntro = true;
    uploadAudio.mockResolvedValueOnce(null);
    await page.handleIntroRecorded.call(ctx, 'wxfile://i.mp3');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '上传失败', icon: 'none' });
    expect(ctx.data.recordingIntro).toBe(false);
    expect(ctx.data.voiceIntroFileID).toBe('');
    expect(ctx.persistIntro).not.toHaveBeenCalled();

    ctx._audio = audio;
    ctx.data.playingIndex = 0;
    ctx.data.introPlaying = true;
    uploadAudio.mockResolvedValueOnce('cloud://intro.mp3');
    await page.handleIntroRecorded.call(ctx, 'wxfile://i.mp3');
    expect(uploadAudio).toHaveBeenLastCalledWith('intro/u1', 'wxfile://i.mp3');
    expect(ctx.data.voiceIntroFileID).toBe('cloud://intro.mp3');
    expect(ctx.data.playingIndex).toBe(-1);
    expect(ctx.data.introPlaying).toBe(false);
    expect(audio.stop).toHaveBeenCalled();
    expect(ctx.persistIntro).toHaveBeenCalled();

    const anon = bindConfig(page, { userId: '', recordingIntro: true });
    anon.persistIntro = jest.fn();
    uploadAudio.mockResolvedValueOnce('cloud://intro2.mp3');
    await page.handleIntroRecorded.call(anon, 'wxfile://j.mp3');
    expect(uploadAudio).toHaveBeenLastCalledWith('intro/unknown', 'wxfile://j.mp3');
    expect(anon.data.voiceIntroFileID).toBe('cloud://intro2.mp3');
  });

  test('persist/persistIntro 分别提交完整故事行与语音介绍字段，成功/业务错误/空响应提示', async () => {
    const ctx = bindConfig(page, {
      voiceIntroFileID: 'cloud://intro.mp3',
      stories: [
        { topic: '旅行', audioFileID: 'cloud://a' },
        { topic: '', audioFileID: 'cloud://b' },
        { topic: '美食', audioFileID: '' },
      ],
    });
    callFunction.mockResolvedValueOnce({ profile: {} });
    await page.persist.call(ctx);
    expect(callFunction).toHaveBeenLastCalledWith('updateProfile', {
      patch: { stories: [{ topic: '旅行', audioFileID: 'cloud://a' }] },
    });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已保存', icon: 'success' });

    callFunction.mockResolvedValueOnce({ error: 'invalid stories' });
    await page.persist.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: 'invalid stories', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    await page.persist.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '保存失败', icon: 'none' });

    callFunction.mockResolvedValueOnce({ profile: {} });
    await page.persistIntro.call(ctx);
    expect(callFunction).toHaveBeenLastCalledWith('updateProfile', {
      patch: { voiceIntroFileID: 'cloud://intro.mp3' },
    });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已保存', icon: 'success' });
  });

  test('onDeleteStory 移除指定槽位、停止播放并持久化', async () => {
    const ctx = bindConfig(page, {
      stories: [{ topic: 'a', audioFileID: '1' }, { topic: 'b', audioFileID: '2' }],
      playingIndex: 1,
      introPlaying: true,
    });
    ctx._audio = audio;
    ctx.persist = jest.fn();
    await page.onDeleteStory.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(ctx.data.stories).toEqual([{ topic: 'b', audioFileID: '2' }]);
    expect(ctx.data.playingIndex).toBe(-1);
    expect(ctx.data.introPlaying).toBe(false);
    expect(audio.stop).toHaveBeenCalled();
    expect(ctx.persist).toHaveBeenCalled();
  });

  test('onDeleteIntro 停止播放、清空并持久化', async () => {
    const ctx = bindConfig(page, {
      voiceIntroFileID: 'cloud://intro.mp3',
      introPlaying: true,
      playingIndex: -1,
    });
    ctx._audio = audio;
    ctx.persistIntro = jest.fn();
    await page.onDeleteIntro.call(ctx);
    expect(ctx.data.voiceIntroFileID).toBe('');
    expect(ctx.data.introPlaying).toBe(false);
    expect(audio.stop).toHaveBeenCalled();
    expect(ctx.persistIntro).toHaveBeenCalled();
  });

  test('onTogglePlay：缺槽位直接返回，播放中再点停止', () => {
    const ctx = bindConfig(page, { stories: [{ topic: 'a', audioFileID: '' }, { topic: 'b', audioFileID: 'cloud://b' }], playingIndex: 1, introPlaying: false });
    ctx._audio = audio;
    expect(page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } })).toBeUndefined();
    expect(page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '5' } } })).toBeUndefined();
    expect(resolveAudioSrc).not.toHaveBeenCalled();

    expect(page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '1' } } })).toBeUndefined();
    expect(audio.stop).toHaveBeenCalled();
    expect(ctx.data.playingIndex).toBe(-1);
    expect(releasePlayback).toHaveBeenCalledWith(ctx);
    expect(resolveAudioSrc).not.toHaveBeenCalled();
  });

  test('onTogglePlay：成功解析后停旧播新；空 src 与异常提示失败', async () => {
    const ctx = bindConfig(page, { stories: [{ topic: 'a', audioFileID: 'cloud://a' }], playingIndex: -1, introPlaying: false });
    ctx._audio = audio;
    resolveAudioSrc.mockResolvedValueOnce('https://x/a.mp3');
    await page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(ctx.data.playingIndex).toBe(0);
    expect(ctx.data.introPlaying).toBe(false);
    expect(claimPlayback).toHaveBeenCalledWith(ctx, expect.any(Function));
    expect(audio.stop).toHaveBeenCalled();
    expect(audio.src).toBe('https://x/a.mp3');
    expect(audio.play).toHaveBeenCalled();

    ctx.data.playingIndex = -1;
    resolveAudioSrc.mockResolvedValueOnce('');
    await page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(ctx.data.playingIndex).toBe(-1);
    expect(releasePlayback).toHaveBeenCalledWith(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });

    ctx.data.playingIndex = -1;
    resolveAudioSrc.mockRejectedValueOnce(new Error('fail'));
    await page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(ctx.data.playingIndex).toBe(-1);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });
  });

  test('onToggleIntroPlay：缺语音直接返回，播放中再点停止，成功/失败与故事互斥', async () => {
    const ctx = bindConfig(page, {
      voiceIntroFileID: '',
      stories: [{ topic: 'a', audioFileID: 'cloud://a' }],
      playingIndex: 0,
      introPlaying: false,
    });
    ctx._audio = audio;
    expect(page.onToggleIntroPlay.call(ctx)).toBeUndefined();
    expect(resolveAudioSrc).not.toHaveBeenCalled();

    ctx.data.voiceIntroFileID = 'cloud://intro.mp3';
    resolveAudioSrc.mockResolvedValueOnce('/tmp/intro.mp3');
    await page.onToggleIntroPlay.call(ctx);
    expect(ctx.data.introPlaying).toBe(true);
    expect(ctx.data.playingIndex).toBe(-1);
    expect(audio.src).toBe('/tmp/intro.mp3');
    expect(audio.play).toHaveBeenCalled();

    expect(page.onToggleIntroPlay.call(ctx)).toBeUndefined();
    expect(ctx.data.introPlaying).toBe(false);
    expect(audio.stop).toHaveBeenCalled();

    resolveAudioSrc.mockResolvedValueOnce('');
    ctx._audio = audio;
    await page.onToggleIntroPlay.call(ctx);
    expect(ctx.data.introPlaying).toBe(false);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });
  });

  test('全局抢占回调：停止当前音频并复位故事/介绍状态；无音频上下文也安全', () => {
    resolveAudioSrc.mockResolvedValue('x');
    let stopCb;
    claimPlayback.mockImplementationOnce((owner, stop) => { stopCb = stop; });
    const ctx = bindConfig(page, {
      voiceIntroFileID: 'cloud://intro.mp3',
      playingIndex: 0,
      introPlaying: false,
    });
    ctx._audio = audio;
    page.onToggleIntroPlay.call(ctx);
    stopCb();
    expect(audio.stop).toHaveBeenCalled();
    expect(ctx.data.playingIndex).toBe(-1);
    expect(ctx.data.introPlaying).toBe(false);

    let stopCb2;
    claimPlayback.mockImplementationOnce((owner, stop) => { stopCb2 = stop; });
    ctx._audio = null;
    page.onToggleIntroPlay.call(ctx);
    expect(() => stopCb2()).not.toThrow();
    expect(ctx.data.introPlaying).toBe(false);
  });

  test('onTogglePlay：过期令牌、无音频上下文或已卸载的解析结果/异常被忽略', async () => {
    let resolveFirst;
    const first = new Promise((r) => { resolveFirst = r; });
    resolveAudioSrc.mockImplementationOnce(() => first);
    const ctx = bindConfig(page, { stories: [{ topic: 'a', audioFileID: 'cloud://a' }], playingIndex: -1, introPlaying: false });
    ctx._audio = audio;
    const p1 = page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    // 再次点击同一槽位停止播放，令牌递增使旧结果失效
    page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    resolveFirst('https://x/a.mp3');
    await p1;
    expect(audio.src).toBe('');
    expect(audio.play).not.toHaveBeenCalled();
    expect(ctx.data.playingIndex).toBe(-1);

    let rejectSecond;
    resolveAudioSrc.mockImplementationOnce(() => new Promise((_, rej) => { rejectSecond = rej; }));
    const p2 = page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    ctx._audio = null;
    rejectSecond(new Error('fail'));
    await p2;
    expect(wx.showToast).not.toHaveBeenCalled();

    resolveAudioSrc.mockResolvedValueOnce('https://x/a.mp3');
    await page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(audio.play).not.toHaveBeenCalled();
    expect(wx.showToast).not.toHaveBeenCalled();

    ctx.data.playingIndex = -1;
    ctx._audio = audio;
    resolveAudioSrc.mockResolvedValueOnce('https://x/a.mp3');
    ctx.setData = jest.fn();
    await page.onTogglePlay.call(ctx, { currentTarget: { dataset: { index: '0' } } });
    expect(ctx.setData).toHaveBeenCalledTimes(1);
    expect(ctx.setData).toHaveBeenCalledWith({ playingIndex: 0, introPlaying: false });
    expect(wx.showToast).not.toHaveBeenCalled();
  });
});
