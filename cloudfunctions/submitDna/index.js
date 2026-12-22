// submitDna 云函数 —— 提交某一级恋爱 DNA 问卷 → 服务端计分写入 profiles.dna
// 入参 { levelKey, answers }；错误：login required / not configured / invalid level / invalid answers / level locked
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

// === 恋爱 DNA 纯逻辑（submitDna / listProfiles / getProfileDetail 三处同步副本）===
// 云函数部署只打包 index.js，故内联；改一处必须三处逐字节同步（tests/unit/dna.test.js 校验）。
const DNA_TYPES = [
  'ISTJ', 'ISFJ', 'INFJ', 'INTJ', 'ISTP', 'ISFP', 'INFP', 'INTP',
  'ESTP', 'ESFP', 'ENFP', 'ENTP', 'ESTJ', 'ESFJ', 'ENFJ', 'ENTJ',
];
const DNA_TYPE_LABELS = {
  ISTJ: '务实守护者', ISFJ: '温暖照料者', INFJ: '深度理想家', INTJ: '冷静策略家',
  ISTP: '灵活实干家', ISFP: '温柔体验家', INFP: '浪漫理想者', INTP: '好奇思考者',
  ESTP: '行动冒险家', ESFP: '快乐气氛家', ENFP: '热情灵感家', ENTP: '机敏辩思者',
  ESTJ: '高效组织者', ESFJ: '热心协调者', ENFJ: '鼓舞引路人', ENTJ: '果断领航者',
};
const DNA_BASE_BY_DISTANCE = { 0: 88, 1: 80, 2: 72, 3: 78, 4: 84 }; // U 型：相同/高度互补高，中间差异低
const DNA_OVERRIDES = {
  'ENFP-INFJ': 96, 'ENFP-INTJ': 95, 'ENFJ-INFP': 96, 'ENTP-INTJ': 90,
  'ENTJ-INTP': 90, 'ESFP-ISTJ': 92, 'ESFP-ISFJ': 92, 'ESFJ-ISFP': 92,
  'ESTJ-ISFP': 90, 'ENTJ-INFP': 88, 'ENFJ-INTP': 86, 'ENTP-INFJ': 88,
  'ENFP-ISTJ': 84, 'ESFJ-ISTP': 86, 'ENFJ-ISFP': 88,
};
const DNA_AXES = [
  { key: 'EI', poles: ['E', 'I'] }, { key: 'SN', poles: ['S', 'N'] },
  { key: 'TF', poles: ['T', 'F'] }, { key: 'JP', poles: ['J', 'P'] },
];

function dnaCompat(a, b) {
  if (DNA_TYPES.indexOf(a) < 0 || DNA_TYPES.indexOf(b) < 0) return null;
  const pair = a < b ? a + '-' + b : b + '-' + a;
  if (DNA_OVERRIDES[pair] !== undefined) return DNA_OVERRIDES[pair];
  let d = 0;
  for (let i = 0; i < 4; i += 1) if (a[i] !== b[i]) d += 1;
  return DNA_BASE_BY_DISTANCE[d];
}
function dnaCompatTable() {
  return DNA_TYPES.map((a) => DNA_TYPES.map((b) => dnaCompat(a, b)));
}
function dnaFlattenTags(tags) {
  const set = new Set();
  if (tags && typeof tags === 'object') {
    for (const key of Object.keys(tags)) {
      const arr = tags[key];
      if (Array.isArray(arr)) for (const t of arr) if (typeof t === 'string' && t) set.add(t);
    }
  }
  return set;
}
function dnaTagScore(tagsA, tagsB) {
  const a = dnaFlattenTags(tagsA);
  const b = dnaFlattenTags(tagsB);
  if (a.size === 0 && b.size === 0) return null;
  let common = 0;
  for (const t of a) if (b.has(t)) common += 1;
  return Math.round((common / (a.size + b.size - common)) * 100);
}
function dnaCombineScores(tag, compatScore) {
  const hasT = typeof tag === 'number';
  const hasC = typeof compatScore === 'number';
  if (!hasT && !hasC) return null;
  // 标签是用户实际填写的资料（60%），DNA 仅作相处偏好参考（40%）
  if (hasT && hasC) return Math.round(tag * 0.6 + compatScore * 0.4);
  return hasT ? tag : compatScore;
}
function dnaComputeMatch(myProfile, targetProfile) {
  const my = myProfile || {};
  const other = targetProfile || {};
  const tag = dnaTagScore(my.tags, other.tags);
  const myType = (my.dna && my.dna.type) || null;
  const theirType = (other.dna && other.dna.type) || null;
  const compatScore = (myType && theirType) ? dnaCompat(myType, theirType) : null;
  const score = dnaCombineScores(tag, compatScore);
  if (score === null) return null;
  return { score, tagScore: tag, compatScore, myType, theirType };
}
function dnaEmptyAxes() {
  return { EI: { E: 0, I: 0 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 } };
}
function dnaComputeAxes(levels, completedLevels, answers) {
  const axes = dnaEmptyAxes();
  const done = new Set(completedLevels || []);
  for (const level of levels || []) {
    if (!done.has(level.key)) continue;
    for (const q of level.questions || []) {
      const val = answers && answers[q.id];
      const opt = (q.options || []).find((o) => o.value === val);
      if (opt && axes[opt.axis] && axes[opt.axis][opt.pole] !== undefined) {
        axes[opt.axis][opt.pole] += 1;
      }
    }
  }
  return axes;
}
function dnaDeriveType(axes) {
  const a = axes || dnaEmptyAxes();
  let type = '';
  for (const { key, poles } of DNA_AXES) {
    const c = a[key] || {};
    type += (c[poles[0]] || 0) >= (c[poles[1]] || 0) ? poles[0] : poles[1];
  }
  return type;
}
function dnaToSummary(dna) {
  if (!dna || !dna.type) return null;
  return { level: dna.level, type: dna.type, typeLabel: dna.typeLabel };
}
const DNA_LIB = {
  TYPES: DNA_TYPES, TYPE_LABELS: DNA_TYPE_LABELS, compat: dnaCompat, compatTable: dnaCompatTable,
  flattenTags: dnaFlattenTags, tagScore: dnaTagScore, combineScores: dnaCombineScores,
  computeMatch: dnaComputeMatch, computeAxes: dnaComputeAxes, deriveType: dnaDeriveType,
  toSummary: dnaToSummary,
};
// === 恋爱 DNA 纯逻辑结束 ===

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

function validateAnswers(level, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
  if (Object.keys(answers).length !== level.questions.length) return false;
  for (const q of level.questions) {
    if (!Object.prototype.hasOwnProperty.call(answers, q.id)) return false;
    if (!(q.options || []).some((o) => o.value === answers[q.id])) return false;
  }
  return true;
}

async function submitDnaByOpenid(openid, levelKey, answers, db) {
  const users = await db.collection('users').where({ openid }).get();
  if (users.data.length === 0) return { error: 'login required' };
  const user = users.data[0];

  let bank;
  try {
    bank = (await db.collection('config').doc('dnaQuestions').get()).data;
  } catch (e) {
    bank = null;
  }
  if (!bank || !Array.isArray(bank.levels) || bank.levels.length === 0) return { error: 'not configured' };

  const idx = bank.levels.findIndex((lv) => lv.key === levelKey);
  if (idx < 0) return { error: 'invalid level' };
  const level = bank.levels[idx];
  if (!validateAnswers(level, answers)) return { error: 'invalid answers' };

  const profiles = db.collection('profiles');
  const found = await profiles.where({ openid }).get();
  const existing = found.data[0] || null;
  const prevDna = (existing && existing.dna) || null;
  const prevCompleted = (prevDna && Array.isArray(prevDna.completedLevels)) ? prevDna.completedLevels : [];

  for (let i = 0; i < idx; i += 1) {
    if (prevCompleted.indexOf(bank.levels[i].key) < 0) return { error: 'level locked' };
  }

  const mergedAnswers = Object.assign({}, (prevDna && prevDna.answers) || {});
  for (const q of level.questions) mergedAnswers[q.id] = answers[q.id];

  const doneSet = new Set(prevCompleted);
  doneSet.add(level.key);
  const completedLevels = bank.levels.map((lv) => lv.key).filter((k) => doneSet.has(k));
  const axes = dnaComputeAxes(bank.levels, completedLevels, mergedAnswers);
  const type = dnaDeriveType(axes);
  const now = new Date().toISOString();
  const dna = {
    version: bank.version || 1,
    level: completedLevels.length,
    completedLevels,
    answers: mergedAnswers,
    axes,
    type,
    typeLabel: DNA_TYPE_LABELS[type],
    updatedAt: now,
  };

  if (existing) {
    const merged = JSON.parse(JSON.stringify(existing));
    merged.dna = dna;
    merged.updatedAt = now;
    const payload = JSON.parse(JSON.stringify(merged));
    delete payload._id;
    await profiles.doc(existing._id).set({ data: payload });
  } else {
    await profiles.add({
      data: {
        openid, userId: user._id, basicInit: false,
        basic: {}, about: {}, privacy: {}, album: [], stories: [], tags: {},
        dna, createdAt: now, updatedAt: now,
      },
    });
  }
  return { dna };
}

exports.main = async (event) => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    const openid = cloud.getWXContext().OPENID;
    const e = event || {};
    return await submitDnaByOpenid(openid, e.levelKey, e.answers, getDb());
  } catch (e) {
    console.error('[submitDna] failed:', e);
    return { error: 'internal error' };
  }
};
exports.submitDnaByOpenid = submitDnaByOpenid;
exports.dnaLib = DNA_LIB;
