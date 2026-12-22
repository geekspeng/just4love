// tests/integration/getProfileDetail.test.js —— getProfileDetail 云函数（配额/裁剪/日志）
const { createMockDb } = require('../helpers/mock-db.js');
const {
  getProfileDetailByOpenid, toDateKey,
} = require('../../cloudfunctions/getProfileDetail/index.js');
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');
const { requestConsentByOpenid } = require('../../cloudfunctions/requestConsent/index.js');
const { respondConsentByOpenid } = require('../../cloudfunctions/respondConsent/index.js');

const TARGET_DNA = {
  version: 1, level: 1, completedLevels: ['basic'],
  answers: Object.fromEntries(DNA_BANK.levels[0].questions.map((q) => [q.id, 'A'])),
  axes: { EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 } },
  type: 'ESTJ', typeLabel: '高效组织者', updatedAt: '2026-12-19T00:00:00Z',
};

function dnaSeed() {
  const db = seed({ normal: 5, verified: 15 });
  return db.collection('config').doc('dnaQuestions').set({
    data: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))),
  }).then(() => db.collection('profiles').doc('p-o-t3').update({
    data: { dna: TARGET_DNA, tags: { hobby: ['旅行', '美食'] } },
  })).then(() => db.collection('profiles').doc('p-o-owner').update({
    data: { dna: Object.assign({}, TARGET_DNA, { type: 'ENFP', typeLabel: '热情灵感家' }) },
  })).then(() => db.collection('profiles').add({
    data: {
      _id: 'p-o-normal', openid: 'o-normal', userId: 'u-normal', basicInit: true,
      basic: { guestNo: 'J0002', nickname: '查看者', gender: '女', birthday: '1995-06-15' },
      about: {}, privacy: {}, album: [], stories: [],
      tags: { hobby: ['旅行'] },
      dna: Object.assign({}, TARGET_DNA, { type: 'ENFP', typeLabel: '热情灵感家' }),
      createdAt: '2026-08-20T00:00:00Z',
    },
  }).then(() => db.collection('users').add({
    data: { _id: 'uT3', openid: 'o-t3', role: 'normal', guestNo: 'J0013' },
  })).then(() => db));
}

function seed(quotas) {
  const initial = {
    users: {
      uNormal: { _id: 'uNormal', openid: 'o-normal', role: 'normal', guestNo: 'J0002' },
      uVerified: { _id: 'uVerified', openid: 'o-verified', role: 'verified', guestNo: 'J0003' },
      uAdmin: { _id: 'uAdmin', openid: 'o-admin', role: 'admin', guestNo: 'J0004' },
      uOwner: { _id: 'uOwner', openid: 'o-owner', role: 'normal', guestNo: 'J0005' },
      uTV: { _id: 'uTV', openid: 'o-target-verified', role: 'verified', guestNo: 'J0006' },
      uNoProfile: { _id: 'uNoProfile', openid: 'o-noprofile', role: 'normal', guestNo: 'J0007' },
    },
    profiles: {},
    view_logs: {},
  };
  let seq = 0;
  for (const openid of ['o-owner', 'o-target-verified', 'o-t3', 'o-t4', 'o-t5', 'o-t6']) {
    const id = 'p-' + openid;
    seq += 1;
    initial.profiles[id] = {
      _id: id, openid, userId: 'u-' + seq, basicInit: true,
      basic: { guestNo: 'J000' + seq, nickname: '嘉宾' + seq, gender: '女', birthday: '1995-06-15', constellation: '双子座', avatarFileID: '', signature: '' },
      about: { emotionalStatus: '单身未婚', height: 165, education: '本科', job: '互联网/IT', city: '广东省 深圳市' },
      privacy: { asset: { house: '有房无贷', car: '有车', income: '10-20万' }, contact: { phone: '13800000000', wechat: 'wx-abc' } },
      album: [], stories: [], tags: {}, createdAt: '2026-08-0' + seq + 'T00:00:00Z',
    };
  }
  if (quotas) initial.config = { quotas: { _id: 'quotas', normal: quotas.normal, verified: quotas.verified } };
  return createMockDb(initial);
}

describe('cloudfunctions/getProfileDetail', () => {
  test('toDateKey 按东八区日界（UTC 20:30 → 次日）', () => {
    expect(toDateKey(new Date(Date.UTC(2026, 7, 19, 20, 30)))).toBe('2026-08-20');
    expect(toDateKey(new Date(Date.UTC(2026, 7, 19, 10, 30)))).toBe('2026-08-19');
  });

  test('游客（无 users 文档）→ login required，不查详情不写日志', async () => {
    const db = seed();
    const res = await getProfileDetailByOpenid('o-stranger', 'p-o-t3', db);
    expect(res).toEqual({ error: 'login required' });
    const logs = await db.collection('view_logs').where({ viewerOpenid: 'o-stranger' }).get();
    expect(logs.data).toHaveLength(0);
  });

  test('profileId 不存在 → not found', async () => {
    const res = await getProfileDetailByOpenid('o-normal', 'p-nope', seed());
    expect(res).toEqual({ error: 'not found' });
  });

  test('本人查看：self=true、隐私明文、不占配额不写日志', async () => {
    const db = seed();
    const res = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(res.self).toBe(true);
    expect(res.quota).toBeNull();
    expect(res.profile.privacy.contact.phone).toBe('13800000000');
    const logs = await db.collection('view_logs').where({ viewerOpenid: 'o-owner' }).get();
    expect(logs.data).toHaveLength(0);
  });

  test('管理员：不限次、不写 view_logs；他人隐私默认隐藏，需授权解锁', async () => {
    const db = seed();
    const res = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(res.quota).toEqual({ used: 0, limit: -1 });
    expect(res.profile.privacy).toBeUndefined();
    expect(res.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });
    const logs = await db.collection('view_logs').where({ viewerOpenid: 'o-admin' }).get();
    expect(logs.data).toHaveLength(0);
  });

  test('管理员查看他人资料同样按授权解锁隐私与 dnaDetail，approved 子段才返回', async () => {
    const db = await dnaSeed();
    const before = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(before.profile.privacy).toBeUndefined();
    expect(before.profile.dnaDetail).toBeUndefined();
    expect(before.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });

    await db.collection('consents').add({
      data: { requesterOpenid: 'o-admin', ownerOpenid: 'o-t3', field: 'contact', status: 'approved', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z', decidedAt: '2026-08-01T00:00:00Z' },
    });
    await db.collection('consents').add({
      data: { requesterOpenid: 'o-admin', ownerOpenid: 'o-t3', field: 'dna', status: 'approved', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z', decidedAt: '2026-08-01T00:00:00Z' },
    });
    const after = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(after.consents).toEqual({ contact: 'approved', asset: 'none', dna: 'approved' });
    expect(after.profile.privacy).toEqual({ contact: { phone: '13800000000', wechat: 'wx-abc' } });
    expect(after.profile.dnaDetail.axes.EI).toEqual({ E: 3, I: 0 });
  });

  test('普通用户：config 覆盖配额（normal=2），首看/复看/超额/日志写入', async () => {
    const db = seed({ normal: 2, verified: 3 });
    const first = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(first.profile._id).toBe('p-o-t3');
    expect(first.profile.privacy).toBeUndefined(); // 隐私整段剔除
    expect(first.quota).toEqual({ used: 1, limit: 2 });
    expect(first.verified).toBe(false);

    const second = await getProfileDetailByOpenid('o-normal', 'p-o-t4', db);
    expect(second.quota).toEqual({ used: 2, limit: 2 });

    // 重复看已看过的嘉宾：不重复计数、不写新日志、仍可看
    const again = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(again.profile._id).toBe('p-o-t3');
    expect(again.quota).toEqual({ used: 2, limit: 2 });

    // 第 3 个不同嘉宾 → 超额
    const third = await getProfileDetailByOpenid('o-normal', 'p-o-t5', db);
    expect(third.error).toBe('quota exceeded');
    expect(third.quota).toEqual({ used: 2, limit: 2 });

    const logs = await db.collection('view_logs').where({ viewerOpenid: 'o-normal' }).get();
    expect(logs.data).toHaveLength(2); // 只有两条真实查看
    expect(logs.data[0].targetId).toBe('p-o-t3');
    expect(logs.data[0].dateKey).toBe(toDateKey(new Date()));
  });

  test('认证用户：config 配额 verified=3，第 4 个不同嘉宾超额', async () => {
    const db = seed({ normal: 2, verified: 3 });
    for (const id of ['p-o-t3', 'p-o-t4', 'p-o-t5']) {
      const r = await getProfileDetailByOpenid('o-verified', id, db);
      expect(r.error).toBeUndefined();
    }
    const fourth = await getProfileDetailByOpenid('o-verified', 'p-o-t6', db);
    expect(fourth.error).toBe('quota exceeded');
    expect(fourth.quota).toEqual({ used: 3, limit: 3 });
  });

  test('config 缺失时用默认配额（normal=5）', async () => {
    const db = seed(); // 无 config 集合
    const ids = ['p-o-t3', 'p-o-t4', 'p-o-t5', 'p-o-t6', 'p-o-owner'];
    for (const id of ids) {
      const r = await getProfileDetailByOpenid('o-normal', id, db);
      expect(r.error).toBeUndefined();
    }
    // 5 个不同嘉宾已看满，第 6 个（复用 o-t3 的库不足——直接再看 p-o-t3 不超额因已看过，改断言 quota.used）
    const last = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(last.quota).toEqual({ used: 5, limit: 5 });
  });

  test('config 配负数配额时按默认兜底（-1 与「不限」语义冲突，拒绝采纳）', async () => {
    const db = seed({ normal: -1, verified: 15 });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.error).toBeUndefined();
    expect(res.quota).toEqual({ used: 1, limit: 5 }); // -1 未被采纳，落回默认 5
  });

  test('目标嘉宾角色为 verified → CardVO.verified=true', async () => {
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-target-verified', seed({ normal: 5, verified: 15 }));
    expect(res.verified).toBe(true);
    expect(res.profile.verified).toBe(true);
  });

  test('未完善资料（basicInit=false）→ not found（P2 终审遗留防御）', async () => {
    const db = seed({ normal: 5, verified: 15 });
    // 造一份未完善资料
    await db.collection('profiles').add({
      data: { _id: 'p-raw', openid: 'o-raw', basicInit: false, basic: {}, about: {}, createdAt: '2026-08-20T00:00:00Z' },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-raw', db);
    expect(res).toEqual({ error: 'not found' });
  });

  test('超额后 quota_counters 回退到 limit（原子计数不留脏值）', async () => {
    const db = seed({ normal: 2, verified: 3 });
    await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    await getProfileDetailByOpenid('o-normal', 'p-o-t4', db);
    const third = await getProfileDetailByOpenid('o-normal', 'p-o-t5', db);
    expect(third.error).toBe('quota exceeded');
    const counter = await db.collection('quota_counters').doc('o-normal_' + toDateKey(new Date())).get();
    expect(counter.data.count).toBe(2); // 回退后 == limit
  });

  test('首次查看写「被查看」通知（快照含 guestNo），复看不重复写', async () => {
    const db = seed({ normal: 5, verified: 15 });
    await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    const notes = await db.collection('notifications').where({ toOpenid: 'o-t3' }).get();
    expect(notes.data).toHaveLength(1);
    expect(notes.data[0].type).toBe('view');
    expect(notes.data[0].payload.guestNo).toBe('J0002'); // o-normal 的 guestNo
    expect(notes.data[0].read).toBe(false);
    await getProfileDetailByOpenid('o-normal', 'p-o-t3', db); // 复看
    const again = await db.collection('notifications').where({ toOpenid: 'o-t3' }).get();
    expect(again.data).toHaveLength(1);
  });

  test('self/admin 查看不写「被查看」通知', async () => {
    const db = seed({ normal: 5, verified: 15 });
    await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    const notes = await db.collection('notifications').where({}).get();
    expect(notes.data).toHaveLength(0);
  });

  test('consents 状态响应：本人恒 approved；管理员/普通用户默认 none', async () => {
    const db = seed({ normal: 5, verified: 15 });
    const self = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(self.consents).toEqual({ contact: 'approved', asset: 'approved', dna: 'approved' });
    const admin = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(admin.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });
    const normal = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(normal.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });
    expect(normal.profile.privacy).toBeUndefined();
  });

  test('approved 字段解锁对应隐私子段；rejected/revoked/pending 不解锁', async () => {
    const db = seed({ normal: 5, verified: 15 });
    const consents = db.collection('consents');
    await consents.add({ data: { requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'contact', status: 'approved', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z', decidedAt: '2026-08-01T00:00:00Z' } });
    await consents.add({ data: { requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'asset', status: 'revoked', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-02T00:00:00Z', decidedAt: '2026-08-02T00:00:00Z' } });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.consents).toEqual({ contact: 'approved', asset: 'revoked', dna: 'none' });
    expect(res.profile.privacy).toEqual({ contact: { phone: '13800000000', wechat: 'wx-abc' } }); // 仅解锁子段
    // 复看路径同样生效
    const again = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(again.profile.privacy.contact.phone).toBe('13800000000');
  });

  test('强制资料隐藏（forceHidden）：直链/分享一律 not found，管理员与本人同样不可见（P4 举报处置）', async () => {
    const db = seed();
    await db.collection('profiles').doc('p-o-t3').update({ data: { forceHidden: true } });
    expect(await getProfileDetailByOpenid('o-normal', 'p-o-t3', db)).toEqual({ error: 'not found' });
    expect(await getProfileDetailByOpenid('o-admin', 'p-o-t3', db)).toEqual({ error: 'not found' });
    // 不占配额不写日志
    const logs = await db.collection('view_logs').where({ viewerOpenid: 'o-normal' }).get();
    expect(logs.data).toHaveLength(0);
    const counters = await db.collection('quota_counters').where({}).get();
    expect(counters.data).toHaveLength(0);
  });

  test('dna 概要公开且不含 answers；未授权时不返回 dnaDetail；consents.dna=none', async () => {
    const db = await dnaSeed();
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.profile.dna).toEqual({ level: 1, type: 'ESTJ', typeLabel: '高效组织者' });
    expect(res.profile.dna.answers).toBeUndefined();
    expect(res.profile.dnaDetail).toBeUndefined();
    expect(res.consents.dna).toBe('none');
  });

  test('match 计算：标签 Jaccard 50 与 ENFP-ESTJ 兼容分 78 → 加权 score 61', async () => {
    const db = await dnaSeed();
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    // 查看者 tag：旅行；目标：旅行+美食 → Jaccard 1/2 = 50；ENFP vs ESTJ 字母异 3 位 → 基础 78 → 50*0.6+78*0.4=61.2→61
    expect(res.match).toEqual({
      score: 61, tagScore: 50, compatScore: 78, myType: 'ENFP', theirType: 'ESTJ',
    });
    const self = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(self.match).toBeNull();
  });

  test('无资料查看者（仅 users 文档、无 profiles 文档）查看有标签目标 → match 为 null（普通与管理员口径一致）', async () => {
    const db = await dnaSeed();
    const normal = await getProfileDetailByOpenid('o-noprofile', 'p-o-t3', db);
    expect(normal.error).toBeUndefined();
    expect(normal.match).toBeNull();
    const admin = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(admin.error).toBeUndefined();
    expect(admin.match).toBeNull();
  });

  test('本人直看 dnaDetail（答案含题面与所选文案）；管理员需授权后才有 dnaDetail', async () => {
    const db = await dnaSeed();
    const self = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(self.profile.dnaDetail.answers).toHaveLength(12);
    expect(self.profile.dnaDetail.answers[0].questionId).toBe('basic-q1');
    expect(typeof self.profile.dnaDetail.answers[0].question).toBe('string');
    expect(typeof self.profile.dnaDetail.answers[0].answerLabel).toBe('string');
    expect(self.profile.dnaDetail.axes.EI).toEqual({ E: 3, I: 0 });
    expect(self.consents.dna).toBe('approved');
    const admin = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(admin.profile.dnaDetail).toBeUndefined();
    expect(admin.consents.dna).toBe('none');
  });

  test('dna 授权：approved 解锁 dnaDetail，rejected/revoked 不解锁', async () => {
    const db = await dnaSeed();
    await db.collection('consents').add({
      data: { requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'dna', status: 'approved', createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T00:00:00Z', decidedAt: '2026-12-19T00:00:00Z' },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.consents.dna).toBe('approved');
    expect(res.profile.dnaDetail.answers).toHaveLength(12);
    // 撤销后重新隐藏（复看路径）
    const doc = (await db.collection('consents').where({ requesterOpenid: 'o-normal', field: 'dna' }).get()).data[0];
    await db.collection('consents').doc(doc._id).update({ data: { status: 'revoked' } });
    const again = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(again.consents.dna).toBe('revoked');
    expect(again.profile.dnaDetail).toBeUndefined();
  });

  test('统一授权全链路：一次 requestConsent/approve 同时解锁联系方式、资产与 dnaDetail；revoke 全部隐藏', async () => {
    const db = await dnaSeed();
    const req = await requestConsentByOpenid('o-normal', 'p-o-t3', 'contact', db);
    expect(req).toEqual({ status: 'pending' });
    const pending = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(pending.consents).toEqual({ contact: 'pending', asset: 'pending', dna: 'pending' });
    expect(pending.profile.privacy).toBeUndefined();
    expect(pending.profile.dnaDetail).toBeUndefined();

    const doc = (await db.collection('consents')
      .where({ requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'all' }).get()).data[0];
    expect(doc).toBeTruthy();
    expect(await respondConsentByOpenid(db, 'o-t3', doc._id, 'approve')).toEqual({ status: 'approved' });
    const approved = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(approved.consents).toEqual({ contact: 'approved', asset: 'approved', dna: 'approved' });
    expect(approved.profile.privacy.contact.phone).toBe('13800000000');
    expect(approved.profile.privacy.asset.income).toBe('10-20万');
    expect(approved.profile.dnaDetail.axes.EI).toEqual({ E: 3, I: 0 });

    expect(await respondConsentByOpenid(db, 'o-t3', doc._id, 'revoke')).toEqual({ status: 'revoked' });
    const revoked = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(revoked.consents).toEqual({ contact: 'revoked', asset: 'revoked', dna: 'revoked' });
    expect(revoked.profile.privacy).toBeUndefined();
    expect(revoked.profile.dnaDetail).toBeUndefined();
  });

  test('统一授权 all 全链路：requestConsent → approve → 详情解锁 → revoke → 重新隐藏', async () => {
    const db = await dnaSeed();
    const req = await requestConsentByOpenid('o-normal', 'p-o-t3', 'all', db);
    expect(req).toEqual({ status: 'pending' });
    const doc = (await db.collection('consents')
      .where({ requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'all' }).get()).data[0];
    expect(doc).toBeTruthy();
    expect(await respondConsentByOpenid(db, 'o-t3', doc._id, 'approve')).toEqual({ status: 'approved' });
    const approved = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(approved.consents).toEqual({ contact: 'approved', asset: 'approved', dna: 'approved' });
    expect(approved.profile.dnaDetail.answers).toHaveLength(12);
    expect(await respondConsentByOpenid(db, 'o-t3', doc._id, 'revoke')).toEqual({ status: 'revoked' });
    const revoked = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(revoked.consents).toEqual({ contact: 'revoked', asset: 'revoked', dna: 'revoked' });
    expect(revoked.profile.dnaDetail).toBeUndefined();
  });
});

describe('getProfileDetail 额外边界', () => {
  test('目标资料缺省略字段：CardVO 默认空对象/空数组；缺失 privacy 且授权通过时子段回退空对象', async () => {
    const db = seed({ normal: 5, verified: 15 });
    await db.collection('profiles').add({
      data: { _id: 'p-bare', openid: 'o-bare', basicInit: true },
    });
    await db.collection('consents').add({
      data: { requesterOpenid: 'o-normal', ownerOpenid: 'o-bare', field: 'all', status: 'approved' },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-bare', db);
    expect(res.error).toBeUndefined();
    expect(res.profile).toMatchObject({
      _id: 'p-bare', basic: {}, about: {}, album: [], stories: [], tags: {},
      verified: false, dna: null, privacy: { contact: {}, asset: {} },
    });
  });

  test('CardVO 不透出已移除的 voiceIntroFileID（兼容旧资料字段）', async () => {
    const db = seed();
    await db.collection('profiles').doc('p-o-t3').update({
      data: { voiceIntroFileID: 'cloud://intro-t3.mp3' },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.profile).not.toHaveProperty('voiceIntroFileID');
  });

  test('本人查看缺 optional 字段资料：toFullVO privacy 回退空对象', async () => {
    const db = seed();
    await db.collection('profiles').add({
      data: { _id: 'p-self-bare', openid: 'o-owner', basicInit: true },
    });
    const res = await getProfileDetailByOpenid('o-owner', 'p-self-bare', db);
    expect(res.self).toBe(true);
    expect(res.profile).toMatchObject({
      basic: {}, about: {}, album: [], stories: [], tags: {}, privacy: {},
    });
    expect(res.profile.dnaDetail).toBeUndefined();
  });

  test('consents 中未知 field 被忽略', async () => {
    const db = seed({ normal: 5, verified: 15 });
    await db.collection('consents').add({
      data: { requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'bogus', status: 'approved' },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });
    expect(res.profile.privacy).toBeUndefined();
  });

  test('题库缺失/非法时 loadDnaBank 返回 null；本人缺 answers 时 dnaDetail 为 null', async () => {
    const db = seed();
    await db.collection('profiles').doc('p-o-owner').update({
      data: { dna: { answers: {}, completedLevels: [] } },
    });
    // dnaQuestions 文档不存在 → catch 分支
    const missing = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(missing.profile.dnaDetail).toEqual({ axes: {}, answers: [] });
    // 文档存在但 levels 非法 → 三元 false 分支
    await db.collection('config').doc('dnaQuestions').set({
      data: { _id: 'dnaQuestions', levels: 'bad' },
    });
    const invalid = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(invalid.profile.dnaDetail).toEqual({ axes: {}, answers: [] });
    // dna 无 answers → buildDnaDetail 直接 null
    await db.collection('profiles').doc('p-o-owner').update({
      data: { dna: { type: 'ESTJ' } },
    });
    const noAnswers = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(noAnswers.profile.dnaDetail).toBeNull();
  });

  test('dnaDetail 边界：completedLevels 非数组兜底空、缺题选项/未答跳过、axes 缺省', async () => {
    const db = seed();
    await db.collection('config').doc('dnaQuestions').set({
      data: {
        _id: 'dnaQuestions',
        levels: [
          {
            key: 'basic',
            questions: [
              { id: 'q1', text: '有选项', options: [{ value: 'A', label: '甲' }] },
              { id: 'q2', text: '无选项' },
              { id: 'q3', text: '未答' },
            ],
          },
          { key: 'empty' }, // questions 缺省
        ],
      },
    });
    await db.collection('profiles').doc('p-o-owner').update({
      data: { dna: { completedLevels: ['basic', 'empty'], answers: { q1: 'A', q2: 'B' } } },
    });
    const res = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(res.profile.dnaDetail).toEqual({
      axes: {},
      answers: [
        { questionId: 'q1', question: '有选项', answerLabel: '甲' },
        { questionId: 'q2', question: '无选项', answerLabel: 'B' },
      ],
    });
    await db.collection('profiles').doc('p-o-owner').update({
      data: { dna: { completedLevels: 'bad', answers: { q1: 'A' } } },
    });
    const badDone = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(badDone.profile.dnaDetail).toEqual({ axes: {}, answers: [] });
  });

  test('config 响应缺 data 时配额按默认；verified 配额非法回默认 15', async () => {
    const db = seed();
    const orig = db.collection.bind(db);
    db.collection = (name) => (name === 'config'
      ? { doc: () => ({ get: async () => ({}) }) }
      : orig(name));
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.quota).toEqual({ used: 1, limit: 5 });

    const db2 = seed({ normal: 5, verified: -1 });
    const res2 = await getProfileDetailByOpenid('o-verified', 'p-o-t3', db2);
    expect(res2.quota).toEqual({ used: 1, limit: 15 });
  });

  test('管理员自身有资料时计算 match；查看者无 guestNo 时通知快照回退空串', async () => {
    const db = seed();
    await db.collection('profiles').add({
      data: {
        _id: 'p-admin', openid: 'o-admin', basicInit: true, basic: { nickname: '管理' },
        about: {}, album: [], stories: [], tags: { hobby: ['旅行'] }, privacy: {},
      },
    });
    const admin = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(admin.match).toEqual({
      score: 0, tagScore: 0, compatScore: null, myType: null, theirType: null,
    });

    await db.collection('users').add({ data: { _id: 'uNG', openid: 'o-ng', role: 'normal' } });
    await db.collection('profiles').add({
      data: {
        _id: 'p-ng', openid: 'o-ng', basicInit: true, basic: { nickname: '无号' },
        about: {}, album: [], stories: [], tags: {}, privacy: {},
      },
    });
    const res = await getProfileDetailByOpenid('o-ng', 'p-o-t3', db);
    expect(res.error).toBeUndefined();
    const notes = await db.collection('notifications').where({ toOpenid: 'o-t3' }).get();
    const ngNote = notes.data.find((n) => n.payload && n.payload.profileId === 'p-ng');
    expect(ngNote.payload.guestNo).toBe('');
  });

  test('预计算推荐分优先用于 match（source=llm）；版本过期/非法分数/缺 reason 与规则回退', async () => {
    const db = await dnaSeed();
    await db.collection('profiles').doc('p-o-normal').update({ data: { updatedAt: 'v1' } });
    await db.collection('profiles').doc('p-o-t3').update({ data: { updatedAt: 't1' } });
    const rec = {
      viewerOpenid: 'o-normal', targetId: 'p-o-t3', score: 91, reason: '三观契合',
      model: 'hy3', viewerVersion: 'v1', targetVersion: 't1',
    };
    await db.collection('recommendations').doc('p-o-normal__p-o-t3').set({ data: rec });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.match).toEqual({
      score: 91, source: 'llm', reason: '三观契合',
      tagScore: null, compatScore: null, myType: 'ENFP', theirType: 'ESTJ',
    });

    // 推荐记录缺少 reason 时给空串
    await db.collection('recommendations').doc('p-o-normal__p-o-t3').set({
      data: Object.assign({}, rec, { score: 80, reason: undefined }),
    });
    const noReason = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(noReason.match).toMatchObject({ score: 80, source: 'llm', reason: '' });

    // 目标资料版本变化 → 推荐分过期，回退规则分（标签 50 + DNA 74 → 62）
    await db.collection('profiles').doc('p-o-t3').update({ data: { updatedAt: 't2' } });
    await db.collection('recommendations').doc('p-o-normal__p-o-t3').set({
      data: Object.assign({}, rec, { targetVersion: 'old' }),
    });
    const stale = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(stale.match).toEqual({
      score: 61, tagScore: 50, compatScore: 78, myType: 'ENFP', theirType: 'ESTJ',
    });

    // 非法分数依次覆盖非 number / 负数 / 超上限
    for (const bad of ['90', -1, 101]) {
      await db.collection('recommendations').doc('p-o-normal__p-o-t3').set({
        data: Object.assign({}, rec, { targetVersion: 't2', score: bad }),
      });
      const r = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
      expect(r.match.score).toBe(61);
    }

    // 查看者版本不匹配也回退规则分
    await db.collection('recommendations').doc('p-o-normal__p-o-t3').set({
      data: Object.assign({}, rec, { viewerVersion: 'old', targetVersion: 't2', score: 99 }),
    });
    const viewerStale = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(viewerStale.match.score).toBe(61);

    // 双方无 DNA：模型分仍可用且 myType/theirType 落 null
    await db.collection('profiles').doc('p-o-normal').update({ data: { dna: null } });
    await db.collection('profiles').doc('p-o-t3').update({ data: { dna: null } });
    await db.collection('recommendations').doc('p-o-normal__p-o-t3').set({
      data: Object.assign({}, rec, { targetVersion: 't2', score: 77 }),
    });
    const noDna = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(noDna.match).toMatchObject({ score: 77, source: 'llm', myType: null, theirType: null });
  });

  test('推荐记录与双方 updatedAt 均缺省时按空串版本命中', async () => {
    const db = await dnaSeed();
    await db.collection('recommendations').add({
      data: {
        _id: 'rec-empty-ver', viewerOpenid: 'o-normal', targetId: 'p-o-t3',
        score: 76, reason: '缺省版本', viewerVersion: '', targetVersion: '',
      },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.match).toMatchObject({ score: 76, source: 'llm', reason: '缺省版本' });
  });

  test('recommendations 读取异常时回退规则匹配度', async () => {
    const db = await dnaSeed();
    const originalCollection = db.collection.bind(db);
    db.collection = (name) => {
      if (name === 'recommendations') throw new Error('collection missing');
      return originalCollection(name);
    };
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.match).toEqual({
      score: 61, tagScore: 50, compatScore: 78, myType: 'ENFP', theirType: 'ESTJ',
    });
  });
});