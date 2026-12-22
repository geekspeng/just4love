// tests/unit/dna.test.js —— 恋爱 DNA 纯逻辑（计分/16 型/兼容表/标签与匹配度）
const { dnaLib } = require('../../cloudfunctions/submitDna/index.js');
const listLib = require('../../cloudfunctions/listProfiles/index.js').dnaLib;
const detailLib = require('../../cloudfunctions/getProfileDetail/index.js').dnaLib;
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');
const fs = require('fs');
const path = require('path');

// 按题库给某级全选同一选项（A 或 B）
function answersFor(levelKey, value) {
  const lv = DNA_BANK.levels.find((l) => l.key === levelKey);
  const out = {};
  lv.questions.forEach((q) => { out[q.id] = value; });
  return out;
}

describe('dnaLib 16 型兼容表', () => {
  test('16 型与中文昵称一一对应', () => {
    expect(dnaLib.TYPES).toHaveLength(16);
    dnaLib.TYPES.forEach((t) => expect(typeof dnaLib.TYPE_LABELS[t]).toBe('string'));
    expect(Object.keys(dnaLib.TYPE_LABELS)).toHaveLength(16);
  });

  test('兼容表：16×16、对称、值域 40..100 整数、对角线 88', () => {
    const table = dnaLib.compatTable();
    expect(table).toHaveLength(16);
    table.forEach((row, i) => {
      expect(row).toHaveLength(16);
      row.forEach((v, j) => {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(40);
        expect(v).toBeLessThanOrEqual(100);
        expect(v).toBe(table[j][i]);
      });
      expect(row[i]).toBe(88);
    });
  });

  test('锚点对（策展覆盖高于基础分）与越界返回 null', () => {
    expect(dnaLib.compat('ENFP', 'INFJ')).toBe(96);
    expect(dnaLib.compat('INTJ', 'ENFP')).toBe(95);
    expect(dnaLib.compat('INFP', 'ENFJ')).toBe(96);
    expect(dnaLib.compat('ESFJ', 'ISTP')).toBe(86);
    expect(dnaLib.compat('INFJ', 'ESTP')).toBe(84); // 4 字母全异基础分
    expect(dnaLib.compat('ENFP', 'ESTP')).toBe(72); // 2 字母不同基础分
    expect(dnaLib.compat('XXXX', 'ENFP')).toBeNull();
  });
});

describe('dnaLib 标签与匹配度', () => {
  test('tagScore：双空 null、同集 100、无交集 0、部分交集取整、对称', () => {
    expect(dnaLib.tagScore({}, {})).toBeNull();
    expect(dnaLib.tagScore(null, null)).toBeNull();
    expect(dnaLib.tagScore({ hobby: ['旅行'] }, { hobby: ['旅行'] })).toBe(100);
    expect(dnaLib.tagScore({ hobby: ['旅行'] }, { hobby: ['摄影'] })).toBe(0);
    expect(dnaLib.tagScore({ hobby: ['旅行', '美食'] }, { hobby: ['美食', '摄影'] })).toBe(33);
    expect(dnaLib.tagScore({ hobby: ['旅行', '美食'] }, { hobby: ['美食', '摄影'] }))
      .toBe(dnaLib.tagScore({ hobby: ['美食', '摄影'] }, { hobby: ['旅行', '美食'] }));
  });

  test('combineScores：标签 60% + DNA 40% 加权、单项退化、全无 null', () => {
    expect(dnaLib.combineScores(50, 96)).toBe(68);
    expect(dnaLib.combineScores(50, null)).toBe(50);
    expect(dnaLib.combineScores(null, 80)).toBe(80);
    expect(dnaLib.combineScores(null, null)).toBeNull();
  });

  test('computeMatch：标签 + DNA 双项；缺项退化；全无返回 null', () => {
    const me = { tags: { hobby: ['旅行', '美食'] }, dna: { type: 'ENFP' } };
    const target = { tags: { hobby: ['美食', '摄影'] }, dna: { type: 'INFJ' } };
    expect(dnaLib.computeMatch(me, target)).toEqual({
      score: 58, tagScore: 33, compatScore: 96, myType: 'ENFP', theirType: 'INFJ',
    });
    const tagOnly = dnaLib.computeMatch(me, { tags: { hobby: ['美食', '摄影'] } });
    expect(tagOnly).toEqual({ score: 33, tagScore: 33, compatScore: null, myType: 'ENFP', theirType: null });
    const dnaOnly = dnaLib.computeMatch({ dna: { type: 'ENFP' } }, { dna: { type: 'INFJ' } });
    expect(dnaOnly).toEqual({ score: 96, tagScore: null, compatScore: 96, myType: 'ENFP', theirType: 'INFJ' });
    expect(dnaLib.computeMatch({}, {})).toBeNull();
  });
});

describe('dnaLib 计分与类型', () => {
  test('初级全选 A → ESTJ；全选 B → INFP（无平票）', () => {
    const aAxes = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answersFor('basic', 'A'));
    expect(aAxes).toEqual({
      EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 },
    });
    expect(dnaLib.deriveType(aAxes)).toBe('ESTJ');
    const bAxes = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answersFor('basic', 'B'));
    expect(dnaLib.deriveType(bAxes)).toBe('INFP');
  });

  test('中立选项 C 不落入任何轴；全中立时按 E/S/T/J 侧兜底仍生成合法 16 型', () => {
    const neutral = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answersFor('basic', 'C'));
    expect(neutral).toEqual({
      EI: { E: 0, I: 0 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 },
    });
    expect(dnaLib.deriveType(neutral)).toBe('ESTJ');
  });

  test('三级累计每轴 7 题（奇数）A/B 永不平票；未完成层级答案不计分', () => {
    const answers = Object.assign(
      {}, answersFor('basic', 'A'), answersFor('advanced', 'A'), answersFor('deep', 'A')
    );
    const all = dnaLib.computeAxes(DNA_BANK.levels, ['basic', 'advanced', 'deep'], answers);
    expect(all.EI).toEqual({ E: 7, I: 0 });
    expect(dnaLib.deriveType(all)).toBe('ESTJ');
    const partial = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answers);
    expect(partial.EI).toEqual({ E: 3, I: 0 });
  });

  test('toSummary：无 dna/无 type → null；有则只暴露概要三字段', () => {
    expect(dnaLib.toSummary(null)).toBeNull();
    expect(dnaLib.toSummary({ level: 1 })).toBeNull();
    expect(dnaLib.toSummary({ level: 1, type: 'ESTJ', typeLabel: '高效组织者', answers: { x: 'A' } }))
      .toEqual({ level: 1, type: 'ESTJ', typeLabel: '高效组织者' });
  });
});

function dnaBlock(file) {
  const src = fs.readFileSync(path.resolve(__dirname, '../../cloudfunctions/' + file + '/index.js'), 'utf8');
  const start = src.indexOf('// === 恋爱 DNA 纯逻辑');
  const end = src.indexOf('// === 恋爱 DNA 纯逻辑结束 ===');
  return src.slice(start, end);
}

describe('dnaLib 三处副本一致性', () => {
  test('三份 index.js 的纯逻辑块逐字节一致', () => {
    const block = dnaBlock('submitDna');
    expect(block.length).toBeGreaterThan(500);
    expect(dnaBlock('listProfiles')).toBe(block);
    expect(dnaBlock('getProfileDetail')).toBe(block);
  });

  test('submitDna / listProfiles / getProfileDetail 的兼容表、类型表与匹配函数行为一致', () => {
    const libs = [dnaLib, listLib, detailLib];
    expect(listLib).toBeDefined();
    expect(detailLib).toBeDefined();
    for (const lib of libs) {
      expect(lib.TYPES).toEqual(dnaLib.TYPES);
      expect(lib.TYPE_LABELS).toEqual(dnaLib.TYPE_LABELS);
      expect(lib.compatTable()).toEqual(dnaLib.compatTable());
      expect(lib.tagScore({ hobby: ['旅行'] }, { hobby: ['旅行', '美食'] })).toBe(50);
      expect(lib.computeMatch(
        { tags: { hobby: ['旅行'] }, dna: { type: 'ENFP' } },
        { tags: { hobby: ['旅行', '美食'] }, dna: { type: 'ESTJ' } }
      )).toEqual({ score: 61, tagScore: 50, compatScore: 78, myType: 'ENFP', theirType: 'ESTJ' });
    }
  });
});

describe('dnaLib 边界输入（三副本逐一校验）', () => {
  const libs = [
    ['submitDna', dnaLib],
    ['listProfiles', listLib],
    ['getProfileDetail', detailLib],
  ];

  test.each(libs)('%s：compat 任一非法返回 null；flattenTags 容错非数组/空项', (_name, lib) => {
    expect(lib.compat('XXXX', 'ENFP')).toBeNull();
    expect(lib.compat('ENFP', 'XXXX')).toBeNull();
    expect(lib.flattenTags(null)).toEqual(new Set());
    expect(lib.flattenTags(undefined)).toEqual(new Set());
    expect(Array.from(lib.flattenTags({
      hobby: ['旅行', '', 3, '旅行'],
      personality: '不是数组',
    }))).toEqual(['旅行']);
  });

  test.each(libs)('%s：tagScore 无交集为 0、单侧为空按 Jaccard 计算', (_name, lib) => {
    expect(lib.tagScore({ hobby: ['旅行'] }, { hobby: ['摄影'] })).toBe(0);
    expect(lib.tagScore({ hobby: ['旅行'] }, {})).toBe(0);
    expect(lib.tagScore(null, null)).toBeNull();
  });

  test.each(libs)('%s：combineScores 单侧/双侧/全缺', (_name, lib) => {
    expect(lib.combineScores(50, 96)).toBe(68);
    expect(lib.combineScores(50, null)).toBe(50);
    expect(lib.combineScores(null, 80)).toBe(80);
    expect(lib.combineScores(null, null)).toBeNull();
    expect(lib.combineScores(undefined, undefined)).toBeNull();
  });

  test.each(libs)('%s：computeMatch 空资料/缺字段不抛错', (_name, lib) => {
    expect(lib.computeMatch(null, null)).toBeNull();
    expect(lib.computeMatch(null, { dna: { type: 'INFJ' } })).toBeNull();
    expect(lib.computeMatch({ dna: { type: 'ENFP' } }, { dna: {} })).toBeNull();
    expect(lib.computeMatch({ dna: {} }, { dna: { type: 'INFJ' }, tags: { hobby: ['旅行'] } })).toEqual({
      score: 0, tagScore: 0, compatScore: null, myType: null, theirType: 'INFJ',
    });
  });

  test.each(libs)('%s：computeAxes 未完成层级/缺答案/缺选项/非法轴与极值容错', (_name, lib) => {
    const levels = [
      {
        key: 'done',
        questions: [
          { id: 'qNoOpt' }, // options 缺省
          { id: 'qUnmatched', options: [{ value: 'A', axis: 'EI', pole: 'E' }] }, // 答案不匹配任何选项
          { id: 'qBadAxis', options: [{ value: 'A', axis: 'BAD', pole: 'E' }] },
          { id: 'qBadPole', options: [{ value: 'A', axis: 'EI', pole: 'BAD' }] },
          { id: 'qValid', options: [{ value: 'A', axis: 'EI', pole: 'I' }, { value: 'B', axis: 'JP', pole: 'P' }] },
        ],
      },
      {
        key: 'skip',
        questions: [{ id: 'qSkip', options: [{ value: 'A', axis: 'EI', pole: 'E' }] }],
      },
      { key: 'noQuestions' }, // questions 缺省
    ];
    const answers = {
      qNoOpt: 'A', qUnmatched: 'B', qBadAxis: 'A', qBadPole: 'A', qValid: 'A', qSkip: 'A',
    };
    const axes = lib.computeAxes(levels, ['done', 'noQuestions'], answers);
    expect(axes).toEqual({
      EI: { E: 0, I: 1 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 },
    });
    // 答案整体缺失时也不抛错，全部记 0
    expect(lib.computeAxes(levels, ['done'], null).EI).toEqual({ E: 0, I: 0 });
    expect(lib.computeAxes(null, null, null)).toEqual({
      EI: { E: 0, I: 0 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 },
    });
  });

  test.each(libs)('%s：deriveType 空轴/缺轴/缺极值/平票默认首极', (_name, lib) => {
    expect(lib.deriveType(null)).toBe('ESTJ');
    expect(lib.deriveType({
      EI: { E: 2, I: 1 }, // 对比 true → E
      SN: { S: 0, N: 2 }, // 对比 false → N
      TF: {}, // 缺极值 0=0 → 默认 T
      JP: { J: 1 }, // P 缺省按 0 → J
    })).toBe('ENTJ');
    // 缺整个轴也按 0=0 走默认首极
    expect(lib.deriveType({ EI: {}, SN: {}, TF: {}, JP: {} })).toBe('ESTJ');
    expect(lib.deriveType({ EI: {} })).toBe('ESTJ'); // 整轴缺省回退空对象
  });
});
