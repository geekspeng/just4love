---
name: e2e-test
description: 为 just4love 微信小程序的新功能生成 E2E 测试代码。使用本 skill 当用户要求写 E2E 测试、端到端测试、自动化测试、miniprogram-automator 测试，或新增页面/组件/云函数后需要配套 E2E 验证时。即使用户只说"给这个页面加个测试"，只要测试要驱动微信开发者工具运行小程序，就用本 skill。
---

# E2E 测试生成（just4love）

为本项目新功能生成可靠的 E2E 测试。核心约束来自 2026-08 实测：**本机 DevTools 的 Page 级协议挂死，必须走 App 级 evaluate 通道**。勿凭官方示例直觉写 `page.$()`——那会在这台机器上无限挂起。
通道实现：2026-08-23 起 helpers 改经 **wechatide 官方自动化 CLI**（`wechatide -c Claude automation_*`）驱动——`cli auto`/miniprogram-automator 拉起的实例无 appid、云函数全灭。测试代码只看 helpers 的断言原语，无需感知底层。

## 必须遵守的通道规则

**可用（App 级，helpers 原语全部实测通过）：**
- `mp.evaluate(fn, ...args)` — 在小程序上下文执行任意代码（等价旧 miniProgram.evaluate）
- `mp.switchTab(url)` — tab 页切换（helpers 门面提供）
- `navTo(mp, url)`（helpers 提供）— 任意页面跳转：App 级 evaluate 封装 `wx.reLaunch`，**替代 navigateTo**
- `currentRoute` / `pageData` / `countSelector` / `runInApp`（helpers 原语）

**禁用（Page 级渲染协议，本机挂死，实测确认）：**
- `page.$() / page.$$()` — 元素查询，永不返回
- `page.data() / page.setData()` — 页面数据，永不返回
- `element.text() / element.tagName / element.tap()` — 元素操作，永不返回
- `page.waitFor(selector)` — 内部用 `$$`，同样挂
- `mp.navigateTo` / `wx.navigateTo` — success/fail 均不回调（2026-08-15 实测）。跳页一律 `navTo`（reLaunch 无页面栈依赖，也就**不需要配对 navigateBack**，下个断言直接 navTo/switchTab 离开）

**为什么**：本机 DevTools 上 `Page.getElement` 等协议不响应。App 级 evaluate 内可用完整的小程序 API（`getCurrentPages`、`wx.createSelectorQuery`），断言能力等价。

## 生成步骤

1. **读基础设施**（勿重复造轮子）：
   - `tests/e2e/helpers.ts` — `getSharedSession`（全程共享会话）/ 断言原语（`currentRoute` / `pageData` / `countSelector` / `runInApp`）/ `navTo`（页面跳转）/ `TEST_TIMEOUT`
   - `tests/e2e/app-globals.d.ts` — `getCurrentPages`/`wx` 类型声明（自动生效）
   - `tests/e2e/app.test.ts` — 结构范例

2. **新文件命名**：`tests/e2e/<feature>.test.ts`（jest 配置的 testMatch 是 `tests/e2e/**/*.test.ts`，自动被发现）

3. **文件骨架**（从 `assets/template.test.ts` 复制后填充）：
   ```ts
   import {
     getSharedSession, currentRoute, pageData,
     countSelector, runInApp, TEST_TIMEOUT as T,
     MiniProgram, ConnectedSession,
   } from './helpers';

   describe('<功能> E2E', () => {
     let session: ConnectedSession;
     let mp: MiniProgram;

     beforeAll(async () => {
       session = await getSharedSession();
       mp = session.miniProgram;
     }, 120000);

     // 注意：不要加 afterAll 关闭会话——全程共享，teardown 统一收口（一次建立/一次关闭）

     it('...', async () => { /* ... */ }, T);
   });
   ```

4. **断言写法**（按需选用）：
   - 路由：`expect(await currentRoute(mp)).toContain('xxx')`
   - 页面数据：`const d = await pageData<T>(mp, 'list'); expect(d[0].nickname).toBe('小鱼')`
   - 元素存在性/数量：`expect(await countSelector(mp, '.some-class')).toBe(1)`（页面级选择器；**跨自定义组件边界的选择器查不到**，组件内部 class 用页面 data 断言代替）
   - 交互：`runInApp(mp, () => { page.onXxx({...}); return true })`（直接调页面方法，验证不抛错）
   - 导航后断言：tab 页用 `await mp.switchTab('/pages/xxx/xxx')`，非 tab 页用 `await navTo(mp, '/pages/xxx/xxx')`，然后走上面原语

5. **每个 `it` 必须显式传 `T`（30s）**。jest 默认 5s，DevTools 通信慢必超时。（jest.config 里的 `testTimeout` 实测不生效，别依赖它）

6. **验证**：`npm run test:e2e`（先 `npx tsc --noEmit -p tsconfig.json` 查类型）。helpers 经 wechatide CLI 自动打开/复用项目窗口（需已装 wechatide-skill 并完成 CLI 授权，且 DevTools 已登录）。

## 环境事实（排障时参考）

- 通道：`wechatide -c Claude automation_evaluate --project <worktree 绝对路径> --fn-source ...`
  （helpers 内封装；`--args` 已弃用勿用，参数以 JSON 字面量内嵌 fn-source）
- 启动前置：wechatide-skill 已装（`~/.claude/skills/wechatide-skill`）+ `wechatide -c Claude check_wechatide_status --skill-version <ver>` 返回 `loginExpired:false` 且已授权
- 窗口生命周期：`open_project_window` 打开/复用（reuse/newopen 均成功）；窗口刚开有编译期——page stack 非空才算就绪（helpers `waitRuntimeReady`）；云容器冷启动 15s+，helpers 在 beforeAll 里 `warmCloud` 预热
- 长跑偶发 IDE 窗口被终止（MCP `terminated` / `cant find runtimeid`）：helpers 自动重开窗口并重试当前 evaluate
- 用例里 `wx.cloud.callFunction` 的 Promise 链会阻塞 evaluate——**不要在 evaluate 里挂 >10s 的 Promise**（会撞桥超时），长等待用「触发 + 轮询标志」两步（见 helpers.warmCloud）
- TypeScript 锁定 5.9.x：ts-jest 不支持 TS 7（会报 "does not expose the JavaScript compiler API"）
- 评估回调里只能返回**可序列化**值（helpers 会 JSON 解析字符串结果）；返回页面对象等会得到 `TypeError: received is not iterable`
- `npm test`（unit+integration）不含 e2e；e2e 需 DevTools，独立跑 `npm run test:e2e`
- 各文件 `beforeAll` 调 `getSharedSession()`（runInBand 守卫 + 开/复用窗口 + 等就绪 + 预热）；**勿在测试文件里关窗口/退出 IDE**——退出由 jest globalTeardown（`teardown.js` 的 `cli quit`）统一做一次
- 复用 IDE 时，tabBar 页实例跨会话存活，页面 data 带旧值——依赖「data 从 null 变有值」做等待会立即误通过。需要全新状态时先 `navTo`（reLaunch）重建页面实例
- 排障云函数：IDE 内报 `Uncaught [object Object]` 先用 App 级 evaluate 直调 `wx.cloud.callFunction` 拿真实 result（云函数 catch 兜底返回 `{error:'internal error'}` 多为集合缺失——`cloudfunctions/setupDb` 幂等建 users/counters/profiles，已部署，调一次即可）
- 真实 appid/env 只在主工作区本地（skip-worktree）：在 **worktree** 跑 E2E 前须把 `project.config.json` / `miniprogram/app.js` 的真实值复制过去并 `git update-index --skip-worktree`，否则云调用报 `appid missing`

## 模板

完整模板在 `assets/template.test.ts`（含注释说明每个断言原语的适用场景）。
