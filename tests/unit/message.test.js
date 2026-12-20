// tests/unit/message.test.js —— 消息页通知文案契约（fieldText / entryText 经 loadList 公共路径验证）
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');

let pageConfig;

beforeAll(() => {
  global.Page = (cfg) => { pageConfig = cfg; };
  global.wx = {
    setTabBarBadge: jest.fn(),
    removeTabBarBadge: jest.fn(),
  };
  jest.isolateModules(() => {
    require('../../miniprogram/pages/message/message.js');
  });
});

function makeCtx() {
  return {
    data: Object.assign({}, pageConfig.data),
    setData(patch) { Object.assign(this.data, patch); },
    syncBadge: jest.fn(),
  };
}

async function textsFor(list) {
  callFunction.mockResolvedValueOnce({ list, unread: 0 });
  const ctx = makeCtx();
  await pageConfig.loadList.call(ctx);
  return ctx.data.entries.map((e) => e.text);
}

describe('pages/message 通知文案', () => {
  test('授权/结果字段文案：统一 all → 隐私信息，兼容旧 field 与兜底', async () => {
    const texts = await textsFor([
      { _id: '1', type: 'consent_request', payload: { field: 'all', nickname: '小鱼' }, read: false },
      { _id: '2', type: 'consent_result', payload: { field: 'all', status: 'approved' }, read: false },
      { _id: '3', type: 'consent_request', payload: { field: 'dna', nickname: '小鱼' }, read: false },
      { _id: '4', type: 'consent_request', payload: { field: 'contact', nickname: '小鱼' }, read: false },
      { _id: '5', type: 'consent_result', payload: { field: 'asset', status: 'revoked' }, read: false },
    ]);
    expect(texts).toEqual([
      '小鱼 申请查看你的隐私信息（联系方式、资产信息与恋爱 DNA 分析结果）',
      '你的隐私信息申请：已同意，对方现在可查看',
      '小鱼 申请查看你的恋爱 DNA 分析结果',
      '小鱼 申请查看你的联系方式',
      '你的资产信息申请：已撤销',
    ]);
  });

  test('其他通知类型与兜底文案（昵称缺省回退嘉宾编号）', async () => {
    const texts = await textsFor([
      { _id: '1', type: 'like', payload: { guestNo: 'J0002' }, read: false },
      { _id: '2', type: 'match', payload: { nickname: '小鱼' }, read: false },
      { _id: '3', type: 'unknown', payload: {}, read: false },
    ]);
    expect(texts).toEqual([
      'J0002 对你心动了',
      '与 小鱼 匹配成功！可申请查看联系方式',
      '收到一条新消息',
    ]);
  });
});

describe('pages/message 通知图标', () => {
  test('不同通知类型映射到 TDesign 图标', async () => {
    async function iconsFor(list) {
      callFunction.mockResolvedValueOnce({ list, unread: 0 });
      const ctx = makeCtx();
      await pageConfig.loadList.call(ctx);
      return ctx.data.entries.map((e) => e.icon);
    }
    const icons = await iconsFor([
      { _id: '1', type: 'like', payload: {}, read: false },
      { _id: '2', type: 'view', payload: {}, read: false },
      { _id: '3', type: 'match', payload: {}, read: false },
      { _id: '4', type: 'consent_request', payload: {}, read: false },
      { _id: '5', type: 'consent_result', payload: {}, read: false },
      { _id: '6', type: 'unknown', payload: {}, read: false },
    ]);
    expect(icons).toEqual(['heart-filled', 'browse', 'heart', 'lock-on', 'check-circle', 'chat-message']);
  });
});
