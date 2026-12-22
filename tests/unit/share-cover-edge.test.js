// tests/unit/share-cover-edge.test.js —— 分享封面边界：长文本截断/换行、图片加载降级与生成异常
const {
  buildShareCoverData,
  drawShareCover,
  generateShareCover,
} = require('../../miniprogram/utils/share-cover.js');

const originalWx = global.wx;

function createRecordingCtx() {
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
    textAlign: 'left', textBaseline: 'alphabetic',
    shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    texts: [], images: [], fills: [], arcs: [],
    save() {}, restore() {}, scale() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {},
    arc(x, y, r) { ctx.arcs.push({ x, y, r }); },
    arcTo() {}, clip() {},
    fill() { ctx.fills.push(ctx.fillStyle); },
    stroke() {}, fillRect() {},
    drawImage(img, x, y, w, h) { ctx.images.push({ img, x, y, w, h }); },
    fillText(text, x, y) { ctx.texts.push({ text, x, y, align: ctx.textAlign }); },
    measureText(text) { return { width: String(text).length * 10 }; },
  };
  return ctx;
}

function makeCanvas(createImageImpl) {
  const ctx = createRecordingCtx();
  const canvas = {
    width: 0,
    height: 0,
    getContext: jest.fn(() => ctx),
    createImage: createImageImpl || (() => {
      const img = { width: 100, height: 100, onload: null, onerror: null, _src: '' };
      Object.defineProperty(img, 'src', {
        get: () => img._src,
        set: (v) => { img._src = v; if (img.onload) img.onload(); },
      });
      return img;
    }),
  };
  return { canvas, ctx };
}

function setQueryWx(options = {}) {
  const res = options.res !== undefined ? options.res : [{ node: options.canvas }];
  const state = {};
  global.wx = {
    createSelectorQuery: options.throwQuery
      ? jest.fn(() => { throw new Error('query broken'); })
      : jest.fn(() => ({
        in() { return { select() { return { fields() { return { exec(cb) { cb(res); } }; } }; } }; },
      })),
    canvasToTempFilePath: options.noToTemp
      ? undefined
      : jest.fn((opts) => {
        if (options.toTempThrow) throw new Error('toTemp broken');
        if (options.toTempFail) { opts.fail && opts.fail(); return; }
        opts.success && opts.success(options.toTempOut === undefined ? { tempFilePath: '/tmp/share.png' } : options.toTempOut);
        if (options.callFailAfterSuccess) opts.fail && opts.fail();
      }),
  };
  return state;
}

function localImg(extra = {}) {
  return {
    onload: null, onerror: null, _src: '',
    set src(v) { this._src = v; if (this.onload) this.onload(); },
    get src() { return this._src; },
    ...extra,
  };
}

beforeEach(() => {
  global.wx = undefined;
});
afterEach(() => {
  global.wx = originalWx;
});

describe('share-cover 文本与布局边界', () => {
  test('buildShareCoverData：字段缺失与非法集合安全兜底', () => {
    const data = buildShareCoverData({
      basic: { birthday: '2000-01-01', gender: '男' },
      about: { city: '', education: '', job: '', school: '' },
      tags: { hobby: 'not-array' },
      album: [null, {}, { fileID: 'x' }],
      stories: [],
    }, true);
    expect(data.nickname).toBe('未命名');
    expect(data.metaLine).toMatch(/岁/);
    expect(data.metaLine).toContain('男');
    expect(data.metaLine).not.toContain('cm');
    expect(data.metaLine).not.toContain('kg');
    expect(data.metaLine).not.toContain('杭州');
    expect(data.jobLine).toBe('');
    expect(data.tags).toEqual([]);
    expect(data.albumSrcs).toEqual(['', '', 'x']);
    expect(data.albumCount).toBe(3);
    expect(data.hasStories).toBe(false);
    expect(data.avatarSrc).toBe('');
  });

  test('长昵称/长签名被截断与多行省略；长标签自动换行', () => {
    const ctx = createRecordingCtx();
    const data = buildShareCoverData({
      basic: {
        nickname: '名字特别特别长的嘉宾'.repeat(12),
        signature: '这是一段非常非常长的个性签名'.repeat(12),
      },
      tags: { hobby: ['标签内容特别长'.repeat(6), '另一个特别长的标签'.repeat(6)] },
      album: [],
    }, false);
    drawShareCover(ctx, data, {});
    const nick = ctx.texts.find((t) => t.y < 100);
    expect(nick.text.endsWith('…')).toBe(true);
    expect(nick.text.length).toBeLessThan(60);
    const sigLines = ctx.texts.filter((t) => t.text.includes('个性签名') || t.text.includes('…'));
    expect(sigLines.length).toBeGreaterThanOrEqual(2);
    const texts = ctx.texts.map((t) => t.text);
    expect(texts.filter((t) => t.endsWith('…')).length).toBeGreaterThanOrEqual(2);
    // 第二个标签换到下一行
    const tagRows = ctx.texts.filter((t) => t.text.includes('标签'));
    expect(tagRows.length).toBe(2);
    expect(tagRows[1].y).toBeGreaterThan(tagRows[0].y);
  });

  test('空签名数组/空标签仍可绘制；图片无源或尺寸缺失时降级铺满', () => {
    const ctx = createRecordingCtx();
    const data = Object.assign(buildShareCoverData({}, false), {
      signature: [], // 真值但转字符串为空
      tags: ['单标签'],
      albumSrcs: ['a'],
      albumCount: 0,
      hasStories: false,
    });
    let reads = 0;
    const images = {
      get avatar() {
        reads += 1;
        return reads === 1 ? {} : null; // 先通过真值判断，再以空图进入 drawCoverImage 防御分支
      },
      album: [{ width: 0, height: 0 }],
    };
    expect(() => drawShareCover(ctx, data, images)).not.toThrow();
    expect(ctx.images.some((i) => i.img && i.img.width === 0)).toBe(true);
    // 当 avatar 第二轮变为 null 且相册图无尺寸，仍画出降级图
    expect(ctx.images.length).toBe(1);
  });

  test('drawShareCover 未传 images 且无标签无相册也安全', () => {
    const ctx = createRecordingCtx();
    const data = buildShareCoverData({ basic: { nickname: '短名' } }, false);
    expect(() => drawShareCover(ctx, data)).not.toThrow();
    expect(ctx.texts.map((t) => t.text)).toContain('短名');
  });

  test('profile 为 null、空昵称与 measureText 返回空值时的布局兜底', () => {
    const nullData = buildShareCoverData(null, false);
    expect(nullData.nickname).toBe('未命名');
    expect(nullData.metaLine).toBe('');
    expect(nullData.albumSrcs).toEqual([]);

    const ctx = createRecordingCtx();
    let tagCalls = 0;
    ctx.measureText = (text) => {
      if (text === '奇异标签') {
        tagCalls += 1;
        if (tagCalls === 2) return null;
      }
      return { width: String(text).length * 10 };
    };
    const data = buildShareCoverData({ tags: { hobby: ['奇异标签'] } }, false);
    data.nickname = '';
    drawShareCover(ctx, data, {});
    expect(ctx.texts.some((t) => t.text === '奇异标签')).toBe(true);
    expect(ctx.texts.find((t) => t.y < 100).text).toBe('');
  });

  test('drawShareCover 相册布局存在但未传 images 时按空白占位绘制', () => {
    const ctx = createRecordingCtx();
    const data = buildShareCoverData({ album: [{ fileID: 'a' }] }, false);
    expect(() => drawShareCover(ctx, data, {})).not.toThrow();
    expect(ctx.images).toEqual([]);
    expect(ctx.fills).toContain('#F2F3F5');
  });

  test('drawShareCover 相册图片数量角标缺省时不绘制角标', () => {
    const ctx = createRecordingCtx();
    const data = buildShareCoverData({ album: [null] }, false);
    expect(data.albumCount).toBe(1);
    expect(() => drawShareCover(ctx, data, { album: [null] })).not.toThrow();
  });
});

describe('generateShareCover 环境与异常分支', () => {
  test('wx 或查询能力缺失时返回空串', async () => {
    expect(await generateShareCover({}, {}, false)).toBe('');
    global.wx = {};
    expect(await generateShareCover({}, {}, false)).toBe('');
  });

  test('createSelectorQuery 抛错由外层 catch 兜底', async () => {
    setQueryWx({ throwQuery: true });
    expect(await generateShareCover({}, {}, false)).toBe('');
  });

  test('查询结果无 canvas / 无 getContext / getContext 返回空或抛错均返回空串', async () => {
    setQueryWx({ res: null });
    expect(await generateShareCover({}, {}, false)).toBe('');

    setQueryWx({ res: [{ node: {} }] });
    expect(await generateShareCover({}, {}, false)).toBe('');

    setQueryWx({ res: [{ node: { getContext: () => null } }] });
    expect(await generateShareCover({}, {}, false)).toBe('');

    setQueryWx({ res: [{ node: { getContext: () => { throw new Error('ctx'); } } }] });
    expect(await generateShareCover({}, {}, false)).toBe('');

    setQueryWx({ res: [{ node: { getContext: () => createRecordingCtx() } }] });
    // 缺少 createImage 时头像加载返回空，但封面仍应生成
    expect(await generateShareCover({}, { basic: { avatarFileID: 'cloud://a' } }, false)).not.toBe('');
    expect(await generateShareCover({}, { basic: { avatarFileID: '/local/a.png' } }, false)).not.toBe('');
  });

  test('canvasToTempFilePath 缺失/失败/空输出/重复回调', async () => {
    let { canvas } = makeCanvas();
    setQueryWx({ canvas, noToTemp: true });
    expect(await generateShareCover({}, {}, false)).toBe('');

    ({ canvas } = makeCanvas());
    setQueryWx({ canvas, toTempFail: true });
    expect(await generateShareCover({}, {}, false)).toBe('');

    ({ canvas } = makeCanvas());
    setQueryWx({ canvas, toTempOut: null });
    expect(await generateShareCover({}, {}, false)).toBe('');

    ({ canvas } = makeCanvas());
    setQueryWx({ canvas, toTempThrow: true });
    expect(await generateShareCover({}, {}, false)).toBe('');

    ({ canvas } = makeCanvas());
    setQueryWx({ canvas, callFailAfterSuccess: true });
    expect(await generateShareCover({}, {}, false)).toBe('/tmp/share.png');
  });

  test('云端图片：wx.cloud 缺失、下载失败、空结果与本地路径回退', async () => {
    const { canvas } = makeCanvas();
    setQueryWx({ canvas });
    const profile = {
      basic: { avatarFileID: 'cloud://env/avatar.png' },
      album: [{ fileID: 'cloud://env/fail.png' }, { fileID: 'cloud://env/null.png' }],
    };
    expect(await generateShareCover({}, profile, false)).toBe('/tmp/share.png');

    const { canvas: canvas2, ctx: ctx2 } = makeCanvas();
    setQueryWx({ canvas: canvas2 });
    global.wx.cloud = {
      downloadFile({ fileID, success, fail }) {
        if (fileID.includes('fail')) fail();
        else if (fileID.includes('null')) success(null);
        else success({});
      },
    };
    expect(await generateShareCover({}, profile, false)).toBe('/tmp/share.png');
    expect(ctx2.texts.map((t) => t.text)).toContain('未命名');

    const { canvas: canvas3 } = makeCanvas();
    setQueryWx({ canvas: canvas3 });
    global.wx.cloud = {
      downloadFile({ success }) { success({ tempFilePath: '/tmp/a.png' }); },
    };
    expect(await generateShareCover({}, profile, false)).toBe('/tmp/share.png');
  });

  test('HTTP 图片：无 getImageInfo 原样使用，有 getImageInfo 成功/空/失败分支', async () => {
    const { canvas } = makeCanvas();
    setQueryWx({ canvas });
    const httpProfile = {
      basic: { avatarFileID: 'https://img/a.png' },
      album: [{ fileID: 'http://img/b.png' }],
    };
    expect(await generateShareCover({}, httpProfile, false)).toBe('/tmp/share.png');

    const { canvas: canvas2 } = makeCanvas();
    setQueryWx({ canvas: canvas2 });
    global.wx.getImageInfo = jest.fn((opts) => {
      if (opts.src.startsWith('http')) opts.success({ path: '/tmp/http.png' });
      else if (opts.src === '/tmp/http.png') opts.success({ width: 120, height: 90 });
    });
    expect(await generateShareCover({}, httpProfile, false)).toBe('/tmp/share.png');

    // path 为空与 res 为空时回退原始 URL
    const { canvas: canvas3 } = makeCanvas();
    setQueryWx({ canvas: canvas3 });
    global.wx.getImageInfo = jest.fn((opts) => {
      if (opts.src.startsWith('http')) opts.success({ path: '' });
      else opts.success(null);
    });
    expect(await generateShareCover({}, httpProfile, false)).toBe('/tmp/share.png');

    // 网络地址解析失败返回空
    const { canvas: canvas4 } = makeCanvas();
    setQueryWx({ canvas: canvas4 });
    global.wx.getImageInfo = jest.fn((opts) => {
      if (opts.src.startsWith('http')) opts.fail();
      else opts.fail();
    });
    expect(await generateShareCover({}, httpProfile, false)).toBe('/tmp/share.png');
  });

  test('本地路径图片：尺寸读取成功/失败、元数据缺省时用 img 尺寸兜底', async () => {
    const profile = { basic: { avatarFileID: '/local/avatar.png' } };

    const { canvas, ctx } = makeCanvas();
    setQueryWx({ canvas });
    global.wx.getImageInfo = jest.fn((opts) => opts.success({ width: 50, height: 60 }));
    await generateShareCover({}, profile, false);
    expect(ctx.images.length).toBe(1);
    expect(ctx.images[0].w).toBeGreaterThan(0);

    const { canvas: canvas2 } = makeCanvas(() => localImg({ width: 0, naturalWidth: 64, naturalHeight: 48 }));
    setQueryWx({ canvas: canvas2 });
    global.wx.getImageInfo = jest.fn((opts) => opts.fail());
    await generateShareCover({}, profile, false);

    const { canvas: canvas3 } = makeCanvas(() => localImg({ naturalWidth: 64, naturalHeight: 48 }));
    setQueryWx({ canvas: canvas3 });
    global.wx.getImageInfo = jest.fn((opts) => opts.success(null));
    await generateShareCover({}, profile, false);

    // 图片完全无尺寸信息时退化为铺满
    const { canvas: canvas4 } = makeCanvas(() => localImg({}));
    setQueryWx({ canvas: canvas4 });
    global.wx.getImageInfo = jest.fn((opts) => opts.success({}));
    await generateShareCover({}, profile, false);
  });

  test('createImage 抛错、src 赋值抛错、图片加载失败均安全降级', async () => {
    const profile = { basic: { avatarFileID: '/local/avatar.png' } };

    const a = makeCanvas(() => { throw new Error('createImage'); });
    setQueryWx({ canvas: a.canvas });
    expect(await generateShareCover({}, profile, false)).toBe('/tmp/share.png');

    const b = makeCanvas(() => {
      const img = { onload: null, onerror: null };
      Object.defineProperty(img, 'src', {
        set() { throw new Error('src setter'); },
        get() { return ''; },
      });
      return img;
    });
    setQueryWx({ canvas: b.canvas });
    expect(await generateShareCover({}, profile, false)).toBe('/tmp/share.png');

    const c = makeCanvas(() => {
      const img = { onload: null, onerror: null, _src: '' };
      Object.defineProperty(img, 'src', {
        set(v) { img._src = v; if (img.onerror) img.onerror(); },
        get() { return img._src; },
      });
      return img;
    });
    setQueryWx({ canvas: c.canvas });
    expect(await generateShareCover({}, profile, false)).toBe('/tmp/share.png');
  });
});
