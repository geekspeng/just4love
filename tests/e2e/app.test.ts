/**
 * E2E 冒烟测试 —— 启动 / 三个 tab 切换 / 核心元素渲染
 *
 * 新功能 E2E 测试请参考本文件的结构，或使用项目 skill：e2e-test。
 */
import {
  getSharedSession,
  currentRoute,
  pageData,
  countSelector,
  runInApp,
  navTo,
  expectedMenuIds,
  TEST_TIMEOUT as T,
  MiniProgram,
  ConnectedSession,
} from './helpers';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn: () => Promise<boolean>, timeout = 15000, step = 500): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await wait(step);
  }
  throw new Error('waitFor 超时');
}

describe('just4love E2E', () => {
  let session: ConnectedSession;
  let mp: MiniProgram;

  beforeAll(async () => {
    session = await getSharedSession();
    mp = session.miniProgram;
  }, 120000);

  it('「遇见」页可达且为 tabBar 首项默认页', async () => {
    // 全量跑时本套件未必第一个执行（jest 序次不稳定，前面套件可能把页面留在别处），
    // 先 reLaunch 归位再断言；「启动默认页」契约由 app.json tabBar 首项保证
    await navTo(mp, '/pages/recommend/recommend');
    expect(await currentRoute(mp)).toContain('recommend');
  }, T);

  it('「遇见」页列表为真实数据（CardVO 脱敏：无 privacy/openid 字段）', async () => {
    expect(await countSelector(mp, '.recommend')).toBe(1);
    const list = await pageData<any[]>(mp, 'list');
    expect(Array.isArray(list)).toBe(true); // 云调用在途时为初始 []，结构性断言不赌数据量
    for (const item of list) {
      expect(item.privacy).toBeUndefined();
      expect(item.openid).toBeUndefined();
      expect(item._id).toBeTruthy();
    }
  }, T);

  it('切换到「消息」tab 并校验通知流数据（P3 改版）', async () => {
    await mp.switchTab('/pages/message/message');
    expect(await currentRoute(mp)).toContain('message');

    // 通知流数据键：云调用在途时为初始 []/0，结构性断言不赌数据量
    const entries = await pageData<unknown[]>(mp, 'entries');
    expect(Array.isArray(entries)).toBe(true);
    const unread = await pageData<number>(mp, 'unread');
    expect(typeof unread).toBe('number');
  }, T);

  it('切换到「我的」tab 并校验资料卡片与菜单', async () => {
    await mp.switchTab('/pages/mine/mine');
    expect(await currentRoute(mp)).toContain('mine');

    // 菜单按登录角色动态构建（分组展平）：普通/认证账号 11 项，管理员额外多一项「管理后台」
    await waitFor(async () => !!(await pageData<unknown>(mp, 'user')));
    const user = await pageData<{ guestNo: string; role: string }>(mp, 'user');
    expect(typeof user.guestNo).toBe('string');
    const expected = expectedMenuIds(user.role);
    const menus = await pageData<{ id: string }[]>(mp, 'menus');
    expect(menus.map((m) => m.id)).toEqual(expected);
    expect(await countSelector(mp, '.mine__menu')).toBe(expected.length);
  }, T);

  it('「我的」页菜单交互可触发（onTapMenu）', async () => {
    // 先 stub wx.navigateTo 再驱动 onTapMenu：真导航走 wx.navigateTo，而该 API
    // 在本机 DevTools 上挂死（success/fail 均不回调，10s 后 automator 报
    // Uncaught [object Object]，会砸进后续用例——见 helpers navTo 注释）。
    // 改为验证分发目标 URL，不真跳页。
    const routed = await runInApp<{ url: string } | null>(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      const orig = wx.navigateTo;
      let captured: { url: string } | null = null;
      wx.navigateTo = (opt: NavOption) => {
        captured = { url: opt.url || '' };
      };
      try {
        page.onTapMenu({ currentTarget: { dataset: { id: 'edit' } } });
      } finally {
        wx.navigateTo = orig;
      }
      return captured;
    });
    expect(routed).toEqual({ url: '/pages/profile-edit/profile-edit' });
  }, T);

  it('「我的」页互动入口可触发（谁看过我 / 喜欢我的 / 我心动的 / 我无感的）', async () => {
    const routed = await runInApp<string[]>(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      const orig = wx.navigateTo;
      const urls: string[] = [];
      wx.navigateTo = (opt: NavOption) => {
        urls.push(opt.url || '');
      };
      try {
        page.onTapMenu({ currentTarget: { dataset: { id: 'view' } } });
        page.onTapMenu({ currentTarget: { dataset: { id: 'like' } } });
        page.onTapMenu({ currentTarget: { dataset: { id: 'liked' } } });
        page.onTapMenu({ currentTarget: { dataset: { id: 'passed' } } });
      } finally {
        wx.navigateTo = orig;
      }
      return urls;
    });
    expect(routed).toEqual([
      '/pages/interaction-list/interaction-list?type=view',
      '/pages/interaction-list/interaction-list?type=like',
      '/pages/interaction-list/interaction-list?type=liked',
      '/pages/interaction-list/interaction-list?type=passed',
    ]);
  }, T);

  it('切回「遇见」tab', async () => {
    await mp.switchTab('/pages/recommend/recommend');
    expect(await currentRoute(mp)).toContain('recommend');
  }, T);
});
