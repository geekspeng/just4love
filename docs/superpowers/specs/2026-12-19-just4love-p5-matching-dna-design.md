# just4love P5 — 匹配增强（降级版）设计文档

- **日期**：2026-12-19
- **状态**：已确认（用户确认范围：完整 P5，不含「附近的人」；DNA 模型：MBTI 式 16 型配合表）
- **上游**：`2026-08-15-just4love-phased-roadmap-design.md` §8 / §9 / §10（P5 验收口径）
- **原则**：所有能力均为真实云函数 + 云端计算 + 真实数据，不在页面里造 mock 数据；测试用内存 mock-db 属既有测试基础设施。

## 1. 恋爱 DNA（三级问卷 → 16 型人格）

### 1.1 题库

- 存放：`config/dnaQuestions` 文档，由 `setupDb` 幂等种子（已存在不覆盖），沿用 `config/quotas` 的 `seedQuotaConfig` 模式；`setupDb` 导出题库常量供集成测试向 mock-db 播种。
- 结构：

```js
{
  version: 1,
  levels: [
    {
      key: 'basic',        // 初级
      title: '初级·趣味测试',
      intro: '...',
      questions: [
        {
          id: 'basic-q1',  // 全局唯一
          text: '...',
          options: [
            { value: 'A', label: '...', axis: 'EI', pole: 'E' },
            { value: 'B', label: '...', axis: 'EI', pole: 'I' },
          ],
        },
      ],
    },
    // advanced（进阶·人格测试）、deep（深层·灵魂测试）
  ],
}
```

- 三级题量：每级每轴题数 **3 / 2 / 2**（EI、SN、TF、JP 四轴）。
  - 初级 12 题、进阶 8 题、深层 8 题。
  - 层级顺序解锁 → 完成前缀的累计每轴题数恒为 3 / 5 / 7（奇数）→ **任何可答题状态都不会平票**，无需平票兜底规则。
- 每题二选一，选项承载 `{ axis, pole }`（E/I、S/N、T/F、J/P）；**对外（getDna）剔除 `axis/pole`**，只下发 `{ value, label }`。
- 选项 `value` 在题内唯一（'A' / 'B'），题目文本与选项文案全部原创中文。

### 1.2 计分与结果

- 服务端从题库 + 已提交答案计算：
  - 每轴统计两极命中次数 → `axes = { EI: { E, I }, SN: { S, N }, TF: { T, F }, JP: { J, P } }`；
  - `type` = 四轴各取命中多的一极（按 EI→SN→TF→JP 顺序拼 4 字母）；
  - `typeLabel` = 16 型原创中文昵称（见 §2.2 `TYPE_LABELS`）。
- 结果写 `profiles.dna`：

```js
{
  version: 1,
  level: 1 | 2 | 3,                 // 已完成的最高层级序号
  completedLevels: ['basic', ...],  // 顺序前缀
  answers: { 'basic-q1': 'A', ... },// 所有已完成层级的答案（重测覆盖该层级题目）
  axes: { EI: { E: 3, I: 0 }, SN: {...}, TF: {...}, JP: {...} },
  type: 'ENFP',
  typeLabel: '热情灵感家',
  updatedAt: '2026-...'
}
```

- 未完成任何层级时 `profiles.dna` 不存在。

### 1.3 云函数

均为真实云函数（package.json 保持 `wx-server-sdk ~2.6.3` + 固定 `sax@1.4.4`；模块顶层不 require `wx-server-sdk`，集成测试直接 require）。

**`getDna`**（新）
- 入参：无。
- 无 users 文档 → `{ error: 'login required' }`。
- 成功：`{ levels: [{ key, title, intro, questions: [{ id, text, options: [{ value, label }] }] }], dna: <profiles.dna 完整对象> | null, version }`；`config/dnaQuestions` 缺失 → `{ error: 'not configured' }`。

**`submitDna`**（新）
- 入参：`{ levelKey, answers }`（`answers` 为 `{ 题目id: 选项value }`）。
- 校验顺序与错误码：
  1. 无 users → `login required`；
  2. 题库缺失 → `not configured`；`levelKey` 不在题库 → `invalid level`；
  3. `answers` 必须恰好覆盖该层级全部题目 id（多/少/非对象 → `invalid answers`），每个 value 必须是该题某选项的 value；
  4. 层级顺序解锁：该层级之前的每一级都必须已在 `completedLevels` 中，否则 → `level locked`；
  5. 已完成层级可重测（同层级重新提交覆盖该层答案并重算）。
- 计算：合并已有 `answers` → 重算 `axes` → `type`/`typeLabel` → `completedLevels`（按题库顺序取已完成集合）→ `level`。
- 持久化：`profiles` 按 openid 查文档；有则 `doc(id).set` 写回合并后的完整文档（去 `_id`，保留 `createdAt` 等既有字段，同 `updateProfile` 手法）；无则创建最小文档 `{ openid, userId, basicInit:false, basic:{}, about:{}, privacy:{}, album:[], stories:[], tags:{}, dna, createdAt, updatedAt }`。
- 成功返回：`{ dna: <完整对象> }`。

**`updateProfile`**：不开放 `dna` 字段（`PATCH_KEYS` 不变，集成测试守卫 `{ patch: { dna: ... } }` 返回 `invalid patch key: dna`）。

### 1.4 公开 / 详情分级与授权

- **概要（公开）**：CardVO 新增 `dna` 字段 = `{ level, type, typeLabel }`；无 dna 时为 `null`。列表 / 详情 / 我的预览均可见（profile-card 展示）。
- **详情（私有）**：`dnaDetail = { axes, answers: [{ questionId, question, answerLabel }] }`（覆盖已完成层级全部题目，按题库顺序）。
  - 本人、管理员：`getProfileDetail` 直接返回 `profile.dnaDetail`。
  - 其他用户：走 P3 授权流 —— `consents.field` 扩展为 **`contact | asset | dna`**：
    - `requestConsent`：`FIELDS = ['contact', 'asset', 'dna']`（无其他逻辑改动；幂等/重申请/通知沿用）。
    - `respondConsent`：无代码改动（field 原样落通知）。
    - `getProfileDetail`：`consents.status` 响应扩为 `{ contact, asset, dna }`；`status.dna === 'approved'` 时附带 `profile.dnaDetail`（self/admin 恒为 approved）。
    - 消息页文案：`consent_request` / `consent_result` 对 `field === 'dna'` 展示「恋爱 DNA 详情」。
    - 详情页授权行：目标有 `profile.dna` 且非 self 时展示「恋爱 DNA 详情」申请行，状态机复用 contact/asset 行。

## 2. 匹配度与列表加权排序

### 2.1 共享纯模块 `dna.js`

单文件纯函数模块，**三个云函数目录各一份相同副本**（部署根隔离，同项目 `notify` 先例）：`submitDna`、`listProfiles`、`getProfileDetail`。单测比较三份内容一致，防漂移。

导出：
- `TYPE_LABELS`：16 型 → 中文昵称（原创）：

| 类型 | 昵称 | 类型 | 昵称 |
|---|---|---|---|
| ISTJ | 务实守护者 | ESTP | 行动冒险家 |
| ISFJ | 温暖照料者 | ESFP | 快乐气氛家 |
| INFJ | 深度理想家 | ENFP | 热情灵感家 |
| INTJ | 冷静策略家 | ENTP | 机敏辩思者 |
| ISTP | 灵活实干家 | ESTJ | 高效组织者 |
| ISFP | 温柔体验家 | ESFJ | 热心协调者 |
| INFP | 浪漫理想者 | ENFJ | 鼓舞引路人 |
| INTP | 好奇思考者 | ENTJ | 果断领航者 |

- `compatTable()` / `compat(a, b)`：16×16 对称兼容表，值域 0–100 整数。表由「基础分 + 人工策展覆盖对」生成并物化为表：
  - 基础分（按两型 4 字母不同位个数 d）：d=0 → 88；d=1 → 78；d=2 → 70；d=3 → 74；d=4 → 82。
  - 覆盖对（对称，均高于基础分）：INFJ–ENFP 96、INTJ–ENFP 95、INFP–ENFJ 96、INTJ–ENTP 90、INTP–ENTJ 90、ISTJ–ESFP 92、ISFJ–ESFP 92、ISFP–ESFJ 92、ESTJ–ISFP 90、INFP–ENTJ 88、INTP–ENFJ 86、INFJ–ENTP 88、ENFP–ISTJ 84、ESFJ–ISTP 86、ENFJ–ISFP 88。
  - 单测锚点：对称、对角线 88、锚点对值、越界类型返回 `null`。
- `tagScore(tagsA, tagsB)`：两侧 4 类标签展平为集合；并集为空 → `null`；否则 `round(交集/并集 × 100)`（Jaccard）。
- `combineScores(tag, compat)`：两项都有 → `round(0.5*tag + 0.5*compat)`；仅一项 → 该项；都无 → `null`。
- `computeMatch(myProfile, targetProfile)`（读取双方 profile 的 `tags` 与 `dna.type`）→ `{ score, tagScore, compatScore, myType, theirType } | null`（三项分数全为 null 时返回 null 整体；缺项字段为 null）。
- 计分：`computeAxes(levels, completedLevels, answers)`、`deriveType(axes)`、`toDnaSummary(dna)`（`dna && dna.type ? { level, type, typeLabel } : null`）。

### 2.2 `listProfiles`

- 入参增加可选 `filter.storyTopic`、`filter.storyType`（见 §3）。
- 流程：DB `where`（既有标量筛选）→ `orderBy('createdAt','desc')` → 按 1000/批 `skip` 分批取全量候选（云数据库单次 get 上限；原单批 1000 会截断且偏最新注册，已改分批）→ 内存过滤：`listed !== false`、无感 pass 排除（pass 列表同样分批取全量）、故事筛选 → 查看者资料（按 openid 查 profiles，游客为无）→ 为每个候选计算 match → 排序 → 内存切页。
  - 排序：有 `score` 的在前按 `score` 降序；无 score 的在后；同分/后排按 `createdAt` 降序（缺失时按 `users.createdAt` 回填参与排序，P3 遗留项）→ `_id` 升序稳定兜底。
  - `hasMore = filtered.length > page * pageSize`。
  - `verified` 仍按 users.role 仅对当前页行查询（沿用）。
- 返回项（CardVO）字段：`_id, basic, about, album, stories, tags, verified, dna` + **`matchScore`**（`match.score`，number 或 null）。**绝不返回 `dna.answers`**。
- 游客/查看者无资料时 `matchScore` 为 null，排序退化为纯 `createdAt` 倒序（行为与 P2–P4 一致）。

### 2.3 `getProfileDetail`

- 成功返回新增：`match: { score, tagScore, compatScore, myType, theirType } | null`（self 恒 null；查看者与目标按 §2.1 计算）。
- `profile`（VO）新增 `dna` 概要；`profile.dnaDetail` 按 §1.4 条件附带。
- `consents` 响应扩为 `{ contact, asset, dna }`。
- 其余（配额、view_logs、notifications、forceHidden 等）不变。

## 3. 故事 / 话题匹配筛选

- `utils/options.js` 新增 `STORY_TYPES`（12 个 `STORY_TOPICS` 恰好各归一类）：

```js
const STORY_TYPES = {
  '生活日常': ['我的周末', '我的工作日常', '家乡的味道'],
  '兴趣爱好': ['我的爱好', '一次难忘的旅行', '理想的约会'],
  '情感心声': ['我为什么单身', '我的爱情观', '难忘的友情'],
  '成长家庭': ['家庭对我的影响', '我最自豪的事', '未来五年规划'],
};
```

- `listProfiles` 内保存同构映射（部署根隔离，注释标明与前端同步），内存过滤：
  - `filter.storyTopic`：非空字符串且存在于 `STORY_TOPICS` 时，保留 `stories` 中存在 `topic === storyTopic` 的候选；未知值忽略（不过滤）。
  - `filter.storyType`：非空字符串且为 `STORY_TYPES` 键时，保留 `stories` 中存在 topic ∈ 该类型话题列表的候选；未知值忽略。
- 筛选面板（`filter-panel`）：新增两个单选 t-picker 字段 —— 「故事话题」（选项：不限 + 12 个话题）、「故事类型」（选项：不限 + 4 个类型）。选中写入 `selStoryTopic` / `selStoryType`，`buildFilter()` 输出 `storyTopic` / `storyType`（未选不输出），`onReset` 清空。
- 「一对一引导」复用既有链路：筛选结果 → 详情 → 心动互配 → 联系方式授权（P3 已实现），不改动。

## 4. 前端页面

### 4.1 新页 `pages/dna/dna`（注册到 `app.json`）
- 入口：`mine` 菜单新增 `dna: { id: 'dna', label: '我的恋爱 DNA' }` → `/pages/dna/dna`。
- 页面数据全部来自 `getDna` / `submitDna`：
  - 顶部：当前结果卡（`dna.type` + `typeLabel` + 已完成层级 1/3；无结果则引导从初级开始）。
  - 三级题单：`basic` 可答；后续层级未满足前置时显示「完成上一级解锁」且不可进入；已完成层级可「重新测试」。
  - 答题：单级展开显示题目与两选项（单选高亮），全部作答后提交 → `submitDna` → 更新结果并提示。
  - 提交中防重；失败 toast；未登录走既有 `ensureLogin`。

### 4.2 `profile-card` 组件
- `buildDisplay` 增加：`dnaView`（有 `profile.dna` 时 = `{ levelText: '初级'|'进阶'|'深层', type, typeLabel }`）；`matchScore`（`profile.matchScore` 为数字时展示「匹配度 XX%」）。
- 展示：头部或独立区块「恋爱 DNA · ENFP 热情灵感家 · 已完成初级」；匹配度徽标在卡片头部/行内。
- 兼容预览页（`getMyProfile` 返回完整 profile 含 dna）与列表（附 matchScore）。

### 4.3 详情页 `profile-detail`
- `profile-card` 自动展示 DNA 概要；新增「双方匹配度」区块（`match && match.score !== null`）：显示总分、标签重合分、DNA 类型契合分、双方类型。
- 授权区：非 self 且 `profile.dna` 存在时展示「恋爱 DNA 详情」行（none/pending/rejected/revoked/approved 状态复用 `onRequestConsent`，`data-field="dna"`）；`profile.dnaDetail` 存在时展示四轴分布 + 逐题作答（问题 + 所选文案）。
- `loadDetail` 保存 `match`、`dnaDetail` 数据位；`consents` 缺省 `{ contact:'none', asset:'none', dna:'none' }`。

### 4.4 消息页 `message`
- `entryText` 对 `field === 'dna'` 展示「恋爱 DNA 详情」（consent_request / consent_result 两处）。

## 5. 测试策略

- **单元**：
  - `dna.test.js`：计分（各轴计数/类型/无平票）、`TYPE_LABELS` 16 项、兼容表对称/值域/锚点、`tagScore`（空集 null/对称/Jaccard）、`combineScores`、`computeMatch` 缺项退化、`toDnaSummary`、**三份 `dna.js` 副本内容一致**。
  - `options.test.js`：`STORY_TYPES` 覆盖 12 个 `STORY_TOPICS` 且不重不漏。
  - `filter-panel.test.js`：话题/类型 picker 选择、`buildFilter` 输出、重置。
  - `profile-card.test.js`：DNA 概要区块与匹配度展示（有/无 dna）。
- **集成（mock-db）**：
  - `getDna.test.js`：未登录、题库下发已剥离 axis/pole、返回本人 dna。
  - `submitDna.test.js`：非法层级/答案不符/选项非法/层级未解锁；初级成功写 dna 且 type 正确；进阶解锁作答后重算；重测覆盖；无 profiles 文档时创建最小文档；既有资料字段保留。
  - `setupDb.test.js`：返回 `dnaQuestions: 'created'`/`'exists'` 且幂等。
  - `listProfiles.test.js`：VO 含 `dna` 概要 + `matchScore` 且**不含 answers**；加权排序（分高在前，同分/无分 createdAt 倒序，_id 稳定）；无感/下架/既有筛选叠加；storyTopic/storyType 过滤与未知值忽略；无资料查看者退化排序；createdAt 缺失回退 users.createdAt；分页正确。
  - `getProfileDetail.test.js`：`match` 计算、自我 null；dna 概要/详情分级；`consents` 含 dna；dna 授权 approved 后返回 dnaDetail、未授权/拒绝/撤销不带。
  - `consents.test.js` / `requestConsent` 相关：`field: 'dna'` 申请→同意→解锁→撤销全链路。
  - `updateProfile.test.js`：patch 含 `dna` 被拒。
  - 既有断言随 VO/consents 扩展同步更新。
- **E2E（真实云函数，遵守 `e2e-test` skill：App 级通道、共享会话、`getSharedSession`）**：
  - `tests/e2e/p5-dna.test.ts`：`setupDb` 幂等（含 dnaQuestions 种子）→ `getDna` 返回三级题库 → 通过页面完成初级 12 题提交 → `profiles.dna` 写入且页面展示类型 → 重测覆盖 → 遇见页 `onFilterChange({ filter: { storyTopic } })` 数据流 → 详情页匹配度/授权行渲染（能取到目标时断言；不可达分支如实声明）。
  - 部署前置入 README「P5 部署与验收」。

## 6. 文档与部署

- 新增云函数：`getDna`、`submitDna`（package.json 含 `wx-server-sdk ~2.6.3` 与固定 `"sax": "1.4.4"`；仓库未为新增云函数提供 package-lock，`--remote-npm-install` 部署已验证）。
- 修改云函数：`setupDb`（种子题库）、`listProfiles`、`getProfileDetail`、`requestConsent`。
- README 新增「P5 部署与验收」：部署清单（新增 2 + 修改 4）、部署后调一次 `setupDb` 播种 `config/dnaQuestions`、候选分批拉取说明、首次部署 Creating 状态重试说明、验收清单。
- 路线图 spec 状态行：P5 完成；README「后续路线」更新。
- 新集合：无（题库在既有 `config`，DNA 在既有 `profiles`，授权复用 `consents`）。

## 7. 边界与不做

- 不做「附近的人」（位置权限合规待单独评估）。
- 不改 IM/支付；`updateProfile` 不接受 dna 写入。
- 候选集全量分批拉取（1000/批 `skip`），不受云数据库单次 get 上限截断；候选极多时内存排序成本随数据量增长（后续如需可改游标分页）。
- 兼容表是人工策展的启发式分数，非心理测量学结论（文案不宣称科学测评）。
