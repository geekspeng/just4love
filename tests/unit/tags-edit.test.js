// tests/unit/tags-edit.test.js —— 标签编辑：4 类预设池、每类 ≤5、保存
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({ ensureLogin: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin } = require('../../miniprogram/utils/auth.js');
const { TAG_POOLS, LIMITS } = require('../../miniprogram/utils/options.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/tags-edit/tags-edit.js']);
});
beforeEach(() => {
  global.wx = {
    showToast: jest.fn(),
    navigateBack: jest.fn((o) => o.fail && o.fail()),
  };
});
afterEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
});

describe('pages/tags-edit', () => {
  test('onLoad 按云端 tags 还原 4 类池与选中态', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    callFunction.mockResolvedValueOnce({ profile: { tags: { hobby: TAG_POOLS.hobby.slice(0, 2) } } });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.pools.map((p) => p.key)).toEqual(Object.keys(TAG_POOLS));
    expect(ctx.data.pools.map((p) => p.title)).toEqual(['爱好', '性格', '喜欢的食物', '喜欢的影视']);
    expect(ctx.data.pools[0].items.filter((i) => i.selected).map((i) => i.name)).toEqual(TAG_POOLS.hobby.slice(0, 2));
    expect(ctx.data.pools[1].items.every((i) => !i.selected)).toBe(true);
  });

  test('云端无资料时池全部未选中', async () => {
    ensureLogin.mockResolvedValueOnce(null);
    callFunction.mockResolvedValueOnce(null);
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.pools.every((p) => p.items.every((i) => !i.selected))).toBe(true);
  });

  test('onToggle 可选中/取消，达到每类上限后提示并拒绝', () => {
    const ctx = bindConfig(page, { pools: page.buildPools({}) });
    page.onToggle.call(ctx, { currentTarget: { dataset: { group: 'hobby', name: TAG_POOLS.hobby[0] } } });
    expect(ctx.data.pools[0].items[0].selected).toBe(true);
    page.onToggle.call(ctx, { currentTarget: { dataset: { group: 'hobby', name: TAG_POOLS.hobby[0] } } });
    expect(ctx.data.pools[0].items[0].selected).toBe(false);

    const selected = TAG_POOLS.hobby.slice(0, LIMITS.TAGS_PER_CATEGORY_MAX);
    const full = bindConfig(page, { pools: page.buildPools({ hobby: selected }) });
    const next = TAG_POOLS.hobby[LIMITS.TAGS_PER_CATEGORY_MAX];
    page.onToggle.call(full, { currentTarget: { dataset: { group: 'hobby', name: next } } });
    expect(full.data.pools[0].items.find((i) => i.name === next).selected).toBe(false);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '每类最多选 ' + LIMITS.TAGS_PER_CATEGORY_MAX + ' 个', icon: 'none' });

    // 已选满时仍可取消已选项
    page.onToggle.call(full, { currentTarget: { dataset: { group: 'hobby', name: selected[0] } } });
    expect(full.data.pools[0].items.find((i) => i.name === selected[0]).selected).toBe(false);
  });

  test('onSave 只提交各池选中项；保存中防重复点击', async () => {
    jest.useFakeTimers();
    const ctx = bindConfig(page, { pools: page.buildPools({ hobby: [TAG_POOLS.hobby[1]] }) });
    callFunction.mockImplementation(() => new Promise((resolve) => {
      setTimeout(() => resolve({ profile: {} }), 10);
    }));
    const p = page.onSave.call(ctx);
    expect(ctx.data.saving).toBe(true);
    await page.onSave.call(ctx); // 保存中直接返回
    jest.advanceTimersByTime(10);
    await p;
    expect(callFunction).toHaveBeenCalledTimes(1);
    expect(callFunction).toHaveBeenCalledWith('updateProfile', {
      patch: { tags: { hobby: [TAG_POOLS.hobby[1]], personality: [], food: [], media: [] } },
    });
    expect(ctx.data.saving).toBe(false);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已保存', icon: 'success' });
    jest.advanceTimersByTime(600);
    expect(wx.navigateBack).toHaveBeenCalled();
  });

  test('onSave 失败展示云端错误或兜底文案', async () => {
    callFunction.mockResolvedValueOnce({ error: 'invalid tags' });
    const ctx = bindConfig(page, { pools: page.buildPools({}) });
    await page.onSave.call(ctx);
    expect(wx.showToast).toHaveBeenCalledWith({ title: 'invalid tags', icon: 'none' });

    callFunction.mockResolvedValueOnce(null);
    await page.onSave.call(ctx);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '保存失败', icon: 'none' });
  });
});
