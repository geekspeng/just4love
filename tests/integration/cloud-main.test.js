// tests/integration/cloud-main.test.js —— 22 个云函数 exports.main 入口、getDb 与异常兜底
const { createMockDb } = require('../helpers/mock-db.js');

const mockState = {
  db: null,
  openid: 'openid-a',
  contextThrows: false,
  initCalls: 0,
  openapi: null,
  ai: null,
};

jest.mock('wx-server-sdk', () => ({
  DYNAMIC_CURRENT_ENV: 'test-env',
  init: jest.fn(() => { mockState.initCalls += 1; }),
  database: jest.fn(() => mockState.db),
  getWXContext: jest.fn(() => {
    if (mockState.contextThrows) throw new Error('context unavailable');
    return { OPENID: mockState.openid };
  }),
  get openapi() { return mockState.openapi; },
  ai: jest.fn(() => mockState.ai),
}), { virtual: true });

const MAIN_FUNCS = [
  'admin', 'bindPhone', 'deleteAccount', 'getDna', 'getGroupQr',
  'getInteractions', 'getMyProfile', 'getMyVerifications', 'getNotifications',
  'getProfileDetail', 'interact', 'listProfiles', 'login', 'markRead',
  'precomputeRecommendations', 'report', 'requestConsent', 'respondConsent', 'submitDna',
  'submitVerification', 'updateProfile',
];

function seededDb() {
  const db = createMockDb({
    users: {
      u1: { _id: 'u1', openid: 'openid-a', phone: '', role: 'normal', guestNo: 'J0001', verifiedTypes: [] },
      u2: { _id: 'u2', openid: 'openid-b', phone: '', role: 'verified', guestNo: 'J0002', verifiedTypes: ['identity'] },
      u3: { _id: 'u3', openid: 'openid-admin', phone: '', role: 'admin', guestNo: 'J0003', verifiedTypes: [] },
      u4: { _id: 'u4', openid: 'openid-del', phone: '', role: 'normal', guestNo: 'J0004', verifiedTypes: [] },
    },
    profiles: {
      p1: {
        _id: 'p1', openid: 'openid-a', userId: 'u1', basicInit: true,
        basic: { nickname: '甲', gender: '男', guestNo: 'J0001' },
        about: {}, privacy: {}, tags: {}, album: [], stories: [],
      },
      p2: {
        _id: 'p2', openid: 'openid-b', userId: 'u2', basicInit: true,
        basic: { nickname: '乙', gender: '女', guestNo: 'J0002' },
        about: {}, privacy: {}, tags: {}, album: [], stories: [],
      },
    },
    config: {
      dnaQuestions: {
        _id: 'dnaQuestions', version: 2,
        levels: [{ key: 'basic', title: '初级', intro: '', questions: [] }],
      },
      groupQr: { _id: 'groupQr', fileID: 'cloud://qr.png' },
      quotas: { _id: 'quotas', normal: 5, verified: 15 },
    },
    notifications: {
      n1: { _id: 'n1', toOpenid: 'openid-a', type: 'like', payload: {}, read: false, createdAt: '2026-01-01T00:00:00.000Z' },
    },
    consents: {},
    interactions: {},
    verifications: {},
    reports: {},
  });
  db.createCollection = jest.fn(async () => ({ ok: true }));
  return db;
}

beforeEach(() => {
  mockState.db = seededDb();
  mockState.openid = 'openid-a';
  mockState.contextThrows = false;
  mockState.initCalls = 0;
  mockState.openapi = {
    phonenumber: {
      getPhoneNumber: jest.fn(async () => ({ phoneInfo: { phoneNumber: '13800000000' } })),
    },
  };
  mockState.ai = {
    createModel: jest.fn(() => ({
      generateText: jest.fn(async (req) => {
        const payload = JSON.parse(req.messages[1].content);
        return {
          text: JSON.stringify({
            items: payload.candidates.map((c, i) => ({ idx: i, score: 82, reason: '云函数入口测试' })),
          }),
        };
      }),
    })),
  };
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

const CASES = {
  admin: { openid: 'openid-admin', event: { action: 'getConfig' } },
  bindPhone: { event: { code: 'code-1' } },
  deleteAccount: { openid: 'openid-del' },
  getDna: {},
  getGroupQr: {},
  getInteractions: { event: { type: 'view' } },
  getMyProfile: {},
  getMyVerifications: {},
  getNotifications: {},
  getProfileDetail: { event: { profileId: 'p2' } },
  interact: { event: { targetProfileId: 'p2', type: 'pass' } },
  listProfiles: { event: { filter: {}, page: 1, pageSize: 10 } },
  login: { openid: 'openid-new' },
  markRead: { event: { all: true } },
  precomputeRecommendations: { openid: '', event: { Type: 'Timer' } },
  report: { event: { targetId: 'p2', type: '骚扰', description: '测试举报' } },
  requestConsent: { event: { ownerProfileId: 'p2', field: 'all' } },
  respondConsent: { event: { consentId: 'missing', action: 'invalid' } },
  submitDna: { event: { levelKey: 'invalid', answers: [] } },
  submitVerification: { event: { type: 'identity', materialFileIDs: ['cloud://m1'] } },
  updateProfile: { event: { patch: { basic: { nickname: '新昵称' } } } },
};

describe('云函数 exports.main 入口', () => {
  test.each(MAIN_FUNCS)('%s：正常调用走通并缓存数据库连接', async (name) => {
    const fn = require(`../../cloudfunctions/${name}/index.js`);
    const c = CASES[name];
    if ('openid' in c) mockState.openid = c.openid;
    const res = await fn.main(c.event);
    expect(res).toBeDefined();
    const callsAfterFirst = mockState.initCalls;
    await fn.main(c.event);
    // main 每次都会 cloud.init；getDb 首次初始化后复用缓存，不再额外 init
    expect(mockState.initCalls).toBe(callsAfterFirst + 1);
  });

  test.each(MAIN_FUNCS)('%s：SDK 上下文异常被兜底为 internal error', async (name) => {
    const fn = require(`../../cloudfunctions/${name}/index.js`);
    mockState.contextThrows = true;
    const res = await fn.main(CASES[name].event);
    expect(res).toEqual({ error: 'internal error' });
  });

  test.each(MAIN_FUNCS)('%s：未传 event 时按空对象兜底而非崩溃', async (name) => {
    const fn = require(`../../cloudfunctions/${name}/index.js`);
    const c = CASES[name];
    if ('openid' in c) mockState.openid = c.openid;
    const res = await fn.main();
    expect(res).toBeDefined();
    expect(res).not.toEqual({ error: 'internal error' });
  });

  test('setupDb.main：正常创建集合、种子配置与探测查询', async () => {
    const fn = require('../../cloudfunctions/setupDb/index.js');
    const db = mockState.db;
    const res = await fn.main();
    expect(res.users).toBe('created');
    expect(res.quotas).toBe('exists');
    expect(res.dnaQuestions).toBe('exists');
    expect(res.usersQuery).toBe('ok:0');
    expect(db.createCollection).toHaveBeenCalledTimes(12);
  });

  test('setupDb.main：集合创建/查询失败回传错误信息并覆盖错误字段分支', async () => {
    const fn = require('../../cloudfunctions/setupDb/index.js');
    const db = seededDb();
    let i = 0;
    db.createCollection = jest.fn(async () => {
      i += 1;
      if (i === 1) throw { errMsg: 'exists-err' };
      if (i === 2) throw { message: 'msg-error' };
      if (i === 3) throw 'plain-error';
      return { ok: true };
    });
    const origCollection = db.collection;
    db.collection = (name) => {
      if (name === 'users') {
        return {
          where: () => ({ get: async () => { throw { message: 'query-msg' }; } }),
        };
      }
      return origCollection(name);
    };
    db.collection.bind(db);
    mockState.db = db;
    const res = await fn.main();
    expect(res.users).toBe('exists-err');
    expect(res.counters).toBe('msg-error');
    expect(res.profiles).toBe('plain-error');
    expect(res.usersQuery).toBe('query-msg');
  });

  test('setupDb.main：探测查询抛出普通字符串时回退原值', async () => {
    const fn = require('../../cloudfunctions/setupDb/index.js');
    const db = seededDb();
    const origCollection = db.collection;
    db.collection = (name) => {
      if (name === 'users') {
        return {
          where: () => ({ get: async () => { throw 'plain-query'; } }),
        };
      }
      return origCollection(name);
    };
    db.collection.bind(db);
    mockState.db = db;
    const res = await fn.main();
    expect(res.usersQuery).toBe('plain-query');
  });

  test('precomputeRecommendations：客户端带 OPENID 直调返回 forbidden，不触发模型', async () => {
    const fn = require('../../cloudfunctions/precomputeRecommendations/index.js');
    mockState.openid = 'openid-a';
    mockState.ai.createModel.mockClear();
    const res = await fn.main({});
    expect(res).toEqual({ error: 'forbidden' });
    expect(mockState.ai.createModel).not.toHaveBeenCalled();
  });

  test('precomputeRecommendations：定时触发可按 event.model 切换模型', async () => {
    const fn = require('../../cloudfunctions/precomputeRecommendations/index.js');
    mockState.openid = '';
    const res = await fn.main({ model: 'deepseek-v4.1-flash' });
    expect(res.error).toBeUndefined();
    expect(mockState.ai.createModel).toHaveBeenCalledWith('cloudbase');
    expect(res.updated).toBeGreaterThan(0);
  });
});