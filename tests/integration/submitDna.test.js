// tests/integration/submitDna.test.js —— submitDna 云函数（校验/解锁/计分/重测/建档）
const { createMockDb } = require('../helpers/mock-db.js');
const { submitDnaByOpenid } = require('../../cloudfunctions/submitDna/index.js');
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');

function answersFor(levelKey, value) {
  const lv = DNA_BANK.levels.find((l) => l.key === levelKey);
  const out = {};
  lv.questions.forEach((q) => { out[q.id] = value; });
  return out;
}

function seed(withProfile) {
  const initial = {
    users: { u1: { _id: 'u1', openid: 'o-a', role: 'normal', guestNo: 'J0001' } },
    profiles: {},
    config: { dnaQuestions: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))) },
  };
  if (withProfile) {
    initial.profiles.p1 = {
      _id: 'p1', openid: 'o-a', userId: 'u1', basicInit: true,
      basic: { nickname: '小鱼', guestNo: 'J0001' },
      about: { city: '广东省 深圳市' }, privacy: {}, album: [], stories: [], tags: { hobby: ['旅行'] },
      createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z',
    };
  }
  return createMockDb(initial);
}

describe('cloudfunctions/submitDna', () => {
  test('错误路径：未登录 / 未配置 / 非法层级 / 非法答案', async () => {
    expect(await submitDnaByOpenid('o-stranger', 'basic', answersFor('basic', 'A'), seed(true)))
      .toEqual({ error: 'login required' });
    const noBank = createMockDb({ users: { u1: { _id: 'u1', openid: 'o-a' } } });
    expect(await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), noBank))
      .toEqual({ error: 'not configured' });
    expect(await submitDnaByOpenid('o-a', 'nope', answersFor('basic', 'A'), seed(true)))
      .toEqual({ error: 'invalid level' });
    expect(await submitDnaByOpenid('o-a', 'basic', {}, seed(true)))
      .toEqual({ error: 'invalid answers' });
    const missingOne = answersFor('basic', 'A');
    delete missingOne['basic-q1'];
    expect(await submitDnaByOpenid('o-a', 'basic', missingOne, seed(true)))
      .toEqual({ error: 'invalid answers' });
    const badValue = Object.assign(answersFor('basic', 'A'), { 'basic-q1': 'X' });
    expect(await submitDnaByOpenid('o-a', 'basic', badValue, seed(true)))
      .toEqual({ error: 'invalid answers' });
  });

  test('中立项 C 合法但不计入任何轴（其他 A 仍正常定类型）', async () => {
    const db = seed(true);
    const neutral = Object.assign(answersFor('basic', 'A'), { 'basic-q1': 'C' });
    const res = await submitDnaByOpenid('o-a', 'basic', neutral, db);
    expect(res.error).toBeUndefined();
    expect(res.dna.answers['basic-q1']).toBe('C');
    expect(res.dna.axes.EI).toEqual({ E: 2, I: 0 });
    expect(res.dna.type).toBe('ESTJ');
  });

  test('层级顺序解锁：未完成 basic 不能答 advanced/deep', async () => {
    const db = seed(true);
    expect(await submitDnaByOpenid('o-a', 'advanced', answersFor('advanced', 'A'), db))
      .toEqual({ error: 'level locked' });
    await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    expect(await submitDnaByOpenid('o-a', 'deep', answersFor('deep', 'A'), db))
      .toEqual({ error: 'level locked' });
  });

  test('初级成功：写入 profiles.dna（ESTJ），既有资料字段与 createdAt 保留', async () => {
    const db = seed(true);
    const res = await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    expect(res.dna.type).toBe('ESTJ');
    expect(res.dna.typeLabel).toBe('高效组织者');
    expect(res.dna.level).toBe(1);
    expect(res.dna.completedLevels).toEqual(['basic']);
    expect(Object.keys(res.dna.answers)).toHaveLength(12);
    expect(res.dna.axes).toEqual({
      EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 },
    });
    const saved = (await db.collection('profiles').doc('p1').get()).data;
    expect(saved.dna.type).toBe('ESTJ');
    expect(saved.basic.nickname).toBe('小鱼');
    expect(saved.tags.hobby).toEqual(['旅行']);
    expect(saved.createdAt).toBe('2026-08-01T00:00:00Z');
  });

  test('进阶解锁：完成 basic 后可答 advanced，累计重算 level=2', async () => {
    const db = seed(true);
    await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    const res = await submitDnaByOpenid('o-a', 'advanced', answersFor('advanced', 'A'), db);
    expect(res.dna.level).toBe(2);
    expect(res.dna.completedLevels).toEqual(['basic', 'advanced']);
    expect(res.dna.axes.EI).toEqual({ E: 5, I: 0 });
    expect(res.dna.type).toBe('ESTJ');
    expect(Object.keys(res.dna.answers)).toHaveLength(20);
  });

  test('重测：同层级覆盖答案并重算类型，后续层级已完成状态保留', async () => {
    const db = seed(true);
    await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    await submitDnaByOpenid('o-a', 'advanced', answersFor('advanced', 'A'), db);
    // 重测 basic 全选 B（basic: I3/N3/F3/P3）+ advanced 仍全 A（E2/S2/T2/J2）
    // → I + N + F + P = INFP
    const res = await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'B'), db);
    expect(res.dna.level).toBe(2);
    expect(res.dna.completedLevels).toEqual(['basic', 'advanced']);
    expect(res.dna.axes.EI).toEqual({ E: 2, I: 3 });
    expect(res.dna.type).toBe('INFP');
  });

  test('无 profiles 文档：创建最小文档并写入 dna', async () => {
    const db = seed(false);
    const res = await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'B'), db);
    expect(res.dna.type).toBe('INFP');
    const all = await db.collection('profiles').where({ openid: 'o-a' }).get();
    expect(all.data).toHaveLength(1);
    expect(all.data[0].basicInit).toBe(false);
    expect(all.data[0].userId).toBe('u1');
    expect(all.data[0].dna.type).toBe('INFP');
  });
});

describe('submitDna 额外边界', () => {
  test('answers 为 null/字符串/数组 → invalid answers', async () => {
    for (const answers of [null, 'A', ['A']]) {
      expect(await submitDnaByOpenid('o-a', 'basic', answers, seed(true)))
        .toEqual({ error: 'invalid answers' });
    }
  });

  test('缺题但键数量相同（用额外键顶替）→ invalid answers', async () => {
    const answers = answersFor('basic', 'A');
    delete answers['basic-q1'];
    answers.extra = 'A';
    expect(await submitDnaByOpenid('o-a', 'basic', answers, seed(true)))
      .toEqual({ error: 'invalid answers' });
  });

  test('题目缺 options 时按空选项处理 → invalid answers', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o-a' } },
      config: {
        dnaQuestions: {
          _id: 'dnaQuestions',
          levels: [{ key: 'basic', questions: [{ id: 'q1', text: '题1' }] }],
        },
      },
    });
    expect(await submitDnaByOpenid('o-a', 'basic', { q1: 'A' }, db))
      .toEqual({ error: 'invalid answers' });
  });

  test('题库缺 version 时默认 1，且非标准精简题库可正常计分', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o-a' } },
      config: {
        dnaQuestions: {
          _id: 'dnaQuestions',
          levels: [{
            key: 'basic',
            questions: [{
              id: 'q1', text: '题1',
              options: [
                { value: 'A', label: '是', axis: 'EI', pole: 'E' },
                { value: 'B', label: '否', axis: 'EI', pole: 'I' },
              ],
            }],
          }],
        },
      },
    });
    const res = await submitDnaByOpenid('o-a', 'basic', { q1: 'A' }, db);
    expect(res.dna.version).toBe(1);
    expect(res.dna.type).toBe('ESTJ');
    expect(res.dna.typeLabel).toBe('高效组织者');
  });
});
