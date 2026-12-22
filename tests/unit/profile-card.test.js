// tests/unit/profile-card.test.js —— profile-card 组件单测（完整信息区）
const simulate = require('miniprogram-simulate');
const path = require('path');

const FULL = {
  basic: {
    guestNo: 'J0001', nickname: '小鱼', gender: '女', birthday: '1995-06-15',
    constellation: '双子座', avatarFileID: 'cloud://a.jpg', signature: '认真生活',
  },
  about: {
    aboutMe: '喜欢旅行和美食', aboutYou: '希望你成熟稳重', loveGoal: '先认真谈场恋爱再说',
    emotionalStatus: '单身未婚', height: 165, weight: 50, education: '本科', job: '互联网/IT',
    city: '广东省 深圳市', hometown: '湖南省 长沙市', school: '湖南大学',
    familyBackground: ['独生子女', '父母有退休金'], smoke: '从不', drink: '偶尔', gamble: '从不',
  },
  tags: { hobby: ['旅行', '美食'], personality: ['开朗'], food: [], media: [] },
  album: [],
  stories: [],
};

let id;

beforeAll(() => {
  id = simulate.load(path.resolve(__dirname, '../../miniprogram/components/profile-card/index'));
});

describe('components/profile-card', () => {
  test('头部渲染嘉宾编号、实名标识、签名', () => {
    const comp = render({ profile: FULL, verified: false });
    const head = comp.querySelector('.pc__head');
    expect(head.dom.textContent).toContain('J0001');
    expect(head.dom.textContent).toContain('未实名');
    expect(head.dom.textContent).toContain('认真生活');
    comp.detach();
  });

  test('信息行渲染昵称(性别)·情感状态、年龄身高星座等（空值行不出现）', () => {
    const comp = render({ profile: FULL });
    const rows = comp.querySelector('.pc__rows');
    const text = rows.dom.textContent;
    expect(text).toContain('小鱼(女) · 单身未婚');
    expect(text).toContain('165cm');
    expect(text).toContain('50kg');
    expect(text).toContain('双子座');
    expect(text).toContain('广东省 深圳市');
    expect(text).toContain('湖南大学 · 本科');
    expect(text).toContain('偶尔喝酒');
    expect(text).toContain('先认真谈场恋爱再说');
    comp.detach();
  });

  test('关于我/希望你/标签/家庭背景区块渲染', () => {
    const comp = render({ profile: FULL });
    const html = comp.dom.innerHTML;
    expect(html).toContain('关于我');
    expect(html).toContain('喜欢旅行和美食');
    expect(html).toContain('希望你');
    expect(html).toContain('独生子女、父母有退休金');
    expect(html).toContain('爱好');
    expect(html).toContain('旅行');
    comp.detach();
  });

  test('稀疏资料：空区块整体隐藏，信息行无空值', () => {
    const comp = render({ profile: { basic: { guestNo: 'J0002', nickname: '小明' }, about: {}, tags: {} } });
    const html = comp.dom.innerHTML;
    expect(html).not.toContain('关于我');
    expect(html).not.toContain('我的标签');
    expect(html).not.toContain('家庭背景');
    const rows = comp.querySelector('.pc__rows');
    expect(rows.dom.textContent).toContain('小明');
    expect(rows.dom.textContent).not.toContain('kg'); // 无体重时不出现体重行
    expect(rows.dom.textContent).not.toContain('undefined');
    expect(rows.dom.textContent).not.toContain('null');
    comp.detach();
  });

  test('showActions=true 时渲染无感/心动按钮并触发事件', () => {
    const comp = render({ profile: FULL, showActions: true });
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onLike();
    expect(spy).toHaveBeenCalledWith('like', { profile: FULL });
    comp.detach();
  });
});

// File-level render helper for both describe blocks
function render(props) {
  const comp = simulate.render(id, props);
  comp.attach(document.createElement('parent-wrapper'));
  return comp;
}

describe('components/profile-card 相册与故事', () => {
  const withMedia = {
    basic: { guestNo: 'J0001', nickname: '小鱼' },
    about: {},
    album: [
      { category: '日常生活', fileID: 'cloud://1.jpg' },
      { category: '旅行经历', fileID: 'cloud://2.jpg' },
    ],
    stories: [
      { topic: '我的周末', audioFileID: 'cloud://s1.mp3' },
      { topic: '我的爱好', audioFileID: 'cloud://s2.mp3' },
    ],
  };

  beforeEach(() => {
    wx.createInnerAudioContext.mockReset();
    wx.createInnerAudioContext.mockImplementation(() => ({
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    }));
    wx.previewImage.mockClear();
    wx.cloud.downloadFile = jest.fn((opts) => {
      const res = { tempFilePath: '/tmp/' + opts.fileID.replace(/^cloud:\/\//, '') };
      if (typeof opts.success === 'function') opts.success(res);
      return Promise.resolve(res);
    });
    wx.cloud.getTempFileURL = jest.fn();
  });

  test('相册渲染分类与图片，点击预览', () => {
    const comp = render({ profile: withMedia });
    const album = comp.querySelector('.pc__album');
    expect(album.dom.textContent).toContain('日常生活');
    expect(album.dom.textContent).toContain('旅行经历');
    comp.instance.onPreviewAlbum({ currentTarget: { dataset: { index: 0 } } });
    expect(wx.previewImage).toHaveBeenCalledWith({
      current: 'cloud://1.jpg',
      urls: ['cloud://1.jpg', 'cloud://2.jpg'],
    });
    comp.detach();
  });

  test('完整资料卡头部不渲染随机播放按钮，语音由下方故事列表单独播放', () => {
    const comp = render({ profile: withMedia });
    const head = comp.querySelector('.pc__head');
    expect(head.dom.textContent).not.toContain('随机播放语音故事');
    expect(comp.querySelector('.pc__voice')).toBeFalsy();
    expect(comp.querySelector('.pc__stories')).toBeTruthy();
    expect(comp.querySelectorAll('.pc__story-voice').length).toBe(2);
    comp.detach();
  });

  test('无可用语音故事时头部不渲染语音按钮；只有无音频故事时故事区仍渲染', () => {
    const none = render({
      profile: Object.assign({}, withMedia, { stories: [] }),
    });
    expect(none.querySelector('.pc__voice')).toBeFalsy();
    expect(none.querySelector('.pc__stories')).toBeFalsy();
    none.detach();

    const silent = render({
      profile: Object.assign({}, withMedia, { stories: [{ topic: '无语音' }] }),
    });
    expect(silent.querySelector('.pc__voice')).toBeFalsy();
    expect(silent.querySelector('.pc__stories').dom.textContent).toContain('无语音');
    silent.detach();
  });

  test('故事区渲染话题；点播放创建音频并播第一条，再点同一条停止（圆形图标按钮）', async () => {
    const audio = {
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    };
    wx.createInnerAudioContext.mockReturnValue(audio);
    const comp = render({ profile: withMedia });
    const stories = comp.querySelector('.pc__stories');
    expect(stories.dom.textContent).toContain('我的周末');
    expect(stories.dom.textContent).not.toContain('▶');
    expect(stories.dom.textContent).not.toContain('■');
    const btn = comp.querySelector('.pc__story-voice');
    expect(btn).toBeTruthy();
    expect(btn.dom.innerHTML).toContain('pc__story-play');

    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 0 } } });
    expect(audio.src).toBe('/tmp/s1.mp3');
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(comp.data.playingIndex).toBe(0);
    const playing = comp.querySelector('.pc__story-voice--playing');
    expect(playing).toBeTruthy();
    expect(playing.dom.innerHTML).toContain('pc__story-bars');

    comp.instance.onPlayStory({ currentTarget: { dataset: { index: 0 } } });
    expect(audio.stop).toHaveBeenCalledTimes(1);
    expect(comp.data.playingIndex).toBe(-1);
    expect(comp.querySelector('.pc__story-voice--playing')).toBeFalsy();
    expect(comp.querySelector('.pc__story-voice').dom.innerHTML).toContain('pc__story-play');
    comp.detach();
  });

  test('切换播放另一条时先停旧条', async () => {
    const audio = {
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    };
    wx.createInnerAudioContext.mockReturnValue(audio);
    const comp = render({ profile: withMedia });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 0 } } });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(audio.stop).toHaveBeenCalled();
    expect(audio.src).toBe('/tmp/s2.mp3');
    expect(comp.data.playingIndex).toBe(1);
    comp.detach(); // Triggers detached lifecycle
    expect(audio.destroy).toHaveBeenCalled();
  });

  test('完整资料卡故事列表播放状态与紧凑列表互斥：切换播放时旧状态复位', async () => {
    const audio = {
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    };
    wx.createInnerAudioContext.mockReturnValue(audio);
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
    const full = render({ profile: withMedia });
    const compact = render({ profile: withMedia, compact: true });

    await full.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(full.data.playingIndex).toBe(1);
    expect(full.querySelector('.pc__story-voice--playing')).toBeTruthy();
    expect(full.querySelector('.pc__voice')).toBeFalsy();

    await compact.instance.onPlayRandomStory();
    expect(audio.stop).toHaveBeenCalled();
    expect(full.data.playingIndex).toBe(-1);
    expect(full.querySelector('.pc__story-voice--playing')).toBeFalsy();
    expect(compact.data.playingIndex).toBe(0);
    expect(compact.querySelector('.pcc__voice--playing')).toBeTruthy();
    randomSpy.mockRestore();

    full.detach();
    compact.detach();
  });

  test('云下载失败时回退临时链接再播放', async () => {
    const audio = {
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    };
    wx.createInnerAudioContext.mockReturnValue(audio);
    wx.cloud.downloadFile = jest.fn((opts) => {
      if (typeof opts.fail === 'function') opts.fail(new Error('denied'));
      return Promise.reject(new Error('denied'));
    });
    wx.cloud.getTempFileURL = jest.fn((opts) => {
      const res = { fileList: [{ fileID: opts.fileList[0], tempFileURL: 'https://cdn.example/s1.mp3' }] };
      if (typeof opts.success === 'function') opts.success(res);
      return Promise.resolve(res);
    });
    const comp = render({ profile: withMedia });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 0 } } });
    expect(audio.src).toBe('https://cdn.example/s1.mp3');
    expect(audio.play).toHaveBeenCalledTimes(1);
    comp.detach();
  });
});

describe('components/profile-card 恋爱 DNA 与匹配度', () => {
  test('有 dna 概要时渲染类型、昵称、层级；有 matchScore 时渲染匹配度', () => {
    const comp = render({
      profile: Object.assign({}, FULL, {
        dna: { level: 1, type: 'ENFP', typeLabel: '热情灵感家' },
        matchScore: 88,
      }),
    });
    const html = comp.dom.innerHTML;
    expect(html).toContain('恋爱 DNA');
    expect(html).toContain('ENFP');
    expect(html).toContain('热情灵感家');
    expect(html).toContain('已完成初级');
    expect(html).toContain('仅供趣味参考，非专业心理评估');
    expect(html).toContain('匹配度 88%');
    comp.detach();
  });

  test('无 dna/无匹配度时不渲染对应区块与徽标', () => {
    const comp = render({ profile: FULL });
    const html = comp.dom.innerHTML;
    expect(html).not.toContain('恋爱 DNA');
    expect(html).not.toContain('匹配度');
    comp.detach();
  });

  test('传入 dnaAxes 时与概要在同一「恋爱 DNA」区块展示，且不出现题目答案', () => {
    const comp = render({
      profile: Object.assign({}, FULL, {
        dna: { level: 1, type: 'ENFP', typeLabel: '热情灵感家' },
      }),
      dnaAxes: [
        { label: 'EI', text: '外向 E 3 · 内向 I 0' },
        { label: 'SN', text: '实感 S 3 · 直觉 N 0' },
      ],
    });
    const html = comp.dom.innerHTML;
    expect(html.split('恋爱 DNA').length - 1).toBe(1);
    expect(html).toContain('pc__dna-axes');
    expect(html).toContain('外向 E 3 · 内向 I 0');
    expect(html).not.toContain('question');
    expect(html).not.toContain('answerLabel');
    comp.detach();
  });
});

describe('components/profile-card 紧凑列表模式', () => {
  const COMPACT = Object.assign({}, FULL, {
    album: [
      { category: '日常生活', fileID: 'cloud://c1.jpg' },
      { category: '旅行经历', fileID: 'cloud://c2.jpg' },
    ],
    stories: [{ topic: '我的周末', audioFileID: 'cloud://s1.mp3' }],
    matchScore: 88,
  });

  test('compact=true 渲染紧凑卡片：姓名/实名/匹配度/身高体重/关键信息/标签/照片预览，不展开完整详情区块', () => {
    const comp = render({ profile: COMPACT, verified: true, compact: true });
    const html = comp.dom.innerHTML;
    expect(html).toContain('pc--compact');
    expect(html).toContain('小鱼');
    expect(html).toContain('已实名');
    expect(html).toContain('匹配度 88%');
    const meta = comp.querySelector('.pcc__meta');
    expect(meta.dom.textContent).toContain('165cm');
    expect(meta.dom.textContent).toContain('50kg');
    expect(meta.dom.textContent).toContain('广东省 深圳市');
    expect(html).toContain('旅行');
    expect(html).toContain('pc__media');
    expect(html).not.toContain('关于我');
    expect(html).not.toContain('希望你成熟稳重');
    comp.detach();
  });

  test('compact=true 身高/体重缺失时不渲染单位占位', () => {
    const noMetrics = Object.assign({}, COMPACT, {
      about: Object.assign({}, COMPACT.about, { height: null, weight: null }),
    });
    const comp = render({ profile: noMetrics, verified: true, compact: true });
    const meta = comp.querySelector('.pcc__meta');
    expect(meta.dom.textContent).toContain('广东省 深圳市');
    expect(meta.dom.textContent).not.toContain('cm');
    expect(meta.dom.textContent).not.toContain('kg');
    comp.detach();
  });

  beforeEach(() => {
    wx.createInnerAudioContext.mockReset();
    wx.createInnerAudioContext.mockImplementation(() => ({
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    }));
    wx.cloud.downloadFile = jest.fn((opts) => {
      const res = { tempFilePath: '/tmp/' + opts.fileID.replace(/^cloud:\/\//, '') };
      if (typeof opts.success === 'function') opts.success(res);
      return Promise.resolve(res);
    });
    wx.cloud.getTempFileURL = jest.fn();
  });

  test('compact=true 且 liked=true 在左上角独立展示「已心动」，不与实名/匹配度同排；liked=false 不渲染', () => {
    const liked = render({ profile: COMPACT, verified: true, compact: true, liked: true });
    const titleRow = liked.querySelector('.pcc__title-row');
    expect(titleRow.dom.textContent).toContain('已实名');
    expect(titleRow.dom.textContent).toContain('匹配度 88%');
    expect(titleRow.dom.textContent).not.toContain('已心动');

    const corner = liked.querySelector('.pcc__liked-corner');
    expect(corner).toBeTruthy();
    expect(corner.dom.textContent).toContain('已心动');
    const cardHtml = liked.querySelector('.pc--compact').dom.innerHTML;
    expect(cardHtml.indexOf('pcc__liked-corner')).toBeLessThan(cardHtml.indexOf('pcc__top'));
    liked.detach();

    const plain = render({ profile: COMPACT, verified: true, compact: true, liked: false });
    expect(plain.dom.innerHTML).not.toContain('已心动');
    expect(plain.querySelector('.pcc__liked-corner')).toBeFalsy();
    plain.detach();
  });

  test('紧凑列表语音按钮：位于卡片右上角，随机播放语音故事且状态切换', async () => {
    const audio = {
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    };
    wx.createInnerAudioContext.mockReturnValue(audio);
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
    const comp = render({ profile: COMPACT, verified: true, compact: true });

    const top = comp.querySelector('.pcc__top');
    expect(top).not.toBeNull();
    let voice = comp.querySelector('.pcc__voice');
    expect(voice).not.toBeNull();
    expect(top.dom.innerHTML).toContain('pcc__voice');
    expect(voice.dom.innerHTML).toContain('pcc__voice-icon');
    expect(voice.dom.innerHTML).toContain('pcc__voice-play');
    expect(voice.dom.innerHTML).not.toContain('pcc__voice-copy');
    expect(voice.dom.textContent).not.toContain('播放中');
    expect(comp.querySelector('.pcc__footer')).toBeFalsy();
    expect(comp.querySelector('.pcc__chevron')).toBeFalsy();
    const albumBadge = comp.querySelector('.pcc__album-badge');
    expect(albumBadge).toBeTruthy();
    expect(albumBadge.dom.textContent).toContain('2 张生活照');

    await comp.instance.onPlayRandomStory();
    voice = comp.querySelector('.pcc__voice');
    expect(randomSpy).toHaveBeenCalled();
    expect(audio.src).toBe('/tmp/s1.mp3');
    expect(comp.data.playingIndex).toBe(0);
    expect(comp.querySelector('.pcc__voice--playing')).not.toBeNull();
    expect(voice.dom.innerHTML).toContain('pcc__voice-bars');

    comp.instance.onPlayRandomStory();
    voice = comp.querySelector('.pcc__voice');
    expect(voice.dom.innerHTML).toContain('pcc__voice-play');
    expect(comp.data.playingIndex).toBe(-1);
    randomSpy.mockRestore();
    comp.detach();
  });

  test('无可播放语音故事时不渲染右上角语音按钮', () => {
    const comp = render({
      profile: Object.assign({}, COMPACT, { stories: [{ topic: '无语音' }] }),
      verified: true,
      compact: true,
    });
    expect(comp.querySelector('.pcc__voice')).toBeFalsy();
    expect(comp.querySelector('.pcc__album-badge')).toBeTruthy();
    comp.detach();
  });

  test('语音自然结束或播放失败时复位播放状态', async () => {
    wx.showToast.mockClear();
    const audio = {
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    };
    audio.onEnded.mockImplementation((cb) => { audio.endedCb = cb; });
    audio.onError.mockImplementation((cb) => { audio.errorCb = cb; });
    wx.createInnerAudioContext.mockReturnValue(audio);
    const comp = render({ profile: COMPACT, verified: true, compact: true });

    await comp.instance.onPlayRandomStory();
    expect(comp.data.playingIndex).toBe(0);
    expect(audio.endedCb).toBeDefined();
    expect(audio.errorCb).toBeDefined();
    audio.endedCb();
    expect(comp.data.playingIndex).toBe(-1);

    await comp.instance.onPlayRandomStory();
    expect(comp.data.playingIndex).toBe(0);
    audio.errorCb();
    expect(comp.data.playingIndex).toBe(-1);
    expect(wx.showToast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('语音播放失败') }));
    comp.detach();
  });

  test('播放另一个嘉宾时自动暂停上一个嘉宾的语音并复位其按钮', async () => {
    const audios = [];
    wx.createInnerAudioContext.mockImplementation(() => {
      const a = {
        src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
        onEnded: jest.fn(), onError: jest.fn(),
      };
      audios.push(a);
      return a;
    });
    const profileA = Object.assign({}, COMPACT, {
      basic: Object.assign({}, COMPACT.basic, { nickname: '甲' }),
      stories: [{ topic: '我的周末', audioFileID: 'cloud://a-story.mp3' }],
    });
    const profileB = Object.assign({}, COMPACT, {
      basic: Object.assign({}, COMPACT.basic, { nickname: '乙' }),
      stories: [{ topic: '我的爱好', audioFileID: 'cloud://b-story.mp3' }],
    });
    const compA = render({ profile: profileA, verified: true, compact: true });
    const compB = render({ profile: profileB, verified: true, compact: true });

    await compA.instance.onPlayRandomStory();
    expect(compA.data.playingIndex).toBe(0);
    expect(audios[0].src).toBe('/tmp/a-story.mp3');
    expect(audios[0].play).toHaveBeenCalledTimes(1);

    await compB.instance.onPlayRandomStory();
    expect(audios[0].stop).toHaveBeenCalledTimes(1);
    expect(compA.data.playingIndex).toBe(-1);
    expect(compA.querySelector('.pcc__voice--playing')).toBeFalsy();
    expect(compB.data.playingIndex).toBe(0);
    expect(audios[1].src).toBe('/tmp/b-story.mp3');
    expect(audios[1].play).toHaveBeenCalledTimes(1);

    compA.detach();
    compB.detach();
  });

  test('默认完整模式不渲染紧凑布局', () => {
    const comp = render({ profile: COMPACT, verified: true });
    const html = comp.dom.innerHTML;
    expect(html).not.toContain('pc--compact');
    expect(html).toContain('关于我');
    comp.detach();
  });
});

describe('components/profile-card 边界与异常分支', () => {
  const STORY_PROFILE = {
    basic: { guestNo: 'J1', nickname: '甲' },
    about: {},
    album: [{ category: '日常', fileID: 'cloud://1.jpg' }],
    stories: [
      { topic: '无语音' },
      { topic: '有语音', audioFileID: 'cloud://s1.mp3' },
    ],
  };

  function audioFactory(extra) {
    return Object.assign({
      src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn(),
      onEnded: jest.fn(), onError: jest.fn(),
    }, extra || {});
  }

  beforeEach(() => {
    wx.cloud.downloadFile = jest.fn((opts) => {
      const res = { tempFilePath: '/tmp/' + (opts.fileID || '').replace(/^cloud:\/\//, '') };
      if (opts.success) opts.success(res);
      return Promise.resolve(res);
    });
    wx.cloud.getTempFileURL = jest.fn();
    wx.previewImage.mockClear();
    wx.showToast.mockClear();
  });

  test('profile 观察器收到 null 时忽略', () => {
    const comp = render({ profile: null });
    expect(comp.data.infoRows).toEqual([]);
    comp.detach();
  });

  test('onTap / onPass 触发事件', () => {
    const comp = render({ profile: FULL });
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onTap();
    expect(spy).toHaveBeenCalledWith('tap', { profile: FULL });
    comp.instance.onPass();
    expect(spy).toHaveBeenCalledWith('pass', { profile: FULL });
    comp.detach();
  });

  test('无效故事/无语音、wx 或音频能力缺失时直接返回', async () => {
    const comp = render({ profile: STORY_PROFILE });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 0 } } });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 99 } } });
    expect(comp.data.playingIndex).toBe(-1);

    const originalCreate = wx.createInnerAudioContext;
    wx.createInnerAudioContext = undefined;
    expect(await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } })).toBeUndefined();
    wx.createInnerAudioContext = originalCreate;

    const originalWx = global.wx;
    delete global.wx;
    expect(await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } })).toBeUndefined();
    global.wx = originalWx;
    comp.detach();
  });

  test('音频 context 缺少 onEnded/onError 时仍能播放', async () => {
    const audio = { src: '', play: jest.fn(), stop: jest.fn(), destroy: jest.fn() };
    wx.createInnerAudioContext = jest.fn(() => audio);
    const comp = render({ profile: STORY_PROFILE });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(audio.src).toBe('/tmp/s1.mp3');
    comp.detach();
  });

  test('onPlayRandomStory：资料缺省/无可用故事/无音频能力时直接返回', async () => {
    const nullProfile = render({ profile: null });
    expect(await nullProfile.instance.onPlayRandomStory()).toBeUndefined();
    nullProfile.detach();

    const empty = render({ profile: {} });
    expect(await empty.instance.onPlayRandomStory()).toBeUndefined();
    empty.detach();

    const silent = render({ profile: { stories: [{ topic: '无语音' }] } });
    expect(await silent.instance.onPlayRandomStory()).toBeUndefined();
    silent.detach();

    const noAbility = render({ profile: STORY_PROFILE });
    const originalCreate = wx.createInnerAudioContext;
    wx.createInnerAudioContext = undefined;
    expect(await noAbility.instance.onPlayRandomStory()).toBeUndefined();
    wx.createInnerAudioContext = originalCreate;

    const originalWx = global.wx;
    delete global.wx;
    expect(await noAbility.instance.onPlayRandomStory()).toBeUndefined();
    global.wx = originalWx;
    noAbility.detach();
  });

  test('旧音频 ended/error 回调在替换后忽略（防止复位错实例）', async () => {
    const audio = audioFactory();
    audio.onEnded.mockImplementation((cb) => { audio.ended = cb; });
    audio.onError.mockImplementation((cb) => { audio.error = cb; });
    wx.createInnerAudioContext = jest.fn(() => audio);
    const comp = render({ profile: STORY_PROFILE });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(comp.data.playingIndex).toBe(1);
    comp.instance._audio = { other: true };
    audio.ended();
    audio.error();
    expect(comp.data.playingIndex).toBe(1);
    expect(wx.showToast).not.toHaveBeenCalled();
    comp.detach();
  });

  test('解析语音地址期间被切歌/停止，旧结果与异常均丢弃', async () => {
    let resolveUrl;
    const pending = new Promise((r) => { resolveUrl = r; });
    wx.cloud.downloadFile = jest.fn(() => pending);
    const audio = audioFactory();
    wx.createInnerAudioContext = jest.fn(() => audio);
    const comp = render({ profile: STORY_PROFILE });

    const p1 = comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } }); // 再次点击 -> stopPlayback 使 token 失效
    resolveUrl({ tempFilePath: '/tmp/late.mp3' });
    await p1;
    expect(audio.play).not.toHaveBeenCalled();
    comp.detach();
  });

  test('云下载与临时链接回退均失败时提示播放失败', async () => {
    wx.cloud.downloadFile = jest.fn((opts) => { if (opts.fail) opts.fail(new Error('y')); return Promise.reject(new Error('y')); });
    wx.cloud.getTempFileURL = jest.fn((opts) => { if (opts.fail) opts.fail(new Error('x')); return Promise.reject(new Error('x')); });
    const create = jest.fn();
    wx.createInnerAudioContext = create;
    const comp = render({ profile: STORY_PROFILE });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(create).not.toHaveBeenCalled();
    expect(comp.data.playingIndex).toBe(-1);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });
    comp.detach();
  });

  test('播放阶段抛错进入 catch 并复位状态', async () => {
    wx.createInnerAudioContext = jest.fn(() => { throw new Error('ctx broken'); });
    const comp = render({ profile: STORY_PROFILE });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(comp.data.playingIndex).toBe(-1);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });
    comp.detach();
  });

  test('无音频 context 时停止播放、failPlayback 在 wx 缺失/无 showToast 时不报错', () => {
    const comp = render({ profile: STORY_PROFILE });
    comp.instance.stopPlayback();
    expect(comp.data.playingIndex).toBe(-1);

    const originalWx = global.wx;
    delete global.wx;
    comp.instance.failPlayback();
    expect(comp.data.playingIndex).toBe(-1);
    global.wx = {};
    comp.instance.failPlayback();
    global.wx = originalWx;
    comp.detach();
  });

  test('解析失败回调晚到且 token 已失效时忽略（不提示失败）', async () => {
    let rejectUrl;
    const pending = new Promise((_, rej) => { rejectUrl = rej; });
    wx.cloud.downloadFile = jest.fn((opts) => {
      if (opts.fail) opts.fail(new Error('y'));
      return Promise.reject(new Error('y'));
    });
    wx.cloud.getTempFileURL = jest.fn(() => pending);
    const audio = audioFactory();
    wx.createInnerAudioContext = jest.fn(() => audio);
    const comp = render({ profile: STORY_PROFILE });

    const p = comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } }); // 停止播放使 token 失效
    rejectUrl(new Error('late'));
    await p;
    expect(wx.showToast).not.toHaveBeenCalled();
    comp.detach();
  });

  test('解析阶段同步异常被拒绝：token 有效时提示失败，已失效时安静忽略', async () => {
    const brokenThenable = () => ({ get then() { throw new Error('then broken'); } });
    wx.cloud.downloadFile = jest.fn(brokenThenable);
    wx.createInnerAudioContext = jest.fn(() => audioFactory());
    const comp = render({ profile: STORY_PROFILE });
    await comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(comp.data.playingIndex).toBe(-1);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '语音播放失败，请稍后再试', icon: 'none' });

    wx.showToast.mockClear();
    comp.data.playingIndex = -1;
    const p = comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    comp.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    await p;
    expect(wx.showToast).not.toHaveBeenCalled();
    comp.detach();
  });

  test('切换卡片抢占播放时，旧卡片尚未创建音频上下文也安全复位', async () => {
    const resolvers = [];
    wx.cloud.downloadFile = jest.fn(() => new Promise((r) => { resolvers.push(r); }));
    const audio = audioFactory();
    wx.createInnerAudioContext = jest.fn(() => audio);
    const compA = render({ profile: STORY_PROFILE });
    const compB = render({ profile: STORY_PROFILE });

    const pA = compA.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(compA.instance._audio).toBeFalsy();
    const pB = compB.instance.onPlayStory({ currentTarget: { dataset: { index: 1 } } });
    expect(compA.data.playingIndex).toBe(-1);
    resolvers.forEach((r) => r({ tempFilePath: '/tmp/s1.mp3' }));
    await pA;
    await pB;
    compA.detach();
    compB.detach();
  });

  test('资料缺省字段构建展示视图：空对象/无昵称/未知 DNA 等级与缺失类型标签', () => {
    const empty = render({ profile: {} });
    expect(empty.data.infoRows).toEqual([]);
    expect(empty.data.compactView.nickname).toBe('未命名');
    expect(empty.data.compactView.tags).toEqual([]);
    empty.detach();

    const guest = render({
      profile: { basic: { guestNo: 'J7', gender: '男' }, dna: { level: 9, type: 'INTJ' } },
    });
    expect(guest.data.compactView.nickname).toBe('J7');
    expect(guest.data.dnaView).toEqual({ levelText: '', type: 'INTJ', typeLabel: '' });
    guest.detach();
  });

  test('无 wx.previewImage 时相册预览安全跳过', () => {
    const originalWx = global.wx;
    delete global.wx;
    const comp = render({ profile: FULL });
    expect(() => comp.instance.onPreviewAlbum({ currentTarget: { dataset: { index: 0 } } })).not.toThrow();
    global.wx = { previewImage: undefined };
    expect(() => comp.instance.onPreviewAlbum({ currentTarget: { dataset: { index: 0 } } })).not.toThrow();
    global.wx = originalWx;
    comp.detach();
  });
});

describe('components/profile-card 缩略图', () => {
  const THUMB_PROFILE = Object.assign({}, FULL, {
    basic: Object.assign({}, FULL.basic, {
      avatarFileID: 'cloud://full-avatar.jpg', avatarThumbFileID: 'cloud://thumb-avatar.jpg',
    }),
    album: [
      { category: '日常生活', fileID: 'cloud://full-1.jpg', thumbFileID: 'cloud://thumb-1.jpg' },
      { category: '旅行经历', fileID: 'cloud://full-2.jpg' },
    ],
  });

  test('模板：完整/紧凑卡片头像和相册优先使用缩略图，缺失字段回退原图', () => {
    const fs = require('fs');
    const wxml = fs.readFileSync(
      path.resolve(__dirname, '../../miniprogram/components/profile-card/index.wxml'),
      'utf8'
    );
    expect(wxml.match(/profile\.basic\.avatarThumbFileID \|\| profile\.basic\.avatarFileID/g)).toHaveLength(2);
    expect(wxml.match(/item\.thumbFileID \|\| item\.fileID/g)).toHaveLength(2);
  });

  test('完整卡片相册预览仍使用原图而非缩略图', () => {
    wx.previewImage.mockClear();
    const comp = render({ profile: THUMB_PROFILE });
    comp.instance.onPreviewAlbum({ currentTarget: { dataset: { index: 0 } } });
    expect(wx.previewImage).toHaveBeenCalledWith({
      current: 'cloud://full-1.jpg',
      urls: ['cloud://full-1.jpg', 'cloud://full-2.jpg'],
    });
    comp.detach();
  });
});
