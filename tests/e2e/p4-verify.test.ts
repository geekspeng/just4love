/**
 * P4 认证与管理 E2E —— 真实云函数（App 级通道，遵守 e2e-test skill）
 * 测试号可能是普通/认证账号或管理员，角色相关断言按登录返回的实际 role 分支：
 *   - admin 云函数：非 admin 任意 action → forbidden；admin 可达（getConfig 正常返回）
 *   - 管理页直链：非 admin 渲染无权限空态；admin 正常加载后台数据
 *   - 群码页：未认证（normal）引导态 + 云函数 forbidden；verified/admin 可正常拉取
 *   - mine 菜单：普通 11 项、admin 在认证与服务组多「管理后台」
 * 管理写操作闭环（审核→升级→配额联动、举报处置、嘉宾 flags、配额保存）仍由集成测试
 * （mock 任意 openid/role）全覆盖，避免 E2E 改动真实运营数据。
 * 会话走 helpers.getSharedSession() 全程共享（一次建立/一次关闭，teardown 统一收口）；本文件用例仍可单独指定运行。
 */
import {
  getSharedSession, pageData, runInApp, navTo,
  VALID_ROLES, expectedMenuIds, isVerifiedRole,
  TEST_TIMEOUT as T, MiniProgram, ConnectedSession,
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

function drivePage(m: MiniProgram, method: string, event: Record<string, unknown>): Promise<boolean> {
  return m.evaluate(
    (mm: string, ev: Record<string, unknown>) => {
      getCurrentPages().slice(-1)[0][mm](ev);
      return true;
    },
    method,
    event
  );
}

describe('P4 认证与管理 E2E（真实云函数）', () => {
  let session: ConnectedSession;
  let mp: MiniProgram;
  let currentRole = '';

  beforeAll(async () => {
    session = await getSharedSession();
    mp = session.miniProgram;
    const setup = await callCloud(mp, 'setupDb', {});
    if (setup && setup.error) throw new Error('setupDb failed: ' + JSON.stringify(setup));
    const login = await callCloud(mp, 'login', {});
    expect(login && login.user).toBeTruthy();
    currentRole = login.user.role;
    expect(VALID_ROLES).toContain(currentRole);
  }, 120000);

  it('认证页：三类卡片加载（初始 none）；未选图提交被前端拦截不落库', async () => {
    await navTo(mp, '/pages/verification/verification');
    await waitFor(async () => (await pageData<any[]>(mp, 'items')).length === 3);
    const items = await pageData<any[]>(mp, 'items');
    expect(items.map((i) => i.type)).toEqual(['identity', 'education', 'career']);
    expect(items.every((i) => i.status === 'none' || i.status === 'pending' || i.status === 'approved')).toBe(true);
    // 未选图直接提交 → 前端 toast 拦截，不落库
    const before = await callCloud(mp, 'getMyVerifications');
    const submittedBefore = before.list.filter((v: { status: string }) => v.status !== 'none').length;
    const idx = before.list.findIndex((v: { status: string }) => v.status === 'none');
    if (idx >= 0) {
      await drivePage(mp, 'onSubmit', { currentTarget: { dataset: { idx } } });
      const after = await callCloud(mp, 'getMyVerifications');
      expect(after.list.filter((v: { status: string }) => v.status !== 'none')).toHaveLength(submittedBefore);
    }
  }, T);

  it('认证状态机（直连云函数）：提交 career → pending；重复提交幂等 unchanged', async () => {
    const first = await callCloud(mp, 'submitVerification', {
      type: 'career',
      materialFileIDs: ['cloud://e2e-career-1.jpg'],
    });
    expect(first.status).toBe('pending');
    const again = await callCloud(mp, 'submitVerification', {
      type: 'career',
      materialFileIDs: ['cloud://e2e-career-1.jpg'],
    });
    expect(again.unchanged).toBe(true);
  }, T);

  it('认证页重进：pending 项展示「审核中」且隐藏提交入口', async () => {
    await navTo(mp, '/pages/verification/verification');
    await waitFor(async () => (await pageData<any[]>(mp, 'items')).length === 3);
    const items = await pageData<any[]>(mp, 'items');
    const career = items.find((i) => i.type === 'career');
    expect(career.status).toBe('pending');
    expect(career.editable).toBe(false);
    expect(career.statusText).toBe('审核中');
  }, T);

  it('admin 云函数守卫：非 admin 任意 action → forbidden；admin 可达', async () => {
    const cfg = await callCloud(mp, 'admin', { action: 'getConfig' });
    const review = await callCloud(mp, 'admin', { action: 'reviewVerification', verificationId: 'nonexistent', decision: 'approve' });
    if (currentRole === 'admin') {
      expect(cfg.error).toBeUndefined();
      expect(typeof cfg.quotas.normal).toBe('number');
      expect(typeof cfg.quotas.verified).toBe('number');
      // 守卫已放行并进入 handler：不存在的申请返回 not found（不产生写操作）
      expect(review.error).toBe('not found');
    } else {
      expect(cfg.error).toBe('forbidden');
      expect(review.error).toBe('forbidden');
    }
  }, T);

  it('管理页直链：非 admin 无权限空态；admin 正常加载后台', async () => {
    await navTo(mp, '/pages/admin/admin');
    if (currentRole === 'admin') {
      // 前一用例已提交 career 认证 → admin 加载审核列表后非空，作为 init 成功的完成信号
      await waitFor(async () => {
        const list = await pageData<unknown[]>(mp, 'verifications');
        return Array.isArray(list) && list.length > 0;
      });
      const d = await pageData<{
        forbidden: boolean;
        tabs: { id: string }[];
        quotas: { normal: number; verified: number };
      }>(mp);
      expect(d.forbidden).toBe(false);
      expect(d.tabs.map((t) => t.id)).toEqual(['verifications', 'reports', 'guests', 'config']);
      expect(typeof d.quotas.normal).toBe('number');
      expect(typeof d.quotas.verified).toBe('number');
    } else {
      await waitFor(async () => (await pageData<boolean>(mp, 'forbidden')) === true);
      expect(await pageData<boolean>(mp, 'forbidden')).toBe(true);
    }
  }, T);

  it('群码页：未认证引导态 + 云函数 forbidden；认证/admin 正常拉取', async () => {
    const cloud = await callCloud(mp, 'getGroupQr');
    if (isVerifiedRole(currentRole)) {
      expect(cloud.error).toBeUndefined();
      expect(cloud.fileID === null || typeof cloud.fileID === 'string').toBe(true);
      await navTo(mp, '/pages/group-qrcode/group-qrcode');
      await waitFor(async () => (await pageData<boolean>(mp, 'verified')) === true);
      await waitFor(async () => {
        const cur = await pageData<{ verified: boolean; loading: boolean; qrFileID: string | null }>(mp);
        return cur.verified === true && cur.loading === false && cur.qrFileID === (cloud.fileID || null);
      });
      const d = await pageData<{ verified: boolean; qrFileID: string | null }>(mp);
      expect(d.verified).toBe(true);
      expect(d.qrFileID).toBe(cloud.fileID || null);
    } else {
      expect(cloud.error).toBe('forbidden');
      await navTo(mp, '/pages/group-qrcode/group-qrcode');
      await waitFor(async () => (await pageData<boolean>(mp, 'verified')) === false);
      const d = await pageData<{ verified: boolean; qrFileID: null }>(mp);
      expect(d.verified).toBe(false);
      expect(d.qrFileID).toBe(null);
    }
  }, T);

  it('mine 菜单角色化：认证/群入口在位，管理后台仅 admin 出现', async () => {
    await mp.switchTab('/pages/mine/mine');
    await waitFor(async () => !!(await pageData<unknown>(mp, 'user')));
    const menus = await pageData<{ id: string }[]>(mp, 'menus');
    expect(menus.map((m) => m.id)).toEqual(expectedMenuIds(currentRole));
    const pageUser = await pageData<{ role: string }>(mp, 'user');
    expect(pageUser.role).toBe(currentRole);
    // 缓存登录态与当前角色一致（页面 data 层断言，等价 UI 按角色展示）
    const user = await runInApp<{ role: string }>(mp, () => wx.getStorageSync('j4l_user'));
    expect(user.role).toBe(currentRole);
  }, T);
});
