# 遇见爱（just4love）

「遇见爱」——类「牵手」相亲类微信小程序（云开发）。

> 路线图 P1–P5 已全部落地：登录与资料编辑、遇见列表与配额、互动与隐私授权、认证与后台管理、恋爱 DNA 与匹配度/故事筛选。
> 不含站内 IM（聊天导流微信）、会员/支付与附近的人（待合规评估）。

## 技术栈

- **前端**：微信原生小程序（WXML / WXSS / JS）
- **后端**：微信云开发（云函数 / 云数据库 / 云存储）
- **测试**：Jest（单元 + 集成）、wechatide 官方自动化 CLI（E2E，驱动本机微信开发者工具）

## 目录结构

```
just4love/
├── miniprogram/                  # 小程序前端（pages / components / utils / assets/tabbar）
├── cloudfunctions/               # 22 个云函数（登录资料、遇见、互动授权、认证管理、恋爱 DNA、推荐预计算）
├── tests/                        # unit / integration / e2e + jest 配置
├── scripts/gen-tabbar-icons.js   # tabBar 图标生成脚本（纯 Node）
├── docs/superpowers/             # 各阶段设计/计划文档
├── project.config.json           # 微信开发者工具配置
└── package.json
```

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 跑测试

```bash
npm test                 # 单元 + 集成（全部）
npm run test:unit        # 仅单元测试
npm run test:integration # 仅集成测试
npm run test:coverage    # 带覆盖率
```

E2E 需要在本机运行（见下）。

### 3. 在微信开发者工具中打开

1. 打开**微信开发者工具**，导入本项目根目录
2. `project.config.json` 中 `appid` 当前为测试占位 `touristappid`
   - 想用真实 AppID：在 [mp.weixin.qq.com](https://mp.weixin.qq.com) 获取后替换
3. 点击工具栏「编译」即可预览

### 4. 接入云开发

1. 在开发者工具中开通「云开发」，创建一个环境
2. 把 `miniprogram/app.js` 里 `wx.cloud.init({ env: 'just4love-env' })` 的 `env` 换成你的真实环境 ID
3. 按下方 P1–P5「部署与验收」依次部署云函数（CLI 命令见 P5 部署步骤），并调用一次 `setupDb` 初始化集合与配置

## 测试说明

`npm test` 默认只跑单元 + 集成测试（可在 CI / 无 DevTools 环境运行）。E2E 需单独运行。

| 层级 | 语言 | 工具 | 覆盖对象 | 命令 |
|---|---|---|---|---|
| 单元测试 | JS | Jest + miniprogram-simulate | `utils/*`、`profile-card`、`filter-panel`、消息文案、DNA 计分、tabBar 资源等 | `npm run test:unit` |
| 集成测试 | JS | Jest + 内存 mock-db | 全部云函数（登录资料、遇见、互动授权、认证管理、恋爱 DNA 等） | `npm run test:integration` |
| E2E | TypeScript | Jest + wechatide 官方自动化 CLI | 真实云函数 + 小程序运行时：登录资料、遇见、互动授权、认证管理、恋爱 DNA | `npm run test:e2e` |

E2E 仅走 **App 级 `evaluate`** 通道（本机 DevTools 的 Page 级协议挂死，勿用 `page.$()` / `page.data()`）；断言原语见 `tests/e2e/helpers.ts` 与 `.claude/skills/e2e-test`。

### E2E 运行步骤（仅本机）

E2E 需要驱动本机微信开发者工具并访问真实云环境，**无法在 CI / 无头环境执行**：

1. 安装并登录「微信开发者工具」，确认本机 `wechatide` 命令可用（helpers 经 `wechatide -c Claude automation_*` 驱动）
2. 本地 `project.config.json` 的 `appid` 与 `miniprogram/app.js` 的 `env` 指向真实测试环境（敏感值仅本地保留，不入库）
3. 确认所需云函数已按下方步骤部署（`tests/e2e.config.ts` 当前仅使用 `projectPath`；`cliPath`/`port` 为旧 automator 通道遗留字段）
4. 运行：

```bash
npm run test:e2e
```

> macOS 下脚本经 `caffeinate -i` 包装以防长跑（约 5–7 分钟）中途休眠打断自动化通道；非 macOS 请去掉该前缀直接跑 jest。全程共享一个自动化会话（首个套件建立、`globalTeardown` 统一关闭并退出 DevTools）。

## P1 部署与验收（登录与个人资料）

### 首次部署步骤

1. **云环境**：微信开发者工具 → 云开发 → 创建环境，将 `miniprogram/app.js` 中
   `env: 'just4love-env'` 替换为真实环境 ID。
2. **云数据库**：云开发控制台 → 数据库，创建集合 `users`、`profiles`、`counters`，
   权限设为「仅创建者可读写」（客户端不直连数据库，读写全部经云函数）。
3. **云函数**：对 `cloudfunctions/` 下 `login`、`getMyProfile`、`updateProfile`、
   `bindPhone`、`deleteAccount` 逐个部署（IDE 右键「上传并部署：云端安装依赖」，或 P5 所示 CLI 命令）。
4. **手机号绑定**（可选能力）：需企业主体小程序；个人主体下「微信获取」按钮静默失败，
   不影响手动填写手机号。
5. **指定管理员**（P4 前约定）：云开发控制台 → 数据库 → `users`，将目标用户文档的
   `role` 手动改为 `admin`。
6. **协议文案**：`pages/agreement/agreement.js` 中的用户协议/隐私政策为模板文案，
   正式发布前请法务/运营复核替换。

### 验收清单（对应设计文档 §10）

- [x] 新用户首次打开自动注册（`users` 新建文档、嘉宾编号 J0001 递增）
- [x] 完整编辑资料：基本资料（头像/昵称/性别/生日→星座/签名）、相亲信息 14 项、
      隐私字段（资产/联系方式）、相册 5 分类、故事 5 段语音、标签 4 类
- [x] 昵称/性别/生日注册确认后锁定（前端禁用 + 云端 `basic locked` 双保险）
- [x] 「预览我的资料卡」以他人视角展示完整资料卡（语音可播、照片可翻页、
      隐私字段只显示 🔒 占位）
- [x] 设置页：帮助/关于/用户协议/隐私政策/退出登录/注销（注销后 users+profiles 文档删除）
- [x] `npm test`（unit+integration）与 `npm run test:e2e` 全部通过

## P2 部署与验收（遇见：浏览与配额）

### 部署步骤

1. **云函数**：部署 `cloudfunctions/listProfiles`、`cloudfunctions/getProfileDetail`、
   `cloudfunctions/setupDb`（IDE 右键「上传并部署：云端安装依赖」，或 P5 所示 CLI 命令 + `--remote-npm-install`）。
2. **初始化集合**：部署后调用一次 `setupDb`（幂等）——新增 `config`、`view_logs` 集合，
   并在 `config/quotas` 写入默认配额 `{ normal: 5, verified: 15 }`。
3. **新集合权限**：云开发控制台将 `config`、`view_logs` 权限设为「仅创建者可读写」。
4. **配额调整**（可选）：控制台改 `config/quotas` 的 `normal`/`verified` 数字即可生效，
   代码内有默认值兜底，P4 管理页上线前这是唯一改配额入口。
5. **已有 profiles 数据**：旧资料缺 `createdAt` 时列表排序自动回退 `users.createdAt`（无需迁移）；
   如需持久化，可让用户重新保存一次资料或控制台回填。
6. **指定管理员**（同 P1 约定）：控制台将目标用户 `role` 改为 `admin`（不限次查看；他人隐私仍按授权解锁）。

### 验收清单（对应设计文档 §5 与 §10）

- [x] 「推荐」tab 更名「遇见」，列表为真实资料卡（最新注册在前，分页上拉加载）
- [x] 筛选面板：年龄/身高范围、学历/婚姻状况/职业多选、现居地省市两级多选，云端执行
- [x] 卡片点击进详情；分享卡片可转发，落地走登录引导
- [x] 游客（未登录）可看列表，点详情显示登录引导；登录后自动恢复查看
- [x] 普通用户每日 5 个不同嘉宾详情、认证用户 15 个，重复看不重复计数，超额有提示
- [x] 管理员不限次且直接可见联系方式/资产明文
- [x] 普通用户详情页隐私字段显示 🔒「征求同意后可见」占位
- [x] 心动/聊天/无感/举报点击提示「即将开放」（P3 激活）
- [x] `npm test` 与 `npm run test:e2e` 全部通过

## P3 部署与验收（互动与隐私授权）

### 部署步骤

1. **云函数**（IDE 右键「上传并部署：云端安装依赖」）：改动 3 个——`getProfileDetail`、
   `listProfiles`、`setupDb`；新增 7 个——`interact`、`getInteractions`、`requestConsent`、
   `respondConsent`、`getNotifications`、`markRead`、`report`。
2. **初始化集合**：部署后调用一次 `setupDb`（幂等）——新增 `interactions`、`consents`、
   `notifications`、`reports`、`quota_counters` 五个集合。
3. **新集合权限**：云开发控制台设为「仅创建者可读写」。
4. **配额计数已原子化**：并发首看不再可能超额（quota_counters 计数器 + 回退）。

### 验收清单（对应设计文档 §6 与 §10）

- [x] 详情页心动/无感可用；互相心动双方收到匹配通知并引导申请联系方式
- [x] 无感后该嘉宾不再出现在遇见列表（翻页不串页）
- [x] 谁看过我/喜欢我的两个列表可用（去重、matched 标记）
- [x] 消息 tab 为真实通知流：未读红点 + tabBar 角标、点击已读、授权请求行内同意/拒绝
- [x] 隐私授权全链路：申请 → 对方同意 → 详情页解锁对应字段 → 撤销后重新隐藏；拒绝/撤销后可重新申请
- [x] 聊天按钮：联系方式解锁后展示并可复制微信号/手机号（导流微信，不自建 IM）
- [x] 举报表单可提交（类型/描述/截图 ≤3），落 `reports` 待 P4 处理
- [x] 未完善资料无法被直链/分享查看（basicInit 防御）
- [x] 详情页加载失败与嘉宾不存在分开展示（可重试）
- [x] `npm test` 与 `npm run test:e2e` 全部通过

## P4 部署与验收（认证与管理能力）

### 部署步骤

1. **云函数**（IDE 右键「上传并部署：云端安装依赖」）：改动 5 个——`setupDb`、`login`、
   `getMyProfile`、`listProfiles`、`getProfileDetail`；新增 4 个——`submitVerification`、
   `getMyVerifications`、`getGroupQr`、`admin`（管理后台聚合入口）。
2. **初始化集合**：部署后调用一次 `setupDb`（幂等）——新增 `verifications` 集合，
   权限设为「仅创建者可读写」。
3. **管理员指定**：云开发控制台将运营者 `users` 文档 `role` 手改为 `admin`（mine 菜单出现「管理后台」）。
4. **群二维码**：管理员进「管理后台 → 配置」上传群二维码（存 `config/groupQr`，认证用户可见）。

### 要点

- 三类认证（身份/学历/职业）任一通过即升级认证嘉宾（`users.role` → `verified`，配额 5→15 自动生效，
  `verifiedTypes` 冗余进 users 供徽章/门槛直读）；`pending/approved` 重复提交幂等，`rejected` 可重新提交。
- 嘉宾管理：`profiles.listed`（上下架，缺省视为上架）与 `profiles.forceHidden`（强制资料隐藏：
  列表排除 + 详情直链 not found）两个独立开关，旧数据零迁移。
- 举报处理：`hide` = 被举报人强制隐藏 + 举报结单 `resolved`；`ignore` = `ignored`。
- 管理防线在 `admin` 云函数（role=admin 守卫），页面入口仅按缓存 role 控制；非管理员直链管理页
  渲染「无权限」空态。
- 管理员侧闭环（审核→升级→配额变化）由集成测试覆盖；E2E 覆盖认证提交/幂等、admin 守卫 forbidden、
  群码未认证态、mine 菜单角色化（单测试号无法构造管理员视角，与 P3 同一声明口径）。

### 验收清单（对应设计文档 §7 与 §10）

- [x] 认证页三类卡片可提交材料（1-3 张），状态流转 审核中/已认证/已驳回 正确展示
- [x] 管理后台：认证审核通过/驳回；任一通过后该用户升级认证嘉宾（每日查看 5→15 生效）
- [x] 管理后台：嘉宾搜索、上下架（遇见列表不再出现）、强制隐藏（详情直链 not found）、恢复
- [x] 管理后台：举报列表可隐藏（联动强制隐藏）/忽略；已隐藏嘉宾可手动恢复展示（含申诉场景）
- [x] 管理后台：配额修改保存后立即生效；群二维码可上传更换
- [x] 交友群页：认证用户见二维码，未认证引导去认证
- [x] 设置页「推荐给好友」标准分享可用
- [x] mine 菜单：所有人见「我的认证/加入交友群」，仅管理员见「管理后台」
- [x] `npm test` 与 `npm run test:e2e` 全部通过

## P5 部署与验收（匹配增强：恋爱 DNA + 匹配度 + 故事筛选）

### 部署步骤

1. **云函数**（微信开发者工具 CLI：`/Applications/wechatwebdevtools.app/Contents/MacOS/cli cloud functions deploy --env <真实环境ID> --names <函数名> --project <项目根> --remote-npm-install`）：
   - 新增 2 个：`getDna`、`submitDna`；
   - 修改 4 个：`setupDb`、`listProfiles`、`getProfileDetail`、`requestConsent`。
   - 所有部署的云函数 `package.json` 均固定 `"sax": "1.4.4"`（云端 Nodejs16.13，sax ≥1.6 加载即崩）。
   - 首次部署新函数可能返回 `FailedOperation.UpdateFunctionCode`（云端函数尚处于 `Creating` 状态）：等约 20 秒后重试即可。
   - P1–P4 的云函数同样可用该 CLI 命令部署（`--names` 传函数名）。
2. **初始化题库**：部署后调用一次 `setupDb`（幂等）——在 `config/dnaQuestions` 写入三级问卷题库（已存在不覆盖）。
3. **无需新集合**：DNA 存既有 `profiles.dna`，授权复用既有 `consents`（field 扩展 `dna`）。
4. **候选集与筛选**：遇见列表按 1000/批 `skip` 分批取全量候选（`createdAt` 缺失回退 `users.createdAt` 的查询也分批），
   不受单次 get 上限截断；匹配度排序与故事筛选在内存执行（候选极多时单次调用成本随数据量增长）。

### 验收清单（对应设计文档 §10）

- [x] 恋爱 DNA 三级问卷可完成（初级 12 题 / 进阶 8 题 / 深层 8 题，A/B 计分 + C 中立项），顺序解锁，服务端计分写入 `profiles.dna`
- [x] DNA 页展示当前类型/中文昵称/已完成层级；已完成层级可重测覆盖
- [x] 资料卡展示「恋爱 DNA」概要（类型 + 昵称 + 层级）；列表卡片展示匹配度徽标
- [x] 遇见列表默认按匹配度加权排序（标签重合 60% + DNA 类型契合 40%，缺项退化，无数据按最新注册）
- [x] 筛选面板「故事话题」可用，云端过滤与既有维度取交集
- [x] 详情页展示双方匹配度、恋爱 DNA 分析结果授权行（申请→同意→解锁→撤销）；授权后资料卡同区块展示概要与四轴维度（不含题目答案）
- [x] 列表 CardVO 不泄漏 `dna.answers`；`updateProfile` 不接受 `dna` 写入
- [x] `npm test` 与 `npm run test:e2e` 全部通过

## 异步推荐分预计算（大模型）

- 新增云函数 `precomputeRecommendations`（`wx-server-sdk@3.0.5-beta.1` + `sax@1.4.4`）：
  默认模型 `hy3`（可用环境变量 `RECOMMEND_MODEL` 或事件入参 `model` 覆盖），通过微信云开发 AI
  `cloud.ai().createModel('cloudbase').generateText()` 为有效异性对批量生成 0–100 推荐分与理由。
- 定时触发器配置在 `cloudfunctions/precomputeRecommendations/config.json`（每小时整点），部署时需在
  云开发控制台「AI → 生文模型」开启所需模型，并将函数超时设为 60 秒；客户端带 OPENID 直调会被拒绝。
- 新增集合 `recommendations`（由 `setupDb` 幂等创建）缓存 `viewerOpenid → targetId` 有向推荐记录。
  `listProfiles` 与 `getProfileDetail` 优先读取未过期（双方 `updatedAt` 与记录一致）的大模型分；
  记录缺失、过期、读取失败或模型失败时自动回退现有标签 + DNA 规则分，列表/详情不受影响。
- 部署：重新部署 `precomputeRecommendations`、`listProfiles`、`getProfileDetail`、`setupDb`，
  并调用一次 `setupDb` 创建 `recommendations` 集合。

## TypeScript

E2E 测试用 TypeScript 编写（`tests/e2e/*.test.ts`），由 ts-jest 转换。

类型检查：

```bash
npx tsc --noEmit -p tsconfig.json
```

> 注意：当前依赖 TypeScript 5.x。TypeScript 7 尚未被 ts-jest 支持，请勿升级。

## tabBar 图标

`miniprogram/assets/tabbar/` 下 6 张 PNG（81×81；默认灰 `#999999` / 选中暖陶红 `#B05248`）由纯 Node 脚本生成（4× 超采样抗锯齿；心形 / 对话框 / 人形）。替换为正式设计稿时保持文件名不变即可。

重新生成（无第三方依赖）：

```bash
node scripts/gen-tabbar-icons.js
```

`tests/unit/tabbar-icons.test.js` 守卫尺寸、主题色与可逐字节复现。

## 主题色

主色 `#B05248`（暖陶红，对白字对比度 5.06，达 WCAG AA），定义在 `miniprogram/app.wxss` 的 CSS 变量 `--color-primary`；`tests/unit/theme-tokens.test.js` 守卫令牌一致性与对比度。

## 后续路线

1.0.1 路线图 P1–P5 已全部落地。后续可选项：

- 附近的人（位置授权 + 距离展示；需先完成婚恋类目位置权限合规评估）
- 会员 / 支付（微信支付）

## License

MIT
