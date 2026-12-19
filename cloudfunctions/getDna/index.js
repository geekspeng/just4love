// getDna 云函数 —— 恋爱 DNA 题库下发（剥离 axis/pole）+ 我的当前结果
// 入参：无。返回 { levels, dna, version } 或 { error: 'login required' | 'not configured' | 'internal error' }。
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

function sanitizeLevels(bank) {
  return (bank.levels || []).map((lv) => ({
    key: lv.key,
    title: lv.title,
    intro: lv.intro || '',
    questions: (lv.questions || []).map((q) => ({
      id: q.id,
      text: q.text,
      options: (q.options || []).map((o) => ({ value: o.value, label: o.label })),
    })),
  }));
}

async function getDnaByOpenid(openid, db) {
  const users = await db.collection('users').where({ openid }).get();
  if (users.data.length === 0) return { error: 'login required' };
  let bank;
  try {
    bank = (await db.collection('config').doc('dnaQuestions').get()).data;
  } catch (e) {
    return { error: 'not configured' };
  }
  if (!bank || !Array.isArray(bank.levels) || bank.levels.length === 0) return { error: 'not configured' };
  const pf = await db.collection('profiles').where({ openid }).get();
  const dna = (pf.data[0] && pf.data[0].dna) || null;
  return { levels: sanitizeLevels(bank), dna, version: bank.version || 1 };
}

exports.main = async () => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    return await getDnaByOpenid(cloud.getWXContext().OPENID, getDb());
  } catch (e) {
    console.error('[getDna] failed:', e);
    return { error: 'internal error' };
  }
};
exports.getDnaByOpenid = getDnaByOpenid;
