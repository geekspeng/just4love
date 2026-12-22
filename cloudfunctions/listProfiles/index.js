// listProfiles 云函数 —— 「遇见」列表：异性显示 + 筛选 + 匹配度加权排序 + 分页 + 脱敏 CardVO
// 入参 { filter, page, pageSize }；filter 含既有标量维度 + storyTopic。
// 流程：DB where/orderBy 按 1000/批 skip 分批取全量候选 → 内存过滤（下架/强制隐藏/无感/故事）→ 匹配度 → 排序 → 内存切页。
// 匹配度：优先使用 recommendations 中未过期的大模型预计算分，缺失/过期时回退标签+DNA 规则分。
// CardVO 附带 liked（当前用户是否已心动该嘉宾）供列表卡片展示特别标识。
// 排序：有 matchScore 在前按 score 降序；无分在后；同分按 createdAt 降序（缺省回退 users.createdAt）→ _id 升序稳定。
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

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 20;
const FETCH_BATCH = 1000; // 云数据库单次 get 上限：按 skip 分批取全量，避免截断与偏最新注册的偏差
const USER_IN_BATCH = 100; // users 回退查询单批 in 大小；显式 limit 覆盖云数据库默认 100 上限
const VERIFIED_ROLES = ['verified', 'admin'];
// 与 miniprogram/utils/options.js 的 STORY_TOPICS 同步（部署根隔离；故事类型筛选已移除）
const STORY_TOPICS = [
  '我的周末', '一次难忘的旅行', '我为什么单身', '我的工作日常',
  '家庭对我的影响', '我最自豪的事', '理想的约会', '我的爱好',
  '未来五年规划', '我的爱情观', '难忘的友情', '家乡的味道',
];

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

// CardVO：列表/详情共用对外形状（getProfileDetail 内有镜像实现，改字段须两边同步）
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

function oppositeGenderOf(viewer) {
  const g = viewer && viewer.basic && viewer.basic.gender;
  if (g === '男') return '女';
  if (g === '女') return '男';
  return '';
}

function buildWhere(db, filter, viewerOpenid, oppositeGender) {
  const _ = db.command;
  const f = filter;
  const where = { basicInit: true, openid: _.neq(viewerOpenid) };
  const year = new Date().getFullYear();
  // 异性显示：仅当查看者资料有男/女性别时限制；游客/历史缺性别资料不限制
  if (oppositeGender) where['basic.gender'] = oppositeGender;

  if (Number.isFinite(f.ageMin) || Number.isFinite(f.ageMax)) {
    let cmd = null;
    if (Number.isFinite(f.ageMax)) cmd = _.gte(year - f.ageMax + '-01-01');
    if (Number.isFinite(f.ageMin)) {
      cmd = cmd ? cmd.lte(year - f.ageMin + '-12-31') : _.lte(year - f.ageMin + '-12-31');
    }
    where['basic.birthday'] = cmd;
  }
  if (Number.isFinite(f.heightMin) || Number.isFinite(f.heightMax)) {
    let cmd = null;
    if (Number.isFinite(f.heightMin)) cmd = _.gte(f.heightMin);
    if (Number.isFinite(f.heightMax)) {
      cmd = cmd ? cmd.lte(f.heightMax) : _.lte(f.heightMax);
    }
    where['about.height'] = cmd;
  }
  if (Array.isArray(f.educations) && f.educations.length) where['about.education'] = _.in(f.educations);
  if (Array.isArray(f.emotionalStatuses) && f.emotionalStatuses.length) where['about.emotionalStatus'] = _.in(f.emotionalStatuses);
  if (Array.isArray(f.cities) && f.cities.length) where['about.city'] = _.in(f.cities);
  if (Array.isArray(f.jobs) && f.jobs.length) where['about.job'] = _.in(f.jobs);
  return where;
}

// 故事筛选（内存）：storyTopic 精确匹配某话题；未知值忽略
function matchStoryFilter(p, f) {
  const stories = Array.isArray(p.stories) ? p.stories : [];
  if (typeof f.storyTopic === 'string' && STORY_TOPICS.indexOf(f.storyTopic) >= 0) {
    if (!stories.some((s) => s && s.topic === f.storyTopic)) return false;
  }
  return true;
}

// 分批拉取全量（云数据库单次 get ≤1000）：makeQuery(offset, limit) 每次返回新的链式查询；
// 按 _id 去重兜底翻页期间并发写入导致的重复行。
async function fetchAllByPage(makeQuery) {
  const byId = new Map();
  let offset = 0;
  for (;;) {
    const batch = await makeQuery(offset, FETCH_BATCH).get();
    const rows = (batch && batch.data) || [];
    for (const r of rows) byId.set(r._id, r);
    if (rows.length < FETCH_BATCH) break;
    offset += rows.length;
  }
  return Array.from(byId.values());
}

// 读取当前查看者的预计算推荐分（集合缺失/读取失败时回退规则分，不影响列表）
async function loadRecommendations(db, viewerOpenid) {
  try {
    const rows = await fetchAllByPage((offset, limit) => db.collection('recommendations')
      .where({ viewerOpenid }).orderBy('_id', 'asc').skip(offset).limit(limit));
    const map = {};
    for (const rec of rows) map[rec.targetId] = rec;
    return map;
  } catch (e) {
    return {};
  }
}

// 推荐分有效条件：分数为 0-100 数字且双方资料版本与预计算时一致；否则返回 null 走规则兜底
function recommendationScore(rec, viewer, target) {
  if (!rec) return null;
  if (typeof rec.score !== 'number' || rec.score < 0 || rec.score > 100) return null;
  if (rec.viewerVersion !== (viewer.updatedAt || '') || rec.targetVersion !== (target.updatedAt || '')) return null;
  return rec.score;
}

async function listProfilesByOpenid(openid, filter, page, pageSize, db) {
  const p = Math.max(1, Math.floor(Number(page) || 1));
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(pageSize) || DEFAULT_PAGE_SIZE)));
  const f = filter || {};

  const passedRows = await fetchAllByPage((offset, limit) => db.collection('interactions')
    .where({ fromOpenid: openid, type: 'pass' })
    .orderBy('_id', 'asc')
    .skip(offset).limit(limit));
  const passedIds = new Set(passedRows.map((d) => d.targetId));
  const likedRows = await fetchAllByPage((offset, limit) => db.collection('interactions')
    .where({ fromOpenid: openid, type: 'like' })
    .orderBy('_id', 'asc')
    .skip(offset).limit(limit));
  const likedIds = new Set(likedRows.map((d) => d.targetId));

  let viewer = null;
  if (openid) {
    const mine = await db.collection('profiles').where({ openid }).get();
    viewer = mine.data[0] || null;
  }
  const oppositeGender = oppositeGenderOf(viewer);

  const [allCandidates, recMap] = await Promise.all([
    fetchAllByPage((offset, limit) => db.collection('profiles')
      .where(buildWhere(db, f, openid, oppositeGender))
      .orderBy('createdAt', 'desc')
      .skip(offset).limit(limit)),
    viewer ? loadRecommendations(db, openid) : Promise.resolve({}),
  ]);

  const candidates = allCandidates.filter(
    (r) => r.listed !== false && r.forceHidden !== true
      && !passedIds.has(r._id) && matchStoryFilter(r, f)
  );

  // createdAt 缺失回退 users.createdAt（P3 遗留）；openid 去重后分批 in 查询并显式 limit
  const missing = Array.from(new Set(
    candidates.filter((r) => !r.createdAt && r.openid).map((r) => r.openid)
  ));
  const fallback = {};
  for (let i = 0; i < missing.length; i += USER_IN_BATCH) {
    const chunk = missing.slice(i, i + USER_IN_BATCH);
    const us = await db.collection('users')
      .where({ openid: db.command.in(chunk) })
      .limit(chunk.length)
      .get();
    for (const u of us.data) fallback[u.openid] = u.createdAt || '';
  }
  const effectiveCreatedAt = (r) => r.createdAt || fallback[r.openid] || '';

  const matchMap = {};
  for (const r of candidates) {
    const recScore = viewer ? recommendationScore(recMap[r._id], viewer, r) : null;
    if (recScore !== null) {
      matchMap[r._id] = { score: recScore };
    } else {
      matchMap[r._id] = viewer ? dnaComputeMatch(viewer, r) : null;
    }
  }

  candidates.sort((a, b) => {
    const sa = matchMap[a._id] ? matchMap[a._id].score : null;
    const sb = matchMap[b._id] ? matchMap[b._id].score : null;
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;
    if (sa !== null && sb !== null && sa !== sb) return sb - sa;
    const ca = effectiveCreatedAt(a);
    const cb = effectiveCreatedAt(b);
    if (ca !== cb) return ca < cb ? 1 : -1;
    return a._id < b._id ? -1 : 1;
  });

  const hasMore = candidates.length > p * size;
  const pageRows = candidates.slice((p - 1) * size, p * size);

  const roleMap = {};
  const openids = pageRows.map((r) => r.openid);
  if (openids.length > 0) {
    const users = await db.collection('users').where({ openid: db.command.in(openids) }).get();
    for (const u of users.data) roleMap[u.openid] = u.role;
  }
  const list = pageRows.map((r) => {
    const vo = toCardVO(r, roleMap[r.openid]);
    vo.matchScore = matchMap[r._id] ? matchMap[r._id].score : null;
    vo.liked = likedIds.has(r._id);
    return vo;
  });
  return { list, page: p, hasMore };
}

exports.main = async (event) => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    const openid = cloud.getWXContext().OPENID;
    const e = event || {};
    return await listProfilesByOpenid(openid, e.filter, e.page, e.pageSize, getDb());
  } catch (e) {
    console.error('[listProfiles] failed:', e);
    return { error: 'internal error' };
  }
};
exports.listProfilesByOpenid = listProfilesByOpenid;
exports.dnaLib = DNA_LIB;
exports.STORY_TOPICS = STORY_TOPICS;
