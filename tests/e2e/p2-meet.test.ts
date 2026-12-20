/**
 * P2 遇见：浏览与配额 E2E —— 真实云函数全链路（App 级通道，遵守 e2e-test skill）
 * 覆盖：列表脱敏 VO / 筛选数据流 / 本人详情（隐私明文不占配额）/ 游客登录引导（模拟未登录响应，
 * 不真实删除当前测试账号/资料）/ 收尾登录态保持。
 * 前置：listProfiles、getProfileDetail、setupDb 已部署且 setupDb 已调用（beforeAll 幂等兜底）。
 * 文件内 wait/waitFor/callCloud 等 helper 与 p1-profile.test.ts 同款（该文件刻意不抽公共模块，
 * 保持每个 e2e 文件自包含可独跑；此处复制沿用同一约定）。
 */
import {
  getSharedSession,
  pageData,
  countSelector,
  runInApp,
  navTo,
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

function callCloud(mp: MiniProgram, name: string, data?: Record<string, unknown>): Promise<any> {
  return mp.evaluate(
    (n: string, d: Record<string, unknown> | undefined) =>
      new Promise((resolve) => {
        wx.cloud
          .callFunction({ name: n, data: d || {} })
          .then((r) => resolve(r.result))
          .catch((e) => resolve({ error: String((e && e.errMsg) || e) }));
      }),
    name,
    data
  );
}

describe('P2 遇见：浏览与配额 E2E（真实云函数）', () => {
  let session: ConnectedSession;
  let mp: MiniProgram;

  beforeAll(async () => {
    session = await getSharedSession();
    mp = session.miniProgram;
    // 幂等初始化（代替人工调 setupDb）：建 config/view_logs 集合 + 种子配额
    const setup = await callCloud(mp, 'setupDb', {});
    if (setup && setup.error) throw new Error('setupDb failed: ' + JSON.stringify(setup));
  }, 120000);

  it('遇见列表：清缓存冷启动后加载真实数据，列表项为脱敏 CardVO', async () => {
    await runInApp(mp, () => {
      wx.clearStorageSync();
      return true;
    });
    // reLaunch 重建 recommend 实例（复用 IDE 时旧实例 data 带残留值，见 skill 环境事实）
    await navTo(mp, '/pages/recommend/recommend');
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
    const list = await pageData<any[]>(mp, 'list');
    expect(Array.isArray(list)).toBe(true);
    for (const item of list) {
      expect(item.privacy).toBeUndefined();
      expect(item.openid).toBeUndefined();
      expect(item._id).toBeTruthy();
      expect(typeof item.verified).toBe('boolean');
    }
    expect(await pageData<boolean>(mp, 'loadError')).toBe(false); // P2 终审遗留：空列表平凡通过堵漏
  }, T);

  it('筛选数据流：onFilterChange 更新 filter 并按学历重查', async () => {
    // 组件内部交互由单测覆盖；e2e 驱动页面 handler 验证数据流（skill：交互走页面方法调用）
    await runInApp(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      page.onFilterChange({ detail: { filter: { educations: ['本科'] } } });
      return true;
    });
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
    expect(await pageData<any>(mp, 'filter')).toEqual({ educations: ['本科'] });
    const list = await pageData<any[]>(mp, 'list');
    expect(list.every((it) => it.about.education === '本科')).toBe(true);
  }, T);

  it('筛选面板渲染 TDesign 组件（t-check-tag 全量在位）', async () => {
    // App 级 evaluate 经页面 selectComponent 取组件实例展开面板（Page 级协议挂死）；
    // 跨自定义组件边界的选择器用 >>>（tags-edit 先例）
    const opened = await runInApp<boolean>(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      const panel = page.selectComponent('.recommend__filter');
      if (!panel || typeof panel.onToggle !== 'function') return false;
      if (!panel.data.expanded) panel.onToggle();
      return true;
    });
    expect(opened).toBe(true);
    // 注意：t-check-tag 内部渲染为 t-tag 节点（2026-08-19 探针实测），跨界选择器按 .t-tag 计
    await waitFor(async () =>
      (await countSelector(mp, '.recommend__filter >>> .t-tag')) >= 19 // 学历 5 + 婚姻 3 + 职业 11
    );
  }, T);

  it('本人详情：self 视角隐私明文、quota 为 null、verified 徽标数据在位', async () => {
    // 先确保登录与本人资料存在（真实环境可能被上一轮 deleteAccount 清掉）
    const login = await callCloud(mp, 'login', {});
    expect(login && login.user).toBeTruthy();
    let mine: any = await callCloud(mp, 'getMyProfile', {});
    if (!mine || !mine.profile) {
      await callCloud(mp, 'updateProfile', {
        patch: {
          basic: { nickname: 'E2E嘉宾', gender: '女', birthday: '1995-06-15' },
          privacy: { contact: { phone: '13800000000', wechat: 'e2e-wx' } },
        },
      });
      mine = await callCloud(mp, 'getMyProfile', {});
    }
    expect(mine && mine.profile && mine.profile._id).toBeTruthy();
    await navTo(mp, '/pages/profile-detail/profile-detail?id=' + mine.profile._id);
    await waitFor(async () => (await pageData<any>(mp, 'profile')) !== null);
    const d = await pageData<any>(mp);
    expect(d.self).toBe(true);
    expect(d.quota).toBeNull();
    expect(d.profile.privacy).toBeTruthy(); // 本人直看隐私
    // P2 终审遗留：privacy toTruthy 对 {} 平凡通过——断具体字段（兜底建档已带隐私值，
    // 既有 dogfood 资料可能无 contact，双分支兼容）
    if (d.profile.privacy.contact) {
      expect(typeof d.profile.privacy.contact.phone).toBe('string');
    }
    expect(d.profile.basic.nickname).toBeTruthy();
  }, T);

  it('游客详情：模拟未登录响应 → 登录引导（不破坏真实测试账号）', async () => {
    // 不能真实调用 deleteAccount：全量 E2E 会清掉当前登录的 admin/普通账号及其资料，
    // 角色适配因此失效。这里仅在 App 级临时替换 wx.cloud.callFunction，让
    // getProfileDetail 返回云函数真实的游客守卫响应（集成测试覆盖
    // {error:'login required'}），其余云调用透传；finally 恢复原函数。
    await runInApp(mp, () => {
      const cloud = wx.cloud;
      const g = getApp().globalData;
      g.__j4lOrigCallFunction = cloud.callFunction;
      cloud.callFunction = (opts) => {
        if (opts && opts.name === 'getProfileDetail') {
          return Promise.resolve({ result: { error: 'login required' } });
        }
        return g.__j4lOrigCallFunction.call(cloud, opts);
      };
      return true;
    });
    try {
      await navTo(mp, '/pages/profile-detail/profile-detail?id=whatever');
      await waitFor(async () => (await pageData<boolean>(mp, 'needLogin')) === true);
      expect(await pageData<boolean>(mp, 'needLogin')).toBe(true);
    } finally {
      await runInApp(mp, () => {
        const cloud = wx.cloud;
        const g = getApp().globalData;
        if (g.__j4lOrigCallFunction) {
          cloud.callFunction = g.__j4lOrigCallFunction;
          delete g.__j4lOrigCallFunction;
        }
        return true;
      });
    }
  }, T);

  it('收尾：登录态与账号未被游客用例破坏', async () => {
    const res = await callCloud(mp, 'login', {});
    expect(res && res.user && res.user.userId).toBeTruthy();
    expect(res.user.guestNo).toMatch(/^J\d{4}$/);
    expect(res.user.role).toBeTruthy();
  }, T);
});
