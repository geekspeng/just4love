// getProfileDetail 云函数 —— 资料详情：登录/配额校验 + 查看日志 + 按角色裁剪隐私
// 入参 { profileId }，返回见数据契约（login required / not found / quota exceeded / 成功 VO）。
// 配额 = 当日不同嘉宾数（quota_counters 原子计数准入；view_logs 记录复看去重与「谁看过我」）。
// 本人直看隐私明文且不写日志；其他人（含管理员）默认隐藏隐私，仅按授权子段解锁；
// 管理员不限次且不写日志（避免污染 P3「谁看过我」）。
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

const DEFAULT_QUOTAS = { normal: 5, verified: 15 }; // config/quotas 可覆盖（P4 前在控制台改）
const VERIFIED_ROLES = ['verified', 'admin'];

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

// 云函数运行于 UTC；配额按东八区日界重置
function toDateKey(d) {
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// 通知落库（部署根隔离：interact/requestConsent/respondConsent 各持一份同构实现，字段形状保持同步）
async function notify(db, toOpenid, type, payload) {
  await db.collection('notifications').add({
    data: { toOpenid, type, payload, read: false, createdAt: new Date().toISOString() },
  });
}

// 配额原子计数：inc 原子增后读回校验，超限即回退（并发下唯一计数入口，P2 终审遗留的原子化方案）
// 已看目标的复用路径不进入本函数（view_logs 去重口径不变）。
async function acquireQuota(db, openid, dateKey, limit) {
  const counters = db.collection('quota_counters');
  const id = openid + '_' + dateKey;
  try {
    await counters.doc(id).get();
  } catch (e) {
    await counters.doc(id).set({ data: { count: 0 } });
  }
  await counters.doc(id).update({ data: { count: db.command.inc(1) } });
  const after = (await counters.doc(id).get()).data.count;
  if (after > limit) {
    await counters.doc(id).update({ data: { count: db.command.inc(-1) } });
    return { ok: false, used: limit };
  }
  return { ok: true, used: after };
}

// CardVO：与 listProfiles 的 toCardVO 保持同构，改字段须两边同步
function toCardVO(p, role) {
  return {
    _id: p._id,
    basic: p.basic || {},
    about: p.about || {},
    album: p.album || [],
    stories: p.stories || [],
    tags: p.tags || {},
    verified: VERIFIED_ROLES.indexOf(role) >= 0,
    dna: dnaToSummary(p.dna),
  };
}
function toFullVO(p, role) {
  const vo = toCardVO(p, role);
  vo.privacy = p.privacy || {};
  return vo;
}

// 他人视角：按 consents 状态组装 consents 响应（含 dna）与解锁的隐私子段
async function buildConsentView(db, openid, target) {
  const arr = await db.collection('consents')
    .where({ requesterOpenid: openid, ownerOpenid: target.openid }).get();
  const status = { contact: 'none', asset: 'none', dna: 'none' };
  let allStatus = null;
  for (const c of arr.data) {
    if (c.field === 'all') {
      allStatus = c.status; // 统一授权：一次同意/拒绝/撤销覆盖三项
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(status, c.field)) status[c.field] = c.status;
  }
  if (allStatus) {
    status.contact = allStatus;
    status.asset = allStatus;
    status.dna = allStatus;
  }
  const privacy = {};
  const src = target.privacy || {};
  if (status.contact === 'approved') privacy.contact = src.contact || {};
  if (status.asset === 'approved') privacy.asset = src.asset || {};
  return { status, privacy: (privacy.contact || privacy.asset) ? privacy : undefined };
}

async function loadDnaBank(db) {
  try {
    const b = (await db.collection('config').doc('dnaQuestions').get()).data;
    return (b && Array.isArray(b.levels)) ? b : null;
  } catch (e) {
    return null;
  }
}

function buildDnaDetail(dna, bank) {
  if (!dna || !dna.answers) return null;
  const levels = (bank && Array.isArray(bank.levels)) ? bank.levels : [];
  const done = new Set(Array.isArray(dna.completedLevels) ? dna.completedLevels : []);
  const answers = [];
  for (const lv of levels) {
    if (!done.has(lv.key)) continue;
    for (const q of lv.questions || []) {
      const val = dna.answers[q.id];
      if (val === undefined) continue;
      const opt = (q.options || []).find((o) => o.value === val);
      answers.push({ questionId: q.id, question: q.text, answerLabel: opt ? opt.label : val });
    }
  }
  return { axes: dna.axes || {}, answers };
}

// 组装返回 VO：已授权隐私子段 + dna 授权后的 dnaDetail
async function withConsentExtras(vo, cv, target, db) {
  if (cv.privacy) vo.privacy = cv.privacy;
  if (cv.status.dna === 'approved' && target.dna) {
    vo.dnaDetail = buildDnaDetail(target.dna, await loadDnaBank(db));
  }
  return vo;
}

async function withOwnDnaDetail(vo, target, db) {
  if (target.dna) vo.dnaDetail = buildDnaDetail(target.dna, await loadDnaBank(db));
  return vo;
}

// 预计算大模型推荐分（viewer→target 有向对）：分数与双方资料版本一致才有效
function recommendationScore(rec, viewer, target) {
  if (!rec) return null;
  if (typeof rec.score !== 'number' || rec.score < 0 || rec.score > 100) return null;
  if (rec.viewerVersion !== (viewer.updatedAt || '') || rec.targetVersion !== (target.updatedAt || '')) return null;
  return rec.score;
}

// 匹配度：优先取 recommendations 的模型分（含推荐理由），否则回退现有标签+DNA 规则分
async function resolveMatch(db, openid, myProfile, target) {
  if (!myProfile) return null;
  let rec = null;
  try {
    rec = (await db.collection('recommendations')
      .where({ viewerOpenid: openid, targetId: target._id }).limit(1).get()).data[0] || null;
  } catch (e) {
    rec = null;
  }
  const score = recommendationScore(rec, myProfile, target);
  if (score !== null) {
    return {
      score, source: 'llm', reason: rec.reason || '',
      tagScore: null, compatScore: null,
      myType: (myProfile.dna && myProfile.dna.type) || null,
      theirType: (target.dna && target.dna.type) || null,
    };
  }
  return dnaComputeMatch(myProfile, target);
}

// 读 config/quotas（数字且非负才覆盖默认；-1 与「不限」语义冲突，防运营误配关停）
async function loadQuotas(db) {
  try {
    const cfg = await db.collection('config').doc('quotas').get();
    const c = cfg.data || {};
    return {
      normal: Number.isFinite(c.normal) && c.normal >= 0 ? c.normal : DEFAULT_QUOTAS.normal,
      verified: Number.isFinite(c.verified) && c.verified >= 0 ? c.verified : DEFAULT_QUOTAS.verified,
    };
  } catch (e) {
    return DEFAULT_QUOTAS;
  }
}

async function getProfileDetailByOpenid(openid, profileId, db) {
  if (!profileId || typeof profileId !== 'string') return { error: 'not found' };

  // 游客 = 无 users 文档（未经 login 建档）
  const users = db.collection('users');
  const meArr = await users.where({ openid }).get();
  if (meArr.data.length === 0) return { error: 'login required' };
  const me = meArr.data[0];

  let target;
  try {
    target = (await db.collection('profiles').doc(profileId).get()).data;
  } catch (e) {
    return { error: 'not found' };
  }

  // 未完善资料不上列表也不可被直链/分享查看（P2 终审遗留防御）
  if (!target.basicInit) return { error: 'not found' };
  // 强制资料隐藏（P4 举报处置/管理页）：直链/分享一律 not found（管理员同口径，管理页走 listGuests）
  if (target.forceHidden) return { error: 'not found' };

  // 目标用户角色 → verified 标识（查无用户按 normal）
  const tArr = await users.where({ openid: target.openid }).get();
  const targetRole = tArr.data.length > 0 ? tArr.data[0].role : 'normal';
  const isVerified = VERIFIED_ROLES.indexOf(targetRole) >= 0;

  // 查看者自己的资料（match 与通知快照复用）
  const myProfileArr = await db.collection('profiles').where({ openid }).get();
  const myProfile = myProfileArr.data[0] || null;

  // 本人：隐私明文、不占配额、不写日志
  if (target.openid === me.openid) {
    const vo = await withOwnDnaDetail(toFullVO(target, targetRole), target, db);
    return {
      profile: vo, verified: isVerified, self: true, quota: null,
      consents: { contact: 'approved', asset: 'approved', dna: 'approved' }, match: null,
    };
  }
  // 管理员：不限次、不写日志（避免污染 P3「谁看过我」）；他人隐私与 DNA 同样按授权解锁
  if (me.role === 'admin') {
    const cv = await buildConsentView(db, openid, target);
    const vo = await withConsentExtras(toCardVO(target, targetRole), cv, target, db);
    return {
      profile: vo, verified: isVerified, self: false, quota: { used: 0, limit: -1 },
      consents: cv.status,
      match: await resolveMatch(db, openid, myProfile, target),
    };
  }

  const quotas = await loadQuotas(db);
  const limit = me.role === 'verified' ? quotas.verified : quotas.normal; // 未知角色按 normal

  const dateKey = toDateKey(new Date());
  const logs = await db.collection('view_logs').where({ viewerOpenid: openid, dateKey }).get();
  const seen = new Set(logs.data.map((l) => l.targetId));

  const cv = await buildConsentView(db, openid, target);
  const match = await resolveMatch(db, openid, myProfile, target);

  if (seen.has(profileId)) {
    const vo = await withConsentExtras(toCardVO(target, targetRole), cv, target, db);
    return { profile: vo, verified: isVerified, self: false, quota: { used: seen.size, limit }, consents: cv.status, match };
  }
  const acquired = await acquireQuota(db, openid, dateKey, limit);
  if (!acquired.ok) {
    return { error: 'quota exceeded', quota: { used: limit, limit } };
  }
  await db.collection('view_logs').add({
    data: {
      viewerOpenid: openid, viewerId: me._id,
      targetId: profileId, targetOpenid: target.openid,
      dateKey, createdAt: new Date().toISOString(),
    },
  });
  // 「被查看」通知（首次查看当天才走到这里；快照冗余 nickname/guestNo 免 join）
  const myBasic = (myProfile && myProfile.basic) || {};
  await notify(db, target.openid, 'view', {
    nickname: myBasic.nickname || '',
    guestNo: myBasic.guestNo || me.guestNo || '',
    profileId: myProfile ? myProfile._id : null,
  });
  const vo = await withConsentExtras(toCardVO(target, targetRole), cv, target, db);
  return {
    profile: vo, verified: isVerified, self: false, quota: { used: acquired.used, limit },
    consents: cv.status, match,
  };
}

exports.main = async (event) => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    const openid = cloud.getWXContext().OPENID;
    return await getProfileDetailByOpenid(openid, (event || {}).profileId, getDb());
  } catch (e) {
    console.error('[getProfileDetail] failed:', e);
    return { error: 'internal error' };
  }
};
exports.getProfileDetailByOpenid = getProfileDetailByOpenid;
exports.toDateKey = toDateKey;
exports.dnaLib = DNA_LIB;
