// precomputeRecommendations 云函数 —— 定时异步预计算大模型推荐分
// 入参：定时触发（或控制台空入参）。客户端带 OPENID 调用一律拒绝，避免直接消耗模型额度。
// 流程：分批读取 profiles → 有效异性对按查看者增量计算（updatedAt/模型未变则复用）→ 每批 ≤10 人调用
// 微信云开发 AI（wx-server-sdk 3.0.5-beta.1+ cloud.ai().createModel('cloudbase')）→ 严格 JSON 解析校验
// → upsert recommendations（viewerOpenid + targetId 有向对）。模型异常/非法输出本批计失败且不覆盖旧记录。
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

const DEFAULT_MODEL = process.env.RECOMMEND_MODEL || 'hy3';
const BATCH_SIZE = 10;
const FETCH_BATCH = 1000;
const MAX_REASON_LEN = 120;
const TAG_KEYS = ['hobby', 'personality', 'food', 'media'];
const SYSTEM_PROMPT = [
  '你是婚恋匹配推荐助手。根据查看者资料与择偶期待，评估每位候选嘉宾的合适程度。',
  '评分必须是 0-100 的整数，综合考虑择偶目标、年龄、身高、城市、学历、职业、情感状态、生活习惯、',
  '性格与爱好标签、恋爱 DNA 类型、故事话题、自我介绍与择偶期待；不要仅凭性别、年龄或地域刻板印象打分。',
  '只输出严格 JSON，不要 Markdown 代码块，不要额外解释，格式为：',
  '{"items":[{"idx":0,"score":85,"reason":"不超过60字的中文推荐理由"}]}',
  '必须为每个候选返回一项，idx 对应候选列表中的下标。',
].join('');

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, timeout: 60000 });
    db = cloud.database();
  }
  return db;
}

function oppositeGenderOf(profile) {
  const g = profile && profile.basic && profile.basic.gender;
  if (g === '男') return '女';
  if (g === '女') return '男';
  return '';
}

function profileSummary(profile) {
  const p = profile || {};
  const b = p.basic || {};
  const a = p.about || {};
  const tags = p.tags || {};
  const tagList = [];
  for (const k of TAG_KEYS) {
    if (Array.isArray(tags[k])) for (const t of tags[k]) if (typeof t === 'string' && t) tagList.push(t);
  }
  const stories = Array.isArray(p.stories) ? p.stories : [];
  const storyTopics = stories.map((s) => (s && s.topic) || '').filter(Boolean);
  let age = null;
  if (b.birthday) {
    const n = new Date().getFullYear() - Number(String(b.birthday).slice(0, 4));
    if (Number.isFinite(n)) age = n;
  }
  const lifestyle = [];
  if (a.smoke) lifestyle.push(a.smoke + '吸烟');
  if (a.drink) lifestyle.push(a.drink + '喝酒');
  if (a.gamble) lifestyle.push(a.gamble + '打牌');
  return {
    gender: b.gender || '',
    age,
    height: a.height || null,
    city: a.city || '',
    hometown: a.hometown || '',
    education: a.education || '',
    school: a.school || '',
    job: a.job || '',
    emotionalStatus: a.emotionalStatus || '',
    loveGoal: a.loveGoal || '',
    signature: b.signature || '',
    aboutMe: a.aboutMe || '',
    aboutYou: a.aboutYou || '',
    tags: tagList,
    storyTopics,
    dna: p.dna && p.dna.type ? { type: p.dna.type, typeLabel: p.dna.typeLabel || '' } : null,
    familyBackground: Array.isArray(a.familyBackground) ? a.familyBackground.filter((x) => typeof x === 'string' && x) : [],
    lifestyle,
  };
}

function eligibleTargets(viewer, profiles) {
  const opposite = oppositeGenderOf(viewer);
  return profiles.filter((p) => {
    if (!p || p._id === viewer._id || p.openid === viewer.openid) return false;
    if (p.basicInit !== true || p.listed === false || p.forceHidden === true) return false;
    if (opposite && (!p.basic || p.basic.gender !== opposite)) return false;
    return true;
  });
}

function buildMessages(viewer, candidates) {
  const userPayload = {
    viewer: profileSummary(viewer),
    candidates: candidates.map((p, idx) => ({ idx, profile: profileSummary(p) })),
  };
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(userPayload) },
  ];
}

function parseModelScores(text, candidateCount) {
  if (typeof text !== 'string' || !text.trim()) return [];
  let raw = text.trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) raw = fenced[1].trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return [];
    try {
      parsed = JSON.parse(raw.slice(start, end + 1));
    } catch (e2) {
      return [];
    }
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) return [];
  const seen = new Set();
  const out = [];
  for (const item of parsed.items) {
    if (!item || typeof item !== 'object') continue;
    const idx = Number(item.idx);
    if (!Number.isInteger(idx) || idx < 0 || idx >= candidateCount || seen.has(idx)) continue;
    if (typeof item.score !== 'number' || !Number.isFinite(item.score)) continue;
    const score = Math.round(Math.min(100, Math.max(0, item.score)));
    const reason = typeof item.reason === 'string' ? item.reason.trim().slice(0, MAX_REASON_LEN) : '';
    seen.add(idx);
    out.push({ idx, score, reason });
  }
  return out;
}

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

async function loadViewerRecs(db, viewerOpenid) {
  const rows = await fetchAllByPage((offset, limit) => db.collection('recommendations')
    .where({ viewerOpenid }).orderBy('_id', 'asc').skip(offset).limit(limit));
  const map = {};
  for (const rec of rows) map[rec.targetId] = rec;
  return map;
}

function isFreshRecommendation(rec, viewer, target, model) {
  if (!rec) return false;
  const viewerVersion = (viewer && viewer.updatedAt) || '';
  const targetVersion = (target && target.updatedAt) || '';
  if (rec.model !== model) return false;
  if (rec.viewerVersion !== viewerVersion || rec.targetVersion !== targetVersion) return false;
  return typeof rec.score === 'number' && Number.isFinite(rec.score) && rec.score >= 0 && rec.score <= 100;
}

async function precomputeAll(db, aiModel, options) {
  const opt = options || {};
  const model = opt.model || DEFAULT_MODEL;
  const profiles = await fetchAllByPage((offset, limit) => db.collection('profiles')
    .where({ basicInit: true }).orderBy('createdAt', 'desc').skip(offset).limit(limit));
  const active = profiles.filter((p) => p && p.listed !== false && p.forceHidden !== true);
  const stats = { viewers: 0, pairs: 0, reused: 0, updated: 0, failedBatches: 0 };

  for (const viewer of active) {
    stats.viewers += 1;
    const targets = eligibleTargets(viewer, active);
    if (!targets.length) continue;
    const existing = await loadViewerRecs(db, viewer.openid);
    const toCompute = [];
    for (const target of targets) {
      stats.pairs += 1;
      if (isFreshRecommendation(existing[target._id], viewer, target, model)) {
        stats.reused += 1;
      } else {
        toCompute.push(target);
      }
    }
    for (let i = 0; i < toCompute.length; i += BATCH_SIZE) {
      const batch = toCompute.slice(i, i + BATCH_SIZE);
      try {
        const res = await aiModel.generateText({ model, messages: buildMessages(viewer, batch) });
        const items = parseModelScores(res && res.text, batch.length);
        if (!items.length) {
          stats.failedBatches += 1;
          continue;
        }
        for (const item of items) {
          const target = batch[item.idx];
          const docId = viewer._id + '__' + target._id;
          await db.collection('recommendations').doc(docId).set({
            data: {
              viewerOpenid: viewer.openid,
              viewerId: viewer._id,
              targetId: target._id,
              targetOpenid: target.openid,
              score: item.score,
              reason: item.reason,
              model,
              viewerVersion: viewer.updatedAt || '',
              targetVersion: target.updatedAt || '',
              updatedAt: new Date().toISOString(),
            },
          });
          stats.updated += 1;
        }
      } catch (e) {
        console.error('[precomputeRecommendations] batch failed:', e);
        stats.failedBatches += 1;
      }
    }
  }
  return stats;
}

exports.main = async (event) => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, timeout: 60000 });
    const ctx = cloud.getWXContext();
    if (ctx.OPENID) return { error: 'forbidden' }; // 仅定时/控制台触发，客户端不可直调消耗额度
    const model = (event && event.model) || DEFAULT_MODEL;
    return await precomputeAll(getDb(), cloud.ai().createModel('cloudbase'), { model });
  } catch (e) {
    console.error('[precomputeRecommendations] failed:', e);
    return { error: 'internal error' };
  }
};

exports.precomputeAll = precomputeAll;
exports.profileSummary = profileSummary;
exports.eligibleTargets = eligibleTargets;
exports.buildMessages = buildMessages;
exports.parseModelScores = parseModelScores;
exports.fetchAllByPage = fetchAllByPage;
exports.DEFAULT_MODEL = DEFAULT_MODEL;
