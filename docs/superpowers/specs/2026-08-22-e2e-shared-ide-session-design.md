# E2E 共享 IDE 会话设计（全程一次建立、一次关闭）

日期：2026-08-22
状态：已获用户批准（方案 A，含 caffeinate）

## 背景与问题

2026-08-21/22 通宵全量 E2E（7 套件，`--runInBand`）33 个用例全败，无一败在业务断言，
全部败在会话层。机制（见记忆 `e2e-ide-channel-cascade`）：

1. 现状是**每套件一个 automator 会话生命周期**：`beforeAll connectOrLaunch()`（冷启动时
   launch IDE + 新建 websocket 会话）→ `afterAll closeSession()`（关会话）。helpers 实测
   注释已记录毒点：*close 后重连会把自动化服务打进「端口在、连接即断」的坏态*。
2. jest hook 超时**不取消**底层 promise：beforeAll 判死后 connectOrLaunch 的 3 次重试循环
   作为僵尸继续跑，每轮失败执行 `cli quit`，把下一个套件刚 launch 的 IDE 杀掉（日志铁证：
   run 结束后还在 flush 的 "Cannot log after tests are done" 来自 4 个套件）。
3. 2 小时长跑中途 Mac 休眠（job 因此 blocked），醒后自动化通道半死。

用户诉求：**整个测试过程 DevTools/会话只打开和关闭一次。**

## 目标

- 全程（所有 7 个 e2e 套件）共享一个 automator 会话：第一个套件建立，最后一个套件用完，
  `globalTeardown` 统一关闭会话 + `cli quit` 退 IDE（各一次）。
- 消除 per-file close→重连毒点；消除多套件重试循环并发 `quit` 的竞争（会话永远单所有者）。
- 未来按 skill 模板生成的新测试文件自动继承共享模式（同步 skill 文档与模板）。

## 非目标

- 不改测试用例本身（断言、setupDb 云调用等）。
- 不解决 Page 级协议挂死问题（App 级 evaluate 通道约束不变，见 `.claude/skills/e2e-test`）。
- 不引入多 worker 并行（维持 `--runInBand`，并加守卫）。

## 方案（已批准的 A）

### helpers.ts

- 新增 `getSharedSession(): Promise<ConnectedSession>`：
  - 读 `process.__j4lE2eSession`（runInBand 单进程内跨测试文件存活；jest 每文件重建模块
    注册表，但 `process` 是同一真实对象）；
  - 存在 → 探活（`evaluate(() => 1 + 1)`，5s 短超时）通过 → 直接复用，日志
    `[e2e] 复用共享会话`；
  - 不存在或探活失败 → 走现有加固版建立逻辑（launch / 协议级就绪探测 / 3 次重试，
    原样保留）→ 写入 stash → 返回，日志 `[e2e] 新建会话`；旧 stash 若为死会话先防御性
    close（异常吞掉）。
- `connectOrLaunch` 收为模块内部函数，不再导出；`closeSession` 删除导出。
- runInBand 守卫：非 in-band 即 throw，提示用 `npm run test:e2e`（防多 worker 各自 launch
  抢 9420 端口）。判据用 `process.argv` 是否含 `--runInBand`/`-i`——实测 `JEST_WORKER_ID`
  在 in-band 下也为 `'1'`，不能用作判据（2026-08-22 双套件验证时发现并修正）。

### teardown.js（全局唯一收口）

- 先读 `process.__j4lE2eSession`，调 `miniProgram.close()` 关共享会话（duck-typing，plain JS）；
- 再执行现有 `cli quit` 退 IDE。仍是全程各一次。

### 7 个测试文件

- `beforeAll`：`connectOrLaunch()` → `getSharedSession()`（一行改动）；
- 删除 `afterAll(() => closeSession(session))` 行；
- `ConnectedSession` 类型与 `session.miniProgram` 用法不变。

### skill 文档同步（防回归关键）

- `.claude/skills/e2e-test/SKILL.md`：文件骨架、「环境事实」中会话生命周期描述改为
  `getSharedSession` / 删除 closeSession；
- `assets/template.test.ts` 模板同步。

### caffeinate

- `package.json`：`"test:e2e": "caffeinate -i jest --config tests/jest.config.js --selectProjects e2e --runInBand"`
  （macOS 防休眠；本项目 CLI 路径本就 macOS-only。非 macOS 环境无 caffeinate 命令会报错，
  README 注明）。

## 错误处理

- 共享会话中途死亡（如 Connection closed）→ 下个套件 `getSharedSession()` 探活失败自动
  重建；单所有者下重建路径里的 `cli quit` 不再有邻居可误杀。
- 重建失败 → 该套件按现有机制失败，不影响下个套件再次尝试。
- teardown 时 stash 不存在（如全部套件跳过）→ 跳过 close，仅 `cli quit`。

## 测试与验证

1. `npx tsc --noEmit`（类型）；
2. `npm test`（unit/integration 不受影响）；
3. 双套件一次 jest 调用（app + message）实跑：核对日志序列
   `新建会话 ×1 → 复用共享会话 ×1 → teardown 关闭`，DevTools 冷启动仅一次、末尾退出一次，
   两套件全绿（当前 9420 端口干净，正好冷启动实测跨沙箱共享可行性——若失败回退方案 B：
   每套件 connect 且永不 close）；
4. 全量 7 套件（约 2h，caffeinate 加持）由用户择时执行。

## 风险

- R1 共享会话对象跨 jest 沙箱存续（socket/timer 为真实 node 资源，理论可行，双套件实测）；
  失败回退方案 B。
- R2 用户手动开着 DevTools 调试时跑 e2e：行为与现状一致（被接管，结束时被 quit）。
- R3 休眠：caffeinate 缓解；若仍发生（强制合盖），下个套件探活重建兜底。

## 全量验收后的设计修正（2026-08-22 第二轮）

首轮全量（5 套件败/2 过）暴露两个事实，设计据此修正：

1. **process stash 不可行（原方案 A 的核心机制证伪）**：jest 30 每文件沙箱隔离对
   `process` 的属性写入——同 pid 下 A 文件写的 stash 在 B 文件读回 `undefined`
   （tmp-probe 双文件实证）。早期「双套件复用已验证」系误判：健康通道下一次 connect
   仅 ~0.5s，计时证据无法区分复用与重连。
   **修正**：getSharedSession 退化为「IDE 级单例」——端口通且协议就绪即 connect 复用
   已在运行的 IDE，无可用 IDE 才 launch；IDE 退出仍由 teardown 唯一一次。每套件一条
   独立 websocket 且不 close（毒点仍在 close→重连，不在多 connect）。用户可感契约
   「DevTools 全程只开一次/关一次」保持成立。
2. **worktree/仓库占位配置导致 cloud 全灭**：仓库内 project.config.json appid 与
   app.js env 均为占位值（约定真实值只存本地），在 worktree 跑全量时
   `wx.cloud.callFunction` 报 `appid missing`（p2/p3/p4 19 用例）。**修正**：真实值按
   约定复制到 worktree 本地并 skip-worktree（不入库）；另将 app.test.ts 首用例改为
   reLaunch 归位后断言（全量跑时套件序次不稳定，不可假设本套件先跑、页面在默认页）。

## 实施中发现并修复的协议级根因（2026-08-22 双套件实测）

IDE 2.02.2608040 的自动化端点 `Tool.getInfo` 返回 `{version:"2.02.x"}` 而非旧版的
`{SDKVersion}`：miniprogram-automator@0.12.1 的 `checkVersion` 对 `undefined` 调
`split` 崩（**connect 与 launch 均撞此**，此前「connect 不做 checkVersion」的假设不成立），
`probeIdeReady` 也因找不到 `SDKVersion` 恒失败——这正是 8/22 全天「端口在听但握手全挂」的
直接原因（叠加前晚的未登录态）。修复：helpers 模块加载时把
`MiniProgram.prototype.checkVersion` 原型级置空（该检查只是「运行时 SDK≥2.7.3」的客户端
守卫，本机恒满足），`probeIdeReady` 兼容 `SDKVersion || version`。
独立探针验证：补丁前 `CONNECT_FAIL: TypeError ... split`，补丁后 `evaluate(1+1)===2`。

## 验证结论（Task 4 红绿门；后被证伪）

原判「双套件 9/9 全绿 + R1 跨 jest 沙箱共享成立」系误判（jest 30 沙箱隔离 process 属性，
探针实证；3.4s 的计时只能说明 connect 很快，不能证明复用）。随后还发现 `cli auto` 实例无 appid
（云全灭）。**以「最终架构」一节为准**。

## 最终架构（2026-08-23：迁移到 wechatide 官方自动化通道）

真实 appid 就位后全量复验仍有 19 个云用例 `appid missing`——根因确证：`cli auto`
（miniprogram-automator 唯一通道）拉起的自动化实例 `wx.getAccountInfoSync().miniProgram.appId`
为空串 → 云不可用；而 wechatide 服务窗口运行时 appid/云正常（setupDb 直调成功）。
用户批准方案 B：helpers 断言原语改经 `wechatide -c Claude automation_*` CLI 驱动，
**测试用例代码零改动**。

- `runWechatide(tool,args)`：execFile `wechatide -c Claude <tool> --project <proj> ...`，
  剥 "[wechatide] skill-call:" 前缀行，解析 JSON；`ok:false` 时抛错。
- `evaluateFn(fn,args)`：args 以 JSON 字面量内嵌进 fn-source（CLI 的 `--args` 已弃用，
  实测返回 `unsupported argument ... deprecated_args`，勿改回）。
- `waitRuntimeReady()`：新开窗口后有编译期（1+1 探针能响应但业务 evaluate 会超时），
  以「页面栈 getCurrentPages 非空」为就绪判据（轮询 ≤30s）。
- `warmCloud()`：套件开始前把云容器预热——触发一次只读云调用（success 回调写
  `getApp().globalData.__j4lWarmAt`），随后用**纯同步**短 evaluate 轮询该标志；
  绝不在桥上挂长 Promise（首轮冷云调用 15s+ 会撞桥超时）。
- `evaluateFn` 重试/自愈：「timeout waiting for automator response」→ 退避 2s 重试一次；
  「terminated」/「cant find runtimeid」（长跑中 IDE 窗口偶发被终止）→
  `open_project_window` 重开窗口 + 等就绪后重试当前调用（防套件内级联全红）。
- `getSharedSession`：beforeAll 调 `open_project_window`（reuse/newopen 均视为成功）→
  等就绪 → 探活 → warmCloud；runInBand 守卫（`JEST_WORKER_ID` 在 in-band 下也是 '1'，
  用 argv 判据）。每套件各自调用；IDE 进程全程单例。
- `teardown.js` 仍以 `cli quit` 唯一一次退出 IDE（automator 的 9420 端口与
  `Tool.getInfo`/SDKVersion 细节随迁移作废，保留在上文作历史记录）。

**验证**：全量 `npm run test:e2e` **7 套件 39/39 全绿，294s**（2026-08-23）。
（通道迁移前后曾观测到长跑偶发 `terminated` 掉线一次毁一个套件——自愈逻辑已覆盖。）

## 携带的既有未提交改动

主工作区有两处上个会话的未提交改动，为本设计的基础，随本分支一起提交：
- `tests/e2e/helpers.ts`：冷启动加固（协议级就绪探测 + 3 次重试 + quit 清理）；
- `tests/e2e/app.test.ts`：mine 菜单 6→8 断言（P4 角色 menu）。
