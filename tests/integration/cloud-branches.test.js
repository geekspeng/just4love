// tests/integration/cloud-branches.test.js —— 云函数边界分支覆盖（空字段/缺省值/异常兜底）
const { createMockDb } = require('../helpers/mock-db.js');
const { adminByOpenid } = require('../../cloudfunctions/admin/index.js');
const { getDnaByOpenid } = require('../../cloudfunctions/getDna/index.js');
const { getGroupQrByOpenid } = require('../../cloudfunctions/getGroupQr/index.js');
const { getInteractionsByOpenid } = require('../../cloudfunctions/getInteractions/index.js');
const { interactByOpenid } = require('../../cloudfunctions/interact/index.js');
const { reportByOpenid } = require('../../cloudfunctions/report/index.js');
const { requestConsentByOpenid } = require('../../cloudfunctions/requestConsent/index.js');
const { respondConsentByOpenid } = require('../../cloudfunctions/respondConsent/index.js');
const { bindPhoneByOpenid } = require('../../cloudfunctions/bindPhone/index.js');
const { submitVerificationByOpenid } = require('../../cloudfunctions/submitVerification/index.js');
const { seedQuotaConfig } = require('../../cloudfunctions/setupDb/index.js');

describe('getDna 边界', () => {
  test('题库文档存在但 levels 非法/为空 → not configured', async () => {
    for (const docs of [
      { dnaQuestions: { _id: 'dnaQuestions' } },
      { dnaQuestions: { _id: 'dnaQuestions', levels: 'bad' } },
      { dnaQuestions: { _id: 'dnaQuestions', levels: [] } },
    ]) {
      const db = createMockDb({
        users: { uq: { _id: 'uq', openid: 'o-q' } },
        config: docs,
      });
      expect(await getDnaByOpenid('o-q', db)).toEqual({ error: 'not configured' });
    }
  });

  test('层级/题目缺省字段兜底、version 缺省为 1、我的 dna 原样带出', async () => {
    const db = createMockDb({
      users: { uq: { _id: 'uq', openid: 'o-q' } },
      profiles: { pq: { _id: 'pq', openid: 'o-q', dna: { type: 'ESTJ' } } },
      config: {
        dnaQuestions: {
          _id: 'dnaQuestions',
          levels: [
            {
              key: 'basic',
              title: '初级',
              questions: [
                { id: 'q1', text: '题目一' },
                { id: 'q2', text: '题目二', options: undefined },
              ],
            },
            { key: 'empty', title: '空层' },
          ],
        },
      },
    });
    const res = await getDnaByOpenid('o-q', db);
    expect(res.version).toBe(1);
    expect(res.dna).toEqual({ type: 'ESTJ' });
    expect(res.levels[0]).toEqual({
      key: 'basic', title: '初级', intro: '',
      questions: [
        { id: 'q1', text: '题目一', options: [] },
        { id: 'q2', text: '题目二', options: [] },
      ],
    });
    expect(res.levels[1]).toEqual({ key: 'empty', title: '空层', intro: '', questions: [] });
  });
});

describe('getGroupQr 边界', () => {
  test('群二维码文档存在但缺 fileID → null', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o-v', role: 'verified' } },
      config: { groupQr: { _id: 'groupQr' } },
    });
    expect(await getGroupQrByOpenid('o-v', db)).toEqual({ fileID: null });
  });
});

describe('getInteractions 边界', () => {
  test('无任何互动记录查询 like：无 counterpart 不报错返回空列表', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o-me' } } });
    expect(await getInteractionsByOpenid('o-me', 'like', db)).toEqual({ type: 'like', list: [] });
  });

  test('like/liked 存在 counterpart 时正确标记 matched', async () => {
    const db = createMockDb({
      users: {
        u1: { _id: 'u1', openid: 'o-me', role: 'normal' },
        u2: { _id: 'u2', openid: 'o-b', role: 'verified' },
      },
      profiles: {
        pB: { _id: 'pB', openid: 'o-b', basicInit: true, basic: { nickname: '乙' } },
      },
      interactions: {
        i1: { _id: 'i1', fromOpenid: 'o-me', targetOpenid: 'o-b', type: 'like', updatedAt: '2026-08-02T00:00:00Z' },
        i2: { _id: 'i2', fromOpenid: 'o-b', targetOpenid: 'o-me', type: 'like', updatedAt: '2026-08-01T00:00:00Z' },
      },
    });
    const liked = await getInteractionsByOpenid('o-me', 'like', db);
    expect(liked.list).toMatchObject([{ profileId: 'pB', matched: true, verified: true }]);
    const mine = await getInteractionsByOpenid('o-me', 'liked', db);
    expect(mine.list).toMatchObject([{ profileId: 'pB', matched: true }]);
  });

  test('有「喜欢我的」但我不喜欢对方时 matched=false（counterpart 为空分支）', async () => {
    const db = createMockDb({
      users: {
        u1: { _id: 'u1', openid: 'o-me', role: 'normal' },
        u2: { _id: 'u2', openid: 'o-b', role: 'normal' },
      },
      profiles: {
        pB: { _id: 'pB', openid: 'o-b', basicInit: true, basic: { nickname: '乙' } },
      },
      interactions: {
        i2: { _id: 'i2', fromOpenid: 'o-b', targetOpenid: 'o-me', type: 'like', updatedAt: '2026-08-01T00:00:00Z' },
      },
    });
    const res = await getInteractionsByOpenid('o-me', 'like', db);
    expect(res.list).toMatchObject([{ profileId: 'pB', matched: false }]);
  });

  test('资料缺 basic 时昵称/头像/嘉宾号走空串兜底', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o-me' }, u2: { _id: 'u2', openid: 'o-c' } },
      profiles: { pC: { _id: 'pC', openid: 'o-c', basicInit: true } },
      view_logs: {
        l1: {
          _id: 'l1', targetOpenid: 'o-me', viewerOpenid: 'o-c',
          createdAt: '2026-08-01T00:00:00Z',
        },
      },
    });
    const res = await getInteractionsByOpenid('o-me', 'view', db);
    expect(res.list).toEqual([{
      profileId: 'pC', nickname: '', avatarFileID: '', avatarThumbFileID: '', guestNo: '',
      verified: false, matched: false, at: '2026-08-01T00:00:00Z',
    }]);
  });
});

describe('interact 边界', () => {
  test('我无资料且目标缺 basic：互配快照均能兜底（含用户 guestNo 回退与空串）', async () => {
    const db = createMockDb({
      users: {
        uA: { _id: 'uA', openid: 'o-a', guestNo: 'JA' },
        uC: { _id: 'uC', openid: 'o-c', guestNo: 'JC' },
      },
      profiles: { pC: { _id: 'pC', openid: 'o-c', basicInit: true } },
      interactions: {
        iRev: {
          _id: 'iRev', fromOpenid: 'o-c', targetOpenid: 'o-a', targetId: 'pA',
          type: 'like', createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z',
        },
      },
    });
    expect(await interactByOpenid('o-a', 'pC', 'like', db)).toEqual({ matched: true });
    const notes = (await db.collection('notifications').where({}).get()).data;
    const toMe = notes.find((n) => n.toOpenid === 'o-a');
    const toOther = notes.find((n) => n.toOpenid === 'o-c');
    expect(toMe.payload).toEqual({ nickname: '', guestNo: '', profileId: 'pC' });
    expect(toOther.payload).toEqual({ nickname: '', guestNo: 'JA', profileId: null });
  });

  test('我有资料但无 basic 且用户无 guestNo：通知快照 guestNo 最终回退空串', async () => {
    const db = createMockDb({
      users: {
        uD: { _id: 'uD', openid: 'o-d' },
        uB: { _id: 'uB', openid: 'o-b' },
      },
      profiles: {
        pD: { _id: 'pD', openid: 'o-d', basicInit: true },
        pB: { _id: 'pB', openid: 'o-b', basicInit: true, basic: { nickname: '乙', guestNo: 'JB' } },
      },
    });
    expect(await interactByOpenid('o-d', 'pB', 'like', db)).toEqual({ matched: false });
    const toOther = (await db.collection('notifications').where({ toOpenid: 'o-b' }).get()).data[0];
    expect(toOther.payload).toEqual({ nickname: '', guestNo: '', profileId: 'pD' });
  });
});

describe('report / 授权 / 认证边界', () => {
  test('report body 为 null 时按空对象校验 → invalid type', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o1' } } });
    expect(await reportByOpenid('o1', null, db)).toEqual({ error: 'invalid type' });
  });

  test('requestConsent owner 未完善资料 → not found', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o1' } },
      profiles: { pRaw: { _id: 'pRaw', openid: 'o-owner', basicInit: false } },
    });
    expect(await requestConsentByOpenid('o1', 'pRaw', 'all', db)).toEqual({ error: 'not found' });
  });

  test('requestConsent 申请人无资料且无 guestNo：通知快照空串/null 兜底', async () => {
    const db = createMockDb({
      users: {
        u1: { _id: 'u1', openid: 'o-c' },
        u2: { _id: 'u2', openid: 'o-owner' },
      },
      profiles: { pOwner: { _id: 'pOwner', openid: 'o-owner', basicInit: true } },
    });
    expect(await requestConsentByOpenid('o-c', 'pOwner', 'all', db)).toEqual({ status: 'pending' });
    const note = (await db.collection('notifications').where({ toOpenid: 'o-owner' }).get()).data[0];
    expect(note.payload).toEqual({
      consentId: note.payload.consentId,
      field: 'all', nickname: '', guestNo: '', profileId: null,
    });
  });

  test('respondConsent owner 无资料/资料缺 basic：通知快照分别回退空串与用户 guestNo', async () => {
    const dbA = createMockDb({
      users: {
        uReq: { _id: 'uReq', openid: 'o-req' },
        uOwner: { _id: 'uOwner', openid: 'o-owner' },
      },
      consents: {
        c1: { _id: 'c1', ownerOpenid: 'o-owner', requesterOpenid: 'o-req', field: 'all', status: 'pending' },
      },
    });
    expect(await respondConsentByOpenid(dbA, 'o-owner', 'c1', 'approve')).toEqual({ status: 'approved' });
    const noteA = (await dbA.collection('notifications').where({ toOpenid: 'o-req' }).get()).data[0];
    expect(noteA.payload).toEqual({
      field: 'all', status: 'approved', nickname: '', guestNo: '', profileId: null,
    });

    const dbB = createMockDb({
      users: {
        uReq: { _id: 'uReq', openid: 'o-req' },
        uOwner: { _id: 'uOwner', openid: 'o-owner', guestNo: 'JO' },
      },
      profiles: { pOwner: { _id: 'pOwner', openid: 'o-owner', basicInit: true } },
      consents: {
        c2: { _id: 'c2', ownerOpenid: 'o-owner', requesterOpenid: 'o-req', field: 'contact', status: 'pending' },
      },
    });
    expect(await respondConsentByOpenid(dbB, 'o-owner', 'c2', 'reject')).toEqual({ status: 'rejected' });
    const noteB = (await dbB.collection('notifications').where({ toOpenid: 'o-req' }).get()).data[0];
    expect(noteB.payload).toEqual({
      field: 'contact', status: 'rejected', nickname: '', guestNo: 'JO', profileId: 'pOwner',
    });
  });

  test('bindPhone：openapi 返回 null/缺 phoneNumber 均判无效验证码', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o1', phone: '' } } });
    for (const res of [null, {}, { phoneInfo: {} }]) {
      const openapi = { phonenumber: { getPhoneNumber: jest.fn(async () => res) } };
      expect(await bindPhoneByOpenid('o1', 'code', db, openapi)).toEqual({ error: 'phone code invalid' });
    }
  });

  test('submitVerification：materialFileIDs 缺省（undefined）按空数组校验', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o1' } } });
    expect(await submitVerificationByOpenid('o1', 'identity', undefined, db))
      .toEqual({ error: 'invalid materials' });
  });
});

describe('admin 边界', () => {
  test('listVerifications：用户无 guestNo、无资料、资料缺 basic 均兜底空串', async () => {
    const db = createMockDb({
      users: { uNo: { _id: 'uNo', openid: 'o-ng', role: 'normal' } },
      profiles: {
        pNoBasic: { _id: 'pNoBasic', openid: 'o-nb', basicInit: true },
        pEmptyBasic: { _id: 'pEmptyBasic', openid: 'o-eb', basicInit: true, basic: {} },
      },
      verifications: {
        v1: { _id: 'v1', userId: 'uNo', openid: 'o-ng', type: 'identity', status: 'pending', createdAt: '2026-01-01' },
        v2: { _id: 'v2', userId: 'uNo', openid: 'o-nb', type: 'identity', status: 'pending', createdAt: '2026-01-02' },
        v3: { _id: 'v3', userId: 'u-missing', openid: 'o-eb', type: 'education', status: 'pending', createdAt: '2026-01-03' },
      },
    });
    const res = await adminByOpenid('o-admin', { action: 'listVerifications' }, { ...db });
    // 直接调用 helper 无需管理员守卫，但 adminByOpenid 需要 users 里有管理员
    expect(res.error).toBe('login required');
    const adminDb = createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' }, uNo: { _id: 'uNo', openid: 'o-ng', role: 'normal' } },
      profiles: {
        pNoBasic: { _id: 'pNoBasic', openid: 'o-nb', basicInit: true },
        pEmptyBasic: { _id: 'pEmptyBasic', openid: 'o-eb', basicInit: true, basic: {} },
      },
      verifications: {
        v1: { _id: 'v1', userId: 'uNo', openid: 'o-ng', type: 'identity', status: 'pending', createdAt: '2026-01-01' },
        v2: { _id: 'v2', userId: 'uNo', openid: 'o-nb', type: 'identity', status: 'pending', createdAt: '2026-01-02' },
        v3: { _id: 'v3', userId: 'u-missing', openid: 'o-eb', type: 'education', status: 'pending', createdAt: '2026-01-03' },
      },
    });
    const list = (await adminByOpenid('o-admin', { action: 'listVerifications' }, adminDb)).list;
    expect(list.map((x) => [x._id, x.guestNo, x.nickname])).toEqual([
      ['v3', '', ''],
      ['v2', '', ''],
      ['v1', '', ''],
    ]);
  });

  test('reviewVerification：已含同类型认证时不重复 push', async () => {
    const db = createMockDb({
      users: {
        admin: { _id: 'admin', openid: 'o-admin', role: 'admin' },
        uV: { _id: 'uV', openid: 'o-v', role: 'normal', verifiedTypes: ['identity'] },
      },
      verifications: {
        v1: { _id: 'v1', userId: 'uV', openid: 'o-v', type: 'identity', status: 'pending' },
      },
    });
    expect(await adminByOpenid('o-admin', {
      action: 'reviewVerification', verificationId: 'v1', decision: 'approve',
    }, db)).toEqual({ status: 'approved' });
    const u = (await db.collection('users').doc('uV').get()).data;
    expect(u.role).toBe('verified');
    expect(u.verifiedTypes).toEqual(['identity']);
  });

  test('listGuests：无候选不发用户查询；候选缺 basic 过滤与映射均容错，未知角色回退 normal', async () => {
    expect(await adminByOpenid('o-admin', { action: 'listGuests' }, createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' } },
      profiles: {},
    }))).toEqual({ list: [] });

    const db = createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' } },
      profiles: { pBare: { _id: 'pBare', openid: 'o-bare', basicInit: true, createdAt: '2026-01-01' } },
    });
    expect(await adminByOpenid('o-admin', { action: 'listGuests', keyword: 'x' }, db)).toEqual({ list: [] });
    const all = await adminByOpenid('o-admin', { action: 'listGuests' }, db);
    expect(all.list).toEqual([{
      profileId: 'pBare', guestNo: '', nickname: '', listed: true,
      forceHidden: false, role: 'normal',
    }]);
  });

  test('setProfileFlags：listed/forceHidden 都未传时不写入并回显当前值', async () => {
    const db = createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' } },
      profiles: { p1: { _id: 'p1', openid: 'o1', basicInit: true, listed: true, forceHidden: false } },
    });
    expect(await adminByOpenid('o-admin', { action: 'setProfileFlags', profileId: 'p1' }, db))
      .toEqual({ profileId: 'p1', listed: true, forceHidden: false });
  });

  test('listReports：目标资料缺 basic 时昵称/编号兜底空串', async () => {
    const db = createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' } },
      profiles: { pBare: { _id: 'pBare', openid: 'o-bare', basicInit: true } },
      reports: {
        r1: { _id: 'r1', targetId: 'pBare', status: 'pending', createdAt: '2026-01-01' },
      },
    });
    const res = await adminByOpenid('o-admin', { action: 'listReports' }, db);
    expect(res.list[0].targetNickname).toBe('');
    expect(res.list[0].targetGuestNo).toBe('');
  });

  test('getConfig：配额非法回默认、groupQr 缺 fileID 回 null；handleReport 不存在返回 not found', async () => {
    const db = createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' } },
      config: {
        quotas: { _id: 'quotas', normal: -1, verified: 'bad' },
        groupQr: { _id: 'groupQr' },
      },
    });
    expect(await adminByOpenid('o-admin', { action: 'getConfig' }, db)).toEqual({
      quotas: { normal: 5, verified: 15 }, groupQrFileID: null,
    });
    expect(await adminByOpenid('o-admin', {
      action: 'handleReport', reportId: 'missing', handle: 'ignore',
    }, db)).toEqual({ error: 'not found' });
  });

  test('adminByOpenid 未传 event 按空对象走 invalid action', async () => {
    const db = createMockDb({
      users: { admin: { _id: 'admin', openid: 'o-admin', role: 'admin' } },
    });
    expect(await adminByOpenid('o-admin', null, db)).toEqual({ error: 'invalid action' });
  });
});

describe('setupDb isDocNotFound 边界', () => {
  function fakeDb(thrown) {
    let setPayload = null;
    const db = {
      collection: () => ({
        doc: () => ({
          get: async () => { throw thrown; },
          set: async ({ data }) => { setPayload = data; return { updated: 1 }; },
        }),
      }),
    };
    return { db, getPayload: () => setPayload };
  }

  test('抛 null / 非不存在错误时原样抛出（不误建默认配置）', async () => {
    let threw = false;
    let caught = 'unset';
    try {
      await seedQuotaConfig(fakeDb(null).db);
    } catch (e) {
      threw = true;
      caught = e;
    }
    expect(threw).toBe(true);
    expect(caught).toBeNull();

    const boom = { code: 'NOPE', message: 'boom' };
    await expect(seedQuotaConfig(fakeDb(boom).db)).rejects.toBe(boom);
  });

  test('错误 code/errMsg/message/普通字符串命中文档不存在时创建默认配额', async () => {
    const cases = [
      { code: 'DATABASE_DOCUMENT_NOT_EXIST' },
      { code: 'DOCUMENT_NOT_EXIST' },
      { errMsg: 'not found' },
      { message: 'DOCUMENT NOT FOUND' },
      'does not exist',
    ];
    for (const thrown of cases) {
      const { db, getPayload } = fakeDb(thrown);
      expect(await seedQuotaConfig(db)).toBe('created');
      expect(getPayload()).toEqual({ normal: 5, verified: 15 });
    }
  });
});
