// tests/integration/precomputeRecommendations.test.js —— 异步预计算推荐分（注入 mock db + mock 模型）
const { createMockDb } = require('../helpers/mock-db.js');
const {
  precomputeAll,
  profileSummary,
  eligibleTargets,
  buildMessages,
  parseModelScores,
  fetchAllByPage,
  DEFAULT_MODEL,
} = require('../../cloudfunctions/precomputeRecommendations/index.js');

function profile(id, openid, overrides) {
  return Object.assign({
    _id: id,
    openid,
    userId: 'u-' + id,
    basicInit: true,
    updatedAt: id + '-v1',
    basic: {
      guestNo: 'J-' + id,
      nickname: '昵称-' + id,
      gender: '女',
      birthday: '1996-06-15',
      signature: '签名-' + id,
    },
    about: {
      emotionalStatus: '单身未婚',
      height: 165,
      education: '本科',
      job: '金融',
      city: '广东省 深圳市',
      hometown: '浙江省 杭州市',
      school: '浙江大学',
      loveGoal: '认真谈场恋爱如果合适可以考虑结婚',
      aboutMe: '关于我-' + id,
      aboutYou: '希望你-' + id,
      familyBackground: ['独生子女'],
      smoke: '从不',
      drink: '偶尔',
      gamble: '',
    },
    privacy: {
      contact: { phone: '13800000000', wechat: 'wx-' + id },
      asset: { house: '有房无贷', car: '有车', income: '20-30万' },
    },
    tags: { hobby: ['旅行', '美食'], personality: ['开朗'] },
    stories: [{ topic: '我的周末', audioFileID: 'cloud://s-' + id }],
    dna: { level: 1, type: 'ENFP', typeLabel: '热情灵感家' },
    album: [{ fileID: 'cloud://album-' + id, category: '日常生活' }],
  }, overrides || {});
}

function mockModel(handler) {
  return {
    generateText: jest.fn(async (req) => {
      if (handler) return handler(req);
      const payload = JSON.parse(req.messages[1].content);
      return {
        text: JSON.stringify({
          items: payload.candidates.map((c, i) => ({
            idx: i,
            score: 70 + i,
            reason: '与查看者契合 ' + i,
          })),
        }),
      };
    }),
  };
}

describe('precomputeRecommendations 辅助函数', () => {
  test('profileSummary 只保留脱敏资料摘要，不含联系方式/资产/openid/图片', () => {
    const s = profileSummary(profile('p1', 'o-secret'));
    expect(s).toMatchObject({
      gender: '女',
      height: 165,
      city: '广东省 深圳市',
      education: '本科',
      job: '金融',
      loveGoal: '认真谈场恋爱如果合适可以考虑结婚',
      aboutMe: '关于我-p1',
      aboutYou: '希望你-p1',
      tags: ['旅行', '美食', '开朗'],
      storyTopics: ['我的周末'],
      dna: { type: 'ENFP', typeLabel: '热情灵感家' },
      lifestyle: ['从不吸烟', '偶尔喝酒'],
    });
    const text = JSON.stringify(s);
    ['o-secret', '13800000000', 'wx-p1', '有房无贷', 'cloud://', 'J-p1', '昵称-p1'].forEach((v) => {
      expect(text).not.toContain(v);
    });

    const bare = profileSummary(null);
    expect(bare).toMatchObject({
      gender: '', age: null, height: null, city: '', tags: [], storyTopics: [], dna: null, lifestyle: [],
    });
    const edge = profileSummary({
      basic: { birthday: 'not-a-year' },
      about: { familyBackground: ['独生子女', '', 12], gamble: '偶尔' },
      tags: { hobby: 'bad', personality: ['开朗', '', 7] },
      stories: [null, { topic: '' }, { topic: '我的周末' }],
      dna: { type: 'INTJ' },
    });
    expect(edge).toMatchObject({
      age: null,
      tags: ['开朗'],
      storyTopics: ['我的周末'],
      dna: { type: 'INTJ', typeLabel: '' },
      familyBackground: ['独生子女'],
      lifestyle: ['偶尔打牌'],
    });
    expect(profileSummary({ dna: {} }).dna).toBeNull();
  });

  test('eligibleTargets：排除自己/同性/未完善/下架/强制隐藏；查看者无性别时不限性别', () => {
    const viewer = profile('v', 'o-v', { basic: { ...profile('x', 'x').basic, gender: '男' } });
    const profiles = [
      viewer,
      profile('f1', 'o-f1'),
      profile('f2', 'o-f2', { listed: false }),
      profile('f3', 'o-f3', { forceHidden: true }),
      profile('f4', 'o-f4', { basicInit: false }),
      profile('m1', 'o-m1', { basic: { ...profile('x', 'x').basic, gender: '男' } }),
      profile('same', 'o-v'), // 同 openid 不同文档
    ];
    expect(eligibleTargets(viewer, profiles).map((p) => p._id)).toEqual(['f1']);

    const noGender = profile('g', 'o-g', { basic: { ...profile('x', 'x').basic, gender: '' } });
    expect(eligibleTargets(noGender, [viewer, profile('f1', 'o-f1'), profile('m1', 'o-m1')].concat(noGender))
      .map((p) => p._id).sort()).toEqual(['f1', 'm1', 'v']);
  });

  test('buildMessages：系统提示要求严格 JSON，用户消息只含脱敏摘要与有序 idx', () => {
    const viewer = profile('v', 'o-v', { basic: { ...profile('x', 'x').basic, gender: '男' } });
    const candidates = [profile('f1', 'o-f1'), profile('f2', 'o-f2')];
    const msgs = buildMessages(viewer, candidates);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('JSON');
    expect(msgs[0].content).toContain('0-100');
    expect(msgs[1].role).toBe('user');
    const payload = JSON.parse(msgs[1].content);
    expect(payload.viewer.gender).toBe('男');
    expect(payload.candidates.map((c) => c.idx)).toEqual([0, 1]);
    expect(JSON.stringify(payload)).not.toContain('o-f1');
    expect(JSON.stringify(payload)).not.toContain('13800000000');
  });

  test('parseModelScores：直出/代码块/前后缀文本 JSON；钳制分数并丢弃非法项', () => {
    expect(parseModelScores('not-json', 2)).toEqual([]);
    expect(parseModelScores(null, 2)).toEqual([]);
    expect(parseModelScores('{}', 2)).toEqual([]);
    expect(parseModelScores('{"items":"bad"}', 2)).toEqual([]);

    const direct = parseModelScores(JSON.stringify({
      items: [
        { idx: 0, score: 85.4, reason: '  很合适  ' },
        { idx: 1, score: 130, reason: '满分上限' },
        { idx: 2, score: -5, reason: '最低零分' },
      ],
    }), 3);
    expect(direct).toEqual([
      { idx: 0, score: 85, reason: '很合适' },
      { idx: 1, score: 100, reason: '满分上限' },
      { idx: 2, score: 0, reason: '最低零分' },
    ]);

    const fenced = parseModelScores('```json\n{"items":[{"idx":0,"score":"bad"},{"idx":0,"score":80},{"idx":9,"score":90},{"idx":1,"score":70,"reason":5},null,{"idx":2,"score":null}]}\n```', 2);
    expect(fenced).toEqual([
      { idx: 0, score: 80, reason: '' },
      { idx: 1, score: 70, reason: '' },
    ]);

    const prefixed = parseModelScores('结果如下：{"items":[{"idx":1,"score":66,"reason":"匹配"}]} 完毕', 2);
    expect(prefixed).toEqual([{ idx: 1, score: 66, reason: '匹配' }]);
    expect(parseModelScores('前缀没有 JSON', 2)).toEqual([]);
    expect(parseModelScores('前缀 {broken} 后缀', 2)).toEqual([]);
  });

  test('fetchAllByPage：跨 1000 分批并去重；空结果立即结束', async () => {
    const calls = [];
    const rows = Array.from({ length: 1001 }, (_, i) => ({ _id: 'r' + i }));
    const got = await fetchAllByPage((offset, limit) => {
      calls.push([offset, limit]);
      return {
        get: async () => ({
          data: offset === 0 ? rows.slice(0, 1000) : rows.slice(1000),
        }),
      };
    });
    expect(calls).toEqual([[0, 1000], [1000, 1000]]);
    expect(got).toHaveLength(1001);

    const empty = await fetchAllByPage(() => ({ get: async () => ({}) }));
    expect(empty).toEqual([]);
  });
});

describe('precomputeRecommendations.precomputeAll', () => {
  test('全量预计算：只计算有效异性对、按模型输出写入 recommendations，命中版本则复用', async () => {
    const db = createMockDb({
      profiles: {
        pV: profile('pV', 'o-v', { basic: { ...profile('x', 'x').basic, gender: '男' } }),
        pT1: profile('pT1', 'o-t1'),
      },
    });
    let call = 0;
    const ai = mockModel((req) => {
      call += 1;
      const payload = JSON.parse(req.messages[1].content);
      const score = payload.viewer.gender === '男' ? 88 : 77;
      return { text: JSON.stringify({ items: payload.candidates.map((c, i) => ({
        idx: i, score, reason: '推荐理由-' + payload.candidates[i].profile.city,
      })) }) };
    });
    const stats = await precomputeAll(db, ai, {});
    expect(stats).toEqual({ viewers: 2, pairs: 2, reused: 0, updated: 2, failedBatches: 0 });
    expect(ai.generateText).toHaveBeenCalledTimes(2);
    expect(ai.generateText.mock.calls[0][0].model).toBe(DEFAULT_MODEL);

    const recV = (await db.collection('recommendations').doc('pV__pT1').get()).data;
    expect(recV).toMatchObject({
      viewerOpenid: 'o-v', viewerId: 'pV', targetId: 'pT1', targetOpenid: 'o-t1',
      score: 88, reason: '推荐理由-广东省 深圳市', model: DEFAULT_MODEL,
      viewerVersion: 'pV-v1', targetVersion: 'pT1-v1',
    });
    expect(typeof recV.updatedAt).toBe('string');
    const recT = (await db.collection('recommendations').doc('pT1__pV').get()).data;
    expect(recT).toMatchObject({ viewerOpenid: 'o-t1', targetId: 'pV', score: 77 });

    // 再次运行：版本与模型未变，不再调用模型
    const again = await precomputeAll(db, ai, {});
    expect(again).toEqual({ viewers: 2, pairs: 2, reused: 2, updated: 0, failedBatches: 0 });
    expect(ai.generateText).toHaveBeenCalledTimes(2);

    // 被推荐者资料更新：双方视角均失效重算；模型名变化也会重算
    await db.collection('profiles').doc('pT1').update({ data: { updatedAt: 'pT1-v2' } });
    const changed = await precomputeAll(db, ai, {});
    expect(changed).toMatchObject({ viewers: 2, pairs: 2, reused: 0, updated: 2 });
    expect((await db.collection('recommendations').doc('pV__pT1').get()).data.targetVersion).toBe('pT1-v2');

    const switched = await precomputeAll(db, ai, { model: 'deepseek-v4.1-flash' });
    expect(switched).toMatchObject({ reused: 0, updated: 2 });
    expect(ai.generateText.mock.calls[2 + 2][0].model).toBe('deepseek-v4.1-flash');
  });

  test('候选超过单批 10 人时分批调用模型，覆盖所有有效对', async () => {
    const profiles = { pV: profile('pV', 'o-v', { basic: { ...profile('x', 'x').basic, gender: '男' } }) };
    for (let i = 0; i < 12; i += 1) {
      profiles['pF' + i] = profile('pF' + i, 'o-f' + i);
    }
    const db = createMockDb({ profiles });
    const ai = mockModel();
    const stats = await precomputeAll(db, ai, { model: 'hy3' });
    // 男方视角 12 人（10+2 两批）；12 位女方各自看男方 1 批 → 共 14 次模型调用、24 条有向记录
    expect(stats.viewers).toBe(13);
    expect(stats.pairs).toBe(24);
    expect(stats.updated).toBe(24);
    expect(ai.generateText).toHaveBeenCalledTimes(14);
    const recs = await db.collection('recommendations').limit(1000).get();
    expect(recs.data).toHaveLength(24);
  });

  test('模型异常或返回非法 JSON：本批计失败，不覆盖旧记录，其他批继续', async () => {
    const db = createMockDb({
      profiles: {
        pV: profile('pV', 'o-v', { basic: { ...profile('x', 'x').basic, gender: '男' } }),
        pT1: profile('pT1', 'o-t1'),
      },
      recommendations: {
        pV__pT1: {
          _id: 'pV__pT1', viewerOpenid: 'o-v', viewerId: 'pV', targetId: 'pT1', targetOpenid: 'o-t1',
          score: 55, reason: '旧记录', model: 'hy3', viewerVersion: 'pV-v1', targetVersion: 'old',
        },
      },
    });
    let i = 0;
    const ai = {
      generateText: jest.fn(async () => {
        i += 1;
        if (i === 1) throw new Error('model down');
        return { text: JSON.stringify({ items: [{ idx: 0, score: 100, reason: '新' }] }) };
      }),
    };
    const stats = await precomputeAll(db, ai, { model: 'hy3' });
    expect(stats).toEqual({ viewers: 2, pairs: 2, reused: 0, updated: 1, failedBatches: 1 });
    // pV→pT1 批次失败：旧 score 保留且版本仍为 old（读取方不会用过期旧分）
    const oldRec = (await db.collection('recommendations').doc('pV__pT1').get()).data;
    expect(oldRec).toMatchObject({ score: 55, reason: '旧记录', targetVersion: 'old' });
    // 另一批成功写入
    const newRec = (await db.collection('recommendations').doc('pT1__pV').get()).data;
    expect(newRec).toMatchObject({ score: 100, reason: '新' });
  });

  test('空候选/无有效资料：不调用模型并安全返回 0 统计', async () => {
    const db = createMockDb({
      profiles: {
        pOnly: profile('pOnly', 'o-only', { forceHidden: true }),
        pEmpty: profile('pEmpty', 'o-empty', { listed: false }),
      },
    });
    const ai = mockModel();
    const stats = await precomputeAll(db, ai);
    expect(stats).toEqual({ viewers: 0, pairs: 0, reused: 0, updated: 0, failedBatches: 0 });
    expect(ai.generateText).not.toHaveBeenCalled();
  });

  test('查看者没有异性候选时跳过模型调用，仍统计查看者', async () => {
    const db = createMockDb({
      profiles: {
        pM1: profile('pM1', 'o-m1', { basic: { ...profile('x', 'x').basic, gender: '男' } }),
        pM2: profile('pM2', 'o-m2', { basic: { ...profile('x', 'x').basic, gender: '男' } }),
      },
    });
    const ai = mockModel();
    const stats = await precomputeAll(db, ai, { model: 'hy3' });
    expect(stats).toEqual({ viewers: 2, pairs: 0, reused: 0, updated: 0, failedBatches: 0 });
    expect(ai.generateText).not.toHaveBeenCalled();
  });

  test('DEFAULT_MODEL 支持 RECOMMEND_MODEL 环境变量覆盖', () => {
    const prev = process.env.RECOMMEND_MODEL;
    process.env.RECOMMEND_MODEL = 'deepseek-v4.1-flash';
    try {
      jest.isolateModules(() => {
        const mod = require('../../cloudfunctions/precomputeRecommendations/index.js');
        expect(mod.DEFAULT_MODEL).toBe('deepseek-v4.1-flash');
      });
    } finally {
      if (prev === undefined) delete process.env.RECOMMEND_MODEL;
      else process.env.RECOMMEND_MODEL = prev;
    }
  });

  test('模型返回非 JSON/空 items：本批计失败且不影响其他批写入', async () => {
    const db = createMockDb({
      profiles: {
        pV: profile('pV', 'o-v', { basic: { ...profile('x', 'x').basic, gender: '男' } }),
        pT1: profile('pT1', 'o-t1'),
      },
    });
    let i = 0;
    const ai = {
      generateText: jest.fn(async () => {
        i += 1;
        if (i === 1) return { text: '抱歉我无法输出 JSON' };
        return { text: JSON.stringify({ items: [{ idx: 0, score: 77, reason: '有效' }] }) };
      }),
    };
    const stats = await precomputeAll(db, ai, { model: 'hy3' });
    expect(stats).toEqual({ viewers: 2, pairs: 2, reused: 0, updated: 1, failedBatches: 1 });
    const docs = await db.collection('recommendations').limit(10).get();
    expect(docs.data).toHaveLength(1);
    expect(docs.data[0].score).toBe(77);
  });
});