// setupDb 云函数 —— 环境初始化/诊断：幂等创建集合并写入默认配额
// 返回 { users: 'created'|<errMsg>, ..., config: ..., view_logs: ..., quotas: 'created'|'exists', usersQuery: ... }
// 部署后在小程序端或云控制台调用一次即可；集合已存在时 createCollection 报错属预期。
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

const COLLECTIONS = [
  'users', 'counters', 'profiles', 'config', 'view_logs',
  'interactions', 'consents', 'notifications', 'reports', 'quota_counters',
  'verifications', 'recommendations',
];
const DEFAULT_QUOTAS = { normal: 5, verified: 15 };

// 恋爱 DNA 题库（config/dnaQuestions，setupDb 幂等种子；v2 增加不计分中立项 C）
// 三级：初级 12 题（每轴 3）/ 进阶 8 题（每轴 2）/ 深层 8 题（每轴 2）；
// A/B 对应两极，顺序解锁后累计每轴 3/5/7（奇数）→ A/B 作答永不平票；
// C 为「看情况」中立项不计分，若中立导致平票按 E/S/T/J 侧确定性兜底。
const DNA_BANK = {
  version: 2,
  levels: [
    {
      key: 'basic',
      title: '初级·趣味测试',
      intro: '12 道轻松小题，看看你的恋爱人格底色',
      questions: [
        { id: 'basic-q1', text: '周末突然空出一整天，你更想：', options: [
          { value: 'A', label: '约上朋友出去热闹一下', axis: 'EI', pole: 'E' },
          { value: 'B', label: '一个人安静地待着', axis: 'EI', pole: 'I' }] },
        { id: 'basic-q2', text: '到了一个都不熟的聚会，你通常：', options: [
          { value: 'A', label: '主动找几个人聊起来', axis: 'EI', pole: 'E' },
          { value: 'B', label: '先观察，再慢慢加入', axis: 'EI', pole: 'I' }] },
        { id: 'basic-q3', text: '忙碌一天后，你更能恢复精力的方式是：', options: [
          { value: 'A', label: '和朋友聊聊天', axis: 'EI', pole: 'E' },
          { value: 'B', label: '独处看看书或听歌', axis: 'EI', pole: 'I' }] },
        { id: 'basic-q4', text: '听朋友讲一件事时，你更留意：', options: [
          { value: 'A', label: '具体细节和发生的顺序', axis: 'SN', pole: 'S' },
          { value: 'B', label: '背后想表达的意思', axis: 'SN', pole: 'N' }] },
        { id: 'basic-q5', text: '旅行前你更兴奋的是：', options: [
          { value: 'A', label: '那里的美食和实景', axis: 'SN', pole: 'S' },
          { value: 'B', label: '想象这趟旅行会有怎样的故事', axis: 'SN', pole: 'N' }] },
        { id: 'basic-q6', text: '你更容易相信：', options: [
          { value: 'A', label: '亲眼看到的事实', axis: 'SN', pole: 'S' },
          { value: 'B', label: '直觉和整体感觉', axis: 'SN', pole: 'N' }] },
        { id: 'basic-q7', text: '朋友向你倾诉烦恼时，你的第一反应是：', options: [
          { value: 'A', label: '帮他分析怎么解决', axis: 'TF', pole: 'T' },
          { value: 'B', label: '先接住他的情绪', axis: 'TF', pole: 'F' }] },
        { id: 'basic-q8', text: '做决定时，你更看重：', options: [
          { value: 'A', label: '逻辑上是否合理', axis: 'TF', pole: 'T' },
          { value: 'B', label: '会不会伤害到别人的感受', axis: 'TF', pole: 'F' }] },
        { id: 'basic-q9', text: '被人质疑时，你更容易被哪句话打动：', options: [
          { value: 'A', label: '「你说得有道理」', axis: 'TF', pole: 'T' },
          { value: 'B', label: '「我懂你的感受」', axis: 'TF', pole: 'F' }] },
        { id: 'basic-q10', text: '出门旅行前，你更倾向：', options: [
          { value: 'A', label: '提前把行程安排好', axis: 'JP', pole: 'J' },
          { value: 'B', label: '到了再说，随性而走', axis: 'JP', pole: 'P' }] },
        { id: 'basic-q11', text: '面对截止日期，你通常：', options: [
          { value: 'A', label: '提前完成，留出余量', axis: 'JP', pole: 'J' },
          { value: 'B', label: '临近截止时效率最高', axis: 'JP', pole: 'P' }] },
        { id: 'basic-q12', text: '你的桌面或清单更常是：', options: [
          { value: 'A', label: '分类整齐', axis: 'JP', pole: 'J' },
          { value: 'B', label: '东西都在但有点乱', axis: 'JP', pole: 'P' }] },
      ],
    },
    {
      key: 'advanced',
      title: '进阶·人格测试',
      intro: '8 道情境题，进一步确认你的人格偏好',
      questions: [
        { id: 'advanced-q1', text: '需要做一个重要决定时，你更愿意：', options: [
          { value: 'A', label: '说出来，边聊边想清楚', axis: 'EI', pole: 'E' },
          { value: 'B', label: '在心里反复推演', axis: 'EI', pole: 'I' }] },
        { id: 'advanced-q2', text: '在团队里，你更常扮演：', options: [
          { value: 'A', label: '活跃气氛、推动讨论', axis: 'EI', pole: 'E' },
          { value: 'B', label: '安静观察、关键时刻发言', axis: 'EI', pole: 'I' }] },
        { id: 'advanced-q3', text: '学新东西时，你更喜欢：', options: [
          { value: 'A', label: '从具体例子和操作学起', axis: 'SN', pole: 'S' },
          { value: 'B', label: '先理解概念框架', axis: 'SN', pole: 'N' }] },
        { id: 'advanced-q4', text: '别人夸你想法多，通常是因为：', options: [
          { value: 'A', label: '你总能提出马上能用的办法', axis: 'SN', pole: 'S' },
          { value: 'B', label: '你总能联想到别人没想到的可能', axis: 'SN', pole: 'N' }] },
        { id: 'advanced-q5', text: '团队有人拖后腿时，你更想：', options: [
          { value: 'A', label: '把规则和标准讲清楚', axis: 'TF', pole: 'T' },
          { value: 'B', label: '先了解他的难处', axis: 'TF', pole: 'F' }] },
        { id: 'advanced-q6', text: '更让你不舒服的批评是：', options: [
          { value: 'A', label: '「你太不讲逻辑」', axis: 'TF', pole: 'T' },
          { value: 'B', label: '「你太不考虑别人感受」', axis: 'TF', pole: 'F' }] },
        { id: 'advanced-q7', text: '计划突然被打乱时，你：', options: [
          { value: 'A', label: '有点烦躁，想尽快重新安排好', axis: 'JP', pole: 'J' },
          { value: 'B', label: '觉得也不错，看看会怎样', axis: 'JP', pole: 'P' }] },
        { id: 'advanced-q8', text: '你更喜欢的生活节奏是：', options: [
          { value: 'A', label: '规律稳定、心中有数', axis: 'JP', pole: 'J' },
          { value: 'B', label: '灵活变化、保留惊喜', axis: 'JP', pole: 'P' }] },
      ],
    },
    {
      key: 'deep',
      title: '深层·灵魂测试',
      intro: '8 道走心题，看看亲密关系里的你',
      questions: [
        { id: 'deep-q1', text: '遇到低谷时，你会：', options: [
          { value: 'A', label: '找人聊聊，从交流里找回力量', axis: 'EI', pole: 'E' },
          { value: 'B', label: '自己消化，想通了再开口', axis: 'EI', pole: 'I' }] },
        { id: 'deep-q2', text: '你觉得更舒服的相处是：', options: [
          { value: 'A', label: '热热闹闹，彼此分享日常', axis: 'EI', pole: 'E' },
          { value: 'B', label: '安安静静，享受彼此在场', axis: 'EI', pole: 'I' }] },
        { id: 'deep-q3', text: '对未来的想象，你更依赖：', options: [
          { value: 'A', label: '已经发生的经验和积累', axis: 'SN', pole: 'S' },
          { value: 'B', label: '直觉里那个模糊但强烈的方向', axis: 'SN', pole: 'N' }] },
        { id: 'deep-q4', text: '面对一个问题，你更享受：', options: [
          { value: 'A', label: '把它一步步落到实处', axis: 'SN', pole: 'S' },
          { value: 'B', label: '发现它背后更深层的意义', axis: 'SN', pole: 'N' }] },
        { id: 'deep-q5', text: '如果必须给好友一个不中听的建议：', options: [
          { value: 'A', label: '直说问题在哪，哪怕有点扎心', axis: 'TF', pole: 'T' },
          { value: 'B', label: '先照顾他的情绪，再委婉表达', axis: 'TF', pole: 'F' }] },
        { id: 'deep-q6', text: '你心里的「公平」更接近：', options: [
          { value: 'A', label: '同一把尺子对所有人', axis: 'TF', pole: 'T' },
          { value: 'B', label: '按每个人的处境温柔对待', axis: 'TF', pole: 'F' }] },
        { id: 'deep-q7', text: '回顾一年，你更自豪的是：', options: [
          { value: 'A', label: '清单上的事一件件完成了', axis: 'JP', pole: 'J' },
          { value: 'B', label: '经历了不少计划外的精彩', axis: 'JP', pole: 'P' }] },
        { id: 'deep-q8', text: '面对未知的选择，你更倾向：', options: [
          { value: 'A', label: '先定方向，再一步步走', axis: 'JP', pole: 'J' },
          { value: 'B', label: '先迈一步，边走边看', axis: 'JP', pole: 'P' }] },
      ],
    },
  ],
};

// 每题统一补齐中立项：不计入任何轴，帮助用户表达「看情况」
const DNA_NEUTRAL_OPTION = { value: 'C', label: '看情况，介于两者之间' };
for (const level of DNA_BANK.levels) {
  for (const question of level.questions) {
    question.options.push(Object.assign({}, DNA_NEUTRAL_OPTION));
  }
}

// 仅「文档不存在」（首次初始化）才视为可写入；网络/权限等读取错误原样抛出，
// 避免瞬时读取失败把已策划的题库/配额覆盖成默认值。
function isDocNotFound(e) {
  if (!e) return false;
  const code = e.errCode !== undefined ? e.errCode : e.code;
  if (code === 'DATABASE_DOCUMENT_NOT_EXIST' || code === 'DOCUMENT_NOT_EXIST') return true;
  const msg = String(e.errMsg || e.message || e);
  return /does not exist|not exist|not found|不存在/i.test(msg);
}

// 幂等写入 config/<id>：不存在则建，存在不动
async function seedConfigDoc(db, id, data) {
  const doc = db.collection('config').doc(id);
  try {
    await doc.get();
    return 'exists';
  } catch (e) {
    if (!isDocNotFound(e)) throw e;
  }
  await doc.set({ data });
  return 'created';
}

// 题库版本化迁移：不存在则建；旧版本（version < 当前）覆盖升级；同/更高版本保持不动
async function seedDnaQuestions(db) {
  const doc = db.collection('config').doc('dnaQuestions');
  let existing = null;
  try {
    existing = (await doc.get()).data;
  } catch (e) {
    if (!isDocNotFound(e)) throw e;
  }
  if (existing && Number(existing.version || 1) >= DNA_BANK.version) return 'exists';
  await doc.set({ data: JSON.parse(JSON.stringify(DNA_BANK)) });
  return existing ? 'updated' : 'created';
}

// 幂等写入 config/quotas：不存在则建默认，存在不动（控制台改过的不覆盖）
async function seedQuotaConfig(db) {
  return seedConfigDoc(db, 'quotas', {
    normal: DEFAULT_QUOTAS.normal, verified: DEFAULT_QUOTAS.verified,
  });
}

exports.main = async () => {
  const cloud = require('wx-server-sdk');
  cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
  const db = cloud.database();
  const out = {};
  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name);
      out[name] = 'created';
    } catch (e) {
      out[name] = String((e && e.errMsg) || e.message || e);
    }
  }
  out.quotas = await seedQuotaConfig(db);
  out.dnaQuestions = await seedDnaQuestions(db);
  // 跑一次 login 的真实查询路径，确认数据库可用（回传原始错误便于排障）
  try {
    const r = await db.collection('users').where({ openid: 'probe' }).get();
    out.usersQuery = 'ok:' + r.data.length;
  } catch (e) {
    out.usersQuery = String((e && e.errMsg) || e.message || e);
  }
  return out;
};
exports.seedQuotaConfig = seedQuotaConfig;
exports.DNA_BANK = DNA_BANK;
exports.seedDnaQuestions = seedDnaQuestions;
