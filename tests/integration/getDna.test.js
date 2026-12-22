// tests/integration/getDna.test.js —— getDna 云函数（题库下发/剥离计分字段/本人结果）
const { createMockDb } = require('../helpers/mock-db.js');
const { getDnaByOpenid } = require('../../cloudfunctions/getDna/index.js');
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');

const DNA = {
  version: 1, level: 1, completedLevels: ['basic'],
  answers: { 'basic-q1': 'A' }, axes: { EI: { E: 3, I: 0 } },
  type: 'ENFP', typeLabel: '热情灵感家', updatedAt: '2026-12-19T00:00:00Z',
};

function seed() {
  return createMockDb({
    users: { u1: { _id: 'u1', openid: 'o-a', role: 'normal', guestNo: 'J0001' } },
    profiles: { p1: { _id: 'p1', openid: 'o-a', basicInit: true, dna: DNA } },
    config: { dnaQuestions: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))) },
  });
}

describe('cloudfunctions/getDna', () => {
  test('游客（无 users 文档）→ login required', async () => {
    expect(await getDnaByOpenid('o-stranger', seed())).toEqual({ error: 'login required' });
  });

  test('题库缺失 → not configured', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o-a' } } });
    expect(await getDnaByOpenid('o-a', db)).toEqual({ error: 'not configured' });
  });

  test('成功：三级题库下发，选项剥离 axis/pole，返回本人 dna 与版本', async () => {
    const res = await getDnaByOpenid('o-a', seed());
    expect(res.version).toBe(DNA_BANK.version);
    expect(res.levels.map((l) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    expect(res.levels.map((l) => l.questions.length)).toEqual([12, 8, 8]);
    expect(res.levels[0].title).toBe('初级·趣味测试');
    const opt = res.levels[0].questions[0].options[0];
    expect(Object.keys(opt).sort()).toEqual(['label', 'value']);
    expect(opt.axis).toBeUndefined();
    expect(opt.pole).toBeUndefined();
    expect(res.dna).toEqual(DNA);
  });

  test('已登录但无 profile 文档 → dna 为 null', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o-a' } },
      config: { dnaQuestions: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))) },
    });
    const res = await getDnaByOpenid('o-a', db);
    expect(res.error).toBeUndefined();
    expect(res.dna).toBeNull();
    expect(res.levels).toHaveLength(3);
  });
});
