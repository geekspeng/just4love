// tests/unit/dna-page.test.js —— 恋爱 DNA 页：三级解锁、作答、提交与结果展示
const fs = require('fs');
const path = require('path');
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({ ensureLogin: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin } = require('../../miniprogram/utils/auth.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

const BANK = [
  { key: 'basic', title: '初级', intro: '热身', questions: [
    { id: 'q1', text: 'Q1', options: [{ value: 'E', label: '外向' }, { value: 'I', label: '内向' }] },
    { id: 'q2', text: 'Q2', options: [{ value: 'S', label: '实感' }, { value: 'N', label: '直觉' }] },
  ] },
  { key: 'advanced', title: '进阶', questions: [
    { id: 'q3', text: 'Q3', options: [{ value: 'T', label: '理性' }, { value: 'F', label: '感性' }] },
  ] },
  { key: 'deep', title: '深层', intro: '', questions: [
    { id: 'q4', text: 'Q4', options: [{ value: 'J', label: '计划' }, { value: 'P', label: '随性' }] },
  ] },
];

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/dna/dna.js']);
});
beforeEach(() => {
  global.wx = {
    showToast: jest.fn(),
    stopPullDownRefresh: jest.fn(),
  };
});
afterEach(() => jest.clearAllMocks());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('pages/dna', () => {
  test('onShow 登录后加载；已完成等级解锁下一级并回填答案与结果', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    callFunction.mockResolvedValueOnce({
      levels: BANK,
      dna: { type: 'ESTJ', typeLabel: '高效组织者', level: 2, completedLevels: ['basic'], answers: { q1: 'E', q2: 'S' } },
    });
    const ctx = bindConfig(page);
    await page.onShow.call(ctx);
    expect(ensureLogin).toHaveBeenCalled();
    expect(callFunction).toHaveBeenCalledWith('getDna');
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.loadError).toBe(false);
    expect(ctx.data.levels.map((l) => [l.key, l.title, l.intro, l.unlocked, l.completed, l.expanded])).toEqual([
      ['basic', '初级', '热身', true, true, false],
      ['advanced', '进阶', '', true, false, false],
      ['deep', '深层', '', false, false, false],
    ]);
    expect(ctx.data.levels[0].questions.map((q) => q.selected)).toEqual(['E', 'S']);
    expect(ctx.data.levels[0].questions[0].options.map((o) => o.selected)).toEqual([true, false]);
    expect(ctx.data.result).toEqual({ type: 'ESTJ', typeLabel: '高效组织者', levelText: '进阶' });
  });

  test('无 DNA 结果/缺省 label 与未知等级文案兜底', async () => {
    callFunction.mockResolvedValueOnce({ levels: BANK });
    const ctx = bindConfig(page);
    await page.load.call(ctx);
    expect(ctx.data.result).toBeNull();
    expect(ctx.data.levels[0].unlocked).toBe(true);
    expect(ctx.data.levels[1].unlocked).toBe(false);

    callFunction.mockResolvedValueOnce({
      levels: BANK,
      dna: { type: 'INFP', level: 9, answers: {} },
    });
    await page.load.call(ctx);
    expect(ctx.data.result).toEqual({ type: 'INFP', typeLabel: '', levelText: '' });
  });

  test('load 成功但缺 levels 时按空题库处理；apply 缺省旧等级/题库安全兜底', async () => {
    callFunction.mockResolvedValueOnce({ dna: null });
    const ctx = bindConfig(page);
    await page.load.call(ctx);
    expect(ctx.data.loading).toBe(false);
    expect(ctx.data.loadError).toBe(false);
    expect(ctx.data.levels).toEqual([]);
    expect(ctx.data.result).toBeNull();

    const noPrev = bindConfig(page, { levels: null });
    expect(() => page.apply.call(noPrev, null, '')).not.toThrow();
    expect(noPrev.data.levels).toEqual([]);
    expect(noPrev.data.result).toBeNull();
  });

  test('load 失败/null 时显示错误空态', async () => {
    for (const res of [null, { error: 'internal error' }]) {
      callFunction.mockResolvedValueOnce(res);
      const ctx = bindConfig(page, { levels: [{ key: 'old' }], result: { type: 'X' } });
      await page.load.call(ctx);
      expect(ctx.data).toMatchObject({ loading: false, loadError: true, levels: [], result: null });
    }
  });

  test('重复 apply 保留上次页面上的选择', () => {
    const ctx = bindConfig(page, {
      levels: [{ key: 'basic', questions: [{ id: 'q1', selected: 'I' }] }],
    });
    ctx._bank = BANK;
    page.apply.call(ctx, { key: 'basic', completedLevels: [], answers: { q1: 'E' } }, 'basic');
    expect(ctx.data.levels[0].questions[0].selected).toBe('I');
    expect(ctx.data.levels[0].expanded).toBe(true);
  });

  test('下拉刷新后停止刷新动画', async () => {
    callFunction.mockResolvedValueOnce({ levels: BANK });
    const ctx = bindConfig(page);
    page.onPullDownRefresh.call(ctx);
    await flush();
    expect(wx.stopPullDownRefresh).toHaveBeenCalled();
  });

  test('onToggleLevel：未知/未解锁/展开折叠', () => {
    const ctx = bindConfig(page, {
      levels: [
        { key: 'basic', unlocked: true, expanded: false },
        { key: 'advanced', unlocked: false, expanded: false },
      ],
      expandedKey: '',
    });
    page.onToggleLevel.call(ctx, { currentTarget: { dataset: { key: 'nope' } } });
    expect(ctx.data.expandedKey).toBe('');

    page.onToggleLevel.call(ctx, { currentTarget: { dataset: { key: 'advanced' } } });
    expect(wx.showToast).toHaveBeenCalledWith({ title: '请先完成上一级', icon: 'none' });

    page.onToggleLevel.call(ctx, { currentTarget: { dataset: { key: 'basic' } } });
    expect(ctx.data.expandedKey).toBe('basic');
    expect(ctx.data.levels[0].expanded).toBe(true);
    expect(ctx.data.levels[1].expanded).toBe(false);

    page.onToggleLevel.call(ctx, { currentTarget: { dataset: { key: 'basic' } } });
    expect(ctx.data.expandedKey).toBe('');
    expect(ctx.data.levels[0].expanded).toBe(false);
  });

  test('onSelectOption 只更新目标题选中态', () => {
    const ctx = bindConfig(page, { levels: [] });
    ctx._bank = BANK;
    page.apply.call(ctx, null, 'basic');
    ctx.data.levels[0].questions[0].selected = 'E';
    page.onSelectOption.call(ctx, { currentTarget: { dataset: { level: 'basic', qid: 'q2', value: 'N' } } });
    const qs = ctx.data.levels[0].questions;
    expect(qs[0].selected).toBe('E');
    expect(qs[1].selected).toBe('N');
    expect(qs[1].options.map((o) => o.selected)).toEqual([false, true]);
    expect(ctx.data.levels[1].questions[0].selected).toBe('');
  });

  test('onSubmitLevel：防重入/无等级/未答完/提交成功与两种失败', async () => {
    const ctx = bindConfig(page, { expandedKey: 'basic', submitting: false });
    ctx._bank = BANK;
    page.apply.call(ctx, null, 'basic');

    await page.onSubmitLevel.call(ctx, {});
    expect(wx.showToast).toHaveBeenCalledWith({ title: '请完成全部题目', icon: 'none' });

    const busy = bindConfig(page, { submitting: true });
    await page.onSubmitLevel.call(busy, {});
    expect(callFunction).not.toHaveBeenCalled();

    const missing = bindConfig(page, { expandedKey: 'nope' });
    await page.onSubmitLevel.call(missing, {});
    expect(callFunction).not.toHaveBeenCalled();

    page.onSelectOption.call(ctx, { currentTarget: { dataset: { level: 'basic', qid: 'q1', value: 'E' } } });
    page.onSelectOption.call(ctx, { currentTarget: { dataset: { level: 'basic', qid: 'q2', value: 'S' } } });
    callFunction.mockResolvedValueOnce({
      dna: { type: 'ESTJ', typeLabel: '高效组织者', level: 1, completedLevels: ['basic'], answers: { q1: 'E', q2: 'S' } },
    });
    await page.onSubmitLevel.call(ctx, { currentTarget: { dataset: { key: 'basic' } } });
    expect(callFunction).toHaveBeenCalledWith('submitDna', { levelKey: 'basic', answers: { q1: 'E', q2: 'S' } });
    expect(ctx.data.submitting).toBe(false);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已生成你的恋爱 DNA', icon: 'none' });
    expect(ctx.data.result.type).toBe('ESTJ');
    expect(ctx.data.expandedKey).toBe('basic');

    callFunction.mockResolvedValueOnce({ error: 'level locked' });
    await page.onSubmitLevel.call(ctx, { currentTarget: { dataset: { key: 'basic' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '请先完成上一级', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    await page.onSubmitLevel.call(ctx, { currentTarget: { dataset: { key: 'basic' } } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '提交失败，请稍后再试', icon: 'none' });
    expect(ctx.data.submitting).toBe(false);
  });

  test('页面文案明确趣味参考/非专业评估与非强制中立选项提示', () => {
    const wxml = fs.readFileSync(
      path.resolve(__dirname, '../../miniprogram/pages/dna/dna.wxml'),
      'utf8'
    );
    expect(wxml).toContain('仅供趣味参考');
    expect(wxml).toContain('不代表专业心理评估');
    expect(wxml).toContain('看情况');
  });
});