// components/profile-card/index.js —— 完整资料卡组件（纯展示 + Task 12 的语音/照片交互）
const { formatAge } = require('../../utils/format.js');
const {
  resolveAudioSrc,
  configureAudio,
  claimPlayback,
  releasePlayback,
} = require('../../utils/audio-player.js');

const TAG_TITLES = {
  hobby: '爱好', personality: '性格', food: '喜欢的食物', media: '喜欢的影视',
};
const DNA_LEVEL_TEXT = { 1: '初级', 2: '进阶', 3: '深层' };

// profile → 展示视图（纯函数，便于维护）
function buildDisplay(p) {
  const basic = p.basic || {};
  const about = p.about || {};
  const rows = [];
  const push = (label, value) => {
    if (value !== '' && value !== null && value !== undefined) rows.push({ label, value: String(value) });
  };
  const nameParts = [];
  if (basic.nickname) nameParts.push(basic.gender ? basic.nickname + '(' + basic.gender + ')' : basic.nickname);
  if (about.emotionalStatus) nameParts.push(about.emotionalStatus);
  push('昵称', nameParts.join(' · '));
  if (basic.birthday) push('年龄', formatAge(Number(basic.birthday.slice(0, 4))));
  push('身高', about.height ? about.height + 'cm' : '');
  push('体重', about.weight ? about.weight + 'kg' : '');
  push('星座', basic.constellation);
  push('家乡', about.hometown);
  push('现居地', about.city);
  push('学校学历', [about.school, about.education].filter(Boolean).join(' · '));
  push('职业', about.job);
  const habits = [];
  if (about.smoke) habits.push(about.smoke + '吸烟');
  if (about.drink) habits.push(about.drink + '喝酒');
  if (about.gamble) habits.push(about.gamble + '打牌');
  push('生活习惯', habits.join(' · '));
  push('恋爱目标', about.loveGoal);

  const tags = p.tags || {};
  const tagGroups = Object.keys(TAG_TITLES)
    .filter((k) => (tags[k] || []).length > 0)
    .map((k) => ({ title: TAG_TITLES[k], items: tags[k] }));

  const dna = p.dna && p.dna.type
    ? { levelText: DNA_LEVEL_TEXT[p.dna.level] || '', type: p.dna.type, typeLabel: p.dna.typeLabel || '' }
    : null;
  const matchScore = typeof p.matchScore === 'number' ? p.matchScore : null;

  // 列表紧凑卡片视图：只保留推荐流需要的核心信息（年龄/城市/学历/职业/标签/照片预览）
  const age = basic.birthday ? formatAge(Number(basic.birthday.slice(0, 4))) : '';
  const metaParts = [];
  if (age) metaParts.push(age);
  if (basic.gender) metaParts.push(basic.gender);
  if (about.height) metaParts.push(about.height + 'cm');
  if (about.weight) metaParts.push(about.weight + 'kg');
  if (about.city) metaParts.push(about.city);
  if (about.education) metaParts.push(about.education);
  const jobParts = [about.job, about.school].filter(Boolean);
  const flatTags = Object.keys(TAG_TITLES).reduce((acc, k) => acc.concat(tags[k] || []), []);
  const compactView = {
    nickname: basic.nickname || basic.guestNo || '未命名',
    metaLine: metaParts.join(' · '),
    jobLine: jobParts.join(' · '),
    signature: basic.signature || '',
    tags: flatTags.slice(0, 5),
    albumList: (p.album || []).slice(0, 3),
  };

  const storyList = p.stories || [];
  const voiceStoryIndexes = [];
  storyList.forEach((story, idx) => {
    if (story && story.audioFileID) voiceStoryIndexes.push(idx);
  });

  return {
    infoRows: rows,
    tagGroups,
    familyText: (about.familyBackground || []).join('、'),
    albumList: p.album || [],
    storyList,
    voiceStoryIndexes,
    dnaView: dna,
    matchScore,
    compactView,
  };
}

Component({
  properties: {
    profile: { type: Object, value: {} },
    showActions: { type: Boolean, value: false },
    verified: { type: Boolean, value: false },
    liked: { type: Boolean, value: false },
    compact: { type: Boolean, value: false },
    dnaAxes: { type: Array, value: [] },
  },
  data: {
    infoRows: [],
    tagGroups: [],
    familyText: '',
    albumList: [],
    storyList: [],
    voiceStoryIndexes: [],
    dnaView: null,
    matchScore: null,
    compactView: { nickname: '', metaLine: '', jobLine: '', signature: '', tags: [], albumList: [] },
    playingIndex: -1,
  },
  observers: {
    profile(p) {
      if (!p) return;
      this.setData(buildDisplay(p));
    },
  },
  lifetimes: {
    detached() {
      this.invalidatePlayToken();
      releasePlayback(this);
      if (this._audio) {
        this._audio.destroy();
        this._audio = null;
      }
    },
  },
  methods: {
    onTap() {
      this.triggerEvent('tap', { profile: this.data.profile });
    },
    onLike() {
      this.triggerEvent('like', { profile: this.data.profile });
    },
    onPass() {
      this.triggerEvent('pass', { profile: this.data.profile });
    },

    invalidatePlayToken() {
      this._playToken = (this._playToken || 0) + 1;
      return this._playToken;
    },

    ensureAudio() {
      if (this._audio) return this._audio;
      const audio = wx.createInnerAudioContext();
      configureAudio(audio);
      if (typeof audio.onEnded === 'function') {
        audio.onEnded(() => {
          if (this._audio !== audio) return;
          this.invalidatePlayToken();
          releasePlayback(this);
          this.setData({ playingIndex: -1 });
        });
      }
      if (typeof audio.onError === 'function') {
        audio.onError(() => {
          if (this._audio !== audio) return;
          this.failPlayback();
        });
      }
      this._audio = audio;
      return audio;
    },

    resetPlaybackState() {
      this.setData({ playingIndex: -1 });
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
      if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
        wx.showToast({ title: '语音播放失败，请稍后再试', icon: 'none' });
      }
    },

    canPlayAudio() {
      return typeof wx !== 'undefined' && typeof wx.createInnerAudioContext === 'function';
    },

    startPlayback(fileID, patch) {
      const wasPlaying = this.data.playingIndex !== -1;
      const token = this.invalidatePlayToken();
      // 全局单活：如有其他卡片正在播放，先暂停并复位它的按钮
      claimPlayback(this, () => {
        this.invalidatePlayToken();
        if (this._audio) this._audio.stop();
        this.resetPlaybackState();
      });
      this.setData(patch);
      return resolveAudioSrc(fileID).then((src) => {
        if (this._playToken !== token) return; // 已被切歌/停止/卸载取代
        if (!src) {
          this.failPlayback();
          return;
        }
        const audio = this.ensureAudio();
        if (wasPlaying) audio.stop();
        audio.src = src;
        audio.play();
      }).catch(() => {
        if (this._playToken !== token) return;
        this.failPlayback();
      });
    },

    onPlayRandomStory() {
      const indexes = this.data.voiceStoryIndexes;
      if (!indexes.length) return undefined;
      if (!this.canPlayAudio()) return undefined;
      if (this.data.playingIndex !== -1) {
        this.stopPlayback();
        return undefined;
      }
      const idx = indexes[Math.floor(Math.random() * indexes.length)];
      const story = this.data.storyList[idx];
      return this.startPlayback(story.audioFileID, { playingIndex: idx });
    },

    onPlayStory(e) {
      const idx = Number(e.currentTarget.dataset.index);
      const story = this.data.storyList[idx];
      if (!story || !story.audioFileID) return undefined;
      if (!this.canPlayAudio()) return undefined;
      if (this.data.playingIndex === idx) {
        this.stopPlayback();
        return undefined;
      }
      return this.startPlayback(story.audioFileID, { playingIndex: idx });
    },

    onPreviewAlbum(e) {
      const idx = Number(e.currentTarget.dataset.index);
      const urls = this.data.albumList.map((a) => a.fileID);
      if (typeof wx !== 'undefined' && wx.previewImage) {
        wx.previewImage({ current: urls[idx], urls });
      }
    },
  },
});
