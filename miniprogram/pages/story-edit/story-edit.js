// pages/story-edit/story-edit.js —— 语音自我介绍 + 最多 5 段语音故事（话题 + 录音上传）
const { callFunction } = require('../../utils/request.js');
const { ensureLogin } = require('../../utils/auth.js');
const { uploadAudio } = require('../../utils/upload.js');
const { STORY_TOPICS } = require('../../utils/options.js');
const {
  resolveAudioSrc,
  configureAudio,
  claimPlayback,
  releasePlayback,
} = require('../../utils/audio-player.js');

// 话题选项：值为文案（选中即入库）
const TOPIC_OPTIONS = STORY_TOPICS.map((x) => ({ label: x, value: x }));

Page({
  data: {
    stories: [],        // [{topic, audioFileID}]
    voiceIntroFileID: '', // 语音自我介绍（顶层字段，与故事分开管理）
    recordingIndex: -1, // 正在录音的故事槽位
    recordingIntro: false, // 正在录制语音自我介绍
    playingIndex: -1,
    introPlaying: false,
    userId: '',
    // 共享话题 t-picker 状态
    topicVisible: false,
    topicIndex: -1,     // 正在选话题的故事槽位
    topicValue: [],
    topicOptions: TOPIC_OPTIONS,
  },

  async onLoad() {
    const user = await ensureLogin();
    this.setData({ userId: (user && user.userId) || '' });
    const res = await callFunction('getMyProfile');
    if (res && res.profile) {
      this.setData({
        stories: res.profile.stories || [],
        voiceIntroFileID: res.profile.voiceIntroFileID || '',
      });
    }
    this.initRecorder();
    const audio = wx.createInnerAudioContext();
    configureAudio(audio);
    audio.onEnded(() => {
      if (this._audio !== audio) return;
      this.invalidatePlayToken();
      releasePlayback(this);
      this.resetPlaybackState();
    });
    if (typeof audio.onError === 'function') {
      audio.onError(() => {
        if (this._audio !== audio) return;
        this.failPlayback();
      });
    }
    this._audio = audio;
  },

  onUnload() {
    this.invalidatePlayToken();
    releasePlayback(this);
    if (this._recorder && (this.data.recordingIndex >= 0 || this.data.recordingIntro)) {
      this._unloaded = true; // 页面已卸载，onStop 不再上传/持久化
      this._recorder.stop();
    }
    if (this._audio) {
      this._audio.destroy();
      this._audio = null;
    }
  },

  initRecorder() {
    this._recorder = wx.getRecorderManager();
    this._recorder.onStart(() => {
      // 状态由 data.recordingIndex / recordingIntro 驱动（点击时已设置）
    });
    this._recorder.onStop((res) => {
      const tempFilePath = res && res.tempFilePath;
      if (this._recordingTarget === 'intro') {
        return this.handleIntroRecorded(tempFilePath);
      }
      return this.handleRecorded(this._recordingTarget, tempFilePath);
    });
    this._recorder.onError(() => {
      this.setData({ recordingIndex: -1, recordingIntro: false });
      wx.showToast({ title: '录音失败', icon: 'none' });
    });
  },

  onAddStory() {
    if (this.data.stories.length >= 5) return;
    this.setData({ stories: this.data.stories.concat([{ topic: '', audioFileID: '' }]) });
  },

  // 每行话题选择（话题需唯一）：打开共享 t-picker
  onOpenTopic(e) {
    const idx = Number(e.currentTarget.dataset.index);
    this.setData({
      topicIndex: idx,
      topicValue: this.data.stories[idx].topic ? [this.data.stories[idx].topic] : [],
      topicVisible: true,
    });
  },

  onTopicConfirm(e) {
    const idx = this.data.topicIndex;
    const topic = (e.detail.value || [])[0];
    if (this.data.stories.some((s, i) => i !== idx && s.topic === topic)) {
      wx.showToast({ title: '该话题已选择', icon: 'none' });
      return;
    }
    this.setData({ ['stories[' + idx + '].topic']: topic, topicVisible: false });
  },

  onTopicCancel() {
    this.setData({ topicVisible: false });
  },

  // 遮罩/外部关闭（autoClose）时同步页面状态
  onTopicVisibleChange(e) {
    this.setData({ topicVisible: !!(e.detail && e.detail.visible) });
  },

  onTapRecord(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (this.data.recordingIndex >= 0 || this.data.recordingIntro) return; // 已在录音
    if (!this.data.stories[idx].topic) {
      wx.showToast({ title: '请先选择话题', icon: 'none' });
      return;
    }
    this._recordingTarget = idx;
    this.setData({ recordingIndex: idx });
    this._recorder.start({ duration: 60000, format: 'mp3' });
  },

  onTapIntroRecord() {
    if (this.data.recordingIndex >= 0 || this.data.recordingIntro) return; // 已在录音
    this._recordingTarget = 'intro';
    this.setData({ recordingIntro: true });
    this._recorder.start({ duration: 60000, format: 'mp3' });
  },

  onTapStop() {
    if (this.data.recordingIndex < 0 && !this.data.recordingIntro) return;
    this._recorder.stop();
  },

  async handleRecorded(idx, tempFilePath) {
    if (this._unloaded) return;
    this.setData({ recordingIndex: -1, recordingIntro: false });
    if (idx == null || !tempFilePath) return;
    wx.showLoading({ title: '上传中' });
    const fileID = await uploadAudio('stories/' + (this.data.userId || 'unknown'), tempFilePath);
    wx.hideLoading();
    if (!fileID) {
      wx.showToast({ title: '上传失败', icon: 'none' });
      return;
    }
    this.stopPlayback();
    this.setData({ ['stories[' + idx + '].audioFileID']: fileID });
    await this.persist();
  },

  async handleIntroRecorded(tempFilePath) {
    if (this._unloaded) return;
    this.setData({ recordingIntro: false });
    if (!tempFilePath) return;
    wx.showLoading({ title: '上传中' });
    const fileID = await uploadAudio('intro/' + (this.data.userId || 'unknown'), tempFilePath);
    wx.hideLoading();
    if (!fileID) {
      wx.showToast({ title: '上传失败', icon: 'none' });
      return;
    }
    this.stopPlayback();
    this.setData({ voiceIntroFileID: fileID });
    await this.persistIntro();
  },

  invalidatePlayToken() {
    this._playToken = (this._playToken || 0) + 1;
    return this._playToken;
  },

  resetPlaybackState() {
    this.setData({ playingIndex: -1, introPlaying: false });
  },

  stopPlayback() {
    this.invalidatePlayToken();
    releasePlayback(this);
    if (this._audio) this._audio.stop();
    this.resetPlaybackState();
  },

  failPlayback() {
    releasePlayback(this);
    this.resetPlaybackState();
    wx.showToast({ title: '语音播放失败，请稍后再试', icon: 'none' });
  },

  startPlayback(fileID, patch) {
    const token = this.invalidatePlayToken();
    // 全局单活：如有其他页面/卡片正在播放，先暂停并复位它的按钮
    claimPlayback(this, () => {
      this.invalidatePlayToken();
      if (this._audio) this._audio.stop();
      this.resetPlaybackState();
    });
    this.setData(patch);
    return resolveAudioSrc(fileID).then((src) => {
      if (this._playToken !== token || !this._audio) return;
      if (!src) {
        this.failPlayback();
        return;
      }
      this._audio.stop();
      this._audio.src = src;
      this._audio.play();
    }).catch(() => {
      if (this._playToken !== token || !this._audio) return;
      this.failPlayback();
    });
  },

  onTogglePlay(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const fileID = this.data.stories[idx] && this.data.stories[idx].audioFileID;
    if (!fileID) return undefined;
    if (this.data.playingIndex === idx) {
      this.stopPlayback();
      return undefined;
    }
    return this.startPlayback(fileID, { playingIndex: idx, introPlaying: false });
  },

  onToggleIntroPlay() {
    const fileID = this.data.voiceIntroFileID;
    if (!fileID) return undefined;
    if (this.data.introPlaying) {
      this.stopPlayback();
      return undefined;
    }
    return this.startPlayback(fileID, { introPlaying: true, playingIndex: -1 });
  },

  async onDeleteStory(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const stories = this.data.stories.filter((_, i) => i !== idx);
    this.stopPlayback();
    this.setData({ stories });
    await this.persist();
  },

  async onDeleteIntro() {
    this.stopPlayback();
    this.setData({ voiceIntroFileID: '' });
    await this.persistIntro();
  },

  // 只提交完整行（服务端要求 topic 与 audioFileID 均非空且唯一）
  async persist() {
    const complete = this.data.stories.filter((s) => s.topic && s.audioFileID);
    return this.savePatch({ stories: complete });
  },

  async persistIntro() {
    return this.savePatch({ voiceIntroFileID: this.data.voiceIntroFileID });
  },

  async savePatch(patch) {
    const res = await callFunction('updateProfile', { patch });
    if (res && res.profile) {
      wx.showToast({ title: '已保存', icon: 'success' });
    } else {
      wx.showToast({ title: (res && res.error) || '保存失败', icon: 'none' });
    }
  },
});
