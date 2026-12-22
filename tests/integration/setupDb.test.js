// tests/integration/setupDb.test.js —— setupDb 配额与 DNA 题库种子（幂等）
const { createMockDb } = require('../helpers/mock-db.js');
const {
  seedQuotaConfig, seedDnaQuestions, DNA_BANK,
} = require('../../cloudfunctions/setupDb/index.js');

describe('cloudfunctions/setupDb seedQuotaConfig', () => {
  test('config 无文档时写入默认配额，再次执行不覆盖', async () => {
    const db = createMockDb();
    expect(await seedQuotaConfig(db)).toBe('created');
    const doc = await db.collection('config').doc('quotas').get();
    expect(doc.data.normal).toBe(5);
    expect(doc.data.verified).toBe(15);
    // 控制台改过（如 normal→9）后再跑 setupDb 不覆盖
    await db.collection('config').doc('quotas').set({ data: { normal: 9, verified: 15 } });
    expect(await seedQuotaConfig(db)).toBe('exists');
    const after = await db.collection('config').doc('quotas').get();
    expect(after.data.normal).toBe(9);
  });
});

describe('cloudfunctions/setupDb seedDnaQuestions', () => {
  test('题库结构：三级 12/8/8 题；每级每轴题数 3/2/2；A/B 对应两极、C 为不计分中立项；id 全局唯一', () => {
    expect(DNA_BANK.levels.map((l) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    expect(DNA_BANK.levels.map((l) => l.questions.length)).toEqual([12, 8, 8]);
    const axes = ['EI', 'SN', 'TF', 'JP'];
    DNA_BANK.levels.forEach((lv, idx) => {
      const perAxis = idx === 0 ? 3 : 2;
      for (const axis of axes) {
        const qs = lv.questions.filter((q) => q.options[0].axis === axis);
        expect(qs).toHaveLength(perAxis);
        qs.forEach((q) => {
          expect(q.options.map((o) => o.value)).toEqual(['A', 'B', 'C']);
          expect(q.options[0].axis).toBe(axis);
          expect(q.options[1].axis).toBe(axis);
          expect(q.options[0].pole).toBe(axis[0]);
          expect(q.options[1].pole).toBe(axis[1]);
          expect(q.options[2].label).toContain('看情况');
          expect(q.options[2].axis).toBeUndefined();
          expect(q.options[2].pole).toBeUndefined();
        });
      }
    });
    const ids = DNA_BANK.levels.reduce((acc, lv) => acc.concat(lv.questions.map((q) => q.id)), []);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(28);
  });

  test('幂等：无文档写入，再次执行不覆盖已有内容', async () => {
    const db = createMockDb();
    expect(await seedDnaQuestions(db)).toBe('created');
    const doc = await db.collection('config').doc('dnaQuestions').get();
    expect(doc.data.levels).toHaveLength(3);
    expect(doc.data.version).toBe(DNA_BANK.version);
    expect(DNA_BANK.version).toBe(2);
    await db.collection('config').doc('dnaQuestions').set({ data: { version: 99, levels: [] } });
    expect(await seedDnaQuestions(db)).toBe('exists');
    expect((await db.collection('config').doc('dnaQuestions').get()).data.version).toBe(99);
  });

  test('旧版题库（version < 2 或缺 version）自动升级覆盖，新题库包含中立选项', async () => {
    for (const oldVersion of [1, undefined]) {
      const db = createMockDb();
      await db.collection('config').doc('dnaQuestions').set({
        data: { version: oldVersion, levels: [{ key: 'old', questions: [] }] },
      });
      expect(await seedDnaQuestions(db)).toBe('updated');
      const doc = (await db.collection('config').doc('dnaQuestions').get()).data;
      expect(doc.version).toBe(2);
      expect(doc.levels[0].questions[0].options.map((o) => o.value)).toEqual(['A', 'B', 'C']);
    }
  });
});

describe('cloudfunctions/setupDb 种子错误区分（非「不存在」不覆盖）', () => {
  function failingGetDb(message, code) {
    const setCalls = [];
    return {
      setCalls,
      db: {
        collection: () => ({
          doc: () => ({
            get: async () => { const err = new Error(message); err.errCode = code; throw err; },
            set: async ({ data }) => { setCalls.push(data); return { updated: 1 }; },
          }),
        }),
      },
    };
  }

  test('题库读取失败（网络/权限）原样抛出且不写默认题库', async () => {
    const f = failingGetDb('network timeout', -1);
    await expect(seedDnaQuestions(f.db)).rejects.toThrow('network timeout');
    expect(f.setCalls).toHaveLength(0);
  });

  test('配额读取失败（权限）原样抛出且不写默认配额', async () => {
    const f = failingGetDb('permission denied', -502003);
    await expect(seedQuotaConfig(f.db)).rejects.toThrow('permission denied');
    expect(f.setCalls).toHaveLength(0);
  });
});
