/**
 * 消息页 E2E 测试 —— P3 改版后为系统通知流（entries/unread/loading），
 * 断言数据结构与互动入口迁移（原顶部入口已迁入「我的」页「互动」分组）；
 * 不再有 P2 前的 mock 会话（sessions/小鱼）。
 */
import {
  getSharedSession,
  currentRoute,
  pageData,
  countSelector,
  runInApp,
  TEST_TIMEOUT as T,
  MiniProgram,
  ConnectedSession,
} from './helpers';

describe('消息页 E2E', () => {
  let session: ConnectedSession;
  let mp: MiniProgram;

  beforeAll(async () => {
    session = await getSharedSession();
    mp = session.miniProgram;
  }, 120000);

  it('进入消息页', async () => {
    await mp.switchTab('/pages/message/message');
    expect(await currentRoute(mp)).toContain('message');
  }, T);

  it('通知流数据结构符合预期（entries/unread）', async () => {
    // 真实云函数链路，条目数取决于账号通知，做结构性断言不赌数据量
    const entries = await pageData<unknown[]>(mp, 'entries');
    expect(Array.isArray(entries)).toBe(true);
    const unread = await pageData<number>(mp, 'unread');
    expect(typeof unread).toBe('number');
  }, T);

  it('互动入口已迁移：「消息」页不再展示谁看过我/喜欢我的', async () => {
    expect(await countSelector(mp, '.message__entries')).toBe(0);
    const stillHasHandler = await runInApp<boolean>(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      return typeof (page as unknown as { onOpenInteractions?: unknown }).onOpenInteractions === 'function';
    });
    expect(stillHasHandler).toBe(false);
  }, T);
});
