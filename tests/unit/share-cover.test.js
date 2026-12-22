// tests/unit/share-cover.test.js —— 嘉宾分享封面：按列表同款嘉宾名片卡绘制（无额外提示/按钮）
const fs = require('fs');
const path = require('path');

const {
  buildShareCoverData,
  drawShareCover,
  generateShareCover,
} = require('../../miniprogram/utils/share-cover.js');

const ROOT = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createRecordingCtx() {
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    texts: [],
    images: [],
    fills: [],
    arcs: [],
    save() {},
    restore() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc(x, y, r) { ctx.arcs.push({ x, y, r }); },
    arcTo() {},
    clip() {},
    fill() { ctx.fills.push(ctx.fillStyle); },
    stroke() {},
    fillRect() {},
    drawImage(img, x, y, w, h) { ctx.images.push({ img, x, y, w, h }); },
    fillText(text, x, y) { ctx.texts.push({ text, x, y, align: ctx.textAlign }); },
    measureText(text) { return { width: String(text).length * 10 }; },
  };
  return ctx;
}

const PROFILE = {
  basic: {
    nickname: '林晚晴',
    birthday: '1998-05-01',
    gender: '女',
    signature: '慢慢来，比较快',
    avatarFileID: 'cloud://env/avatar.png',
    avatarThumbFileID: 'cloud://env/avatar-thumb.png',
  },
  about: {
    city: '杭州',
    education: '本科',
    job: '产品经理',
    school: '浙江大学',
    height: 165,
    weight: 50,
  },
  tags: {
    hobby: ['摄影', '徒步', '阅读'],
    personality: ['温柔', '开朗'],
    food: ['火锅'],
    media: ['电影'],
  },
  album: [
    { fileID: 'cloud://env/p1.png', thumbFileID: 'cloud://env/p1-thumb.png', category: '生活' },
    { fileID: 'cloud://env/p2.png', thumbFileID: 'cloud://env/p2-thumb.png', category: '旅行' },
    { fileID: 'cloud://env/p3.png', thumbFileID: 'cloud://env/p3-thumb.png', category: '日常' },
    { fileID: 'cloud://env/p4.png', category: '其他' },
  ],
  stories: [{ topic: '我的日常' }],
};

describe('utils/share-cover', () => {
  test('buildShareCoverData 与嘉宾名片紧凑卡展示字段一致', () => {
    const data = buildShareCoverData(PROFILE, true);
    expect(data.nickname).toBe('林晚晴');
    expect(data.verifiedText).toBe('已实名');
    expect(data.metaLine).toMatch(/岁/);
    expect(data.metaLine).toContain('女');
    expect(data.metaLine).toContain('165cm');
    expect(data.metaLine).toContain('50kg');
    expect(data.metaLine).toContain('杭州');
    expect(data.metaLine).toContain('本科');
    expect(data.jobLine).toBe('产品经理 · 浙江大学');
    expect(data.signature).toContain('慢慢来，比较快');
    expect(data.tags).toEqual(['摄影', '徒步', '阅读', '温柔', '开朗']);
    expect(data.albumSrcs).toEqual([
      'cloud://env/p1-thumb.png', 'cloud://env/p2-thumb.png', 'cloud://env/p3-thumb.png',
    ]);
    expect(data.albumCount).toBe(4);
    expect(data.hasStories).toBe(true);
    expect(data.avatarSrc).toBe('cloud://env/avatar-thumb.png');
  });

  test('未实名与空资料有安全兜底', () => {
    const data = buildShareCoverData({ basic: { guestNo: 'J0009' } }, false);
    expect(data.nickname).toBe('J0009');
    expect(data.verifiedText).toBe('');
    expect(data.tags).toEqual([]);
    expect(data.albumSrcs).toEqual([]);
    expect(data.hasStories).toBe(false);
  });

  test('drawShareCover 绘制名片卡主要信息、照片与右上角语音按钮', () => {
    const ctx = createRecordingCtx();
    const data = buildShareCoverData(PROFILE, true);
    const img = { width: 200, height: 200, src: 'local.png' };
    drawShareCover(ctx, data, { avatar: img, album: [img, img, img] });

    const texts = ctx.texts.map((t) => t.text);
    expect(texts).toContain('林晚晴');
    expect(texts).toContain('已实名');
    expect(texts).toContain(data.metaLine);
    expect(texts).toContain('产品经理 · 浙江大学');
    expect(texts.some((t) => t.includes('慢慢来，比较快'))).toBe(true);
    for (const tag of data.tags) expect(texts).toContain(tag);
    expect(texts).not.toContain('分享名片仅展示基础资料');
    expect(texts).not.toContain('查看完整资料');
    expect(texts).not.toContain('语音介绍'); // 语音按钮改为纯图标，不绘制文案
    expect(texts).toContain('4 张生活照');
    // 语音按钮圆形位于卡片右上角（名字/头像同一头部区域右侧）
    expect(ctx.arcs.some((a) => a.x > 400 && a.y < 70 && a.r >= 10)).toBe(true);
    // 1 张头像 + 3 张相册图片
    expect(ctx.images.length).toBe(4);
    const nameY = ctx.texts.find((t) => t.text === '林晚晴').y;
    const albumCount = ctx.texts.find((t) => t.text === '4 张生活照');
    expect(albumCount.y).toBeGreaterThan(nameY);
    expect(albumCount.y).toBeLessThan(400);
  });

  test('drawShareCover 在无图片/无标签/无相册时仍可绘制', () => {
    const ctx = createRecordingCtx();
    const data = buildShareCoverData({}, false);
    expect(() => drawShareCover(ctx, data, {})).not.toThrow();
    const texts = ctx.texts.map((t) => t.text);
    expect(texts).toContain('未命名');
    expect(texts).not.toContain('查看完整资料');
    expect(ctx.images.length).toBe(0);
  });

  test('generateShareCover 查询隐藏 canvas、下载云图片并返回临时图片路径', async () => {
    const ctx = createRecordingCtx();
    const createdImages = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      createImage: () => {
        const img = {
          width: 100,
          height: 100,
          onload: null,
          onerror: null,
          _src: '',
        };
        Object.defineProperty(img, 'src', {
          get: () => img._src,
          set: (v) => { img._src = v; if (img.onload) img.onload(); },
        });
        createdImages.push(img);
        return img;
      },
    };
    let selected = '';
    let queriedNodeFields = false;
    global.wx = {
      createSelectorQuery: () => ({
        in() {
          return {
            select(sel) {
              selected = sel;
              return {
                fields(opts) {
                  queriedNodeFields = !!(opts && opts.node);
                  return {
                    exec(cb) { cb([{ node: canvas }]); },
                  };
                },
              };
            },
          };
        },
      }),
      cloud: {
        downloadFile: ({ fileID, success }) => success({ tempFilePath: '/tmp/' + fileID.split('/').pop() }),
      },
      canvasToTempFilePath: ({ success }) => success({ tempFilePath: '/tmp/share-cover.png' }),
    };

    const result = await generateShareCover({}, PROFILE, true);
    expect(result).toBe('/tmp/share-cover.png');
    expect(selected).toBe('#shareCanvas');
    expect(queriedNodeFields).toBe(true);
    expect(canvas.width).toBeGreaterThan(500);
    expect(canvas.height).toBeGreaterThan(400);
    expect(createdImages.length).toBe(4); // avatar + 3 album
    expect(ctx.texts.map((t) => t.text)).toContain('林晚晴');
    expect(ctx.texts.map((t) => t.text)).not.toContain('语音介绍');
    expect(ctx.texts.map((t) => t.text)).not.toContain('查看完整资料');
    expect(ctx.arcs.some((a) => a.x > 400 && a.y < 70 && a.r >= 10)).toBe(true);
  });

  test('页面接入：隐藏 canvas 位于模板中并绑定分享封面', () => {
    const wxml = read('miniprogram/pages/profile-detail/profile-detail.wxml');
    const wxss = read('miniprogram/pages/profile-detail/profile-detail.wxss');
    const js = read('miniprogram/pages/profile-detail/profile-detail.js');
    expect(wxml).toMatch(/<canvas[^>]*id="shareCanvas"[^>]*type="2d"|<canvas[^>]*type="2d"[^>]*id="shareCanvas"/);
    expect(wxss).toMatch(/\.detail__share-canvas\s*\{[^}]*position:\s*fixed/);
    expect(wxss).toMatch(/\.detail__share-canvas\s*\{[^}]*left:\s*-\d+px/);
    expect(js).toMatch(/require\(['"]\.\.\/\.\.\/utils\/share-cover\.js['"]\)/);
    expect(js).toMatch(/generateShareCover/);
  });
});
