// tests/integration/listProfiles.test.js —— listProfiles 云函数（注入 mock 数据库）
const { createMockDb } = require('../helpers/mock-db.js');
const { listProfilesByOpenid } = require('../../cloudfunctions/listProfiles/index.js');

const YEAR = new Date().getFullYear();

// 造一份已 basicInit 的 profile（birthday 由年龄反推，随当前年份自适应）
function profile(id, openid, createdAt, patch) {
  return Object.assign({
    _id: id, openid, userId: 'u-' + openid, basicInit: true, createdAt,
    basic: { guestNo: id, nickname: id, gender: '女', birthday: (YEAR - 30) + '-06-15', constellation: '双子座', avatarFileID: '', signature: '' },
    about: { aboutMe: '', aboutYou: '', loveGoal: '', emotionalStatus: '单身未婚', height: 165, weight: null, education: '本科', job: '互联网/IT', city: '广东省 深圳市', hometown: '', school: '', familyBackground: [], smoke: '', drink: '', gamble: '' },
    privacy: { asset: { house: '有房无贷', car: '有车', income: '10-20万' }, contact: { phone: '13800000000', wechat: 'wx-abc' } },
    album: [], stories: [], tags: { hobby: ['旅行'] },
  }, patch);
}

function asGender(p, gender) {
  return Object.assign({}, p, { basic: Object.assign({}, p.basic, { gender }) });
}

// 深合并 basic/about 的构造器（浅合并 patch 会整块替换 basic/about）
function customProfile(id, openid, createdAt, patch) {
  const base = profile(id, openid, createdAt);
  const p = patch || {};
  return Object.assign({}, base, p, {
    basic: Object.assign({}, base.basic, p.basic),
    about: Object.assign({}, base.about, p.about),
  });
}

function seed() {
  return createMockDb({
    users: {
      ua: { _id: 'ua', openid: 'o-viewer', role: 'normal', guestNo: 'J0001' },
      ub: { _id: 'ub', openid: 'o-b', role: 'verified', guestNo: 'J0002' },
      uc: { _id: 'uc', openid: 'o-c', role: 'normal', guestNo: 'J0003' },
    },
    profiles: {
      pSelf: asGender(profile('pSelf', 'o-viewer', '2026-08-04T00:00:00Z'), '男'),
      pB: profile('pB', 'o-b', '2026-08-03T00:00:00Z'),
      pC: profile('pC', 'o-c', '2026-08-01T00:00:00Z', { basicInit: false }), // 未完善 → 不上榜
      pD: profile('pD', 'o-d', '2026-08-02T00:00:00Z', { about: Object.assign({}, profile('x', 'x', '').about, { height: 178, education: '硕士' }) }),
      pE: profile('pE', 'o-e', '2026-08-05T00:00:00Z', { basic: { guestNo: 'pE', nickname: 'pE', gender: '女', birthday: (YEAR - 40) + '-01-01', constellation: '', avatarFileID: '', signature: '' } }),
    },
  });
}

const DNA_FULL = {
  version: 1, level: 1, completedLevels: ['basic'],
  answers: { 'basic-q1': 'A' },
  axes: { EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 } },
  type: 'ESTJ', typeLabel: '高效组织者', updatedAt: '2026-12-19T00:00:00Z',
};

describe('cloudfunctions/listProfiles', () => {
  test('只返回 basicInit 且排除自己；按 createdAt 倒序', async () => {
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, seed());
    expect(res.list.map((p) => p._id)).toEqual(['pE', 'pB', 'pD']); // pSelf 排除、pC 未完善排除
    expect(res.hasMore).toBe(false);
    expect(res.page).toBe(1);
  });

  test('CardVO 不透出已移除的 voiceIntroFileID（兼容旧资料字段）', async () => {
    const db = seed();
    await db.collection('profiles').doc('pB').update({ data: { voiceIntroFileID: 'cloud://intro-b.mp3' } });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    const byId = {};
    res.list.forEach((p) => { byId[p._id] = p; });
    expect(byId.pB).not.toHaveProperty('voiceIntroFileID');
    expect(byId.pD).not.toHaveProperty('voiceIntroFileID');
  });

  test('分页：pageSize+1 探测 hasMore', async () => {
    const db = seed();
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 2, db);
    expect(p1.list).toHaveLength(2);
    expect(p1.hasMore).toBe(true);
    const p2 = await listProfilesByOpenid('o-viewer', {}, 2, 2, db);
    expect(p2.list.map((x) => x._id)).toEqual(['pD']);
    expect(p2.hasMore).toBe(false);
  });

  test('年龄区间过滤（生日字符串范围；两端可只传一端）', async () => {
    const db = seed();
    // 30 岁 pB/pD（birthday YEAR-30）在 [25,35] 内；40 岁 pE 排除
    const res = await listProfilesByOpenid('o-viewer', { ageMin: 25, ageMax: 35 }, 1, 10, db);
    expect(res.list.map((p) => p._id).sort()).toEqual(['pB', 'pD']);
    const onlyMin = await listProfilesByOpenid('o-viewer', { ageMin: 35 }, 1, 10, db);
    expect(onlyMin.list.map((p) => p._id)).toEqual(['pE']);
  });

  test('身高区间过滤（链式 gte/lte）', async () => {
    const res = await listProfilesByOpenid('o-viewer', { heightMin: 170, heightMax: 180 }, 1, 10, seed());
    expect(res.list.map((p) => p._id)).toEqual(['pD']);
  });

  test('多选过滤：学历 in + 城市 in + 婚姻状况 in + 职业 in', async () => {
    const db = seed();
    const edu = await listProfilesByOpenid('o-viewer', { educations: ['硕士'] }, 1, 10, db);
    expect(edu.list.map((p) => p._id)).toEqual(['pD']);
    const city = await listProfilesByOpenid('o-viewer', { cities: ['广东省 深圳市'] }, 1, 10, db);
    expect(city.list.map((p) => p._id).sort()).toEqual(['pB', 'pD', 'pE']); // 三条默认城市均为广东省 深圳市
    const emo = await listProfilesByOpenid('o-viewer', { emotionalStatuses: ['离异'] }, 1, 10, db);
    expect(emo.list).toHaveLength(0);
    const job = await listProfilesByOpenid('o-viewer', { jobs: ['互联网/IT', '金融'] }, 1, 10, db);
    expect(job.list.map((p) => p._id).sort()).toEqual(['pB', 'pD', 'pE']); // 默认职业均为互联网/IT
  });

  test('组合过滤取交集；VO 剔除隐私与身份字段；verified 按 users.role 标记', async () => {
    const res = await listProfilesByOpenid('o-viewer', { educations: ['本科'], ageMax: 32 }, 1, 10, seed());
    expect(res.list.map((p) => p._id)).toEqual(['pB']);
    const vo = res.list[0];
    expect(Object.keys(vo).sort()).toEqual([
      '_id', 'about', 'album', 'basic', 'dna', 'liked', 'matchScore', 'stories', 'tags', 'verified',
    ]);
    expect(vo.dna).toBeNull();
    expect(vo.matchScore).toBe(100); // 查看者 pSelf 与 pB 默认标签均为 旅行 → 标签分 100
    expect(vo.verified).toBe(true); // o-b 的 role=verified
  });

  test('非法分页参数容错：page 0 → 1，pageSize 超 20 封顶，负数 → 1', async () => {
    const res = await listProfilesByOpenid('o-viewer', {}, 0, 99, seed());
    expect(res.page).toBe(1);
    expect(res.list.length).toBeLessThanOrEqual(20);
  });

  test('pageSize 封顶 20 真实生效；负数 page 容错为 1', async () => {
    const initial = { profiles: {}, users: {} };
    for (let i = 0; i < 22; i += 1) {
      const id = 'px' + i;
      initial.profiles[id] = profile(id, 'o-x' + i, '2026-08-01T00:00:0' + (i % 10) + 'Z');
    }
    const db = createMockDb(initial);
    const res = await listProfilesByOpenid('o-viewer', {}, -5, 99, db);
    expect(res.page).toBe(1);
    expect(res.list).toHaveLength(20); // 22 条 > 20 → 封顶被真正检验
    expect(res.hasMore).toBe(true);
  });

  test('列表对游客（无 users 文档）同样可用', async () => {
    const res = await listProfilesByOpenid('o-stranger', {}, 1, 10, seed());
    expect(res.list.length).toBe(4); // o-stranger 无自己的 profile，不排除任何项（共 4 个 basicInit）
  });

  test('无感排除：pass 过的嘉宾不出现在任何页（含跨页精确性）', async () => {
    const initial = { profiles: {}, users: {}, interactions: {
      i1: { _id: 'i1', fromOpenid: 'o-viewer', targetId: 'px0', targetOpenid: 'o-x0', type: 'pass', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z' },
    } };
    for (let i = 0; i < 5; i += 1) {
      const id = 'px' + i;
      initial.profiles[id] = profile(id, 'o-x' + i, '2026-08-0' + (i + 1) + 'T00:00:00Z');
    }
    const db = createMockDb(initial);
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 2, db);
    expect(p1.list.map((x) => x._id)).toEqual(['px4', 'px3']); // px0 被排除
    expect(p1.hasMore).toBe(true);
    const p2 = await listProfilesByOpenid('o-viewer', {}, 2, 2, db);
    expect(p2.list.map((x) => x._id)).toEqual(['px2', 'px1']);
    expect(p2.hasMore).toBe(false);
  });

  test('like 过的嘉宾不排除（仅 pass 排除）', async () => {
    const db = createMockDb({
      profiles: { pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z') },
      interactions: { i1: { _id: 'i1', fromOpenid: 'o-viewer', targetId: 'pA', targetOpenid: 'o-a', type: 'like', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z' } },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pA']);
    expect(res.list[0].liked).toBe(true);
  });

  test('liked 标记只认当前用户 outgoing like：对方 like 或自己 pass 不标记', async () => {
    const db = createMockDb({
      profiles: {
        pLiked: profile('pLiked', 'o-liked', '2026-08-01T00:00:00Z'),
        pPlain: profile('pPlain', 'o-plain', '2026-08-02T00:00:00Z'),
      },
      interactions: {
        i1: { _id: 'i1', fromOpenid: 'o-viewer', targetId: 'pLiked', targetOpenid: 'o-liked', type: 'like' },
        i2: { _id: 'i2', fromOpenid: 'o-plain', targetId: 'pX', targetOpenid: 'o-viewer', type: 'like' },
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    const byId = {};
    res.list.forEach((x) => { byId[x._id] = x; });
    expect(byId.pLiked.liked).toBe(true);
    expect(byId.pPlain.liked).toBe(false);
  });

  test('下架嘉宾不出现在列表（listed:false 排除；缺省视为上架）', async () => {
    const db = createMockDb({
      profiles: {
        pOn: profile('pOn', 'o-on', '2026-08-02T00:00:00Z'),
        pOff: profile('pOff', 'o-off', '2026-08-01T00:00:00Z', { listed: false }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pOn']); // pOff 被下架排除
  });

  test('被举报强制隐藏的嘉宾不出现在列表（forceHidden:true 排除；false/缺省视为可见）', async () => {
    const db = createMockDb({
      profiles: {
        pVisible: profile('pVisible', 'o-visible', '2026-08-03T00:00:00Z'),
        pExplicit: profile('pExplicit', 'o-explicit', '2026-08-02T00:00:00Z', { forceHidden: false }),
        pHidden: profile('pHidden', 'o-hidden', '2026-08-01T00:00:00Z', { forceHidden: true }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pVisible', 'pExplicit']);
  });

  test('dna 概要 + matchScore：不泄漏 answers；加权排序（有分在前 score 降序，无分后 createdAt 降序）', async () => {
    const db = createMockDb({
      users: {
        uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal', guestNo: 'J0001' },
        uA: { _id: 'uA', openid: 'o-a', role: 'normal', guestNo: 'J0002' },
        uB: { _id: 'uB', openid: 'o-b', role: 'normal', guestNo: 'J0003' },
        uC: { _id: 'uC', openid: 'o-c', role: 'normal', guestNo: 'J0004' },
        uD: { _id: 'uD', openid: 'o-d', role: 'normal', guestNo: 'J0005' },
      },
      profiles: {
        pViewer: customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          basic: { gender: '男' },
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'ENFP', typeLabel: '热情灵感家' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'INFJ', typeLabel: '深度理想家' }),
        }), // tag 100 + compat ENFP-INFJ 96 → round(60+38.4)=98
        pB: profile('pB', 'o-b', '2026-08-05T00:00:00Z', {
          tags: { hobby: ['摄影'] }, dna: Object.assign({}, DNA_FULL, { type: 'ESTP', typeLabel: '行动冒险家' }),
        }), // tag 0 + compat ENFP-ESTP 72 → round(72*0.4)=29
        pC: profile('pC', 'o-c', '2026-08-03T00:00:00Z', { tags: { hobby: ['旅行'] } }), // tag 50，无 dna → 50
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: { hobby: ['电影'] } }), // tag 0（并集非空），无 dna → 0
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pA', 'pC', 'pB', 'pD']);
    expect(res.list.map((x) => x.matchScore)).toEqual([98, 50, 29, 0]);
    const a = res.list[0];
    expect(a.dna).toEqual({ level: 1, type: 'INFJ', typeLabel: '深度理想家' });
    expect(a.dna.answers).toBeUndefined();
    expect(a.dna.axes).toBeUndefined();
    expect(res.list.map((x) => x.dna)).toEqual([
      { level: 1, type: 'INFJ', typeLabel: '深度理想家' },
      null,
      { level: 1, type: 'ESTP', typeLabel: '行动冒险家' },
      null,
    ]);
  });

  test('双空候选 matchScore=null 排在最后（即使 createdAt 最新）', async () => {
    const db = createMockDb({
      users: { uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal' } },
      profiles: {
        pViewer: customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          basic: { gender: '男' },
          tags: {}, dna: Object.assign({}, DNA_FULL, { type: 'ENFP' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', { tags: {}, dna: Object.assign({}, DNA_FULL, { type: 'INFJ' }) }),
        pC: profile('pC', 'o-c', '2026-08-02T00:00:00Z', { tags: { hobby: ['旅行'] } }),
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: {} }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    // pA：无标签 + ENFP-INFJ 96 → 96；pC：标签并集非空且无交集 → 0；pD：双空 → null
    expect(res.list.map((x) => x._id)).toEqual(['pA', 'pC', 'pD']);
    expect(res.list.map((x) => x.matchScore)).toEqual([96, 0, null]);
  });

  test('加权排序跨页一致：分页后顺序与全量一致', async () => {
    const db = createMockDb({
      users: { uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal' } },
      profiles: {
        pViewer: customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          basic: { gender: '男' },
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'ENFP' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'INFJ' }),
        }),
        pB: profile('pB', 'o-b', '2026-08-05T00:00:00Z', { tags: { hobby: ['摄影'] }, dna: Object.assign({}, DNA_FULL, { type: 'ESTP' }) }),
        pC: profile('pC', 'o-c', '2026-08-03T00:00:00Z', { tags: { hobby: ['旅行'] } }),
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: { hobby: ['电影'] } }),
      },
    });
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 2, db);
    expect(p1.list.map((x) => x._id)).toEqual(['pA', 'pC']);
    expect(p1.hasMore).toBe(true);
    const p2 = await listProfilesByOpenid('o-viewer', {}, 2, 2, db);
    expect(p2.list.map((x) => x._id)).toEqual(['pB', 'pD']);
    expect(p2.hasMore).toBe(false);
  });

  test('无资料查看者（有 users 无 profile）：matchScore 恒 null，排序退化为 createdAt 倒序', async () => {
    // seed() 的 o-viewer 拥有 pSelf 资料会算出标签分，此处显式构造只有 users 文档、无 profile 的查看者
    const db = createMockDb({
      users: {
        uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal', guestNo: 'J0001' },
        uB: { _id: 'uB', openid: 'o-b', role: 'verified', guestNo: 'J0002' },
      },
      profiles: {
        pB: profile('pB', 'o-b', '2026-08-03T00:00:00Z'),
        pD: profile('pD', 'o-d', '2026-08-02T00:00:00Z'),
        pE: profile('pE', 'o-e', '2026-08-05T00:00:00Z'),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.every((x) => x.matchScore === null)).toBe(true);
    expect(res.list.map((x) => x._id)).toEqual(['pE', 'pB', 'pD']);
  });

  test('同分按 createdAt 降序、再按 _id 升序稳定', async () => {
    const db = createMockDb({
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-02T00:00:00Z', { tags: {} }),
        p2: profile('p2', 'o-2', '2026-08-03T00:00:00Z', { tags: {} }),
        p3: profile('p3', 'o-3', '2026-08-03T00:00:00Z', { tags: {} }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    // 无查看者资料 → 全无分 → createdAt 倒序；p2/p3 同 createdAt → _id 升序
    expect(res.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
  });

  test('createdAt 缺失回退 users.createdAt 参与排序', async () => {
    const db = createMockDb({
      users: {
        u1: { _id: 'u1', openid: 'o-1', role: 'normal', createdAt: '2026-08-09T00:00:00Z' }, // 回退后比 p2 新
        u2: { _id: 'u2', openid: 'o-2', role: 'normal', createdAt: '2026-08-01T00:00:00Z' },
      },
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-05T00:00:00Z', { createdAt: undefined }), // 自身缺 createdAt → 回退 08-09
        p2: profile('p2', 'o-2', '2026-08-02T00:00:00Z'),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['p1', 'p2']); // p1 回退 08-09 > p2 08-02
  });

  test('故事话题筛选 storyTopic：只保留含该话题故事的嘉宾；与其他筛选取交集', async () => {
    const db = createMockDb({
      users: { uA: { _id: 'uA', openid: 'o-a', role: 'normal' }, uB: { _id: 'uB', openid: 'o-b', role: 'normal' }, uC: { _id: 'uC', openid: 'o-c', role: 'normal' } },
      profiles: {
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://a.mp3' }] }),
        pB: profile('pB', 'o-b', '2026-08-03T00:00:00Z', { stories: [{ topic: '一次难忘的旅行', audioFileID: 'cloud://b.mp3' }] }),
        pC: profile('pC', 'o-c', '2026-08-02T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://c.mp3' }] }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', { storyTopic: '我的周末' }, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pC', 'pA']); // 按 createdAt 倒序
    const combo = await listProfilesByOpenid('o-viewer', { storyTopic: '我的周末', jobs: ['金融'] }, 1, 10, db);
    expect(combo.list).toHaveLength(0); // 默认职业互联网/IT → 交集为空
  });

  test('已移除的故事类型入参忽略；话题未知值忽略 → 全部返回', async () => {
    const db = createMockDb({
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-01T00:00:00Z', { stories: [{ topic: '我的爱好', audioFileID: 'cloud://1.mp3' }] }),
        p2: profile('p2', 'o-2', '2026-08-03T00:00:00Z', { stories: [{ topic: '一次难忘的旅行', audioFileID: 'cloud://2.mp3' }] }),
        p3: profile('p3', 'o-3', '2026-08-02T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://3.mp3' }] }),
      },
    });
    // 故事类型（人造分组）已从筛选面板与云端移除，旧入参不再过滤
    const res = await listProfilesByOpenid('o-viewer', { storyType: '兴趣爱好' }, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
    const unknown = await listProfilesByOpenid('o-viewer', { storyType: '不存在' }, 1, 10, db);
    expect(unknown.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
    // 未知话题忽略 → 全部返回（createdAt 倒序）
    const unknownTopic = await listProfilesByOpenid('o-viewer', { storyTopic: '不存在' }, 1, 10, db);
    expect(unknownTopic.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
  });

  test('候选超过单批 1000 时不截断：分批取全量后排序分页（最旧嘉宾仍可见）', async () => {
    const initial = { profiles: {}, users: {} };
    const N = 1005; // > 云数据库单次 get 上限 1000
    for (let i = 0; i < N; i += 1) {
      const id = 'p' + String(i).padStart(4, '0');
      const ts = new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString();
      initial.profiles[id] = profile(id, 'o-' + id, ts);
    }
    const db = createMockDb(initial);
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(p1.list.map((x) => x._id)[0]).toBe('p1004'); // 最新在前
    expect(p1.hasMore).toBe(true);
    const last = await listProfilesByOpenid('o-viewer', {}, 51, 20, db);
    expect(last.list.map((x) => x._id)).toEqual(['p0004', 'p0003', 'p0002', 'p0001', 'p0000']);
    expect(last.hasMore).toBe(false);
  });

  test('无感记录超过单批 1000 时全量排除（分批拉取，不在首批的 pass 同样生效）', async () => {
    const initial = {
      profiles: {
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z'),
        pB: profile('pB', 'o-b', '2026-08-02T00:00:00Z'),
        pC: profile('pC', 'o-c', '2026-08-03T00:00:00Z'),
      },
      users: {},
      interactions: {},
    };
    for (let i = 0; i < 1001; i += 1) {
      const key = 'i' + String(i).padStart(4, '0');
      const targetId = i < 1000 ? 'pA' : 'pB'; // 第 1001 条（超出单批上限）才 pass pB
      initial.interactions[key] = {
        _id: key, fromOpenid: 'o-viewer', targetId,
        targetOpenid: targetId === 'pA' ? 'o-a' : 'o-b', type: 'pass',
      };
    }
    const db = createMockDb(initial);
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pC']); // pA 与 pB 均被排除
  });

  test('createdAt 缺失回退 users.createdAt：超过单次 in 批量的旧资料也全量回填', async () => {
    const initial = { profiles: {}, users: {} };
    const N = 105;
    for (let i = 0; i < N; i += 1) {
      const id = 'p' + String(i).padStart(3, '0');
      const openid = 'o-' + id;
      const ts = new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString();
      initial.profiles[id] = profile(id, openid, undefined, { createdAt: undefined });
      initial.users['u' + id] = { _id: 'u' + id, openid, role: 'normal', createdAt: ts };
    }
    const db = createMockDb(initial);
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 20, db);
    expect(p1.list[0]._id).toBe('p104'); // 最新回填值排最前
    expect(p1.hasMore).toBe(true);
    const last = await listProfilesByOpenid('o-viewer', {}, 6, 20, db);
    expect(last.list.map((x) => x._id)).toEqual(['p004', 'p003', 'p002', 'p001', 'p000']);
    expect(last.hasMore).toBe(false);
  });

  test('异性显示：男查看者只看到女嘉宾，女查看者只看到男嘉宾（缺性别候选排除）', async () => {
    const db = createMockDb({
      profiles: {
        pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '男'),
        pFemale: profile('pFemale', 'o-female', '2026-08-02T00:00:00Z'),
        pMale: asGender(profile('pMale', 'o-male', '2026-08-03T00:00:00Z'), '男'),
        pUnknown: customProfile('pUnknown', 'o-unknown', '2026-08-04T00:00:00Z', {
          basic: { gender: '' },
        }),
      },
    });
    const maleView = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(maleView.list.map((x) => x._id)).toEqual(['pFemale']);

    const femaleDb = createMockDb({
      profiles: {
        pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '女'),
        pFemale: profile('pFemale', 'o-female', '2026-08-02T00:00:00Z'),
        pMale: asGender(profile('pMale', 'o-male', '2026-08-03T00:00:00Z'), '男'),
      },
    });
    const femaleView = await listProfilesByOpenid('o-viewer', {}, 1, 10, femaleDb);
    expect(femaleView.list.map((x) => x._id)).toEqual(['pMale']);
  });

  test('查看者性别缺失/未知或游客无资料时不做异性限制（兼容历史与游客浏览）', async () => {
    const candidates = {
      pFemale: profile('pFemale', 'o-female', '2026-08-02T00:00:00Z'),
      pMale: asGender(profile('pMale', 'o-male', '2026-08-03T00:00:00Z'), '男'),
    };
    const missing = createMockDb({
      profiles: Object.assign({
        pViewer: customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', { basic: { gender: '' } }),
      }, candidates),
    });
    const r1 = await listProfilesByOpenid('o-viewer', {}, 1, 10, missing);
    expect(r1.list.map((x) => x._id).sort()).toEqual(['pFemale', 'pMale']);

    const unknown = createMockDb({
      profiles: Object.assign({
        pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '其他'),
      }, candidates),
    });
    const r2 = await listProfilesByOpenid('o-viewer', {}, 1, 10, unknown);
    expect(r2.list.map((x) => x._id).sort()).toEqual(['pFemale', 'pMale']);

    const guest = createMockDb({ profiles: candidates });
    const r3 = await listProfilesByOpenid('o-stranger', {}, 1, 10, guest);
    expect(r3.list.map((x) => x._id).sort()).toEqual(['pFemale', 'pMale']);
  });

  test('性别过滤发生在分页前：同性别候选不占页位，hasMore 精确', async () => {
    const profiles = {
      pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '男'),
    };
    for (let i = 1; i <= 6; i += 1) {
      const id = 'f' + i;
      profiles[id] = profile(id, 'o-' + id, '2026-08-0' + (i + 1) + 'T00:00:00Z');
    }
    for (let i = 1; i <= 4; i += 1) {
      const id = 'm' + i;
      profiles[id] = asGender(profile(id, 'o-' + id, '2026-08-1' + i + 'T00:00:00Z'), '男');
    }
    const db = createMockDb({ profiles });
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 2, db);
    expect(p1.list.map((x) => x._id)).toEqual(['f6', 'f5']);
    expect(p1.hasMore).toBe(true);
    const p2 = await listProfilesByOpenid('o-viewer', {}, 2, 2, db);
    expect(p2.list.map((x) => x._id)).toEqual(['f4', 'f3']);
    const p3 = await listProfilesByOpenid('o-viewer', {}, 3, 2, db);
    expect(p3.list.map((x) => x._id)).toEqual(['f2', 'f1']);
    expect(p3.hasMore).toBe(false);
  });

  test('年龄/身高区间边界：单端、闭区间、倒挂空集、缺字段排除', async () => {
    const mk = (id, createdAt, opts) => customProfile(id, 'o-' + id, createdAt, opts);
    const db = createMockDb({
      profiles: {
        pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '男'),
        age25: mk('age25', '2026-08-02T00:00:00Z', { basic: { birthday: (YEAR - 25) + '-06-15' }, about: { height: 160 } }),
        age30: mk('age30', '2026-08-03T00:00:00Z', { basic: { birthday: (YEAR - 30) + '-06-15' }, about: { height: 170 } }),
        age35: mk('age35', '2026-08-04T00:00:00Z', { basic: { birthday: (YEAR - 35) + '-06-15' }, about: { height: 180 } }),
        noAge: mk('noAge', '2026-08-05T00:00:00Z', { basic: { birthday: undefined }, about: { height: 170 } }),
        noHeight: mk('noHeight', '2026-08-06T00:00:00Z', { about: { height: undefined } }),
      },
    });
    // 相等边界闭区间；noAge/noHeight 只是各自缺字段，仍按另一维度参与
    const eqAge = await listProfilesByOpenid('o-viewer', { ageMin: 30, ageMax: 30 }, 1, 10, db);
    expect(eqAge.list.map((x) => x._id)).toEqual(['noHeight', 'age30']);
    const maxAge = await listProfilesByOpenid('o-viewer', { ageMax: 25 }, 1, 10, db);
    expect(maxAge.list.map((x) => x._id)).toEqual(['age25']);
    const reversedAge = await listProfilesByOpenid('o-viewer', { ageMin: 40, ageMax: 20 }, 1, 10, db);
    expect(reversedAge.list).toEqual([]);

    const eqHeight = await listProfilesByOpenid('o-viewer', { heightMin: 170, heightMax: 180 }, 1, 10, db);
    expect(eqHeight.list.map((x) => x._id)).toEqual(['noAge', 'age35', 'age30']);
    const minHeight = await listProfilesByOpenid('o-viewer', { heightMin: 170 }, 1, 10, db);
    expect(minHeight.list.map((x) => x._id)).toEqual(['noAge', 'age35', 'age30']); // 缺身高不匹配
    const maxHeight = await listProfilesByOpenid('o-viewer', { heightMax: 170 }, 1, 10, db);
    expect(maxHeight.list.map((x) => x._id)).toEqual(['noAge', 'age30', 'age25']); // 缺身高对上下限均不匹配
    const reversedHeight = await listProfilesByOpenid('o-viewer', { heightMin: 190, heightMax: 150 }, 1, 10, db);
    expect(reversedHeight.list).toEqual([]);
  });

  test('多选维度 OR 语义（组内任一匹配），并与其他维度取 AND', async () => {
    const mk = (id, createdAt, patch) => customProfile(id, 'o-' + id, createdAt, {
      about: patch,
    });
    const db = createMockDb({
      profiles: {
        pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '男'),
        p1: mk('p1', '2026-08-02T00:00:00Z', { education: '本科', emotionalStatus: '单身未婚', city: '广东省 深圳市', job: '互联网/IT' }),
        p2: mk('p2', '2026-08-03T00:00:00Z', { education: '硕士', emotionalStatus: '离异', city: '上海市 上海市', job: '金融' }),
        p3: mk('p3', '2026-08-04T00:00:00Z', { education: '大专', emotionalStatus: '丧偶', city: '广东省 深圳市', job: '医疗' }),
        p4: mk('p4', '2026-08-05T00:00:00Z', { education: '博士', emotionalStatus: '离异', city: '北京市 北京市', job: '金融' }),
      },
    });
    const byEdu = await listProfilesByOpenid('o-viewer', { educations: ['本科', '硕士'] }, 1, 10, db);
    expect(byEdu.list.map((x) => x._id).sort()).toEqual(['p1', 'p2']);
    const byEmo = await listProfilesByOpenid('o-viewer', { emotionalStatuses: ['单身未婚', '离异'] }, 1, 10, db);
    expect(byEmo.list.map((x) => x._id).sort()).toEqual(['p1', 'p2', 'p4']);
    const byCity = await listProfilesByOpenid('o-viewer', { cities: ['上海市 上海市', '北京市 北京市'] }, 1, 10, db);
    expect(byCity.list.map((x) => x._id).sort()).toEqual(['p2', 'p4']);
    const byJob = await listProfilesByOpenid('o-viewer', { jobs: ['金融', '医疗'] }, 1, 10, db);
    expect(byJob.list.map((x) => x._id).sort()).toEqual(['p2', 'p3', 'p4']);
    const combo = await listProfilesByOpenid('o-viewer', { educations: ['本科', '硕士'], jobs: ['金融'] }, 1, 10, db);
    expect(combo.list.map((x) => x._id)).toEqual(['p2']); // 学历∈{本科,硕士} AND 职业=金融
    const emptyArrays = await listProfilesByOpenid('o-viewer', {
      educations: [], emotionalStatuses: [], cities: [], jobs: [],
    }, 1, 10, db);
    expect(emptyArrays.list).toHaveLength(4);
  });

  test('全维度组合筛选取交集（性别+年龄+身高+四组多选+故事话题）', async () => {
    const matching = (id, openid, createdAt, overrides) => {
      const o = overrides || {};
      return customProfile(id, openid, createdAt, {
        basic: Object.assign({ gender: '女', birthday: (YEAR - 30) + '-06-15' }, o.basic),
        about: Object.assign({
          height: 165, education: '硕士', emotionalStatus: '离异', city: '上海市 上海市', job: '金融',
        }, o.about),
        stories: o.stories || [{ topic: '我的周末', audioFileID: 'cloud://s.mp3' }],
      });
    };
    const db = createMockDb({
      profiles: {
        pViewer: asGender(profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z'), '男'),
        pTarget: matching('pTarget', 'o-target', '2026-08-02T00:00:00Z'),
        pWrongGender: matching('pWrongGender', 'o-wg', '2026-08-03T00:00:00Z', { basic: { gender: '男' } }),
        pWrongAge: matching('pWrongAge', 'o-wa', '2026-08-04T00:00:00Z', { basic: { birthday: (YEAR - 40) + '-06-15' } }),
        pWrongHeight: matching('pWrongHeight', 'o-wh', '2026-08-05T00:00:00Z', { about: { height: 150 } }),
        pWrongEdu: matching('pWrongEdu', 'o-we', '2026-08-06T00:00:00Z', { about: { education: '本科' } }),
        pWrongEmo: matching('pWrongEmo', 'o-wemo', '2026-08-07T00:00:00Z', { about: { emotionalStatus: '单身未婚' } }),
        pWrongCity: matching('pWrongCity', 'o-wc', '2026-08-08T00:00:00Z', { about: { city: '广东省 深圳市' } }),
        pWrongJob: matching('pWrongJob', 'o-wj', '2026-08-09T00:00:00Z', { about: { job: '互联网/IT' } }),
        pWrongStory: matching('pWrongStory', 'o-ws', '2026-08-10T00:00:00Z', { stories: [{ topic: '我的爱好', audioFileID: 'cloud://x.mp3' }] }),
      },
    });
    const filter = {
      ageMin: 30, ageMax: 30, heightMin: 165, heightMax: 165,
      educations: ['硕士'], emotionalStatuses: ['离异'], cities: ['上海市 上海市'], jobs: ['金融'],
      storyTopic: '我的周末',
    };
    const res = await listProfilesByOpenid('o-viewer', filter, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pTarget']);
  });

  test('故事话题空值与剩余故事类型入参均忽略，不产生额外交集', async () => {
    const db = createMockDb({
      profiles: {
        both: profile('both', 'o-both', '2026-08-01T00:00:00Z', {
          stories: [{ topic: '我的周末', audioFileID: 'cloud://1.mp3' }, { topic: '我的爱好', audioFileID: 'cloud://2.mp3' }],
        }),
        onlyTopic: profile('onlyTopic', 'o-t', '2026-08-02T00:00:00Z', {
          stories: [{ topic: '我的周末', audioFileID: 'cloud://3.mp3' }],
        }),
      },
    });
    const ignored = await listProfilesByOpenid('o-viewer', {
      storyTopic: '', storyType: '',
    }, 1, 10, db);
    expect(ignored.list.map((x) => x._id)).toEqual(['onlyTopic', 'both']);
    const legacy = await listProfilesByOpenid('o-viewer', {
      storyTopic: '我的周末', storyType: '兴趣爱好',
    }, 1, 10, db);
    expect(legacy.list.map((x) => x._id)).toEqual(['onlyTopic', 'both']);
  });

  test('筛选后分页：hasMore 按过滤后候选计算，跨页不重不漏', async () => {
    const db = createMockDb({
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-01T00:00:00Z', { about: Object.assign({}, profile('x', 'x', '').about, { education: '本科' }) }),
        p2: profile('p2', 'o-2', '2026-08-02T00:00:00Z', { about: Object.assign({}, profile('x', 'x', '').about, { education: '硕士' }) }),
        p3: profile('p3', 'o-3', '2026-08-03T00:00:00Z', { about: Object.assign({}, profile('x', 'x', '').about, { education: '本科' }) }),
        p4: profile('p4', 'o-4', '2026-08-04T00:00:00Z', { about: Object.assign({}, profile('x', 'x', '').about, { education: '硕士' }) }),
        p5: profile('p5', 'o-5', '2026-08-05T00:00:00Z', { about: Object.assign({}, profile('x', 'x', '').about, { education: '本科' }) }),
      },
    });
    const p1 = await listProfilesByOpenid('o-viewer', { educations: ['本科'] }, 1, 2, db);
    expect(p1.list.map((x) => x._id)).toEqual(['p5', 'p3']);
    expect(p1.hasMore).toBe(true);
    const p2 = await listProfilesByOpenid('o-viewer', { educations: ['本科'] }, 2, 2, db);
    expect(p2.list.map((x) => x._id)).toEqual(['p1']);
    expect(p2.hasMore).toBe(false);
  });

  test('异常筛选入参容错：null/undefined/NaN/Infinity/空数组/非字符串故事值均忽略且不抛错', async () => {
    const db = seed();
    const baseline = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    const expected = baseline.list.map((x) => x._id);
    for (const filter of [
      null, undefined,
      { ageMin: NaN, ageMax: Infinity, heightMin: -Infinity, heightMax: NaN },
      { educations: [], emotionalStatuses: [], cities: [], jobs: [] },
      { storyTopic: 123, storyType: ['兴趣爱好'] },
    ]) {
      const res = await listProfilesByOpenid('o-viewer', filter, 1, 10, db);
      expect(res.error).toBeUndefined();
      expect(res.list.map((x) => x._id)).toEqual(expected);
    }
  });

  test('筛选与无感排除组合：已无感嘉宾即使命中筛选也不出现且不占页位', async () => {
    const initial = {
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-01T00:00:00Z'),
        p2: profile('p2', 'o-2', '2026-08-02T00:00:00Z'),
        p3: profile('p3', 'o-3', '2026-08-03T00:00:00Z'),
      },
      users: {},
      interactions: {
        i1: {
          _id: 'i1', fromOpenid: 'o-viewer', targetId: 'p3', targetOpenid: 'o-3',
          type: 'pass', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z',
        },
      },
    };
    const db = createMockDb(initial);
    const page1 = await listProfilesByOpenid('o-viewer', { educations: ['本科'] }, 1, 2, db);
    expect(page1.list.map((x) => x._id)).toEqual(['p2', 'p1']);
    expect(page1.hasMore).toBe(false); // p3 被无感排除后仅剩 2 条
  });
});

describe('listProfiles 额外边界', () => {
  test('候选缺省字段按空对象/空数组返回；空 openid 跳过查看者资料查询', async () => {
    const db = createMockDb({
      profiles: {
        pBare: { _id: 'pBare', openid: 'o-bare', basicInit: true, createdAt: '2026-08-01T00:00:00Z' },
      },
    });
    const res = await listProfilesByOpenid('o-stranger', {}, 1, 10, db);
    expect(res.list).toEqual([{
      _id: 'pBare', basic: {}, about: {}, album: [], stories: [], tags: {},
      verified: false, dna: null, matchScore: null, liked: false,
    }]);
    const emptyOpenid = await listProfilesByOpenid('', {}, 1, 10, db);
    expect(emptyOpenid.list.map((x) => x._id)).toEqual(['pBare']);
  });

  test('createAt 与 users.createdAt 均缺失时回退空串参与排序', async () => {
    const db = createMockDb({
      profiles: {
        pNoTs: profile('pNoTs', 'o-missing', undefined, { createdAt: undefined }),
        pHas: profile('pHas', 'o-has', '2026-08-02T00:00:00Z'),
      },
    });
    const res = await listProfilesByOpenid('o-stranger', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pHas', 'pNoTs']);
  });

  test('分批查询返回 null 时按空数组兜底', async () => {
    const db = seed();
    const orig = db.collection.bind(db);
    db.collection = (name) => {
      if (name === 'interactions') {
        return {
          where: () => ({
            orderBy: () => ({
              skip: () => ({ limit: () => ({ get: async () => null }) }),
            }),
          }),
        };
      }
      return orig(name);
    };
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pE', 'pB', 'pD']);
  });

  test('排序比较器：无分候选（a=null）排在有分候选之后', async () => {
    const db = createMockDb({
      users: { uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal' } },
      profiles: {
        pViewer: customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          basic: { gender: '男' },
          tags: {},
          dna: Object.assign({}, DNA_FULL, { type: 'ENFP' }),
        }),
        // pScore 较新排前面，排序比较器会以 (pNull=null分, pScore=有分) 调用
        pNull: profile('pNull', 'o-null', '2026-08-01T00:00:00Z', { tags: {} }),
        pScore: profile('pScore', 'o-score', '2026-08-09T00:00:00Z', {
          tags: {}, dna: Object.assign({}, DNA_FULL, { type: 'INFJ' }),
        }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pScore', 'pNull']);
    expect(res.list.map((x) => x.matchScore)).toEqual([96, null]);
  });

  test('同 createdAt 按 _id 升序（两种输入顺序均正确）', async () => {
    for (const insertion of [['pB', 'pA'], ['pA', 'pB']]) {
      const profiles = {};
      for (const id of insertion) {
        profiles[id] = profile(id, 'o-' + id, '2026-08-03T00:00:00Z', { tags: {} });
      }
      const res = await listProfilesByOpenid('o-stranger', {}, 1, 10, createMockDb({ profiles }));
      expect(res.list.map((x) => x._id)).toEqual(['pA', 'pB']);
    }
  });

  test('预计算推荐分优先：版本一致用模型分覆盖 matchScore 并参与排序；过期/非法/缺分回退规则分', async () => {
    const base = profile('x', 'x', '');
    const mk = (id, openid, ts, updatedAt, patch) => customProfile(id, openid, ts, Object.assign({
      updatedAt,
      basic: { gender: '女' },
      tags: { hobby: ['旅行'] },
    }, patch || {}));
    const viewer = customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
      updatedAt: 'v1', basic: { gender: '男' }, tags: { hobby: ['旅行'] },
    });
    const db = createMockDb({
      profiles: {
        pViewer: viewer,
        pFreshHigh: mk('pFreshHigh', 'o-fh', '2026-08-02T00:00:00Z', 'th1'),
        pFreshLow: mk('pFreshLow', 'o-fl', '2026-08-03T00:00:00Z', 'tl1'),
        pStale: mk('pStale', 'o-stale', '2026-08-04T00:00:00Z', 'ts2'),
        pStringScore: mk('pStringScore', 'o-str', '2026-08-07T00:00:00Z', 'tstr1'),
        pNegativeScore: mk('pNegativeScore', 'o-neg', '2026-08-08T00:00:00Z', 'tneg1'),
        pViewerStale: mk('pViewerStale', 'o-vs', '2026-08-06T00:00:00Z', 'tv1'),
        pTooHigh: mk('pTooHigh', 'o-high', '2026-08-05T00:00:00Z', 'tth1'),
      },
      recommendations: {
        rFreshHigh: { _id: 'rFreshHigh', viewerOpenid: 'o-viewer', targetId: 'pFreshHigh', score: 95, reason: '很合适', viewerVersion: 'v1', targetVersion: 'th1' },
        rFreshLow: { _id: 'rFreshLow', viewerOpenid: 'o-viewer', targetId: 'pFreshLow', score: 30, reason: '一般', viewerVersion: 'v1', targetVersion: 'tl1' },
        rStale: { _id: 'rStale', viewerOpenid: 'o-viewer', targetId: 'pStale', score: 5, reason: '过期', viewerVersion: 'v1', targetVersion: 'old' },
        rStr: { _id: 'rStr', viewerOpenid: 'o-viewer', targetId: 'pStringScore', score: '95', reason: '类型错误', viewerVersion: 'v1', targetVersion: 'tstr1' },
        rNeg: { _id: 'rNeg', viewerOpenid: 'o-viewer', targetId: 'pNegativeScore', score: -5, reason: '负数', viewerVersion: 'v1', targetVersion: 'tneg1' },
        rVS: { _id: 'rVS', viewerOpenid: 'o-viewer', targetId: 'pViewerStale', score: 1, reason: '查看者过期', viewerVersion: 'old', targetVersion: 'tv1' },
        rHigh: { _id: 'rHigh', viewerOpenid: 'o-viewer', targetId: 'pTooHigh', score: 150, reason: '越界', viewerVersion: 'v1', targetVersion: 'tth1' },
        rOther: { _id: 'rOther', viewerOpenid: 'o-other', targetId: 'pFreshHigh', score: 12 },
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    // 回退规则分均为 100（标签相同），按 createdAt 倒序；随后是模型高分 95 与低分 30
    expect(res.list.map((x) => x._id)).toEqual([
      'pNegativeScore', 'pStringScore', 'pViewerStale', 'pTooHigh', 'pStale', 'pFreshHigh', 'pFreshLow',
    ]);
    expect(res.list.map((x) => x.matchScore)).toEqual([100, 100, 100, 100, 100, 95, 30]);
    expect(base).toBeTruthy();
  });

  test('recommendations 集合读取异常时回退规则匹配度，不影响列表返回', async () => {
    const db = seed();
    const originalCollection = db.collection.bind(db);
    db.collection = (name) => {
      if (name === 'recommendations') throw new Error('collection missing');
      return originalCollection(name);
    };
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pE', 'pB', 'pD']);
    expect(res.list.map((x) => x.matchScore)).toEqual([100, 100, 100]);
  });

  test('推荐分读取覆盖 viewer.updatedAt 缺省为空串，以及目标 updatedAt 缺省匹配空版本', async () => {
    const db = createMockDb({
      profiles: {
        pViewer: customProfile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', { basic: { gender: '男' }, tags: { hobby: ['旅行'] } }),
        pT1: profile('pT1', 'o-t1', '2026-08-02T00:00:00Z'),
      },
      recommendations: {
        r1: { _id: 'r1', viewerOpenid: 'o-viewer', targetId: 'pT1', score: 0, reason: '最低', viewerVersion: '', targetVersion: '' },
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x.matchScore)).toEqual([0]);
  });
});