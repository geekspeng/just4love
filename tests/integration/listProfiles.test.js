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

function seed() {
  return createMockDb({
    users: {
      ua: { _id: 'ua', openid: 'o-viewer', role: 'normal', guestNo: 'J0001' },
      ub: { _id: 'ub', openid: 'o-b', role: 'verified', guestNo: 'J0002' },
      uc: { _id: 'uc', openid: 'o-c', role: 'normal', guestNo: 'J0003' },
    },
    profiles: {
      pSelf: profile('pSelf', 'o-viewer', '2026-08-04T00:00:00Z'),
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
      '_id', 'about', 'album', 'basic', 'dna', 'matchScore', 'stories', 'tags', 'verified',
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
        pViewer: profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'ENFP', typeLabel: '热情灵感家' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'INFJ', typeLabel: '深度理想家' }),
        }), // tag 100 + compat ENFP-INFJ 96 → 98
        pB: profile('pB', 'o-b', '2026-08-05T00:00:00Z', {
          tags: { hobby: ['摄影'] }, dna: Object.assign({}, DNA_FULL, { type: 'ESTP', typeLabel: '行动冒险家' }),
        }), // tag 0 + compat ENFP-ESTP 70 → 35
        pC: profile('pC', 'o-c', '2026-08-03T00:00:00Z', { tags: { hobby: ['旅行'] } }), // tag 50，无 dna → 50
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: { hobby: ['电影'] } }), // tag 0（并集非空），无 dna → 0
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pA', 'pC', 'pB', 'pD']);
    expect(res.list.map((x) => x.matchScore)).toEqual([98, 50, 35, 0]);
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
        pViewer: profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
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
        pViewer: profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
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

  test('故事类型筛选 storyType：展开为类型内话题集合；未知值忽略', async () => {
    const db = createMockDb({
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-01T00:00:00Z', { stories: [{ topic: '我的爱好', audioFileID: 'cloud://1.mp3' }] }),
        p2: profile('p2', 'o-2', '2026-08-03T00:00:00Z', { stories: [{ topic: '一次难忘的旅行', audioFileID: 'cloud://2.mp3' }] }),
        p3: profile('p3', 'o-3', '2026-08-02T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://3.mp3' }] }),
      },
    });
    // 『兴趣爱好』类 = 我的爱好/一次难忘的旅行/理想的约会
    const res = await listProfilesByOpenid('o-viewer', { storyType: '兴趣爱好' }, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['p2', 'p1']);
    // 未知类型忽略 → 全部返回（createdAt 倒序）
    const unknown = await listProfilesByOpenid('o-viewer', { storyType: '不存在' }, 1, 10, db);
    expect(unknown.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
    // 未知话题忽略
    const unknownTopic = await listProfilesByOpenid('o-viewer', { storyTopic: '不存在' }, 1, 10, db);
    expect(unknownTopic.list).toHaveLength(3);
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
});
