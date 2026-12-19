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
  // 账号若曾完成进阶/深层（非本文件遗留），类型由各已完成层累计轴值决定，不再必然是「仅初级全 A → ESTJ」；
  // 字面量断言只在 basicOnly 时成立，其余仅断言结构一致（计分正确性由集成测试锁定）。
  const state = { basicOnly: true };

  async function submitBasic(m: MiniProgram, value: 'A' | 'B'): Promise<any> {
    const g = await callCloud(m, 'getDna', {});
    const basic = (g.levels || []).find((l: any) => l.key === 'basic');
    if (!basic) throw new Error('getDna missing basic level: ' + JSON.stringify(g));
    const answers: Record<string, string> = {};
    basic.questions.forEach((q: any) => { answers[q.id] = value; });
    const res = await callCloud(m, 'submitDna', { levelKey: 'basic', answers });
    if (!res || !res.dna) throw new Error('submitDna basic failed: ' + JSON.stringify(res));
    return res.dna;
  }

  beforeAll(async () => {
    session = await getSharedSession();
    mp = session.miniProgram;
    const setup = await callCloud(mp, 'setupDb', {});
    if (setup && setup.error) throw new Error('setupDb failed: ' + JSON.stringify(setup));
    expect(setup.dnaQuestions).toMatch(/^(created|exists)$/);
    const login = await callCloud(mp, 'login', {});
    expect(login && login.user).toBeTruthy();
    // 用例 5 依赖本人资料 basicInit=true（getProfileDetail 对未完善资料返回 not found）；
    // 仅账号未完善时补齐基础资料（不覆盖既有资料），保证本文件可单独运行
    const cur = await callCloud(mp, 'getMyProfile', {});
    const profile = cur && cur.profile;
    if (!profile || !profile.basicInit) {
      const eb: Record<string, unknown> = (profile && profile.basic) || {};
      const basic = Object.assign({}, eb, {
        nickname: eb.nickname || 'P5嘉宾',
        gender: eb.gender || '女',
        birthday: eb.birthday || '1995-06-15',
      });
      const upd = await callCloud(mp, 'updateProfile', { patch: { basic } });
      if (upd && upd.error) throw new Error('updateProfile failed: ' + JSON.stringify(upd));
    }
    const g0 = await callCloud(mp, 'getDna', {});
    const done0: string[] = (g0 && g0.dna && g0.dna.completedLevels) || [];
    state.basicOnly = !done0.some((k) => k !== 'basic');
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

  it('DNA 页：层级解锁状态与完成态一致，完成 12 题全选 A → 写入 ESTJ 并展示结果', async () => {
    await navTo(mp, '/pages/dna/dna');
    await waitFor(async () => (await pageData<boolean>(mp, 'loading')) === false);
    const levels0 = await pageData<any[]>(mp, 'levels');
    expect(levels0.map((l) => l.key)).toEqual(['basic', 'advanced', 'deep']);
    // 不变量（兼容重跑同账号已答过初级）：初级恒解锁，后级解锁 ⇔ 前一级已完成
    expect(levels0[0].unlocked).toBe(true);
    expect(levels0[1].unlocked).toBe(levels0[0].completed);
    expect(levels0[2].unlocked).toBe(levels0[1].completed);

    // 展开初级 → 全选 A → 提交（async 方法不等待，轮询页面 data）
    await runInApp(mp, () => {
      const page = getCurrentPages().slice(-1)[0];
      page.onToggleLevel({ currentTarget: { dataset: { key: 'basic' } } });
      const lv = (page.data.levels as any[]).find((x: any) => x.key === 'basic');
      lv.questions.forEach((q: any) => {
        page.onSelectOption({ currentTarget: { dataset: { level: 'basic', qid: q.id, value: 'A' } } });
      });
      page.onSubmitLevel({ currentTarget: { dataset: { key: 'basic' } } });
      return true;
    });
    await waitFor(async () => {
      const dna = await pageData<any>(mp, 'dna');
      const submitting = await pageData<boolean>(mp, 'submitting');
      return !submitting && !!(dna && dna.type && (!state.basicOnly || dna.type === 'ESTJ'));
    });
    const dna = await pageData<any>(mp, 'dna');
    expect(dna.type).toMatch(/^[EI][SN][TF][JP]$/);
    expect(dna.completedLevels).toContain('basic');
    expect(dna.answers['basic-q1']).toBe('A');
    const result = await pageData<any>(mp, 'result');
    expect(result.type).toBe(dna.type);
    if (state.basicOnly) {
      expect(dna.type).toBe('ESTJ');
      expect(dna.typeLabel).toBe('高效组织者');
      expect(dna.level).toBe(1);
      expect(dna.completedLevels).toEqual(['basic']);
      expect(result.levelText).toBe('初级');
    } else {
      expect(result.levelText).toBeTruthy();
    }
    // 提交后进阶解锁
    const levels1 = await pageData<any[]>(mp, 'levels');
    expect(levels1[1].unlocked).toBe(true);
  }, T);

  it('重测覆盖：直调 submitDna 提交全 B → 页面展示更新类型；随后恢复全 A', async () => {
    const dnaB = await submitBasic(mp, 'B');
    expect(dnaB.type).toMatch(/^[EI][SN][TF][JP]$/);
    if (state.basicOnly) expect(dnaB.type).toBe('INFP');
    expect(dnaB.answers['basic-q1']).toBe('B');
    await navTo(mp, '/pages/dna/dna');
    await waitFor(async () => {
      const result = await pageData<any>(mp, 'result');
      return !!(result && result.type === dnaB.type);
    });
    expect((await pageData<any>(mp, 'result')).type).toBe(dnaB.type);
    // 恢复全 A 供后续用例与详情断言（兼容重跑；basicOnly 时即 ESTJ）
    const dnaA = await submitBasic(mp, 'A');
    expect(dnaA.answers['basic-q1']).toBe('A');
    if (state.basicOnly) expect(dnaA.type).toBe('ESTJ');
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
    const ensured = await submitBasic(mp, 'A'); // 自足：不依赖前序用例先写好初级 DNA
    const mine = await callCloud(mp, 'getMyProfile');
    expect(mine && mine.profile && mine.profile._id).toBeTruthy();
    await navTo(mp, '/pages/profile-detail/profile-detail?id=' + mine.profile._id);
    await waitFor(async () => (await pageData<any>(mp, 'profile')) !== null);
    const d = await pageData<any>(mp);
    expect(d.self).toBe(true);
    expect(d.profile.dna.type).toBe(ensured.type);
    // 详情里的 dna 是概要（level/type/typeLabel），不含答案与 completedLevels
    expect(d.profile.dna.level).toBeGreaterThanOrEqual(1);
    if (state.basicOnly) {
      expect(d.profile.dna.type).toBe('ESTJ');
      expect(d.profile.dna.level).toBe(1);
      expect(d.profile.dnaDetail.answers).toHaveLength(12);
    } else {
      // 更深层已完成时 dnaDetail 含各已完成层答案（12/20/28）
      expect(d.profile.dnaDetail.answers.length).toBeGreaterThanOrEqual(12);
      expect(d.profile.dnaDetail.answers.some((a: any) => a.questionId === 'basic-q1')).toBe(true);
    }
    expect(d.consents.dna).toBe('approved');
    expect(d.match).toBeNull();
    expect(Array.isArray(d.dnaAxes)).toBe(true);
    expect(d.dnaAxes).toHaveLength(4);
    // 列表/VO 不泄答案：本人详情 dnaDetail 属本人视角，公开侧见下一断言
    const list = await callCloud(mp, 'listProfiles', { page: 1, pageSize: 10 });
    expect(list.error).toBeUndefined();
    expect(Array.isArray(list.list)).toBe(true);
    for (const item of list.list) {
      expect(item.dna && item.dna.answers).toBeFalsy();
    }
  }, T);
});
