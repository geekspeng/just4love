/**
 * E2E 测试共享基础设施 —— wechatide 官方自动化通道
 *
 * 【通道迁移背景 2026-08-22】IDE 2.02.2608040 上 `cli auto`（miniprogram-automator 的
 * 唯一通道）拉起的自动化实例不绑定 appid（运行时自报空串）→ wx.cloud.callFunction 全灭
 * （"appid missing"）；而 wechatide 服务窗口运行时 appid/云正常（实测 setupDb 直调成功）。
 * 故断言原语改经 `wechatide -c Claude automation_*` CLI 驱动，测试用例代码零改动。
 *
 * 【通道约束不变】本机 DevTools 的 Page 级协议挂死，只能走 App 级 evaluate：
 *   - 可用：evaluate 内的 getCurrentPages / wx.createSelectorQuery / wx.* 全量 API
 *   - 禁用：page.$() / page.data() / element.tap() 等 Page 级渲染协议（见 .claude/skills/e2e-test）
 *
 * 【IDE 生命周期】窗口由 getSharedSession 经 open_project_window 打开/复用（全程一个），
 * IDE 退出由 jest globalTeardown（teardown.js 的 cli quit）统一做一次——勿在测试文件
 * 的 afterAll 里关窗口/退 IDE。
 */
import { execFile } from 'child_process';
import config from '../e2e.config';

const CLIENT_NAME = 'Claude';

/** wechatide CLI 调用：跳过 "[wechatide] skill-call:" 前缀行，解析 JSON 结果体 */
function runWechatide(tool: string, args: string[] = []): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    execFile(
      'wechatide',
      ['-c', CLIENT_NAME, tool, '--project', config.projectPath, ...args],
      { timeout: 30000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const text = String(stdout || '');
        const start = text.indexOf('{');
        if (start < 0) {
          reject(new Error(`wechatide ${tool} 无 JSON 输出：${text.slice(0, 200)} ${String(stderr || '').slice(0, 200)}`));
          return;
        }
        try {
          const j = JSON.parse(text.slice(start));
          if (j.ok === false) {
            reject(new Error(`wechatide ${tool} 返回失败：${JSON.stringify(j).slice(0, 300)}`));
            return;
          }
          resolve(j);
        } catch (e) {
          reject(new Error(`wechatide ${tool} 输出解析失败：${String(e).slice(0, 120)}`));
        }
      }
    );
  });
}

/** 从 CLI 返回 JSON 中取 result.result.result（automation_* 的业务载荷） */
function payloadOf(j: Record<string, unknown>): unknown {
  const r1 = j.result as Record<string, unknown> | undefined;
  const r2 = r1 && (r1.result as Record<string, unknown> | undefined);
  return r2 && r2.result;
}

/**
 * 在小程序运行时执行函数并取回返回值（App 级 evaluate，全通道核心）。
 * fn 的返回值须可序列化；返回 Promise 会被等待（云调用即此路径）。
 * 注意：evaluate 内勿挂长 Promise（冷云调用可达 15s+，超出桥超时会楔死后续调用，
 * 2026-08-22 实测）——长等待拆成多次短 evaluate 轮询（见 warmCloud）。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function evaluateOnce<R = unknown>(fn: (...a: any[]) => unknown, args: unknown[] = []): Promise<R> {
  // 注意：wechatide CLI 的 --args 选项已弃用（实测 2026-08-23 返回
  // "unsupported argument: -a/--args" / reason=deprecated_args），args 必须手工内嵌。
  const source =
    `function () { const __args = JSON.parse(${JSON.stringify(JSON.stringify(args))}); ` +
    `return (${fn.toString()}).apply(null, __args); }`;
  const j = await runWechatide('automation_evaluate', ['--fn-source', source]);
  const r = payloadOf(j);
  // CLI 对返回值可能再包一层 JSON 字符串（字符串型结果原样返回）
  if (typeof r === 'string') {
    try {
      return JSON.parse(r) as R;
    } catch {
      return r as unknown as R;
    }
  }
  return r as R;
}

/** 掉线类错误判据：IDE 窗口/自动化桥被终止，runtime 映射随之丢失 */
function isRuntimeGone(e: unknown): boolean {
  const s = String(e);
  return s.includes('"message":"terminated"') || s.includes('cant find runtimeid');
}

let recoveryPromise: Promise<void> | null = null;

/** 掉线自愈：重开项目窗口并等运行时就绪（并发调用合并为一次） */
function ensureWindowReady(): Promise<void> {
  if (!recoveryPromise) {
    recoveryPromise = (async () => {
      await runWechatide('open_project_window', ['--window-mode', 'liteMode']);
      await waitRuntimeReady();
    })().finally(() => { recoveryPromise = null; });
  }
  return recoveryPromise;
}

/**
 * 带重试的 evaluate：
 *   - 桥被终止 / runtime 丢失（terminated / cant find runtimeid）→ 重开窗口+等就绪后重试一次；
 *     长跑中 IDE 窗口偶发被终止，不自愈会让该套件后续用例全部连锁失败（实测）。
 *   - 「timeout waiting for automator response」→ 退避 2s 重试一次（瞬时抖动）。
 *   恢复流程内部（waitRuntimeReady 的轮询）再遇掉线则直接抛出，避免自我 await 死锁。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function evaluateFn<R = unknown>(fn: (...a: any[]) => unknown, args: unknown[] = []): Promise<R> {
  try {
    return await evaluateOnce<R>(fn, args);
  } catch (e) {
    if (isRuntimeGone(e)) {
      if (recoveryPromise) throw e; // 恢复进行中再掉线：交给恢复流程的调用方处理
      await ensureWindowReady();
      return evaluateOnce<R>(fn, args);
    }
    if (String(e).includes('timeout waiting for automator response')) {
      await new Promise((r) => setTimeout(r, 2000));
      return evaluateOnce<R>(fn, args);
    }
    throw e;
  }
}

/**
 * 等待首屏页面真正挂载：新开窗口后小程序有一段编译期，此期间 1+1 探针可能已响应、
 * 但业务 evaluate 会撞「timeout waiting for automator response」（2026-08-22 实测，
 * 表现为偶发全红）。页面栈非空才是运行时就绪的可靠标志（≤30s）。
 */
async function waitRuntimeReady(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    const route = await evaluateFn<string>(() => {
      const p = getCurrentPages().slice(-1)[0];
      return p ? p.route : '';
    });
    if (route) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('运行时就绪等待超时（页面栈 30s 未挂载）');
}

/**
 * 云预热：冷启动窗口的首轮云调用是容器冷启动（15s+），测试内 waitFor 窗口会超时。
 * 做法：触发一次只读云调用，success 回调把完成时刻写进 globalData；随后用**纯同步**的
 * 短 evaluate 轮询该标志——绝不把带竞争/在途 Promise 的 evaluate 留在桥上（在途调用
 * 会让后续 evaluate 撞「timeout waiting for automator response」，且一次超时会楔死
 * 整个桥，2026-08-22 实测级联全红）。
 */
async function warmCloud(): Promise<void> {
  await evaluateFn<string>(() => {
    const app = getApp();
    app.globalData.__j4lWarmAt = 0;
    wx.cloud.callFunction({
      name: 'getMyProfile',
      data: {},
      success: () => { app.globalData.__j4lWarmAt = Date.now(); },
      fail: () => { app.globalData.__j4lWarmAt = -1; },
    });
    return 'fired';
  });
  for (let i = 0; i < 15; i += 1) {
    const v = await evaluateFn<number>(() => getApp().globalData.__j4lWarmAt || 0);
    if (v > 0) { console.log(`[e2e] 云预热完成（第 ${i + 1} 次轮询）`); return; }
    if (v === -1) throw new Error('云预热失败：callFunction fail（检查云环境/登录态）');
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('云预热超时（15s 未热）');
}

// ---- 角色相关断言辅助（同一套 E2E 需同时兼容 admin 与普通/认证账号）----

/** 合法用户角色（normal=普通，verified=认证用户，admin=管理员） */
export const VALID_ROLES = ['normal', 'verified', 'admin'];

/** 「我的」页菜单 id（分组展平）：普通/认证用户 13 项，管理员在认证与服务组追加「管理后台」共 14 项 */
export const NORMAL_MENU_IDS = [
  'view', 'like', 'liked', 'passed', 'edit', 'album', 'story', 'tags', 'preview', 'dna', 'verify', 'group', 'settings',
];
export const ADMIN_MENU_IDS = [
  'view', 'like', 'liked', 'passed', 'edit', 'album', 'story', 'tags', 'preview', 'dna', 'verify', 'group', 'admin', 'settings',
];

export function expectedMenuIds(role?: string | null): string[] {
  return role === 'admin' ? ADMIN_MENU_IDS.slice() : NORMAL_MENU_IDS.slice();
}

/** 群码/认证可见角色（getGroupQr 与 group-qrcode 页同口径） */
export function isVerifiedRole(role?: string | null): boolean {
  return role === 'verified' || role === 'admin';
}

/** 门面对象：测试文件直接用到的仅 evaluate(fn, ...args) 与 switchTab(url) 两个方法 */
export interface MiniProgram {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  evaluate<R = unknown>(fn: (...args: any[]) => R, ...args: unknown[]): Promise<R>;
  switchTab(url: string): Promise<void>;
}

export interface ConnectedSession {
  miniProgram: MiniProgram;
}

/** 打开或复用项目窗口并做一次探活（每个测试文件的 beforeAll 调；IDE 全程一个） */
export async function getSharedSession(): Promise<ConnectedSession> {
  // runInBand 守卫：多 worker 会并发驱动同一 IDE/端口，且顺序断言互踩
  const inBand =
    process.env.JEST_WORKER_ID === undefined ||
    process.argv.some((a) => a === '--runInBand' || a === '-i' || a.startsWith('--runInBand='));
  if (!inBand) {
    throw new Error('E2E 须 --runInBand 运行（多 worker 会并发驱动同一 IDE）。请用 npm run test:e2e');
  }
  // type=reuse（已开）/ newopen（新开）均视为成功；失败原样抛出（如登录过期）
  await runWechatide('open_project_window', ['--window-mode', 'liteMode']);
  await waitRuntimeReady();
  const miniProgram: MiniProgram = {
    evaluate: (fn, ...args) => evaluateFn(fn, args),
    switchTab: (url) =>
      evaluateFn<void>(
        (u: string) =>
          new Promise<void>((resolve, reject) => {
            wx.switchTab({
              url: u,
              success: () => {
                // 等路由真正切到位（对齐旧 automator switchTab 的 3s 等待语义）
                const t0 = Date.now();
                const tick = () => {
                  const top = getCurrentPages().slice(-1)[0];
                  if (top && top.route && u.indexOf(top.route) >= 0) resolve();
                  else if (Date.now() - t0 > 3000) reject(new Error('switchTab 路由未到位: ' + (top && top.route)));
                  else setTimeout(tick, 200);
                };
                tick();
              },
              fail: (e) => reject(new Error((e && e.errMsg) || 'switchTab fail')),
            });
          }),
        [url]
      ),
  };
  const pong = await miniProgram.evaluate(() => 1 + 1);
  if (pong !== 2) throw new Error('探活响应异常: ' + String(pong));
  await warmCloud();
  return { miniProgram };
}

// ---- 断言原语（全部走 App 级 evaluate，勿改回 Page 级通道）----

/** 当前页面路由，如 "pages/recommend/recommend"（无前导斜杠） */
export function currentRoute(_mp: MiniProgram): Promise<string> {
  return evaluateFn<string>(() => {
    const p = getCurrentPages().slice(-1)[0];
    return p ? p.route : '';
  });
}

/** 当前页面 data（或 data[path]） */
export function pageData<T = unknown>(_mp: MiniProgram, path?: string): Promise<T> {
  return evaluateFn<T>(
    (p?: string) => {
      const page = getCurrentPages().slice(-1)[0];
      return p ? page.data[p] : page.data;
    },
    [path]
  );
}

/** 统计当前页面匹配选择器的元素个数（可用于页面级 class/tag） */
export function countSelector(_mp: MiniProgram, selector: string): Promise<number> {
  return evaluateFn<number>(
    (s: string) =>
      new Promise<number>((resolve) => {
        wx.createSelectorQuery().selectAll(s).fields({ id: true }).exec((res) => {
          resolve((res[0] || []).length);
        });
      }),
    [selector]
  );
}

/** 在小程序上下文执行任意函数并取回返回值（须可序列化） */
export function runInApp<T = unknown>(_mp: MiniProgram, fn: () => T): Promise<T> {
  return evaluateFn<T>(fn);
}

/**
 * 页面跳转：App 级 evaluate 封装 wx.reLaunch，任意页面（含非 tab）可达。
 * 不依赖页面栈，因此测试中也不需要配对的 navigateBack——下个断言用 navTo/switchTab 离开即可。
 * （本机 wx.navigateTo success/fail 均不回调，实测 2026-08，勿改回）
 */
export function navTo(_mp: MiniProgram, url: string): Promise<void> {
  return evaluateFn<void>(
    (u: string) =>
      new Promise<void>((resolve, reject) => {
        wx.reLaunch({
          url: u,
          success: () => resolve(),
          fail: (e) => reject(new Error((e && e.errMsg) || 'reLaunch fail')),
        });
      }),
    [url]
  );
}

/** 统一的单用例超时：每次断言经 CLI 进程（~0.5s/次），jest 默认 5s 不够 */
export const TEST_TIMEOUT = 30000;
