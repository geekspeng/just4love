# P5 匹配增强（恋爱 DNA + 匹配度 + 故事筛选）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现路线图 P5：三级恋爱 DNA 问卷（MBTI 式 16 型）、标签/DNA 匹配度与遇见列表加权排序、故事话题/类型筛选与详情页 DNA 授权展示，全部走真实云函数与云端计算。

**Architecture:** 题库种子落在 `config/dnaQuestions`（`setupDb` 幂等写入）；新增 `getDna`/`submitDna` 两个云函数，`profiles.dna` 存计分结果；`listProfiles`/`getProfileDetail` 内联同一份 DNA 纯逻辑副本（云函数部署只打包 `index.js`，沿用项目 `notify`/`toCardVO` 的重复实现先例）；详情页 DNA 详情复用 P3 `consents` 授权流并扩展 `dna` 字段；前端新增 `pages/dna/dna` 问卷页并扩展筛选面板/资料卡/详情页/消息文案。

**Tech Stack:** 微信原生小程序（WXML/WXSS/JS）、微信云开发（云函数 + 云数据库）、Jest（unit/integration/e2e）、TDesign Miniprogram 组件、wechatide 自动化 CLI（E2E）。

## Global Constraints

- 所有业务能力用真实云函数与云端计算，不在前端页面造 mock 数据；集成测试可用既有 `tests/helpers/mock-db.js`。
- 云函数模块顶层不得 `require('wx-server-sdk')`（集成测试直接 require 本文件）；`getDb()` 懒加载。
- 云函数 `package.json` 依赖固定 `"wx-server-sdk": "~2.6.3"` 且显式 `"sax": "1.4.4"`（云端 Nodejs16.13，sax ≥1.6 会加载即崩）。
- 云函数部署只打包 `index.js`/`package.json` → 纯逻辑内联重复，不新增共享 JS 文件。
- 敏感值（真实 env、正式 appid）仅留本地，不入库；不要 `git add -f`/`--no-skip-worktree` `miniprogram/app.js` 与 `project.config.json`。
- `submitDna`/`listProfiles`/`getProfileDetail` 的 `// === 恋爱 DNA 纯逻辑` 代码块三份必须逐字节一致（`tests/unit/dna.test.js` 校验行为一致）。
- 不泄漏隐私：列表 VO 绝不返回 `profiles.dna.answers`；`dnaDetail` 仅本人/管理员/已授权可见。
- E2E 遵守 `.claude/skills/e2e-test`：App 级 evaluate 通道、`getSharedSession()` 共享会话、不在测试文件里关闭会话。
- 兼容表是人工策展启发式分数，文案不宣称科学测评。

---

## File Structure

- `cloudfunctions/setupDb/index.js`（改）：新增 `DNA_BANK` 题库常量、`seedDnaQuestions` 幂等种子。
- `cloudfunctions/getDna/index.js` + `package.json`（新）：题库下发（剥离 axis/pole）+ 我的 dna。
- `cloudfunctions/submitDna/index.js` + `package.json`（新）：内联 DNA 纯逻辑 + 提交/计分/持久化。
- `cloudfunctions/listProfiles/index.js`（改）：内联 DNA 纯逻辑 + `dna` 概要 + `matchScore` + 加权排序 + 故事筛选 + `createdAt` 回退。
- `cloudfunctions/getProfileDetail/index.js`（改）：内联 DNA 纯逻辑 + `dna` 概要 + `match` + `dnaDetail` 分级 + `consents.dna`。
- `cloudfunctions/requestConsent/index.js`（改）：`FIELDS` 增加 `dna`。
- `cloudfunctions/*/package.json`（改/新）：固定 sax。
- `miniprogram/utils/options.js`（改）：新增 `STORY_TYPES`。
- `miniprogram/components/filter-panel/index.*`（改）：故事话题/故事类型两个单选 picker。
- `miniprogram/components/profile-card/index.*`（改）：DNA 概要区块 + 匹配度徽标。
- `miniprogram/pages/profile-detail/profile-detail.*`（改）：匹配度区块 + DNA 授权行 + DNA 详情块。
- `miniprogram/pages/message/message.js`（改）：`dna` 字段文案。
- `miniprogram/pages/dna/dna.{js,json,wxml,wxss}`（新）：三级问卷页。
- `miniprogram/pages/mine/mine.js`（改）、`miniprogram/app.json`（改）：入口与注册。
- `tests/unit/dna.test.js`（新）、`tests/unit/options.test.js`／`filter-panel.test.js`／`profile-card.test.js`（改）。
- `tests/integration/getDna.test.js`（新）、`submitDna.test.js`（新）；`setupDb.test.js`／`listProfiles.test.js`／`getProfileDetail.test.js`／`consents.test.js`／`updateProfile.test.js`（改）。
- `tests/e2e/p5-dna.test.ts`（新）；`tests/e2e/p1-profile.test.ts`／`p4-verify.test.ts` 菜单断言（改）。
- `README.md`、`docs/superpowers/specs/2026-08-15-just4love-phased-roadmap-design.md`（改）。

---

### Task 1: setupDb 题库常量与幂等种子

**Files:**
- Modify: `cloudfunctions/setupDb/index.js`
- Modify: `cloudfunctions/setupDb/package.json`（固定 sax）
- Test: `tests/integration/setupDb.test.js`

**Interfaces:**
- Consumes: 无
- Produces: `exports.DNA_BANK`（`{ version, levels: [{ key, title, intro, questions: [{ id, text, options: [{ value, label, axis, pole }] }] }] }`）、`exports.seedDnaQuestions(db): Promise<'created'|'exists'>`

- [ ] **Step 1: 在 `cloudfunctions/setupDb/index.js` 加入题库常量与种子函数**

在 `DEFAULT_QUOTAS` 之后插入：

```js
// 恋爱 DNA 题库（config/dnaQuestions，setupDb 幂等种子）
// 三级：初级 12 题（每轴 3）/ 进阶 8 题（每轴 2）/ 深层 8 题（每轴 2）；
// 顺序解锁后累计每轴 3/5/7（奇数）→ 永不出现平票。
const DNA_BANK = {
  version: 1,
  levels: [
    {
      key: 'basic',
      title: '初级·趣味测试',
      intro: '12 道轻松小题，看看你的恋爱人格底色',
      questions: [
        { id: 'basic-q1', text: '周末突然空出一整天，你更想：', options: [
          { value: 'A', label: '约上朋友出去热闹一下', axis: 'EI', pole: 'E' },
          { value: 'B', label: '一个人安静地待着', axis: 'EI', pole: 'I' }] },
        { id: 'basic-q2', text: '到了一个都不熟的聚会，你通常：', options: [
          { value: 'A', label: '主动找几个人聊起来', axis: 'EI', pole: 'E' },
          { value: 'B', label: '先观察，再慢慢加入', axis: 'EI', pole: 'I' }] },
        { id: 'basic-q3', text: '忙碌一天后，你更能恢复精力的方式是：', options: [
          { value: 'A', label: '和朋友聊聊天', axis: 'EI', pole: 'E' },
          { value: 'B', label: '独处看看书或听歌', axis: 'EI', pole: 'I' }] },
        { id: 'basic-q4', text: '听朋友讲一件事时，你更留意：', options: [
          { value: 'A', label: '具体细节和发生的顺序', axis: 'SN', pole: 'S' },
          { value: 'B', label: '背后想表达的意思', axis: 'SN', pole: 'N' }] },
        { id: 'basic-q5', text: '旅行前你更兴奋的是：', options: [
          { value: 'A', label: '那里的美食和实景', axis: 'SN', pole: 'S' },
          { value: 'B', label: '想象这趟旅行会有怎样的故事', axis: 'SN', pole: 'N' }] },
        { id: 'basic-q6', text: '你更容易相信：', options: [
          { value: 'A', label: '亲眼看到的事实', axis: 'SN', pole: 'S' },
          { value: 'B', label: '直觉和整体感觉', axis: 'SN', pole: 'N' }] },
        { id: 'basic-q7', text: '朋友向你倾诉烦恼时，你的第一反应是：', options: [
          { value: 'A', label: '帮他分析怎么解决', axis: 'TF', pole: 'T' },
          { value: 'B', label: '先接住他的情绪', axis: 'TF', pole: 'F' }] },
        { id: 'basic-q8', text: '做决定时，你更看重：', options: [
          { value: 'A', label: '逻辑上是否合理', axis: 'TF', pole: 'T' },
          { value: 'B', label: '会不会伤害到别人的感受', axis: 'TF', pole: 'F' }] },
        { id: 'basic-q9', text: '被人质疑时，你更容易被哪句话打动：', options: [
          { value: 'A', label: '「你说得有道理」', axis: 'TF', pole: 'T' },
          { value: 'B', label: '「我懂你的感受」', axis: 'TF', pole: 'F' }] },
        { id: 'basic-q10', text: '出门旅行前，你更倾向：', options: [
          { value: 'A', label: '提前把行程安排好', axis: 'JP', pole: 'J' },
          { value: 'B', label: '到了再说，随性而走', axis: 'JP', pole: 'P' }] },
        { id: 'basic-q11', text: '面对截止日期，你通常：', options: [
          { value: 'A', label: '提前完成，留出余量', axis: 'JP', pole: 'J' },
          { value: 'B', label: '临近截止时效率最高', axis: 'JP', pole: 'P' }] },
        { id: 'basic-q12', text: '你的桌面或清单更常是：', options: [
          { value: 'A', label: '分类整齐', axis: 'JP', pole: 'J' },
          { value: 'B', label: '东西都在但有点乱', axis: 'JP', pole: 'P' }] },
      ],
    },
    {
      key: 'advanced',
      title: '进阶·人格测试',
      intro: '8 道情境题，进一步确认你的人格偏好',
      questions: [
        { id: 'advanced-q1', text: '需要做一个重要决定时，你更愿意：', options: [
          { value: 'A', label: '说出来，边聊边想清楚', axis: 'EI', pole: 'E' },
          { value: 'B', label: '在心里反复推演', axis: 'EI', pole: 'I' }] },
        { id: 'advanced-q2', text: '在团队里，你更常扮演：', options: [
          { value: 'A', label: '活跃气氛、推动讨论', axis: 'EI', pole: 'E' },
          { value: 'B', label: '安静观察、关键时刻发言', axis: 'EI', pole: 'I' }] },
        { id: 'advanced-q3', text: '学新东西时，你更喜欢：', options: [
          { value: 'A', label: '从具体例子和操作学起', axis: 'SN', pole: 'S' },
          { value: 'B', label: '先理解概念框架', axis: 'SN', pole: 'N' }] },
        { id: 'advanced-q4', text: '别人夸你想法多，通常是因为：', options: [
          { value: 'A', label: '你总能提出马上能用的办法', axis: 'SN', pole: 'S' },
          { value: 'B', label: '你总能联想到别人没想到的可能', axis: 'SN', pole: 'N' }] },
        { id: 'advanced-q5', text: '团队有人拖后腿时，你更想：', options: [
          { value: 'A', label: '把规则和标准讲清楚', axis: 'TF', pole: 'T' },
          { value: 'B', label: '先了解他的难处', axis: 'TF', pole: 'F' }] },
        { id: 'advanced-q6', text: '更让你不舒服的批评是：', options: [
          { value: 'A', label: '「你太不讲逻辑」', axis: 'TF', pole: 'T' },
          { value: 'B', label: '「你太不考虑别人感受」', axis: 'TF', pole: 'F' }] },
        { id: 'advanced-q7', text: '计划突然被打乱时，你：', options: [
          { value: 'A', label: '有点烦躁，想尽快重新安排好', axis: 'JP', pole: 'J' },
          { value: 'B', label: '觉得也不错，看看会怎样', axis: 'JP', pole: 'P' }] },
        { id: 'advanced-q8', text: '你更喜欢的生活节奏是：', options: [
          { value: 'A', label: '规律稳定、心中有数', axis: 'JP', pole: 'J' },
          { value: 'B', label: '灵活变化、保留惊喜', axis: 'JP', pole: 'P' }] },
      ],
    },
    {
      key: 'deep',
      title: '深层·灵魂测试',
      intro: '8 道走心题，看看亲密关系里的你',
      questions: [
        { id: 'deep-q1', text: '遇到低谷时，你会：', options: [
          { value: 'A', label: '找人聊聊，从交流里找回力量', axis: 'EI', pole: 'E' },
          { value: 'B', label: '自己消化，想通了再开口', axis: 'EI', pole: 'I' }] },
        { id: 'deep-q2', text: '你觉得更舒服的相处是：', options: [
          { value: 'A', label: '热热闹闹，彼此分享日常', axis: 'EI', pole: 'E' },
          { value: 'B', label: '安安静静，享受彼此在场', axis: 'EI', pole: 'I' }] },
        { id: 'deep-q3', text: '对未来的想象，你更依赖：', options: [
          { value: 'A', label: '已经发生的经验和积累', axis: 'SN', pole: 'S' },
          { value: 'B', label: '直觉里那个模糊但强烈的方向', axis: 'SN', pole: 'N' }] },
        { id: 'deep-q4', text: '面对一个问题，你更享受：', options: [
          { value: 'A', label: '把它一步步落到实处', axis: 'SN', pole: 'S' },
          { value: 'B', label: '发现它背后更深层的意义', axis: 'SN', pole: 'N' }] },
        { id: 'deep-q5', text: '如果必须给好友一个不中听的建议：', options: [
          { value: 'A', label: '直说问题在哪，哪怕有点扎心', axis: 'TF', pole: 'T' },
          { value: 'B', label: '先照顾他的情绪，再委婉表达', axis: 'TF', pole: 'F' }] },
        { id: 'deep-q6', text: '你心里的「公平」更接近：', options: [
          { value: 'A', label: '同一把尺子对所有人', axis: 'TF', pole: 'T' },
          { value: 'B', label: '按每个人的处境温柔对待', axis: 'TF', pole: 'F' }] },
        { id: 'deep-q7', text: '回顾一年，你更自豪的是：', options: [
          { value: 'A', label: '清单上的事一件件完成了', axis: 'JP', pole: 'J' },
          { value: 'B', label: '经历了不少计划外的精彩', axis: 'JP', pole: 'P' }] },
        { id: 'deep-q8', text: '面对未知的选择，你更倾向：', options: [
          { value: 'A', label: '先定方向，再一步步走', axis: 'JP', pole: 'J' },
          { value: 'B', label: '先迈一步，边走边看', axis: 'JP', pole: 'P' }] },
      ],
    },
  ],
};

// 幂等写入 config/dnaQuestions：不存在则建，存在不动
async function seedDnaQuestions(db) {
  const doc = db.collection('config').doc('dnaQuestions');
  try {
    await doc.get();
    return 'exists';
  } catch (e) {
    await doc.set({ data: JSON.parse(JSON.stringify(DNA_BANK)) });
    return 'created';
  }
}
```

在 `exports.main` 里 `out.quotas = await seedQuotaConfig(db);` 之后加：

```js
  out.dnaQuestions = await seedDnaQuestions(db);
```

文件末尾加导出：

```js
exports.DNA_BANK = DNA_BANK;
exports.seedDnaQuestions = seedDnaQuestions;
```

- [ ] **Step 2: `cloudfunctions/setupDb/package.json` 固定 sax**

把 dependencies 改为：

```json
  "dependencies": {
    "wx-server-sdk": "~2.6.3",
    "sax": "1.4.4"
  }
```

- [ ] **Step 3: 扩展 `tests/integration/setupDb.test.js`**

```js
// tests/integration/setupDb.test.js —— setupDb 配额与 DNA 题库种子（幂等）
const { createMockDb } = require('../helpers/mock-db.js');
const {
  seedQuotaConfig, seedDnaQuestions, DNA_BANK,
} = require('../../cloudfunctions/setupDb/index.js');

describe('cloudfunctions/setupDb seedQuotaConfig', () => {
  test('config 无文档时写入默认配额，再次执行不覆盖', async () => {
    const db = createMockDb();
    expect(await seedQuotaConfig(db)).toBe('created');
    const doc = await db.collection('config').doc('quotas').get();
    expect(doc.data.normal).toBe(5);
    expect(doc.data.verified).toBe(15);
    await db.collection('config').doc('quotas').set({ data: { normal: 9, verified: 15 } });
    expect(await seedQuotaConfig(db)).toBe('exists');
    const after = await db.collection('config').doc('quotas').get();
    expect(after.data.normal).toBe(9);
  });
});

describe('cloudfunctions/setupDb seedDnaQuestions', () => {
  test('题库结构：三级 12/8/8 题；每级每轴题数 3/2/2；选项 A/B 对应两极；id 全局唯一', () => {
    expect(DNA_BANK.levels.map((l) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    expect(DNA_BANK.levels.map((l) => l.questions.length)).toEqual([12, 8, 8]);
    const axes = ['EI', 'SN', 'TF', 'JP'];
    DNA_BANK.levels.forEach((lv, idx) => {
      const perAxis = idx === 0 ? 3 : 2;
      for (const axis of axes) {
        const qs = lv.questions.filter((q) => q.options[0].axis === axis);
        expect(qs).toHaveLength(perAxis);
        qs.forEach((q) => {
          expect(q.options.map((o) => o.value)).toEqual(['A', 'B']);
          expect(q.options[0].axis).toBe(axis);
          expect(q.options[1].axis).toBe(axis);
          expect(q.options[0].pole).toBe(axis[0]);
          expect(q.options[1].pole).toBe(axis[1]);
        });
      }
    });
    const ids = DNA_BANK.levels.reduce((acc, lv) => acc.concat(lv.questions.map((q) => q.id)), []);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(28);
  });

  test('幂等：无文档写入，再次执行不覆盖已有内容', async () => {
    const db = createMockDb();
    expect(await seedDnaQuestions(db)).toBe('created');
    const doc = await db.collection('config').doc('dnaQuestions').get();
    expect(doc.data.levels).toHaveLength(3);
    expect(doc.data.version).toBe(1);
    await db.collection('config').doc('dnaQuestions').set({ data: { version: 99, levels: [] } });
    expect(await seedDnaQuestions(db)).toBe('exists');
    expect((await db.collection('config').doc('dnaQuestions').get()).data.version).toBe(99);
  });
});
```

- [ ] **Step 4: 运行测试**

Run: `npm run test:integration -- tests/integration/setupDb.test.js`
Expected: PASS（4 个用例）

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/setupDb/index.js cloudfunctions/setupDb/package.json tests/integration/setupDb.test.js
git commit -m "feat(cloud): setupDb 种子恋爱 DNA 三级题库（config/dnaQuestions）+ sax 固定"
```

---

### Task 2: getDna 云函数（题库下发 + 我的结果）

**Files:**
- Create: `cloudfunctions/getDna/index.js`
- Create: `cloudfunctions/getDna/package.json`
- Test: `tests/integration/getDna.test.js`

**Interfaces:**
- Consumes: Task 1 `DNA_BANK`（测试播种用）、`profiles.dna`
- Produces: `exports.getDnaByOpenid(openid, db)` → `{ levels, dna, version } | { error: 'login required' | 'not configured' }`；leaves 的 `questions[].options` 仅保留 `{ value, label }`

- [ ] **Step 1: 新建 `cloudfunctions/getDna/index.js`**

```js
// getDna 云函数 —— 恋爱 DNA 题库下发（剥离 axis/pole）+ 我的当前结果
// 入参：无。返回 { levels, dna, version } 或 { error: 'login required' | 'not configured' | 'internal error' }。
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

function sanitizeLevels(bank) {
  return (bank.levels || []).map((lv) => ({
    key: lv.key,
    title: lv.title,
    intro: lv.intro || '',
    questions: (lv.questions || []).map((q) => ({
      id: q.id,
      text: q.text,
      options: (q.options || []).map((o) => ({ value: o.value, label: o.label })),
    })),
  }));
}

async function getDnaByOpenid(openid, db) {
  const users = await db.collection('users').where({ openid }).get();
  if (users.data.length === 0) return { error: 'login required' };
  let bank;
  try {
    bank = (await db.collection('config').doc('dnaQuestions').get()).data;
  } catch (e) {
    return { error: 'not configured' };
  }
  if (!bank || !Array.isArray(bank.levels) || bank.levels.length === 0) return { error: 'not configured' };
  const pf = await db.collection('profiles').where({ openid }).get();
  const dna = (pf.data[0] && pf.data[0].dna) || null;
  return { levels: sanitizeLevels(bank), dna, version: bank.version || 1 };
}

exports.main = async () => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    return await getDnaByOpenid(cloud.getWXContext().OPENID, getDb());
  } catch (e) {
    console.error('[getDna] failed:', e);
    return { error: 'internal error' };
  }
};
exports.getDnaByOpenid = getDnaByOpenid;
```

- [ ] **Step 2: 新建 `cloudfunctions/getDna/package.json`**

```json
{
  "name": "getDna",
  "version": "1.0.0",
  "description": "恋爱 DNA 题库下发与我的当前结果",
  "main": "index.js",
  "dependencies": {
    "wx-server-sdk": "~2.6.3",
    "sax": "1.4.4"
  },
  "private": true
}
```

- [ ] **Step 3: 新建 `tests/integration/getDna.test.js`**

```js
// tests/integration/getDna.test.js —— getDna 云函数（题库下发/剥离计分字段/本人结果）
const { createMockDb } = require('../helpers/mock-db.js');
const { getDnaByOpenid } = require('../../cloudfunctions/getDna/index.js');
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');

const DNA = {
  version: 1, level: 1, completedLevels: ['basic'],
  answers: { 'basic-q1': 'A' }, axes: { EI: { E: 3, I: 0 } },
  type: 'ENFP', typeLabel: '热情灵感家', updatedAt: '2026-12-19T00:00:00Z',
};

function seed() {
  return createMockDb({
    users: { u1: { _id: 'u1', openid: 'o-a', role: 'normal', guestNo: 'J0001' } },
    profiles: { p1: { _id: 'p1', openid: 'o-a', basicInit: true, dna: DNA } },
    config: { dnaQuestions: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))) },
  });
}

describe('cloudfunctions/getDna', () => {
  test('游客（无 users 文档）→ login required', async () => {
    expect(await getDnaByOpenid('o-stranger', seed())).toEqual({ error: 'login required' });
  });

  test('题库缺失 → not configured', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o-a' } } });
    expect(await getDnaByOpenid('o-a', db)).toEqual({ error: 'not configured' });
  });

  test('成功：三级题库下发，选项剥离 axis/pole，返回本人 dna 与版本', async () => {
    const res = await getDnaByOpenid('o-a', seed());
    expect(res.version).toBe(1);
    expect(res.levels.map((l) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    expect(res.levels.map((l) => l.questions.length)).toEqual([12, 8, 8]);
    expect(res.levels[0].title).toBe('初级·趣味测试');
    const opt = res.levels[0].questions[0].options[0];
    expect(Object.keys(opt).sort()).toEqual(['label', 'value']);
    expect(opt.axis).toBeUndefined();
    expect(opt.pole).toBeUndefined();
    expect(res.dna).toEqual(DNA);
  });

  test('已登录但无 profile 文档 → dna 为 null', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o-a' } },
      config: { dnaQuestions: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))) },
    });
    const res = await getDnaByOpenid('o-a', db);
    expect(res.error).toBeUndefined();
    expect(res.dna).toBeNull();
    expect(res.levels).toHaveLength(3);
  });
});
```

- [ ] **Step 4: 运行测试**

Run: `npm run test:integration -- tests/integration/getDna.test.js`
Expected: PASS（4 个用例）

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/getDna tests/integration/getDna.test.js
git commit -m "feat(cloud): getDna 云函数——恋爱 DNA 题库下发（剥离计分轴）与本人结果"
```

---

### Task 3: DNA 纯逻辑 + submitDna 云函数 + 单元测试

**Files:**
- Create: `cloudfunctions/submitDna/index.js`
- Create: `cloudfunctions/submitDna/package.json`
- Create: `tests/unit/dna.test.js`
- Create: `tests/integration/submitDna.test.js`

**Interfaces:**
- Consumes: Task 1 `DNA_BANK`（`config/dnaQuestions`）；`users`、`profiles`
- Produces: `exports.submitDnaByOpenid(openid, levelKey, answers, db)` → `{ dna } | { error }`；`exports.dnaLib`（纯函数集，后续 Task 4/5 同块复制）；`profiles.dna` 形状见下

`cloudfunctions/submitDna/index.js` 完整内容：

```js
// submitDna 云函数 —— 提交某一级恋爱 DNA 问卷 → 服务端计分写入 profiles.dna
// 入参 { levelKey, answers }；错误：login required / not configured / invalid level / invalid answers / level locked
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

// === 恋爱 DNA 纯逻辑（submitDna / listProfiles / getProfileDetail 三处同步副本）===
// 云函数部署只打包 index.js，故内联；改一处必须三处逐字节同步（tests/unit/dna.test.js 校验）。
const DNA_TYPES = [
  'ISTJ', 'ISFJ', 'INFJ', 'INTJ', 'ISTP', 'ISFP', 'INFP', 'INTP',
  'ESTP', 'ESFP', 'ENFP', 'ENTP', 'ESTJ', 'ESFJ', 'ENFJ', 'ENTJ',
];
const DNA_TYPE_LABELS = {
  ISTJ: '务实守护者', ISFJ: '温暖照料者', INFJ: '深度理想家', INTJ: '冷静策略家',
  ISTP: '灵活实干家', ISFP: '温柔体验家', INFP: '浪漫理想者', INTP: '好奇思考者',
  ESTP: '行动冒险家', ESFP: '快乐气氛家', ENFP: '热情灵感家', ENTP: '机敏辩思者',
  ESTJ: '高效组织者', ESFJ: '热心协调者', ENFJ: '鼓舞引路人', ENTJ: '果断领航者',
};
const DNA_BASE_BY_DISTANCE = { 0: 88, 1: 78, 2: 70, 3: 74, 4: 82 };
const DNA_OVERRIDES = {
  'ENFP-INFJ': 96, 'ENFP-INTJ': 95, 'ENFJ-INFP': 96, 'ENTP-INTJ': 90,
  'ENTJ-INTP': 90, 'ESFP-ISTJ': 92, 'ESFP-ISFJ': 92, 'ESFJ-ISFP': 92,
  'ESTJ-ISFP': 90, 'ENTJ-INFP': 88, 'ENFJ-INTP': 86, 'ENTP-INFJ': 88,
  'ENFP-ISTJ': 84, 'ESFJ-ISTP': 86, 'ENFJ-ISFP': 88,
};
const DNA_AXES = [
  { key: 'EI', poles: ['E', 'I'] }, { key: 'SN', poles: ['S', 'N'] },
  { key: 'TF', poles: ['T', 'F'] }, { key: 'JP', poles: ['J', 'P'] },
];

function dnaCompat(a, b) {
  if (DNA_TYPES.indexOf(a) < 0 || DNA_TYPES.indexOf(b) < 0) return null;
  const pair = a < b ? a + '-' + b : b + '-' + a;
  if (DNA_OVERRIDES[pair] !== undefined) return DNA_OVERRIDES[pair];
  let d = 0;
  for (let i = 0; i < 4; i += 1) if (a[i] !== b[i]) d += 1;
  return DNA_BASE_BY_DISTANCE[d];
}
function dnaCompatTable() {
  return DNA_TYPES.map((a) => DNA_TYPES.map((b) => dnaCompat(a, b)));
}
function dnaFlattenTags(tags) {
  const set = new Set();
  if (tags && typeof tags === 'object') {
    for (const key of Object.keys(tags)) {
      const arr = tags[key];
      if (Array.isArray(arr)) for (const t of arr) if (typeof t === 'string' && t) set.add(t);
    }
  }
  return set;
}
function dnaTagScore(tagsA, tagsB) {
  const a = dnaFlattenTags(tagsA);
  const b = dnaFlattenTags(tagsB);
  if (a.size === 0 && b.size === 0) return null;
  let common = 0;
  for (const t of a) if (b.has(t)) common += 1;
  return Math.round((common / (a.size + b.size - common)) * 100);
}
function dnaCombineScores(tag, compatScore) {
  const hasT = typeof tag === 'number';
  const hasC = typeof compatScore === 'number';
  if (!hasT && !hasC) return null;
  if (hasT && hasC) return Math.round((tag + compatScore) / 2);
  return hasT ? tag : compatScore;
}
function dnaComputeMatch(myProfile, targetProfile) {
  const my = myProfile || {};
  const other = targetProfile || {};
  const tag = dnaTagScore(my.tags, other.tags);
  const myType = (my.dna && my.dna.type) || null;
  const theirType = (other.dna && other.dna.type) || null;
  const compatScore = (myType && theirType) ? dnaCompat(myType, theirType) : null;
  const score = dnaCombineScores(tag, compatScore);
  if (score === null) return null;
  return { score, tagScore: tag, compatScore, myType, theirType };
}
function dnaEmptyAxes() {
  return { EI: { E: 0, I: 0 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 } };
}
function dnaComputeAxes(levels, completedLevels, answers) {
  const axes = dnaEmptyAxes();
  const done = new Set(completedLevels || []);
  for (const level of levels || []) {
    if (!done.has(level.key)) continue;
    for (const q of level.questions || []) {
      const val = answers && answers[q.id];
      const opt = (q.options || []).find((o) => o.value === val);
      if (opt && axes[opt.axis] && axes[opt.axis][opt.pole] !== undefined) {
        axes[opt.axis][opt.pole] += 1;
      }
    }
  }
  return axes;
}
function dnaDeriveType(axes) {
  const a = axes || dnaEmptyAxes();
  let type = '';
  for (const { key, poles } of DNA_AXES) {
    const c = a[key] || {};
    type += (c[poles[0]] || 0) >= (c[poles[1]] || 0) ? poles[0] : poles[1];
  }
  return type;
}
function dnaToSummary(dna) {
  if (!dna || !dna.type) return null;
  return { level: dna.level, type: dna.type, typeLabel: dna.typeLabel };
}
const DNA_LIB = {
  TYPES: DNA_TYPES, TYPE_LABELS: DNA_TYPE_LABELS, compat: dnaCompat, compatTable: dnaCompatTable,
  flattenTags: dnaFlattenTags, tagScore: dnaTagScore, combineScores: dnaCombineScores,
  computeMatch: dnaComputeMatch, computeAxes: dnaComputeAxes, deriveType: dnaDeriveType,
  toSummary: dnaToSummary,
};
// === 恋爱 DNA 纯逻辑结束 ===

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

function validateAnswers(level, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
  if (Object.keys(answers).length !== level.questions.length) return false;
  for (const q of level.questions) {
    if (!Object.prototype.hasOwnProperty.call(answers, q.id)) return false;
    if (!(q.options || []).some((o) => o.value === answers[q.id])) return false;
  }
  return true;
}

async function submitDnaByOpenid(openid, levelKey, answers, db) {
  const users = await db.collection('users').where({ openid }).get();
  if (users.data.length === 0) return { error: 'login required' };
  const user = users.data[0];

  let bank;
  try {
    bank = (await db.collection('config').doc('dnaQuestions').get()).data;
  } catch (e) {
    bank = null;
  }
  if (!bank || !Array.isArray(bank.levels) || bank.levels.length === 0) return { error: 'not configured' };

  const idx = bank.levels.findIndex((lv) => lv.key === levelKey);
  if (idx < 0) return { error: 'invalid level' };
  const level = bank.levels[idx];
  if (!validateAnswers(level, answers)) return { error: 'invalid answers' };

  const profiles = db.collection('profiles');
  const found = await profiles.where({ openid }).get();
  const existing = found.data[0] || null;
  const prevDna = (existing && existing.dna) || null;
  const prevCompleted = (prevDna && Array.isArray(prevDna.completedLevels)) ? prevDna.completedLevels : [];

  for (let i = 0; i < idx; i += 1) {
    if (prevCompleted.indexOf(bank.levels[i].key) < 0) return { error: 'level locked' };
  }

  const mergedAnswers = Object.assign({}, (prevDna && prevDna.answers) || {});
  for (const q of level.questions) mergedAnswers[q.id] = answers[q.id];

  const doneSet = new Set(prevCompleted);
  doneSet.add(level.key);
  const completedLevels = bank.levels.map((lv) => lv.key).filter((k) => doneSet.has(k));
  const axes = dnaComputeAxes(bank.levels, completedLevels, mergedAnswers);
  const type = dnaDeriveType(axes);
  const now = new Date().toISOString();
  const dna = {
    version: bank.version || 1,
    level: completedLevels.length,
    completedLevels,
    answers: mergedAnswers,
    axes,
    type,
    typeLabel: DNA_TYPE_LABELS[type] || type,
    updatedAt: now,
  };

  if (existing) {
    const merged = JSON.parse(JSON.stringify(existing));
    merged.dna = dna;
    merged.updatedAt = now;
    const payload = JSON.parse(JSON.stringify(merged));
    delete payload._id;
    await profiles.doc(existing._id).set({ data: payload });
  } else {
    await profiles.add({
      data: {
        openid, userId: user._id, basicInit: false,
        basic: {}, about: {}, privacy: {}, album: [], stories: [], tags: {},
        dna, createdAt: now, updatedAt: now,
      },
    });
  }
  return { dna };
}

exports.main = async (event) => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    const openid = cloud.getWXContext().OPENID;
    const e = event || {};
    return await submitDnaByOpenid(openid, e.levelKey, e.answers, getDb());
  } catch (e) {
    console.error('[submitDna] failed:', e);
    return { error: 'internal error' };
  }
};
exports.submitDnaByOpenid = submitDnaByOpenid;
exports.dnaLib = DNA_LIB;
```

- [ ] **Step 1: 新建 `cloudfunctions/submitDna/package.json`**

```json
{
  "name": "submitDna",
  "version": "1.0.0",
  "description": "提交恋爱 DNA 问卷并计分写入 profiles.dna",
  "main": "index.js",
  "dependencies": {
    "wx-server-sdk": "~2.6.3",
    "sax": "1.4.4"
  },
  "private": true
}
```

- [ ] **Step 2: 新建 `tests/unit/dna.test.js`（纯逻辑）**

```js
// tests/unit/dna.test.js —— 恋爱 DNA 纯逻辑（计分/16 型/兼容表/标签与匹配度）
const { dnaLib } = require('../../cloudfunctions/submitDna/index.js');
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');

// 按题库给某级全选同一选项（A 或 B）
function answersFor(levelKey, value) {
  const lv = DNA_BANK.levels.find((l) => l.key === levelKey);
  const out = {};
  lv.questions.forEach((q) => { out[q.id] = value; });
  return out;
}

describe('dnaLib 16 型兼容表', () => {
  test('16 型与中文昵称一一对应', () => {
    expect(dnaLib.TYPES).toHaveLength(16);
    dnaLib.TYPES.forEach((t) => expect(typeof dnaLib.TYPE_LABELS[t]).toBe('string'));
    expect(Object.keys(dnaLib.TYPE_LABELS)).toHaveLength(16);
  });

  test('兼容表：16×16、对称、值域 40..100 整数、对角线 88', () => {
    const table = dnaLib.compatTable();
    expect(table).toHaveLength(16);
    table.forEach((row, i) => {
      expect(row).toHaveLength(16);
      row.forEach((v, j) => {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(40);
        expect(v).toBeLessThanOrEqual(100);
        expect(v).toBe(table[j][i]);
      });
      expect(row[i]).toBe(88);
    });
  });

  test('锚点对（策展覆盖高于基础分）与越界返回 null', () => {
    expect(dnaLib.compat('ENFP', 'INFJ')).toBe(96);
    expect(dnaLib.compat('INTJ', 'ENFP')).toBe(95);
    expect(dnaLib.compat('INFP', 'ENFJ')).toBe(96);
    expect(dnaLib.compat('ESFJ', 'ISTP')).toBe(86);
    expect(dnaLib.compat('INFJ', 'ESTP')).toBe(82); // 4 字母全异基础分
    expect(dnaLib.compat('ENFP', 'ESTP')).toBe(70); // 2 字母不同基础分
    expect(dnaLib.compat('XXXX', 'ENFP')).toBeNull();
  });
});

describe('dnaLib 标签与匹配度', () => {
  test('tagScore：双空 null、同集 100、无交集 0、部分交集取整、对称', () => {
    expect(dnaLib.tagScore({}, {})).toBeNull();
    expect(dnaLib.tagScore(null, null)).toBeNull();
    expect(dnaLib.tagScore({ hobby: ['旅行'] }, { hobby: ['旅行'] })).toBe(100);
    expect(dnaLib.tagScore({ hobby: ['旅行'] }, { hobby: ['摄影'] })).toBe(0);
    expect(dnaLib.tagScore({ hobby: ['旅行', '美食'] }, { hobby: ['美食', '摄影'] })).toBe(33);
    expect(dnaLib.tagScore({ hobby: ['旅行', '美食'] }, { hobby: ['美食', '摄影'] }))
      .toBe(dnaLib.tagScore({ hobby: ['美食', '摄影'] }, { hobby: ['旅行', '美食'] }));
  });

  test('combineScores：双项平均、单项退化、全无 null', () => {
    expect(dnaLib.combineScores(50, 96)).toBe(73);
    expect(dnaLib.combineScores(50, null)).toBe(50);
    expect(dnaLib.combineScores(null, 80)).toBe(80);
    expect(dnaLib.combineScores(null, null)).toBeNull();
  });

  test('computeMatch：标签 + DNA 双项；缺项退化；全无返回 null', () => {
    const me = { tags: { hobby: ['旅行', '美食'] }, dna: { type: 'ENFP' } };
    const target = { tags: { hobby: ['美食', '摄影'] }, dna: { type: 'INFJ' } };
    expect(dnaLib.computeMatch(me, target)).toEqual({
      score: 65, tagScore: 33, compatScore: 96, myType: 'ENFP', theirType: 'INFJ',
    });
    const tagOnly = dnaLib.computeMatch(me, { tags: { hobby: ['美食', '摄影'] } });
    expect(tagOnly).toEqual({ score: 33, tagScore: 33, compatScore: null, myType: 'ENFP', theirType: null });
    const dnaOnly = dnaLib.computeMatch({ dna: { type: 'ENFP' } }, { dna: { type: 'INFJ' } });
    expect(dnaOnly).toEqual({ score: 96, tagScore: null, compatScore: 96, myType: 'ENFP', theirType: 'INFJ' });
    expect(dnaLib.computeMatch({}, {})).toBeNull();
  });
});

describe('dnaLib 计分与类型', () => {
  test('初级全选 A → ESTJ；全选 B → INFP（无平票）', () => {
    const aAxes = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answersFor('basic', 'A'));
    expect(aAxes).toEqual({
      EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 },
    });
    expect(dnaLib.deriveType(aAxes)).toBe('ESTJ');
    const bAxes = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answersFor('basic', 'B'));
    expect(dnaLib.deriveType(bAxes)).toBe('INFP');
  });

  test('三级累计每轴 7 题（奇数）永不平票；未完成层级答案不计分', () => {
    const answers = Object.assign(
      {}, answersFor('basic', 'A'), answersFor('advanced', 'A'), answersFor('deep', 'A')
    );
    const all = dnaLib.computeAxes(DNA_BANK.levels, ['basic', 'advanced', 'deep'], answers);
    expect(all.EI).toEqual({ E: 7, I: 0 });
    expect(dnaLib.deriveType(all)).toBe('ESTJ');
    const partial = dnaLib.computeAxes(DNA_BANK.levels, ['basic'], answers);
    expect(partial.EI).toEqual({ E: 3, I: 0 });
  });

  test('toSummary：无 dna/无 type → null；有则只暴露概要三字段', () => {
    expect(dnaLib.toSummary(null)).toBeNull();
    expect(dnaLib.toSummary({ level: 1 })).toBeNull();
    expect(dnaLib.toSummary({ level: 1, type: 'ESTJ', typeLabel: '高效组织者', answers: { x: 'A' } }))
      .toEqual({ level: 1, type: 'ESTJ', typeLabel: '高效组织者' });
  });
});
```

- [ ] **Step 3: 新建 `tests/integration/submitDna.test.js`**

```js
// tests/integration/submitDna.test.js —— submitDna 云函数（校验/解锁/计分/重测/建档）
const { createMockDb } = require('../helpers/mock-db.js');
const { submitDnaByOpenid } = require('../../cloudfunctions/submitDna/index.js');
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');

function answersFor(levelKey, value) {
  const lv = DNA_BANK.levels.find((l) => l.key === levelKey);
  const out = {};
  lv.questions.forEach((q) => { out[q.id] = value; });
  return out;
}

function seed(withProfile) {
  const initial = {
    users: { u1: { _id: 'u1', openid: 'o-a', role: 'normal', guestNo: 'J0001' } },
    profiles: {},
    config: { dnaQuestions: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))) },
  };
  if (withProfile) {
    initial.profiles.p1 = {
      _id: 'p1', openid: 'o-a', userId: 'u1', basicInit: true,
      basic: { nickname: '小鱼', guestNo: 'J0001' },
      about: { city: '广东省 深圳市' }, privacy: {}, album: [], stories: [], tags: { hobby: ['旅行'] },
      createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z',
    };
  }
  return createMockDb(initial);
}

describe('cloudfunctions/submitDna', () => {
  test('错误路径：未登录 / 未配置 / 非法层级 / 非法答案', async () => {
    expect(await submitDnaByOpenid('o-stranger', 'basic', answersFor('basic', 'A'), seed(true)))
      .toEqual({ error: 'login required' });
    const noBank = createMockDb({ users: { u1: { _id: 'u1', openid: 'o-a' } } });
    expect(await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), noBank))
      .toEqual({ error: 'not configured' });
    expect(await submitDnaByOpenid('o-a', 'nope', answersFor('basic', 'A'), seed(true)))
      .toEqual({ error: 'invalid level' });
    expect(await submitDnaByOpenid('o-a', 'basic', {}, seed(true)))
      .toEqual({ error: 'invalid answers' });
    const missingOne = answersFor('basic', 'A');
    delete missingOne['basic-q1'];
    expect(await submitDnaByOpenid('o-a', 'basic', missingOne, seed(true)))
      .toEqual({ error: 'invalid answers' });
    const badValue = Object.assign(answersFor('basic', 'A'), { 'basic-q1': 'C' });
    expect(await submitDnaByOpenid('o-a', 'basic', badValue, seed(true)))
      .toEqual({ error: 'invalid answers' });
  });

  test('层级顺序解锁：未完成 basic 不能答 advanced/deep', async () => {
    const db = seed(true);
    expect(await submitDnaByOpenid('o-a', 'advanced', answersFor('advanced', 'A'), db))
      .toEqual({ error: 'level locked' });
    await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    expect(await submitDnaByOpenid('o-a', 'deep', answersFor('deep', 'A'), db))
      .toEqual({ error: 'level locked' });
  });

  test('初级成功：写入 profiles.dna（ESTJ），既有资料字段与 createdAt 保留', async () => {
    const db = seed(true);
    const res = await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    expect(res.dna.type).toBe('ESTJ');
    expect(res.dna.typeLabel).toBe('高效组织者');
    expect(res.dna.level).toBe(1);
    expect(res.dna.completedLevels).toEqual(['basic']);
    expect(Object.keys(res.dna.answers)).toHaveLength(12);
    expect(res.dna.axes).toEqual({
      EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 },
    });
    const saved = (await db.collection('profiles').doc('p1').get()).data;
    expect(saved.dna.type).toBe('ESTJ');
    expect(saved.basic.nickname).toBe('小鱼');
    expect(saved.tags.hobby).toEqual(['旅行']);
    expect(saved.createdAt).toBe('2026-08-01T00:00:00Z');
  });

  test('进阶解锁：完成 basic 后可答 advanced，累计重算 level=2', async () => {
    const db = seed(true);
    await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    const res = await submitDnaByOpenid('o-a', 'advanced', answersFor('advanced', 'A'), db);
    expect(res.dna.level).toBe(2);
    expect(res.dna.completedLevels).toEqual(['basic', 'advanced']);
    expect(res.dna.axes.EI).toEqual({ E: 5, I: 0 });
    expect(res.dna.type).toBe('ESTJ');
    expect(Object.keys(res.dna.answers)).toHaveLength(20);
  });

  test('重测：同层级覆盖答案并重算类型，后续层级已完成状态保留', async () => {
    const db = seed(true);
    await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'A'), db);
    await submitDnaByOpenid('o-a', 'advanced', answersFor('advanced', 'A'), db);
    // 重测 basic 全选 B（basic: I3/N3/F3/P3）+ advanced 仍全 A（E2/S2/T2/J2）
    // → I + N + F + P = INFP
    const res = await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'B'), db);
    expect(res.dna.level).toBe(2);
    expect(res.dna.completedLevels).toEqual(['basic', 'advanced']);
    expect(res.dna.axes.EI).toEqual({ E: 2, I: 3 });
    expect(res.dna.type).toBe('INFP');
  });

  test('无 profiles 文档：创建最小文档并写入 dna', async () => {
    const db = seed(false);
    const res = await submitDnaByOpenid('o-a', 'basic', answersFor('basic', 'B'), db);
    expect(res.dna.type).toBe('INFP');
    const all = await db.collection('profiles').where({ openid: 'o-a' }).get();
    expect(all.data).toHaveLength(1);
    expect(all.data[0].basicInit).toBe(false);
    expect(all.data[0].userId).toBe('u1');
    expect(all.data[0].dna.type).toBe('INFP');
  });
});
```

> 注：上述「重测」期望 `INFP` 已按题库计分推导（basic 全 B：I/N/F/P；advanced 全 A：E/S/T/J，各轴 3 胜 2）。

- [ ] **Step 4: 运行单元 + 集成测试**

Run: `npm run test:unit -- tests/unit/dna.test.js`
Expected: PASS
Run: `npm run test:integration -- tests/integration/submitDna.test.js`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/submitDna tests/unit/dna.test.js tests/integration/submitDna.test.js
git commit -m "feat(cloud): submitDna 云函数 + 恋爱 DNA 计分/16 型/兼容表纯逻辑与测试"
```

---

### Task 4: listProfiles —— dna 概要、匹配度加权排序、故事筛选

**Files:**
- Modify: `cloudfunctions/listProfiles/index.js`（整体替换，保留原有导出名）
- Modify: `cloudfunctions/listProfiles/package.json`（固定 sax）
- Test: `tests/integration/listProfiles.test.js`

**Interfaces:**
- Consumes: Task 3 DNA 纯逻辑块（同字节内联）、Task 1 题库无关
- Produces: `listProfilesByOpenid(openid, filter, page, pageSize, db)`；返回项 VO 新增 `dna`（`dnaToSummary`）与 `matchScore`（`number|null`）；`filter.storyTopic`/`filter.storyType`；`exports.dnaLib`

- [ ] **Step 1: 重写 `cloudfunctions/listProfiles/index.js`**

```js
// listProfiles 云函数 —— 「遇见」列表：筛选 + 匹配度加权排序 + 分页 + 脱敏 CardVO
// 入参 { filter, page, pageSize }；filter 含既有标量维度 + storyTopic/storyType。
// 流程：DB where/orderBy/limit(1000) → 内存过滤（下架/无感/故事）→ 匹配度 → 排序 → 内存切页。
// 排序：有 matchScore 在前按 score 降序；无分在后；同分按 createdAt 降序（缺省回退 users.createdAt）→ _id 升序稳定。
// 注意：模块顶层不得 require('wx-server-sdk')（集成测试直接 require 本文件）。

// === 恋爱 DNA 纯逻辑（submitDna / listProfiles / getProfileDetail 三处同步副本）===
// 云函数部署只打包 index.js，故内联；改一处必须三处逐字节同步（tests/unit/dna.test.js 校验）。
const DNA_TYPES = [
  'ISTJ', 'ISFJ', 'INFJ', 'INTJ', 'ISTP', 'ISFP', 'INFP', 'INTP',
  'ESTP', 'ESFP', 'ENFP', 'ENTP', 'ESTJ', 'ESFJ', 'ENFJ', 'ENTJ',
];
const DNA_TYPE_LABELS = {
  ISTJ: '务实守护者', ISFJ: '温暖照料者', INFJ: '深度理想家', INTJ: '冷静策略家',
  ISTP: '灵活实干家', ISFP: '温柔体验家', INFP: '浪漫理想者', INTP: '好奇思考者',
  ESTP: '行动冒险家', ESFP: '快乐气氛家', ENFP: '热情灵感家', ENTP: '机敏辩思者',
  ESTJ: '高效组织者', ESFJ: '热心协调者', ENFJ: '鼓舞引路人', ENTJ: '果断领航者',
};
const DNA_BASE_BY_DISTANCE = { 0: 88, 1: 78, 2: 70, 3: 74, 4: 82 };
const DNA_OVERRIDES = {
  'ENFP-INFJ': 96, 'ENFP-INTJ': 95, 'ENFJ-INFP': 96, 'ENTP-INTJ': 90,
  'ENTJ-INTP': 90, 'ESFP-ISTJ': 92, 'ESFP-ISFJ': 92, 'ESFJ-ISFP': 92,
  'ESTJ-ISFP': 90, 'ENTJ-INFP': 88, 'ENFJ-INTP': 86, 'ENTP-INFJ': 88,
  'ENFP-ISTJ': 84, 'ESFJ-ISTP': 86, 'ENFJ-ISFP': 88,
};
const DNA_AXES = [
  { key: 'EI', poles: ['E', 'I'] }, { key: 'SN', poles: ['S', 'N'] },
  { key: 'TF', poles: ['T', 'F'] }, { key: 'JP', poles: ['J', 'P'] },
];

function dnaCompat(a, b) {
  if (DNA_TYPES.indexOf(a) < 0 || DNA_TYPES.indexOf(b) < 0) return null;
  const pair = a < b ? a + '-' + b : b + '-' + a;
  if (DNA_OVERRIDES[pair] !== undefined) return DNA_OVERRIDES[pair];
  let d = 0;
  for (let i = 0; i < 4; i += 1) if (a[i] !== b[i]) d += 1;
  return DNA_BASE_BY_DISTANCE[d];
}
function dnaCompatTable() {
  return DNA_TYPES.map((a) => DNA_TYPES.map((b) => dnaCompat(a, b)));
}
function dnaFlattenTags(tags) {
  const set = new Set();
  if (tags && typeof tags === 'object') {
    for (const key of Object.keys(tags)) {
      const arr = tags[key];
      if (Array.isArray(arr)) for (const t of arr) if (typeof t === 'string' && t) set.add(t);
    }
  }
  return set;
}
function dnaTagScore(tagsA, tagsB) {
  const a = dnaFlattenTags(tagsA);
  const b = dnaFlattenTags(tagsB);
  if (a.size === 0 && b.size === 0) return null;
  let common = 0;
  for (const t of a) if (b.has(t)) common += 1;
  return Math.round((common / (a.size + b.size - common)) * 100);
}
function dnaCombineScores(tag, compatScore) {
  const hasT = typeof tag === 'number';
  const hasC = typeof compatScore === 'number';
  if (!hasT && !hasC) return null;
  if (hasT && hasC) return Math.round((tag + compatScore) / 2);
  return hasT ? tag : compatScore;
}
function dnaComputeMatch(myProfile, targetProfile) {
  const my = myProfile || {};
  const other = targetProfile || {};
  const tag = dnaTagScore(my.tags, other.tags);
  const myType = (my.dna && my.dna.type) || null;
  const theirType = (other.dna && other.dna.type) || null;
  const compatScore = (myType && theirType) ? dnaCompat(myType, theirType) : null;
  const score = dnaCombineScores(tag, compatScore);
  if (score === null) return null;
  return { score, tagScore: tag, compatScore, myType, theirType };
}
function dnaEmptyAxes() {
  return { EI: { E: 0, I: 0 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 } };
}
function dnaComputeAxes(levels, completedLevels, answers) {
  const axes = dnaEmptyAxes();
  const done = new Set(completedLevels || []);
  for (const level of levels || []) {
    if (!done.has(level.key)) continue;
    for (const q of level.questions || []) {
      const val = answers && answers[q.id];
      const opt = (q.options || []).find((o) => o.value === val);
      if (opt && axes[opt.axis] && axes[opt.axis][opt.pole] !== undefined) {
        axes[opt.axis][opt.pole] += 1;
      }
    }
  }
  return axes;
}
function dnaDeriveType(axes) {
  const a = axes || dnaEmptyAxes();
  let type = '';
  for (const { key, poles } of DNA_AXES) {
    const c = a[key] || {};
    type += (c[poles[0]] || 0) >= (c[poles[1]] || 0) ? poles[0] : poles[1];
  }
  return type;
}
function dnaToSummary(dna) {
  if (!dna || !dna.type) return null;
  return { level: dna.level, type: dna.type, typeLabel: dna.typeLabel };
}
const DNA_LIB = {
  TYPES: DNA_TYPES, TYPE_LABELS: DNA_TYPE_LABELS, compat: dnaCompat, compatTable: dnaCompatTable,
  flattenTags: dnaFlattenTags, tagScore: dnaTagScore, combineScores: dnaCombineScores,
  computeMatch: dnaComputeMatch, computeAxes: dnaComputeAxes, deriveType: dnaDeriveType,
  toSummary: dnaToSummary,
};
// === 恋爱 DNA 纯逻辑结束 ===

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 20;
const MAX_CANDIDATES = 1000; // 云数据库单次 get 上限；超出需游标分页（README P5 注明）
const VERIFIED_ROLES = ['verified', 'admin'];
// 与 miniprogram/utils/options.js 的 STORY_TYPES / STORY_TOPICS 同步（部署根隔离）
const STORY_TYPES = {
  '生活日常': ['我的周末', '我的工作日常', '家乡的味道'],
  '兴趣爱好': ['我的爱好', '一次难忘的旅行', '理想的约会'],
  '情感心声': ['我为什么单身', '我的爱情观', '难忘的友情'],
  '成长家庭': ['家庭对我的影响', '我最自豪的事', '未来五年规划'],
};
const STORY_TOPICS = Object.keys(STORY_TYPES).reduce((acc, k) => acc.concat(STORY_TYPES[k]), []);

let db = null;
function getDb() {
  if (!db) {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    db = cloud.database();
  }
  return db;
}

// CardVO：列表/详情共用对外形状（getProfileDetail 内有镜像实现，改字段须两边同步）
function toCardVO(p, role) {
  return {
    _id: p._id,
    basic: p.basic || {},
    about: p.about || {},
    album: p.album || [],
    stories: p.stories || [],
    tags: p.tags || {},
    verified: VERIFIED_ROLES.indexOf(role) >= 0,
    dna: dnaToSummary(p.dna),
  };
}

function buildWhere(db, filter, viewerOpenid) {
  const _ = db.command;
  const f = filter || {};
  const where = { basicInit: true, openid: _.neq(viewerOpenid) };
  const year = new Date().getFullYear();

  if (Number.isFinite(f.ageMin) || Number.isFinite(f.ageMax)) {
    let cmd = null;
    if (Number.isFinite(f.ageMax)) cmd = _.gte(year - f.ageMax + '-01-01');
    if (Number.isFinite(f.ageMin)) {
      cmd = cmd ? cmd.lte(year - f.ageMin + '-12-31') : _.lte(year - f.ageMin + '-12-31');
    }
    where['basic.birthday'] = cmd;
  }
  if (Number.isFinite(f.heightMin) || Number.isFinite(f.heightMax)) {
    let cmd = null;
    if (Number.isFinite(f.heightMin)) cmd = _.gte(f.heightMin);
    if (Number.isFinite(f.heightMax)) {
      cmd = cmd ? cmd.lte(f.heightMax) : _.lte(f.heightMax);
    }
    where['about.height'] = cmd;
  }
  if (Array.isArray(f.educations) && f.educations.length) where['about.education'] = _.in(f.educations);
  if (Array.isArray(f.emotionalStatuses) && f.emotionalStatuses.length) where['about.emotionalStatus'] = _.in(f.emotionalStatuses);
  if (Array.isArray(f.cities) && f.cities.length) where['about.city'] = _.in(f.cities);
  if (Array.isArray(f.jobs) && f.jobs.length) where['about.job'] = _.in(f.jobs);
  return where;
}

// 故事筛选（内存）：storyTopic 精确匹配某话题；storyType 展开为类型内话题集合；未知值忽略
function matchStoryFilter(p, f) {
  const stories = Array.isArray(p.stories) ? p.stories : [];
  if (typeof f.storyTopic === 'string' && STORY_TOPICS.indexOf(f.storyTopic) >= 0) {
    if (!stories.some((s) => s && s.topic === f.storyTopic)) return false;
  }
  if (typeof f.storyType === 'string' && Object.prototype.hasOwnProperty.call(STORY_TYPES, f.storyType)) {
    const topics = STORY_TYPES[f.storyType];
    if (!stories.some((s) => s && topics.indexOf(s.topic) >= 0)) return false;
  }
  return true;
}

async function listProfilesByOpenid(openid, filter, page, pageSize, db) {
  const p = Math.max(1, Math.floor(Number(page) || 1));
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(pageSize) || DEFAULT_PAGE_SIZE)));
  const f = filter || {};

  const passed = await db.collection('interactions')
    .where({ fromOpenid: openid, type: 'pass' }).limit(1000).get();
  const passedIds = new Set(passed.data.map((d) => d.targetId));

  const got = await db.collection('profiles')
    .where(buildWhere(db, f, openid))
    .orderBy('createdAt', 'desc')
    .limit(MAX_CANDIDATES)
    .get();

  const candidates = got.data.filter(
    (r) => r.listed !== false && !passedIds.has(r._id) && matchStoryFilter(r, f)
  );

  let viewer = null;
  if (openid) {
    const mine = await db.collection('profiles').where({ openid }).get();
    viewer = mine.data[0] || null;
  }

  // createdAt 缺失回退 users.createdAt（P3 遗留）
  const missing = candidates.filter((r) => !r.createdAt).map((r) => r.openid);
  const fallback = {};
  if (missing.length > 0) {
    const us = await db.collection('users').where({ openid: db.command.in(missing) }).get();
    for (const u of us.data) fallback[u.openid] = u.createdAt || '';
  }
  const effectiveCreatedAt = (r) => r.createdAt || fallback[r.openid] || '';

  const matchMap = {};
  for (const r of candidates) {
    matchMap[r._id] = viewer ? dnaComputeMatch(viewer, r) : null;
  }

  candidates.sort((a, b) => {
    const sa = matchMap[a._id] ? matchMap[a._id].score : null;
    const sb = matchMap[b._id] ? matchMap[b._id].score : null;
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;
    if (sa !== null && sb !== null && sa !== sb) return sb - sa;
    const ca = effectiveCreatedAt(a);
    const cb = effectiveCreatedAt(b);
    if (ca !== cb) return ca < cb ? 1 : -1;
    if (a._id !== b._id) return a._id < b._id ? -1 : 1;
    return 0;
  });

  const hasMore = candidates.length > p * size;
  const pageRows = candidates.slice((p - 1) * size, p * size);

  const roleMap = {};
  const openids = pageRows.map((r) => r.openid);
  if (openids.length > 0) {
    const users = await db.collection('users').where({ openid: db.command.in(openids) }).get();
    for (const u of users.data) roleMap[u.openid] = u.role;
  }
  const list = pageRows.map((r) => {
    const vo = toCardVO(r, roleMap[r.openid]);
    vo.matchScore = matchMap[r._id] ? matchMap[r._id].score : null;
    return vo;
  });
  return { list, page: p, hasMore };
}

exports.main = async (event) => {
  try {
    const cloud = require('wx-server-sdk');
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    const openid = cloud.getWXContext().OPENID;
    const e = event || {};
    return await listProfilesByOpenid(openid, e.filter, e.page, e.pageSize, getDb());
  } catch (e) {
    console.error('[listProfiles] failed:', e);
    return { error: 'internal error' };
  }
};
exports.listProfilesByOpenid = listProfilesByOpenid;
exports.dnaLib = DNA_LIB;
```

- [ ] **Step 2: `cloudfunctions/listProfiles/package.json` 固定 sax**

```json
{
  "name": "listProfiles",
  "version": "1.0.0",
  "description": "遇见列表：筛选与分页",
  "main": "index.js",
  "dependencies": {
    "wx-server-sdk": "~2.6.3",
    "sax": "1.4.4"
  }
}
```

（description 保持原值亦可，关键是加 `"sax": "1.4.4"`。）

- [ ] **Step 3: 更新并扩展 `tests/integration/listProfiles.test.js`**

把既有 VO key 断言（约 83 行）改为：

```js
    expect(Object.keys(vo).sort()).toEqual([
      '_id', 'about', 'album', 'basic', 'dna', 'matchScore', 'stories', 'tags', 'verified',
    ]);
    expect(vo.dna).toBeNull();
    expect(vo.matchScore).toBeNull();
```

在文件末尾的 `describe` 内追加以下用例（辅助函数放在文件 `describe` 之前）：

```js
const DNA_FULL = {
  version: 1, level: 1, completedLevels: ['basic'],
  answers: { 'basic-q1': 'A' },
  axes: { EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 } },
  type: 'ESTJ', typeLabel: '高效组织者', updatedAt: '2026-12-19T00:00:00Z',
};
```

```js
  test('dna 概要 + matchScore：不泄漏 answers；加权排序（有分在前 score 降序，无分后 createdAt 降序）', async () => {
    const db = createMockDb({
      users: {
        uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal', guestNo: 'J0001' },
        uA: { _id: 'uA', openid: 'o-a', role: 'normal', guestNo: 'J0002' },
        uB: { _id: 'uB', openid: 'o-b', role: 'normal', guestNo: 'J0003' },
        uC: { _id: 'uC', openid: 'o-c', role: 'normal', guestNo: 'J0004' },
        uD: { _id: 'uD', openid: 'o-d', role: 'normal', guestNo: 'J0005' },
      },
      profiles: {
        pViewer: profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'ENFP', typeLabel: '热情灵感家' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'INFJ', typeLabel: '深度理想家' }),
        }), // tag 100 + compat ENFP-INFJ 96 → 98
        pB: profile('pB', 'o-b', '2026-08-05T00:00:00Z', {
          tags: { hobby: ['摄影'] }, dna: Object.assign({}, DNA_FULL, { type: 'ESTP', typeLabel: '行动冒险家' }),
        }), // tag 0 + compat ENFP-ESTP 70 → 35
        pC: profile('pC', 'o-c', '2026-08-03T00:00:00Z', { tags: { hobby: ['旅行'] } }), // tag 50，无 dna → 50
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: { hobby: ['电影'] } }), // tag 0（并集非空），无 dna → 0
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pA', 'pC', 'pB', 'pD']);
    expect(res.list.map((x) => x.matchScore)).toEqual([98, 50, 35, 0]);
    const a = res.list[0];
    expect(a.dna).toEqual({ level: 1, type: 'INFJ', typeLabel: '深度理想家' });
    expect(a.dna.answers).toBeUndefined();
    expect(a.dna.axes).toBeUndefined();
    expect(res.list.map((x) => x.dna)).toEqual([
      { level: 1, type: 'INFJ', typeLabel: '深度理想家' },
      null,
      { level: 1, type: 'ESTP', typeLabel: '行动冒险家' },
      null,
    ]);
  });

  test('双空候选 matchScore=null 排在最后（即使 createdAt 最新）', async () => {
    const db = createMockDb({
      users: { uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal' } },
      profiles: {
        pViewer: profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          tags: {}, dna: Object.assign({}, DNA_FULL, { type: 'ENFP' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', { tags: {}, dna: Object.assign({}, DNA_FULL, { type: 'INFJ' }) }),
        pC: profile('pC', 'o-c', '2026-08-02T00:00:00Z', { tags: { hobby: ['旅行'] } }),
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: {} }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    // pA：无标签 + ENFP-INFJ 96 → 96；pC：标签并集非空且无交集 → 0；pD：双空 → null
    expect(res.list.map((x) => x._id)).toEqual(['pA', 'pC', 'pD']);
    expect(res.list.map((x) => x.matchScore)).toEqual([96, 0, null]);
  });

  test('加权排序跨页一致：分页后顺序与全量一致', async () => {
    const db = createMockDb({
      users: { uViewer: { _id: 'uViewer', openid: 'o-viewer', role: 'normal' } },
      profiles: {
        pViewer: profile('pViewer', 'o-viewer', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'ENFP' }),
        }),
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', {
          tags: { hobby: ['旅行', '美食'] }, dna: Object.assign({}, DNA_FULL, { type: 'INFJ' }),
        }),
        pB: profile('pB', 'o-b', '2026-08-05T00:00:00Z', { tags: { hobby: ['摄影'] }, dna: Object.assign({}, DNA_FULL, { type: 'ESTP' }) }),
        pC: profile('pC', 'o-c', '2026-08-03T00:00:00Z', { tags: { hobby: ['旅行'] } }),
        pD: profile('pD', 'o-d', '2026-08-09T00:00:00Z', { tags: { hobby: ['电影'] } }),
      },
    });
    const p1 = await listProfilesByOpenid('o-viewer', {}, 1, 2, db);
    expect(p1.list.map((x) => x._id)).toEqual(['pA', 'pC']);
    expect(p1.hasMore).toBe(true);
    const p2 = await listProfilesByOpenid('o-viewer', {}, 2, 2, db);
    expect(p2.list.map((x) => x._id)).toEqual(['pB', 'pD']);
    expect(p2.hasMore).toBe(false);
  });

  test('无资料查看者（有 users 无 profile）：matchScore 恒 null，排序退化为 createdAt 倒序', async () => {
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, seed());
    expect(res.list.every((x) => x.matchScore === null)).toBe(true);
    expect(res.list.map((x) => x._id)).toEqual(['pE', 'pB', 'pD']);
  });

  test('同分按 createdAt 降序、再按 _id 升序稳定', async () => {
    const db = createMockDb({
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-02T00:00:00Z', { tags: {} }),
        p2: profile('p2', 'o-2', '2026-08-03T00:00:00Z', { tags: {} }),
        p3: profile('p3', 'o-3', '2026-08-03T00:00:00Z', { tags: {} }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    // 无查看者资料 → 全无分 → createdAt 倒序；p2/p3 同 createdAt → _id 升序
    expect(res.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
  });

  test('createdAt 缺失回退 users.createdAt 参与排序', async () => {
    const db = createMockDb({
      users: {
        u1: { _id: 'u1', openid: 'o-1', role: 'normal', createdAt: '2026-08-09T00:00:00Z' }, // 回退后比 p2 新
        u2: { _id: 'u2', openid: 'o-2', role: 'normal', createdAt: '2026-08-01T00:00:00Z' },
      },
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-05T00:00:00Z', { createdAt: undefined }), // 自身缺 createdAt → 回退 08-09
        p2: profile('p2', 'o-2', '2026-08-02T00:00:00Z'),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', {}, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['p1', 'p2']); // p1 回退 08-09 > p2 08-02
  });

  test('故事话题筛选 storyTopic：只保留含该话题故事的嘉宾；与其他筛选取交集', async () => {
    const db = createMockDb({
      users: { uA: { _id: 'uA', openid: 'o-a', role: 'normal' }, uB: { _id: 'uB', openid: 'o-b', role: 'normal' }, uC: { _id: 'uC', openid: 'o-c', role: 'normal' } },
      profiles: {
        pA: profile('pA', 'o-a', '2026-08-01T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://a.mp3' }] }),
        pB: profile('pB', 'o-b', '2026-08-03T00:00:00Z', { stories: [{ topic: '一次难忘的旅行', audioFileID: 'cloud://b.mp3' }] }),
        pC: profile('pC', 'o-c', '2026-08-02T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://c.mp3' }] }),
      },
    });
    const res = await listProfilesByOpenid('o-viewer', { storyTopic: '我的周末' }, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['pC', 'pA']); // 按 createdAt 倒序
    const combo = await listProfilesByOpenid('o-viewer', { storyTopic: '我的周末', jobs: ['金融'] }, 1, 10, db);
    expect(combo.list).toHaveLength(0); // 默认职业互联网/IT → 交集为空
  });

  test('故事类型筛选 storyType：展开为类型内话题集合；未知值忽略', async () => {
    const db = createMockDb({
      profiles: {
        p1: profile('p1', 'o-1', '2026-08-01T00:00:00Z', { stories: [{ topic: '我的爱好', audioFileID: 'cloud://1.mp3' }] }),
        p2: profile('p2', 'o-2', '2026-08-03T00:00:00Z', { stories: [{ topic: '一次难忘的旅行', audioFileID: 'cloud://2.mp3' }] }),
        p3: profile('p3', 'o-3', '2026-08-02T00:00:00Z', { stories: [{ topic: '我的周末', audioFileID: 'cloud://3.mp3' }] }),
      },
    });
    // 『兴趣爱好』类 = 我的爱好/一次难忘的旅行/理想的约会
    const res = await listProfilesByOpenid('o-viewer', { storyType: '兴趣爱好' }, 1, 10, db);
    expect(res.list.map((x) => x._id)).toEqual(['p2', 'p1']);
    // 未知类型忽略 → 全部返回（createdAt 倒序）
    const unknown = await listProfilesByOpenid('o-viewer', { storyType: '不存在' }, 1, 10, db);
    expect(unknown.list.map((x) => x._id)).toEqual(['p2', 'p3', 'p1']);
    // 未知话题忽略
    const unknownTopic = await listProfilesByOpenid('o-viewer', { storyTopic: '不存在' }, 1, 10, db);
    expect(unknownTopic.list).toHaveLength(3);
  });
```

> 注：`createdAt 缺失回退` 用例中 p1 自身无 createdAt，回退用 `users.createdAt` = 08-09，比 p2 的 08-02 更新 → 期望 `['p1', 'p2']`（不回退时 p1 会排最后，能真正检验回退逻辑）。

- [ ] **Step 4: 运行测试**

Run: `npm run test:integration -- tests/integration/listProfiles.test.js`
Expected: PASS（既有 12 个 + 新增 8 个）

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/listProfiles tests/integration/listProfiles.test.js
git commit -m "feat(cloud): listProfiles 匹配度加权排序 + DNA 概要 + 故事话题/类型筛选"
```

---

### Task 5: getProfileDetail DNA/匹配度/授权 + consents 扩展 + updateProfile 守卫

**Files:**
- Modify: `cloudfunctions/getProfileDetail/index.js`
- Modify: `cloudfunctions/getProfileDetail/package.json`（固定 sax）
- Modify: `cloudfunctions/requestConsent/index.js`
- Modify: `cloudfunctions/requestConsent/package.json`（固定 sax）
- Test: `tests/integration/getProfileDetail.test.js`
- Test: `tests/integration/consents.test.js`
- Test: `tests/integration/updateProfile.test.js`
- Test: `tests/unit/dna.test.js`（追加三副本一致性断言）

**Interfaces:**
- Consumes: Task 3 DNA 纯逻辑块（内联同字节）、`config/dnaQuestions` 题库
- Produces: `getProfileDetailByOpenid` 返回新增 `match`、`profile.dna`、`profile.dnaDetail`（按权限）、`consents.dna`；`requestConsent` 接受 `field='dna'`；`exports.dnaLib`

- [ ] **Step 1: 修改 `cloudfunctions/getProfileDetail/index.js`**

在顶部注释后插入与 Task 3 完全相同的 `// === 恋爱 DNA 纯逻辑 ... ===` 到 `// === 恋爱 DNA 纯逻辑结束 ===` 整块（逐字节一致）。

逐字节插入以下整块（与 Task 3/4 同字节）：

```js
// === 恋爱 DNA 纯逻辑（submitDna / listProfiles / getProfileDetail 三处同步副本）===
// 云函数部署只打包 index.js，故内联；改一处必须三处逐字节同步（tests/unit/dna.test.js 校验）。
const DNA_TYPES = [
  'ISTJ', 'ISFJ', 'INFJ', 'INTJ', 'ISTP', 'ISFP', 'INFP', 'INTP',
  'ESTP', 'ESFP', 'ENFP', 'ENTP', 'ESTJ', 'ESFJ', 'ENFJ', 'ENTJ',
];
const DNA_TYPE_LABELS = {
  ISTJ: '务实守护者', ISFJ: '温暖照料者', INFJ: '深度理想家', INTJ: '冷静策略家',
  ISTP: '灵活实干家', ISFP: '温柔体验家', INFP: '浪漫理想者', INTP: '好奇思考者',
  ESTP: '行动冒险家', ESFP: '快乐气氛家', ENFP: '热情灵感家', ENTP: '机敏辩思者',
  ESTJ: '高效组织者', ESFJ: '热心协调者', ENFJ: '鼓舞引路人', ENTJ: '果断领航者',
};
const DNA_BASE_BY_DISTANCE = { 0: 88, 1: 78, 2: 70, 3: 74, 4: 82 };
const DNA_OVERRIDES = {
  'ENFP-INFJ': 96, 'ENFP-INTJ': 95, 'ENFJ-INFP': 96, 'ENTP-INTJ': 90,
  'ENTJ-INTP': 90, 'ESFP-ISTJ': 92, 'ESFP-ISFJ': 92, 'ESFJ-ISFP': 92,
  'ESTJ-ISFP': 90, 'ENTJ-INFP': 88, 'ENFJ-INTP': 86, 'ENTP-INFJ': 88,
  'ENFP-ISTJ': 84, 'ESFJ-ISTP': 86, 'ENFJ-ISFP': 88,
};
const DNA_AXES = [
  { key: 'EI', poles: ['E', 'I'] }, { key: 'SN', poles: ['S', 'N'] },
  { key: 'TF', poles: ['T', 'F'] }, { key: 'JP', poles: ['J', 'P'] },
];

function dnaCompat(a, b) {
  if (DNA_TYPES.indexOf(a) < 0 || DNA_TYPES.indexOf(b) < 0) return null;
  const pair = a < b ? a + '-' + b : b + '-' + a;
  if (DNA_OVERRIDES[pair] !== undefined) return DNA_OVERRIDES[pair];
  let d = 0;
  for (let i = 0; i < 4; i += 1) if (a[i] !== b[i]) d += 1;
  return DNA_BASE_BY_DISTANCE[d];
}
function dnaCompatTable() {
  return DNA_TYPES.map((a) => DNA_TYPES.map((b) => dnaCompat(a, b)));
}
function dnaFlattenTags(tags) {
  const set = new Set();
  if (tags && typeof tags === 'object') {
    for (const key of Object.keys(tags)) {
      const arr = tags[key];
      if (Array.isArray(arr)) for (const t of arr) if (typeof t === 'string' && t) set.add(t);
    }
  }
  return set;
}
function dnaTagScore(tagsA, tagsB) {
  const a = dnaFlattenTags(tagsA);
  const b = dnaFlattenTags(tagsB);
  if (a.size === 0 && b.size === 0) return null;
  let common = 0;
  for (const t of a) if (b.has(t)) common += 1;
  return Math.round((common / (a.size + b.size - common)) * 100);
}
function dnaCombineScores(tag, compatScore) {
  const hasT = typeof tag === 'number';
  const hasC = typeof compatScore === 'number';
  if (!hasT && !hasC) return null;
  if (hasT && hasC) return Math.round((tag + compatScore) / 2);
  return hasT ? tag : compatScore;
}
function dnaComputeMatch(myProfile, targetProfile) {
  const my = myProfile || {};
  const other = targetProfile || {};
  const tag = dnaTagScore(my.tags, other.tags);
  const myType = (my.dna && my.dna.type) || null;
  const theirType = (other.dna && other.dna.type) || null;
  const compatScore = (myType && theirType) ? dnaCompat(myType, theirType) : null;
  const score = dnaCombineScores(tag, compatScore);
  if (score === null) return null;
  return { score, tagScore: tag, compatScore, myType, theirType };
}
function dnaEmptyAxes() {
  return { EI: { E: 0, I: 0 }, SN: { S: 0, N: 0 }, TF: { T: 0, F: 0 }, JP: { J: 0, P: 0 } };
}
function dnaComputeAxes(levels, completedLevels, answers) {
  const axes = dnaEmptyAxes();
  const done = new Set(completedLevels || []);
  for (const level of levels || []) {
    if (!done.has(level.key)) continue;
    for (const q of level.questions || []) {
      const val = answers && answers[q.id];
      const opt = (q.options || []).find((o) => o.value === val);
      if (opt && axes[opt.axis] && axes[opt.axis][opt.pole] !== undefined) {
        axes[opt.axis][opt.pole] += 1;
      }
    }
  }
  return axes;
}
function dnaDeriveType(axes) {
  const a = axes || dnaEmptyAxes();
  let type = '';
  for (const { key, poles } of DNA_AXES) {
    const c = a[key] || {};
    type += (c[poles[0]] || 0) >= (c[poles[1]] || 0) ? poles[0] : poles[1];
  }
  return type;
}
function dnaToSummary(dna) {
  if (!dna || !dna.type) return null;
  return { level: dna.level, type: dna.type, typeLabel: dna.typeLabel };
}
const DNA_LIB = {
  TYPES: DNA_TYPES, TYPE_LABELS: DNA_TYPE_LABELS, compat: dnaCompat, compatTable: dnaCompatTable,
  flattenTags: dnaFlattenTags, tagScore: dnaTagScore, combineScores: dnaCombineScores,
  computeMatch: dnaComputeMatch, computeAxes: dnaComputeAxes, deriveType: dnaDeriveType,
  toSummary: dnaToSummary,
};
// === 恋爱 DNA 纯逻辑结束 ===
```


`toCardVO` 改为：

```js
function toCardVO(p, role) {
  return {
    _id: p._id,
    basic: p.basic || {},
    about: p.about || {},
    album: p.album || [],
    stories: p.stories || [],
    tags: p.tags || {},
    verified: VERIFIED_ROLES.indexOf(role) >= 0,
    dna: dnaToSummary(p.dna),
  };
}
```

`toFullVO` 不变。把 `buildConsentView` / `withConsentPrivacy` 替换为：

```js
// 非 self/admin 视角：按 consents 状态组装 consents 响应（含 dna）与解锁的隐私子段
async function buildConsentView(db, openid, target) {
  const arr = await db.collection('consents')
    .where({ requesterOpenid: openid, ownerOpenid: target.openid }).get();
  const status = { contact: 'none', asset: 'none', dna: 'none' };
  for (const c of arr.data) {
    if (Object.prototype.hasOwnProperty.call(status, c.field)) status[c.field] = c.status;
  }
  const privacy = {};
  const src = target.privacy || {};
  if (status.contact === 'approved') privacy.contact = src.contact || {};
  if (status.asset === 'approved') privacy.asset = src.asset || {};
  return { status, privacy: (privacy.contact || privacy.asset) ? privacy : undefined };
}

async function loadDnaBank(db) {
  try {
    const b = (await db.collection('config').doc('dnaQuestions').get()).data;
    return (b && Array.isArray(b.levels)) ? b : null;
  } catch (e) {
    return null;
  }
}

function buildDnaDetail(dna, bank) {
  if (!dna || !dna.answers) return null;
  const levels = (bank && Array.isArray(bank.levels)) ? bank.levels : [];
  const done = new Set(Array.isArray(dna.completedLevels) ? dna.completedLevels : []);
  const answers = [];
  for (const lv of levels) {
    if (!done.has(lv.key)) continue;
    for (const q of lv.questions || []) {
      const val = dna.answers[q.id];
      if (val === undefined) continue;
      const opt = (q.options || []).find((o) => o.value === val);
      answers.push({ questionId: q.id, question: q.text, answerLabel: opt ? opt.label : val });
    }
  }
  return { axes: dna.axes || {}, answers };
}

// 组装返回 VO：已授权隐私子段 + （dna 授权/本人/管理员）dnaDetail
async function withConsentExtras(vo, cv, target, db) {
  if (cv.privacy) vo.privacy = cv.privacy;
  if (cv.status.dna === 'approved' && target.dna) {
    vo.dnaDetail = buildDnaDetail(target.dna, await loadDnaBank(db));
  }
  return vo;
}

async function withOwnDnaDetail(vo, target, db) {
  if (target.dna) vo.dnaDetail = buildDnaDetail(target.dna, await loadDnaBank(db));
  return vo;
}
```

`getProfileDetailByOpenid` 内改动：

1. 在 `const isVerified = ...` 之后查查看者资料（复用于 match 与通知快照）：

```js
  // 查看者自己的资料（match 与通知快照复用）
  const myProfileArr = await db.collection('profiles').where({ openid }).get();
  const myProfile = myProfileArr.data[0] || null;
```

2. 本人分支改为：

```js
  if (target.openid === me.openid) {
    const vo = await withOwnDnaDetail(toFullVO(target, targetRole), target, db);
    return {
      profile: vo, verified: isVerified, self: true, quota: null,
      consents: { contact: 'approved', asset: 'approved', dna: 'approved' }, match: null,
    };
  }
```

3. 管理员分支改为：

```js
  if (me.role === 'admin') {
    const vo = await withOwnDnaDetail(toFullVO(target, targetRole), target, db);
    return {
      profile: vo, verified: isVerified, self: false, quota: { used: 0, limit: -1 },
      consents: { contact: 'approved', asset: 'approved', dna: 'approved' },
      match: dnaComputeMatch(myProfile || {}, target),
    };
  }
```

4. 普通分支：在 `const cv = await buildConsentView(db, openid, target);` 之后加：

```js
  const match = dnaComputeMatch(myProfile || {}, target);
```

   `seen.has(profileId)` 返回改为：

```js
  if (seen.has(profileId)) {
    const vo = await withConsentExtras(toCardVO(target, targetRole), cv, target, db);
    return { profile: vo, verified: isVerified, self: false, quota: { used: seen.size, limit }, consents: cv.status, match };
  }
```

   成功返回（写日志/通知后）改为：

```js
  const myBasic = (myProfile && myProfile.basic) || {};
  await notify(db, target.openid, 'view', {
    nickname: myBasic.nickname || '',
    guestNo: myBasic.guestNo || me.guestNo || '',
    profileId: myProfile ? myProfile._id : null,
  });
  const vo = await withConsentExtras(toCardVO(target, targetRole), cv, target, db);
  return {
    profile: vo, verified: isVerified, self: false, quota: { used: acquired.used, limit },
    consents: cv.status, match,
  };
```

（删除原先重复的 `myProfileArr` 查询与 `withConsentPrivacy` 调用。）

文件末尾加导出：

```js
exports.dnaLib = DNA_LIB;
```

- [ ] **Step 2: `cloudfunctions/requestConsent/index.js` 扩展 FIELDS**

```js
const FIELDS = ['contact', 'asset', 'dna'];
```

注释同步：`// requestConsent 云函数 —— 申请查看隐私字段（contact/asset/dna）`。

- [ ] **Step 3: 两个 package.json 固定 sax**

`cloudfunctions/getProfileDetail/package.json` 与 `cloudfunctions/requestConsent/package.json` 的 dependencies：

```json
  "dependencies": {
    "wx-server-sdk": "~2.6.3",
    "sax": "1.4.4"
  }
```

- [ ] **Step 4: 更新 `tests/integration/getProfileDetail.test.js`**

既有 consents 断言改为：

```js
    expect(self.consents).toEqual({ contact: 'approved', asset: 'approved', dna: 'approved' });
    expect(admin.consents).toEqual({ contact: 'approved', asset: 'approved', dna: 'approved' });
    expect(normal.consents).toEqual({ contact: 'none', asset: 'none', dna: 'none' });
```

```js
    expect(res.consents).toEqual({ contact: 'approved', asset: 'revoked', dna: 'none' });
```

在 `describe` 内追加（文件顶部补充 `DNA_BANK` 引用）：

```js
const { DNA_BANK } = require('../../cloudfunctions/setupDb/index.js');

const TARGET_DNA = {
  version: 1, level: 1, completedLevels: ['basic'],
  answers: Object.fromEntries(DNA_BANK.levels[0].questions.map((q) => [q.id, 'A'])),
  axes: { EI: { E: 3, I: 0 }, SN: { S: 3, N: 0 }, TF: { T: 3, F: 0 }, JP: { J: 3, P: 0 } },
  type: 'ESTJ', typeLabel: '高效组织者', updatedAt: '2026-12-19T00:00:00Z',
};

function dnaSeed() {
  const db = seed({ normal: 5, verified: 15 });
  return db.collection('config').doc('dnaQuestions').set({
    data: Object.assign({ _id: 'dnaQuestions' }, JSON.parse(JSON.stringify(DNA_BANK))),
  }).then(() => db.collection('profiles').doc('p-o-t3').update({
    data: { dna: TARGET_DNA, tags: { hobby: ['旅行', '美食'] } },
  })).then(() => db.collection('profiles').doc('p-o-owner').update({
    data: { dna: Object.assign({}, TARGET_DNA, { type: 'ENFP', typeLabel: '热情灵感家' }) },
  })).then(() => db.collection('profiles').add({
    data: {
      _id: 'p-o-normal', openid: 'o-normal', userId: 'u-normal', basicInit: true,
      basic: { guestNo: 'J0002', nickname: '查看者', gender: '女', birthday: '1995-06-15' },
      about: {}, privacy: {}, album: [], stories: [],
      tags: { hobby: ['旅行'] },
      dna: Object.assign({}, TARGET_DNA, { type: 'ENFP', typeLabel: '热情灵感家' }),
      createdAt: '2026-08-20T00:00:00Z',
    },
  }).then(() => db));
}
```

```js
  test('dna 概要公开且不含 answers；未授权时不返回 dnaDetail；consents.dna=none', async () => {
    const db = await dnaSeed();
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.profile.dna).toEqual({ level: 1, type: 'ESTJ', typeLabel: '高效组织者' });
    expect(res.profile.dna.answers).toBeUndefined();
    expect(res.profile.dnaDetail).toBeUndefined();
    expect(res.consents.dna).toBe('none');
  });

  test('match 计算：标签 Jaccard 50 与 ENFP-ESTJ 兼容分 70 → score 60', async () => {
    const db = await dnaSeed();
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    // 查看者 tag：旅行；目标：旅行+美食 → Jaccard 1/2 = 50；ENFP vs ESTJ 基础 d=2 → 70 → (50+70)/2=60
    expect(res.match).toEqual({
      score: 60, tagScore: 50, compatScore: 70, myType: 'ENFP', theirType: 'ESTJ',
    });
    const self = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(self.match).toBeNull();
  });

  test('本人/管理员直看 dnaDetail（答案含题面与所选文案）；self/admin consents.dna=approved', async () => {
    const db = await dnaSeed();
    const self = await getProfileDetailByOpenid('o-owner', 'p-o-owner', db);
    expect(self.profile.dnaDetail.answers).toHaveLength(12);
    expect(self.profile.dnaDetail.answers[0].questionId).toBe('basic-q1');
    expect(typeof self.profile.dnaDetail.answers[0].question).toBe('string');
    expect(typeof self.profile.dnaDetail.answers[0].answerLabel).toBe('string');
    expect(self.profile.dnaDetail.axes.EI).toEqual({ E: 3, I: 0 });
    const admin = await getProfileDetailByOpenid('o-admin', 'p-o-t3', db);
    expect(admin.profile.dnaDetail.answers).toHaveLength(12);
    expect(admin.consents.dna).toBe('approved');
  });

  test('dna 授权：approved 解锁 dnaDetail，rejected/revoked 不解锁', async () => {
    const db = await dnaSeed();
    await db.collection('consents').add({
      data: { requesterOpenid: 'o-normal', ownerOpenid: 'o-t3', field: 'dna', status: 'approved', createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T00:00:00Z', decidedAt: '2026-12-19T00:00:00Z' },
    });
    const res = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(res.consents.dna).toBe('approved');
    expect(res.profile.dnaDetail.answers).toHaveLength(12);
    // 撤销后重新隐藏（复看路径）
    const doc = (await db.collection('consents').where({ requesterOpenid: 'o-normal', field: 'dna' }).get()).data[0];
    await db.collection('consents').doc(doc._id).update({ data: { status: 'revoked' } });
    const again = await getProfileDetailByOpenid('o-normal', 'p-o-t3', db);
    expect(again.consents.dna).toBe('revoked');
    expect(again.profile.dnaDetail).toBeUndefined();
  });
```

- [ ] **Step 5: 扩展 `tests/integration/consents.test.js`**

在 `requestConsent` describe 追加：

```js
  test('field=dna 可申请：落 consents 并通知 owner（payload.field=dna）', async () => {
    const db = seed();
    const res = await requestConsentByOpenid('o-a', 'pB', 'dna', db);
    expect(res).toEqual({ status: 'pending' });
    const docs = await db.collection('consents').where({ requesterOpenid: 'o-a', ownerOpenid: 'o-b', field: 'dna' }).get();
    expect(docs.data).toHaveLength(1);
    const notes = await db.collection('notifications').where({ toOpenid: 'o-b' }).get();
    expect(notes.data[0].payload.field).toBe('dna');
  });
```

- [ ] **Step 6: 扩展 `tests/integration/updateProfile.test.js`**

追加：

```js
  test('patch 不允许写入 dna（只能经 submitDna）', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const res = await updateProfileByOpenid('openid-a', { dna: { type: 'ENFP' } }, db);
    expect(res.error).toBe('invalid patch key: dna');
  });
```

- [ ] **Step 7: 扩展 `tests/unit/dna.test.js` 三副本一致性**

文件顶部追加 require：

```js
const listLib = require('../../cloudfunctions/listProfiles/index.js').dnaLib;
const detailLib = require('../../cloudfunctions/getProfileDetail/index.js').dnaLib;
```

追加 describe（含逐字节一致与行为一致双重校验）：

```js
const fs = require('fs');
const path = require('path');
function dnaBlock(file) {
  const src = fs.readFileSync(path.resolve(__dirname, '../../cloudfunctions/' + file + '/index.js'), 'utf8');
  const start = src.indexOf('// === 恋爱 DNA 纯逻辑');
  const end = src.indexOf('// === 恋爱 DNA 纯逻辑结束 ===');
  return src.slice(start, end);
}

describe('dnaLib 三处副本一致性', () => {
  test('三份 index.js 的纯逻辑块逐字节一致', () => {
    const block = dnaBlock('submitDna');
    expect(block.length).toBeGreaterThan(500);
    expect(dnaBlock('listProfiles')).toBe(block);
    expect(dnaBlock('getProfileDetail')).toBe(block);
  });

  test('submitDna / listProfiles / getProfileDetail 的兼容表、类型表与匹配函数行为一致', () => {
    const libs = [dnaLib, listLib, detailLib];
    expect(listLib).toBeDefined();
    expect(detailLib).toBeDefined();
    for (const lib of libs) {
      expect(lib.TYPES).toEqual(dnaLib.TYPES);
      expect(lib.TYPE_LABELS).toEqual(dnaLib.TYPE_LABELS);
      expect(lib.compatTable()).toEqual(dnaLib.compatTable());
      expect(lib.tagScore({ hobby: ['旅行'] }, { hobby: ['旅行', '美食'] })).toBe(50);
      expect(lib.computeMatch(
        { tags: { hobby: ['旅行'] }, dna: { type: 'ENFP' } },
        { tags: { hobby: ['旅行', '美食'] }, dna: { type: 'ESTJ' } }
      )).toEqual({ score: 60, tagScore: 50, compatScore: 70, myType: 'ENFP', theirType: 'ESTJ' });
    }
  });
});
```

- [ ] **Step 8: 运行测试**

Run: `npm run test:integration -- tests/integration/getProfileDetail.test.js tests/integration/consents.test.js tests/integration/updateProfile.test.js`
Expected: PASS
Run: `npm run test:unit -- tests/unit/dna.test.js`
Expected: PASS

- [ ] **Step 9: 提交**

```bash
git add cloudfunctions/getProfileDetail cloudfunctions/requestConsent tests/integration/getProfileDetail.test.js tests/integration/consents.test.js tests/integration/updateProfile.test.js tests/unit/dna.test.js
git commit -m "feat(cloud): 详情页匹配度 + DNA 详情授权（consents 扩展 dna）+ updateProfile 禁止写 dna"
```

---

### Task 6: 前端 options / filter-panel / profile-card

**Files:**
- Modify: `miniprogram/utils/options.js`
- Modify: `miniprogram/components/filter-panel/index.js`、`index.wxml`
- Modify: `miniprogram/components/profile-card/index.js`、`index.wxml`、`index.wxss`
- Test: `tests/unit/options.test.js`、`tests/unit/filter-panel.test.js`、`tests/unit/profile-card.test.js`

**Interfaces:**
- Consumes: `STORY_TOPICS`
- Produces: `options.STORY_TYPES`；filter-panel `buildFilter()` 可输出 `storyTopic`/`storyType`；profile-card 展示 `profile.dna` 与 `profile.matchScore`

- [ ] **Step 1: `miniprogram/utils/options.js` 增加 STORY_TYPES 并导出**

在 `STORY_TOPICS` 之后加：

```js
// 故事类型（12 个话题恰好各归一类；与 cloudfunctions/listProfiles 的 STORY_TYPES 同步）
const STORY_TYPES = {
  '生活日常': ['我的周末', '我的工作日常', '家乡的味道'],
  '兴趣爱好': ['我的爱好', '一次难忘的旅行', '理想的约会'],
  '情感心声': ['我为什么单身', '我的爱情观', '难忘的友情'],
  '成长家庭': ['家庭对我的影响', '我最自豪的事', '未来五年规划'],
};
```

`module.exports` 加入 `STORY_TYPES`（放在 `STORY_TOPICS` 后）：

```js
module.exports = {
  LOVE_GOALS, EMOTIONAL_STATUS, FAMILY_BACKGROUND, HABITS, EDUCATIONS, JOBS,
  HOUSE, CAR, INCOME,
  ALBUM_CATEGORIES, TAG_POOLS, STORY_TOPICS, STORY_TYPES, LIMITS, REPORT_TYPES,
};
```

- [ ] **Step 2: 扩展 `tests/unit/options.test.js`**

```js
  test('STORY_TYPES 覆盖全部 12 个 STORY_TOPICS 且不重不漏（4 类×3）', () => {
    const keys = Object.keys(o.STORY_TYPES);
    expect(keys).toHaveLength(4);
    const all = keys.reduce((acc, k) => acc.concat(o.STORY_TYPES[k]), []);
    expect(all).toHaveLength(12);
    expect(new Set(all).size).toBe(12);
    expect(all.slice().sort()).toEqual(o.STORY_TOPICS.slice().sort());
    keys.forEach((k) => expect(o.STORY_TYPES[k]).toHaveLength(3));
  });
```

- [ ] **Step 3: `miniprogram/components/filter-panel/index.js` 增加故事筛选**

import 改为：

```js
const { EDUCATIONS, EMOTIONAL_STATUS, JOBS, STORY_TOPICS, STORY_TYPES } = require('../../utils/options.js');
```

在 `RANGE_DEFS` 定义后追加：

```js
// 故事筛选选项（首项「不限」value='' 可清空）
const STORY_TOPIC_OPTIONS = [{ label: UNLIMITED, value: '' }]
  .concat(STORY_TOPICS.map((t) => ({ label: t, value: t })));
const STORY_TYPE_OPTIONS = [{ label: UNLIMITED, value: '' }]
  .concat(Object.keys(STORY_TYPES).map((t) => ({ label: t, value: t })));
// 合并进共享单列 t-picker 配置（onTapRange 按 field 取定义）
const PICKER_DEFS = Object.assign({}, RANGE_DEFS, {
  storyTopic: { title: '故事话题', options: STORY_TOPIC_OPTIONS, key: 'selStoryTopic' },
  storyType: { title: '故事类型', options: STORY_TYPE_OPTIONS, key: 'selStoryType' },
});
```

`data` 增加：

```js
    selStoryTopic: '', selStoryType: '',
```

`onTapRange` 改用 `PICKER_DEFS`，并按「当前值是否为不限/空」决定回显：

```js
    onTapRange(e) {
      const { field } = e.currentTarget.dataset;
      const def = PICKER_DEFS[field];
      if (!def) return;
      const cur = this.data[def.key];
      const hasCur = cur !== UNLIMITED && cur !== '' && cur !== null && cur !== undefined;
      this.setData({
        pickerVisible: true, pickerField: field, pickerTitle: def.title,
        pickerOptions: def.options,
        pickerValue: hasCur ? [cur] : [],
      });
    },
    onRangeConfirm(e) {
      const value = (e.detail && e.detail.value) || [];
      if (value.length > 0 && this.data.pickerField) {
        this.setData({ [PICKER_DEFS[this.data.pickerField].key]: value[0] });
      }
      this.setData({ pickerVisible: false });
    },
```

`buildFilter()` 中 `return f;` 之前加：

```js
      if (this.data.selStoryTopic) f.storyTopic = this.data.selStoryTopic;
      if (this.data.selStoryType) f.storyType = this.data.selStoryType;
```

`onReset()` 的 `setData` 对象里加上：

```js
        selStoryTopic: '', selStoryType: '',
```

- [ ] **Step 4: `miniprogram/components/filter-panel/index.wxml` 增加两个筛选组**

在「现居地」组之后、`fp__actions` 之前插入：

```xml
    <!-- 故事匹配：话题 / 类型单选（复用共享单列 t-picker） -->
    <view class="fp__group">
      <text class="fp__label">故事话题</text>
      <view class="fp__range">
        <view class="fp__picker" bindtap="onTapRange" data-field="storyTopic">{{selStoryTopic || '不限'}}</view>
      </view>
    </view>

    <view class="fp__group">
      <text class="fp__label">故事类型</text>
      <view class="fp__range">
        <view class="fp__picker" bindtap="onTapRange" data-field="storyType">{{selStoryType || '不限'}}</view>
      </view>
    </view>
```

- [ ] **Step 5: 扩展 `tests/unit/filter-panel.test.js`**

```js
  test('故事话题/类型 picker：选择写回、应用输出、重置清空', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;

    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'storyTopic' } } });
    expect(comp.data.pickerVisible).toBe(true);
    expect(comp.data.pickerTitle).toBe('故事话题');
    expect(comp.data.pickerOptions[0]).toEqual({ label: '不限', value: '' });
    expect(comp.data.pickerOptions).toHaveLength(13); // 不限 + 12 话题
    comp.instance.onRangeConfirm({ detail: { value: ['我的周末'] } });
    expect(comp.data.selStoryTopic).toBe('我的周末');

    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'storyType' } } });
    expect(comp.data.pickerOptions).toHaveLength(5); // 不限 + 4 类型
    comp.instance.onRangeConfirm({ detail: { value: ['兴趣爱好'] } });
    expect(comp.data.selStoryType).toBe('兴趣爱好');

    comp.instance.onApply();
    expect(spy).toHaveBeenCalledWith('change', {
      filter: { storyTopic: '我的周末', storyType: '兴趣爱好' },
    });

    // 不选（回显空/不限）不输出字段
    const comp2 = render();
    const spy2 = jest.fn();
    comp2.instance.triggerEvent = spy2;
    comp2.instance.onApply();
    expect(spy2).toHaveBeenCalledWith('change', { filter: {} });

    // 重置清空
    comp.instance.onReset();
    expect(comp.data.selStoryTopic).toBe('');
    expect(comp.data.selStoryType).toBe('');
    expect(spy).toHaveBeenLastCalledWith('change', { filter: {} });
    comp.detach();
    comp2.detach();
  });
```

- [ ] **Step 6: `profile-card` 组件增加 DNA 概要与匹配度**

`index.js` 顶部在 `TAG_TITLES` 后加：

```js
const DNA_LEVEL_TEXT = { 1: '初级', 2: '进阶', 3: '深层' };
```

`buildDisplay(p)` 的 `return` 前加：

```js
  const dna = p.dna && p.dna.type
    ? { levelText: DNA_LEVEL_TEXT[p.dna.level] || '', type: p.dna.type, typeLabel: p.dna.typeLabel || '' }
    : null;
  const matchScore = typeof p.matchScore === 'number' ? p.matchScore : null;

  return {
    infoRows: rows,
    tagGroups,
    familyText: (about.familyBackground || []).join('、'),
    albumList: p.album || [],
    storyList: p.stories || [],
    dnaView: dna,
    matchScore,
  };
```

`data` 增加初始值：

```js
    dnaView: null,
    matchScore: null,
```

`index.wxml`：
- 头部 `pc__head-main` 内、`pc__no` 之后加：

```xml
      <text wx:if="{{matchScore !== null}}" class="pc__match">匹配度 {{matchScore}}%</text>
```

- 在「我的标签」区块之前（或任意 section 序列中）加：

```xml
  <view class="pc__section" wx:if="{{dnaView}}">
    <view class="pc__section-title">恋爱 DNA</view>
    <view class="pc__dna">
      <text class="pc__dna-type">{{dnaView.type}}</text>
      <text class="pc__dna-label">{{dnaView.typeLabel}}</text>
      <text wx:if="{{dnaView.levelText}}" class="pc__dna-level text-secondary">已完成{{dnaView.levelText}}</text>
    </view>
  </view>
```

`index.wxss` 追加：

```css
.pc__match {
  display: inline-block;
  margin-top: 8rpx;
  font-size: 22rpx;
  background: var(--color-primary-light);
  color: var(--color-primary);
  border-radius: 20rpx;
  padding: 2rpx 14rpx;
}
.pc__dna {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
}
.pc__dna-type {
  font-size: 30rpx;
  font-weight: 600;
  color: var(--color-primary);
  margin-right: 12rpx;
}
.pc__dna-label {
  font-size: 26rpx;
  margin-right: 12rpx;
}
.pc__dna-level {
  font-size: 24rpx;
}
```

- [ ] **Step 7: 扩展 `tests/unit/profile-card.test.js`**

```js
describe('components/profile-card 恋爱 DNA 与匹配度', () => {
  test('有 dna 概要时渲染类型、昵称、层级；有 matchScore 时渲染匹配度', () => {
    const comp = render({
      profile: Object.assign({}, FULL, {
        dna: { level: 1, type: 'ENFP', typeLabel: '热情灵感家' },
        matchScore: 88,
      }),
    });
    const html = comp.dom.innerHTML;
    expect(html).toContain('恋爱 DNA');
    expect(html).toContain('ENFP');
    expect(html).toContain('热情灵感家');
    expect(html).toContain('已完成初级');
    expect(html).toContain('匹配度 88%');
    comp.detach();
  });

  test('无 dna/无匹配度时不渲染对应区块与徽标', () => {
    const comp = render({ profile: FULL });
    const html = comp.dom.innerHTML;
    expect(html).not.toContain('恋爱 DNA');
    expect(html).not.toContain('匹配度');
    comp.detach();
  });
});
```

- [ ] **Step 8: 运行单测**

Run: `npm run test:unit -- tests/unit/options.test.js tests/unit/filter-panel.test.js tests/unit/profile-card.test.js`
Expected: PASS

- [ ] **Step 9: 提交**

```bash
git add miniprogram/utils/options.js miniprogram/components/filter-panel miniprogram/components/profile-card tests/unit/options.test.js tests/unit/filter-panel.test.js tests/unit/profile-card.test.js
git commit -m "feat(ui): 筛选面板故事话题/类型 picker + 资料卡 DNA 概要与匹配度"
```

---

### Task 7: 前端详情页（匹配度 / DNA 授权行 / DNA 详情）与消息文案

**Files:**
- Modify: `miniprogram/pages/profile-detail/profile-detail.js`、`index.wxml`（文件名为 `profile-detail.wxml`）、`profile-detail.wxss`
- Modify: `miniprogram/pages/message/message.js`

**Interfaces:**
- Consumes: `getProfileDetail` 返回的 `match` / `profile.dna` / `profile.dnaDetail` / `consents.dna`
- Produces: 详情页 data 新增 `matchView`、`dnaAxes`；`consents` 缺省含 `dna`

- [ ] **Step 1: `profile-detail.js`**

顶部加辅助函数：

```js
const DNA_AXIS_LABELS = {
  EI: ['外向 E', '内向 I'], SN: ['实感 S', '直觉 N'],
  TF: ['思考 T', '情感 F'], JP: ['判断 J', '感知 P'],
};

function buildMatchView(m) {
  if (!m || m.score === null || m.score === undefined) return null;
  const tag = (m.tagScore === null || m.tagScore === undefined) ? '暂无数据' : m.tagScore + '%';
  const dna = (m.compatScore === null || m.compatScore === undefined) ? '暂无数据' : m.compatScore + '%';
  const types = (m.myType && m.theirType) ? '（' + m.myType + ' × ' + m.theirType + '）' : '';
  return { score: m.score, tagLine: '标签重合：' + tag, dnaLine: 'DNA 契合：' + dna + types };
}

function buildDnaAxes(axes) {
  if (!axes) return [];
  return Object.keys(DNA_AXIS_LABELS).map((key) => {
    const a = axes[key] || {};
    const [l0, l1] = DNA_AXIS_LABELS[key];
    return {
      label: key,
      text: l0 + ' ' + (a[key[0]] || 0) + ' · ' + l1 + ' ' + (a[key[1]] || 0),
    };
  });
}
```

`data` 改动：

```js
    consents: { contact: 'none', asset: 'none', dna: 'none' }, // none/pending/approved/rejected/revoked
    ...
    match: null,
    matchView: null,
    dnaAxes: [],
```

`loadDetail` 成功 `setData` 改为：

```js
    const match = res.match || null;
    const dnaDetail = (res.profile && res.profile.dnaDetail) || null;
    this.setData({
      profile: res.profile,
      verified: !!res.verified,
      self: !!res.self,
      quota: res.quota || null,
      consents: res.consents || { contact: 'none', asset: 'none', dna: 'none' },
      match,
      matchView: buildMatchView(match),
      dnaAxes: dnaDetail ? buildDnaAxes(dnaDetail.axes) : [],
      notFound: false,
      loadError: false,
    });
```

`onRequestConsent` 中 `this.setData({ ['consents.' + field]: ... })` 已通用，无需改。

- [ ] **Step 2: `profile-detail.wxml`**

在 `<profile-card ... />` 之后加匹配度区块（文案在 JS 侧预计算为 `tagLine`/`dnaLine`，规避 WXML 表达式限制）：

```xml
    <!-- 双方匹配度（登录用户且有数据时展示） -->
    <view class="detail__match card" wx:if="{{matchView}}">
      <view class="detail__match-title">双方匹配度 {{matchView.score}}%</view>
      <view class="detail__match-row text-secondary">{{matchView.tagLine}}</view>
      <view class="detail__match-row text-secondary">{{matchView.dnaLine}}</view>
    </view>
```

隐私/授权区：外层条件与追加 DNA 行：

```xml
    <block wx:if="{{!self}}">
      <view class="detail__privacy" wx:if="{{consents.contact !== 'approved' || consents.asset !== 'approved' || (profile.dna && consents.dna !== 'approved')}}">
        <t-cell wx:if="{{consents.contact !== 'approved' && consents.asset !== 'approved'}}"
                left-icon="user-locked" title="联系方式与资产" note="征求同意后可见" />
        <!-- 既有 contact/asset 申请行保持不变 -->

        <!-- 恋爱 DNA 详情申请行（目标有 DNA 时展示，状态机复用） -->
        <view class="detail__consent-row" wx:if="{{profile.dna && consents.dna !== 'approved'}}">
          <text class="detail__consent-label text-secondary">恋爱 DNA 详情</text>
          <t-button wx:if="{{consents.dna === 'pending'}}" size="small" disabled>等待对方同意</t-button>
          <t-button wx:elif="{{consents.dna === 'rejected'}}" size="small" variant="outline" disabled>对方已拒绝</t-button>
          <t-button wx:else size="small" variant="outline" theme="primary"
                    loading="{{requesting === 'dna'}}" bind:tap="onRequestConsent" data-field="dna">
            {{consents.dna === 'revoked' ? '重新申请' : '申请查看'}}
          </t-button>
        </view>
      </view>
    </block>
```

DNA 详情块（放在隐私区之后、按钮组之前）：

```xml
    <!-- 恋爱 DNA 详情（本人 / 管理员 / 已授权） -->
    <view class="detail__dna card" wx:if="{{profile.dnaDetail}}">
      <view class="detail__dna-title">恋爱 DNA 详情</view>
      <view class="detail__dna-axis" wx:for="{{dnaAxes}}" wx:key="label">
        <text class="detail__dna-axis-key">{{item.label}}</text>
        <text class="text-secondary">{{item.text}}</text>
      </view>
      <view class="detail__dna-qa" wx:for="{{profile.dnaDetail.answers}}" wx:key="questionId">
        <view class="detail__dna-q">{{item.question}}</view>
        <view class="detail__dna-a text-secondary">{{item.answerLabel}}</view>
      </view>
    </view>
```

- [ ] **Step 3: `profile-detail.wxss` 追加样式**

```css
.detail__match {
  margin-top: 20rpx;
}
.detail__match-title {
  font-size: 28rpx;
  font-weight: 600;
  margin-bottom: 12rpx;
}
.detail__match-row {
  font-size: 24rpx;
  margin-top: 6rpx;
}
.detail__dna {
  margin-top: 20rpx;
}
.detail__dna-title {
  font-size: 28rpx;
  font-weight: 600;
  margin-bottom: 12rpx;
}
.detail__dna-axis {
  display: flex;
  justify-content: space-between;
  font-size: 24rpx;
  padding: 6rpx 0;
}
.detail__dna-qa {
  border-top: 1rpx solid #f0f0f0;
  padding: 12rpx 0;
}
.detail__dna-q {
  font-size: 26rpx;
}
.detail__dna-a {
  font-size: 24rpx;
  margin-top: 4rpx;
}
```

- [ ] **Step 4: `message.js` 文案支持 dna**

```js
// 授权字段 → 文案（与 requestConsent/respondConsent 的 field 字面量同步）
function fieldText(field) {
  if (field === 'asset') return '资产信息';
  if (field === 'dna') return '恋爱 DNA 详情';
  return '联系方式';
}
```

`entryText` 中两处替换：

```js
    case 'consent_request': return name + ' 申请查看你的' + fieldText(n.payload.field);
    case 'consent_result': {
      const map = { approved: '已同意，对方现在可查看', rejected: '已拒绝', revoked: '已撤销' };
      return '你的' + fieldText(n.payload.field) + '申请：' + (map[n.payload.status] || '已更新');
    }
```

- [ ] **Step 5: 语法与单测守卫**

Run: `npm run test:unit`
Expected: PASS（既有单测不回归）

- [ ] **Step 6: 提交**

```bash
git add miniprogram/pages/profile-detail miniprogram/pages/message/message.js
git commit -m "feat(ui): 详情页匹配度/DNA 授权行与详情 + 消息页 dna 授权文案"
```

---

### Task 8: 恋爱 DNA 问卷页 + mine 入口 + 菜单断言同步

**Files:**
- Create: `miniprogram/pages/dna/dna.js`、`dna.json`、`dna.wxml`、`dna.wxss`
- Modify: `miniprogram/app.json`
- Modify: `miniprogram/pages/mine/mine.js`
- Test: `tests/e2e/p1-profile.test.ts`、`tests/e2e/p4-verify.test.ts`（菜单精确断言）

**Interfaces:**
- Consumes: Task 2 `getDna`、Task 3 `submitDna`
- Produces: 页面 data：`loading/loadError/levels/dna/result/expandedKey/submitting`；方法 `onToggleLevel/onSelectOption/onSubmitLevel`；mine 菜单新增 `{ id: 'dna', label: '我的恋爱 DNA' }`

- [ ] **Step 1: 新建 `miniprogram/pages/dna/dna.js`**

```js
// pages/dna/dna.js —— 我的恋爱 DNA：三级问卷（真实云函数 getDna / submitDna）
const { callFunction } = require('../../utils/request.js');
const { ensureLogin } = require('../../utils/auth.js');

const LEVEL_TEXT = { 1: '初级', 2: '进阶', 3: '深层' };

Page({
  data: {
    loading: true,
    loadError: false,
    levels: [],
    dna: null,
    result: null,
    expandedKey: '',
    submitting: false,
  },

  async onShow() {
    await ensureLogin();
    await this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  async load() {
    this.setData({ loading: true, loadError: false });
    const res = await callFunction('getDna');
    if (!res || res.error) {
      this.setData({ loading: false, loadError: true });
      return;
    }
    this._bank = res.levels || [];
    this.apply(res.dna || null, '');
  },

  apply(dna, expandedKey) {
    const completed = (dna && dna.completedLevels) || [];
    const saved = (dna && dna.answers) || {};
    const prevLevels = this.data.levels || [];
    const bank = this._bank || [];
    const levels = bank.map((lv, idx) => {
      const prev = prevLevels.find((x) => x.key === lv.key);
      const prevDone = idx === 0 || completed.indexOf(bank[idx - 1].key) >= 0;
      const questions = lv.questions.map((q) => {
        const prevSel = ((prev && prev.questions && prev.questions.find((oq) => oq.id === q.id)) || {}).selected;
        const sel = prevSel || saved[q.id] || '';
        return {
          id: q.id,
          text: q.text,
          selected: sel,
          options: q.options.map((o) => ({ value: o.value, label: o.label, selected: o.value === sel })),
        };
      });
      return {
        key: lv.key,
        title: lv.title,
        intro: lv.intro || '',
        unlocked: prevDone,
        completed: completed.indexOf(lv.key) >= 0,
        expanded: expandedKey === lv.key,
        questions,
      };
    });
    const result = dna && dna.type
      ? { type: dna.type, typeLabel: dna.typeLabel || '', levelText: LEVEL_TEXT[dna.level] || '' }
      : null;
    this.setData({ levels, dna, result, expandedKey, loading: false });
  },

  onToggleLevel(e) {
    const { key } = e.currentTarget.dataset;
    const lv = this.data.levels.find((x) => x.key === key);
    if (!lv) return;
    if (!lv.unlocked) {
      wx.showToast({ title: '请先完成上一级', icon: 'none' });
      return;
    }
    const next = this.data.expandedKey === key ? '' : key;
    this.setData({
      expandedKey: next,
      levels: this.data.levels.map((x) => Object.assign({}, x, { expanded: x.key === next })),
    });
  },

  onSelectOption(e) {
    const { level, qid, value } = e.currentTarget.dataset;
    const levels = this.data.levels.map((lv) => {
      if (lv.key !== level) return lv;
      return Object.assign({}, lv, {
        questions: lv.questions.map((q) => {
          if (q.id !== qid) return q;
          return Object.assign({}, q, {
            selected: value,
            options: q.options.map((o) => Object.assign({}, o, { selected: o.value === value })),
          });
        }),
      });
    });
    this.setData({ levels });
  },

  async onSubmitLevel(e) {
    if (this.data.submitting) return;
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || this.data.expandedKey;
    const lv = this.data.levels.find((x) => x.key === key);
    if (!lv) return;
    const answers = {};
    for (const q of lv.questions) {
      if (!q.selected) {
        wx.showToast({ title: '请完成全部题目', icon: 'none' });
        return;
      }
      answers[q.id] = q.selected;
    }
    this.setData({ submitting: true });
    const res = await callFunction('submitDna', { levelKey: key, answers });
    this.setData({ submitting: false });
    if (!res || res.error || !res.dna) {
      const msg = (res && res.error === 'level locked') ? '请先完成上一级' : '提交失败，请稍后再试';
      wx.showToast({ title: msg, icon: 'none' });
      return;
    }
    wx.showToast({ title: '已生成你的恋爱 DNA', icon: 'none' });
    this.apply(res.dna, key);
  },
});
```

- [ ] **Step 2: 新建 `miniprogram/pages/dna/dna.json`**

```json
{
  "navigationBarTitleText": "我的恋爱 DNA",
  "enablePullDownRefresh": true,
  "usingComponents": {
    "t-button": "tdesign-miniprogram/button/button",
    "t-empty": "tdesign-miniprogram/empty/empty",
    "t-tag": "tdesign-miniprogram/tag/tag"
  }
}
```

- [ ] **Step 3: 新建 `miniprogram/pages/dna/dna.wxml`**

```xml
<view class="container dna">
  <view class="card dna__result" wx:if="{{result}}">
    <view class="text-secondary dna__result-hint">你的恋爱 DNA</view>
    <view class="dna__type">{{result.type}} · {{result.typeLabel}}</view>
    <view class="text-secondary dna__result-level">已完成{{result.levelText}}</view>
  </view>
  <view class="card dna__result" wx:elif="{{!loading && !loadError}}">
    <view class="dna__type dna__type--empty">还没有你的恋爱 DNA</view>
    <view class="text-secondary">完成下面的初级问卷，解锁人格类型与匹配度</view>
  </view>

  <view class="card dna__level" wx:for="{{levels}}" wx:key="key">
    <view class="dna__level-head" data-key="{{item.key}}" bindtap="onToggleLevel">
      <view class="dna__level-main">
        <view class="dna__level-title">{{item.title}}</view>
        <view class="text-secondary dna__level-sub">{{item.intro}}</view>
      </view>
      <t-tag wx:if="{{item.completed}}" theme="primary" variant="light" size="small">已完成</t-tag>
      <t-tag wx:elif="{{!item.unlocked}}" theme="default" variant="light" size="small">未解锁</t-tag>
      <text wx:else class="text-secondary">{{item.expanded ? '▲' : '▼'}}</text>
    </view>

    <block wx:if="{{item.expanded}}">
      <view class="dna__q" wx:for="{{item.questions}}" wx:for-item="q" wx:key="id">
        <view class="dna__q-text">{{q.text}}</view>
        <view class="dna__opts">
          <view
            wx:for="{{q.options}}" wx:for-item="opt" wx:key="value"
            class="dna__opt {{opt.selected ? 'dna__opt--on' : ''}}"
            data-level="{{item.key}}" data-qid="{{q.id}}" data-value="{{opt.value}}"
            bindtap="onSelectOption"
          >{{opt.label}}</view>
        </view>
      </view>
      <t-button block theme="primary" loading="{{submitting}}" data-key="{{item.key}}" bind:tap="onSubmitLevel">
        {{item.completed ? '重新提交' : '提交本级答案'}}
      </t-button>
    </block>
  </view>

  <t-empty wx:if="{{!loading && loadError}}" description="加载失败，请下拉重试或稍后再试" />
</view>
```

- [ ] **Step 4: 新建 `miniprogram/pages/dna/dna.wxss`**

```css
.dna__result {
  margin-bottom: 20rpx;
}
.dna__result-hint {
  font-size: 24rpx;
}
.dna__type {
  font-size: 40rpx;
  font-weight: 600;
  color: var(--color-primary);
  margin: 8rpx 0;
}
.dna__type--empty {
  font-size: 30rpx;
  color: var(--color-text-primary);
}
.dna__result-level {
  font-size: 24rpx;
}
.dna__level {
  margin-bottom: 20rpx;
}
.dna__level-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dna__level-main {
  flex: 1;
  margin-right: 12rpx;
}
.dna__level-title {
  font-size: 28rpx;
  font-weight: 600;
}
.dna__level-sub {
  font-size: 24rpx;
  margin-top: 4rpx;
}
.dna__q {
  margin-top: 24rpx;
}
.dna__q-text {
  font-size: 26rpx;
  margin-bottom: 12rpx;
}
.dna__opts {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.dna__opt {
  font-size: 26rpx;
  padding: 18rpx 20rpx;
  border-radius: 12rpx;
  background: #f5f5f5;
  color: var(--color-text-primary);
}
.dna__opt--on {
  background: var(--color-primary-light);
  color: var(--color-primary);
  border: 1rpx solid var(--color-primary);
}
```

- [ ] **Step 5: 注册页面与 mine 入口**

`miniprogram/app.json` 的 `pages` 数组追加：

```json
    "pages/dna/dna"
```

`miniprogram/pages/mine/mine.js`：`WIRED` 增加：

```js
  dna: '/pages/dna/dna',
```

`buildMenus` 在 `{ id: 'preview', label: '预览我的资料卡' },` 之后插入：

```js
    { id: 'dna', label: '我的恋爱 DNA' },
```

- [ ] **Step 6: 同步 E2E 菜单精确断言**

`tests/e2e/p1-profile.test.ts`（我的页菜单）与 `tests/e2e/p4-verify.test.ts` 中：

```ts
    expect(menus.map((m) => m.id)).toEqual([
      'edit', 'album', 'story', 'tags', 'preview', 'dna', 'verify', 'group', 'settings',
    ]);
```

- [ ] **Step 7: 运行 unit 全量防回归**

Run: `npm test`
Expected: PASS（unit + integration 全部）

- [ ] **Step 8: 提交**

```bash
git add miniprogram/pages/dna miniprogram/pages/mine/mine.js miniprogram/app.json tests/e2e/p1-profile.test.ts tests/e2e/p4-verify.test.ts
git commit -m "feat(page): 恋爱 DNA 三级问卷页 + mine 入口 + 菜单断言同步"
```

---

### Task 9: P5 E2E（真实云函数）

**Files:**
- Create: `tests/e2e/p5-dna.test.ts`

**Interfaces:**
- Consumes: 已部署的 `setupDb`/`getDna`/`submitDna`/`listProfiles`/`getProfileDetail`；`helpers.getSharedSession` / `navTo` / `pageData` / `runInApp`
- Produces: 真实云函数全链路验证

- [ ] **Step 1: 新建 `tests/e2e/p5-dna.test.ts`**

```ts
/**
 * P5 匹配增强 E2E —— 真实云函数（App 级通道，遵守 e2e-test skill）
 * 覆盖：setupDb 种子题库 → getDna（剥离计分字段）→ DNA 页完成初级问卷写入/展示 → 重测覆盖 →
 * 遇见页故事话题筛选数据流 → 本人详情 DNA 概要/dnaDetail/consents.dna 渲染。
 * 单测试号无法构造「他人 + 授权审批」对端视角（dnaDetail 授权解锁/匹配度他人视角由集成测试全覆盖），如实声明。
 * 前置：getDna/submitDna/setupDb/listProfiles/getProfileDetail 已部署。
 * 会话走 helpers.getSharedSession() 全程共享（teardown 统一收口）。
 */
import {
  getSharedSession, pageData, runInApp, navTo,
  TEST_TIMEOUT as T, MiniProgram, ConnectedSession,
} from './helpers';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn: () => Promise<boolean>, timeout = 20000, step = 500): Promise<void> {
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

describe('P5 匹配增强 E2E（真实云函数）', () => {
  let session: ConnectedSession;
  let mp: MiniProgram;

  beforeAll(async () => {
    session = await getSharedSession();
    mp = session.miniProgram;
    const setup = await callCloud(mp, 'setupDb', {});
    if (setup && setup.error) throw new Error('setupDb failed: ' + JSON.stringify(setup));
    expect(setup.dnaQuestions).toMatch(/^(created|exists)$/);
    const login = await callCloud(mp, 'login', {});
    expect(login && login.user).toBeTruthy();
  }, 120000);

  it('getDna：三级题库真实下发，选项不暴露计分轴', async () => {
    const g = await callCloud(mp, 'getDna', {});
    expect(g.error).toBeUndefined();
    expect(g.levels.map((l: any) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    expect(g.levels.map((l: any) => l.questions.length)).toEqual([12, 8, 8]);
    const opt = g.levels[0].questions[0].options[0];
    expect(Object.keys(opt).sort()).toEqual(['label', 'value']);
    expect(opt.axis).toBeUndefined();
    expect(opt.pole).toBeUndefined();
  }, T);

  it('DNA 页：初始仅初级解锁，完成 12 题全选 A → 写入 ESTJ 并展示结果', async () => {
    await navTo(mp, '/pages/dna/dna');
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
    const levels0 = await pageData<any[]>(mp, 'levels');
    expect(levels0.map((l) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    expect(levels0[0].unlocked).toBe(true);
    expect(levels0[1].unlocked).toBe(false);

    // 展开初级 → 全选 A → 提交（async 方法不等待，轮询页面 data）
    await runInApp(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      page.onToggleLevel({ currentTarget: { dataset: { key: 'basic' } } });
      const lv = page.data.levels.find((x: any) => x.key === 'basic');
      lv.questions.forEach((q: any) => {
        page.onSelectOption({ currentTarget: { dataset: { level: 'basic', qid: q.id, value: 'A' } } });
      });
      page.onSubmitLevel({ currentTarget: { dataset: { key: 'basic' } } });
      return true;
    });
    await waitFor(async () => {
      const dna = await pageData<any>(mp, 'dna');
      const submitting = await pageData<boolean>(mp, 'submitting');
      return !submitting && !!(dna && dna.type === 'ESTJ');
    });
    const dna = await pageData<any>(mp, 'dna');
    expect(dna.type).toBe('ESTJ');
    expect(dna.typeLabel).toBe('高效组织者');
    expect(dna.level).toBe(1);
    expect(dna.completedLevels).toEqual(['basic']);
    const result = await pageData<any>(mp, 'result');
    expect(result.type).toBe('ESTJ');
    expect(result.levelText).toBe('初级');
    // 提交后进阶解锁
    const levels1 = await pageData<any[]>(mp, 'levels');
    expect(levels1[1].unlocked).toBe(true);
  }, T);

  it('重测覆盖：直接直调 submitDna 提交全 B → INFP；随后恢复全 A 为 ESTJ', async () => {
    const g = await callCloud(mp, 'getDna', {});
    const basic = g.levels.find((l: any) => l.key === 'basic');
    const allB: Record<string, string> = {};
    basic.questions.forEach((q: any) => { allB[q.id] = 'B'; });
    const res = await callCloud(mp, 'submitDna', { levelKey: 'basic', answers: allB });
    expect(res.dna.type).toBe('INFP');
    expect(res.dna.level).toBe(1);
    await navTo(mp, '/pages/dna/dna');
    await waitFor(async () => {
      const result = await pageData<any>(mp, 'result');
      return !!(result && result.type === 'INFP');
    });
    expect((await pageData<any>(mp, 'result')).type).toBe('INFP');
    // 恢复 ESTJ 供后续用例与详情断言
    const allA: Record<string, string> = {};
    basic.questions.forEach((q: any) => { allA[q.id] = 'A'; });
    const restored = await callCloud(mp, 'submitDna', { levelKey: 'basic', answers: allA });
    expect(restored.dna.type).toBe('ESTJ');
  }, T);

  it('遇见页故事话题筛选数据流：onFilterChange 透传 storyTopic 并重查', async () => {
    await mp.switchTab('/pages/recommend/recommend');
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
    await runInApp(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      page.onFilterChange({ detail: { filter: { storyTopic: '我的周末' } } });
      return true;
    });
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
    expect(await pageData<any>(mp, 'filter')).toEqual({ storyTopic: '我的周末' });
    expect(await pageData<boolean>(mp, 'loadError')).toBe(false);
    const list = await pageData<any[]>(mp, 'list');
    // 单测试号环境可能无带该话题的其他嘉宾 → 空列表也合法，但非空时必须全部命中
    expect(list.every((it) => (it.stories || []).some((s: any) => s.topic === '我的周末'))).toBe(true);
    // 清理筛选，避免影响后续套件
    await runInApp(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      page.onFilterChange({ detail: { filter: {} } });
      return true;
    });
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
  }, T);

  it('本人详情：DNA 概要 + dnaDetail + consents.dna=approved + 无 match', async () => {
    const mine = await callCloud(mp, 'getMyProfile');
    expect(mine && mine.profile && mine.profile._id).toBeTruthy();
    await navTo(mp, '/pages/profile-detail/profile-detail?id=' + mine.profile._id);
    await waitFor(async () => (await pageData<any>(mp, 'profile')) !== null);
    const d = await pageData<any>(mp);
    expect(d.self).toBe(true);
    expect(d.profile.dna.type).toBe('ESTJ');
    expect(d.profile.dnaDetail.answers).toHaveLength(12);
    expect(d.consents.dna).toBe('approved');
    expect(d.match).toBeNull();
    expect(Array.isArray(d.dnaAxes)).toBe(true);
    expect(d.dnaAxes).toHaveLength(4);
    // 列表/VO 不泄答案：本人详情 dnaDetail 属本人视角，公开侧见下一断言
    const list = await callCloud(mp, 'listProfiles', { page: 1, pageSize: 10 });
    for (const item of list.list || []) {
      expect(item.dna && item.dna.answers).toBeFalsy();
    }
  }, T);
});
```

- [ ] **Step 2: 类型检查**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: 无错误

- [ ] **Step 3: 提交**

```bash
git add tests/e2e/p5-dna.test.ts
git commit -m "test(e2e): P5 恋爱 DNA/故事筛选/详情匹配度真实云函数用例"
```

---

### Task 10: README / roadmap 文档 + 全量验证与部署

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-08-15-just4love-phased-roadmap-design.md`

**Interfaces:**
- Consumes: 全部前置任务
- Produces: 部署与验收清单；全量测试证据

- [ ] **Step 1: README 新增 P5 章节（放在 P4 小节之后、TypeScript 之前）**

```markdown
## P5 部署与验收（匹配增强：恋爱 DNA + 匹配度 + 故事筛选）

### 部署步骤

1. **云函数**（微信开发者工具 CLI：`/Applications/wechatwebdevtools.app/Contents/MacOS/cli cloud functions deploy --env <真实环境ID> --names <函数名> --project <项目根> --remote-npm-install`）：
   - 新增 2 个：`getDna`、`submitDna`；
   - 修改 4 个：`setupDb`、`listProfiles`、`getProfileDetail`、`requestConsent`。
   - 所有部署的云函数 `package.json` 均固定 `"sax": "1.4.4"`（云端 Nodejs16.13，sax ≥1.6 加载即崩）。
2. **初始化题库**：部署后调用一次 `setupDb`（幂等）——在 `config/dnaQuestions` 写入三级问卷题库（已存在不覆盖）。
3. **无需新集合**：DNA 存既有 `profiles.dna`，授权复用既有 `consents`（field 扩展 `dna`）。
4. **兼容性与上限**：遇见列表候选集上限 1000（云数据库单次 get 上限），超出需后续游标分页；
   故事筛选在内存执行。

### 验收清单（对应设计文档 §10）

- [ ] 恋爱 DNA 三级问卷可完成（初级 12 题 / 进阶 8 题 / 深层 8 题），顺序解锁，服务端计分写入 `profiles.dna`
- [ ] DNA 页展示当前类型/中文昵称/已完成层级；已完成层级可重测覆盖
- [ ] 资料卡展示「恋爱 DNA」概要（类型 + 昵称 + 层级）；列表卡片展示匹配度徽标
- [ ] 遇见列表默认按匹配度加权排序（标签重合 50% + DNA 类型契合 50%，缺项退化，无数据按最新注册）
- [ ] 筛选面板「故事话题」「故事类型」可用，云端过滤与既有维度取交集
- [ ] 详情页展示双方匹配度、恋爱 DNA 详情授权行（申请→同意→解锁→撤销）与 DNA 详情
- [ ] 列表 CardVO 不泄漏 `dna.answers`；`updateProfile` 不接受 `dna` 写入
- [ ] `npm test` 与 `npm run test:e2e` 全部通过
```

- [ ] **Step 2: 更新 README 「后续路线」**

把原「后续路线（待实现）」小节替换为：

```markdown
## 后续路线

1.0.1 路线图 P1–P5 已全部落地。后续可选项：

- 附近的人（位置授权 + 距离展示；需先完成婚恋类目位置权限合规评估）
- 会员 / 支付（微信支付）
```

- [ ] **Step 3: 更新路线图 spec 状态行**

`docs/superpowers/specs/2026-08-15-just4love-phased-roadmap-design.md` 顶部状态行改为：

```markdown
- **状态**：P1–P4 已完成并验收；P5 已完成（2026-12-19，设计见 `specs/2026-12-19-just4love-p5-matching-dna-design.md`，部署清单见 README「P5 部署与验收」）
```

- [ ] **Step 4: 提交文档**

```bash
git add README.md docs/superpowers/specs/2026-08-15-just4love-phased-roadmap-design.md
git commit -m "docs: README P5 部署与验收 + 路线图状态更新（P1–P5 完成）"
```

- [ ] **Step 5: 全量本地测试**

Run: `npm test`
Expected: unit + integration 全绿
Run: `npx tsc --noEmit -p tsconfig.json`
Expected: 无错误

- [ ] **Step 6: 部署云函数（本机需要真实 env，敏感值不入库）**

```bash
CLI="/Applications/wechatwebdevtools.app/Contents/MacOS/cli"
ENV_ID=$(node -e "const s=require('fs').readFileSync('miniprogram/app.js','utf8');const m=s.match(/env:\s*'([^']+)'/);console.log(m?m[1]:'')")
test -n "$ENV_ID"
for fn in getDna submitDna setupDb listProfiles getProfileDetail requestConsent; do
  "$CLI" cloud functions deploy --env "$ENV_ID" --names "$fn" --project "$(pwd)" --remote-npm-install || exit 1
done
```

Expected: 6 个函数部署成功（若 `internal error` 先查 sax 是否 1.4.4）。

- [ ] **Step 7: 运行 E2E（首次会由 p5 的 beforeAll 调 setupDb 完成题库播种）**

Run: `npm run test:e2e`
Expected: 全量套件（含新增 `p5-dna.test.ts`）全绿；偶发云调用超时先单跑复跑辨偶发。

- [ ] **Step 8: 最终提交（如部署/文档有残留改动）**

```bash
git status --short
# 仅在有未提交改动时：git add <相关文件> && git commit -m "chore: P5 收尾"
```

---

## Self-Review 记录

- **Spec 覆盖**：§1 题库/计分/云函数 → T1–T3；§1.4 分级与授权 → T5 + T6 + T7；§2 匹配度与 listProfiles 排序 → T3/T4；§2.3 详情 match → T5；§3 故事筛选 → T4 + T6；§4 前端 → T6–T8；§5 测试 → 各任务内 + T9；§6 文档部署 → T10。无缺口。
- **占位扫描**：无 TBD/TODO；所有步骤含完整代码或精确命令。
- **类型/命名一致**：`dnaLib`、`dnaToSummary`、`dnaComputeMatch`、`compat`、`matchScore`、`match`、`dnaDetail`、`consents.dna`、`STORY_TYPES`、`storyTopic/storyType`、`getDnaByOpenid`、`submitDnaByOpenid`、`DNA_BANK`、`seedDnaQuestions` 在任务间一致。
- **已知取舍**：`listProfiles` 候选上限 1000（README 注明）；E2E 单测试号无法覆盖他人视角授权与匹配度，由集成测试覆盖并在文件头声明。
