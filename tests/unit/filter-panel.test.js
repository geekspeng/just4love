// tests/unit/filter-panel.test.js —— filter-panel 组件单测（逻辑级）
// TDesign 化（2026-08-19）：子组件（t-check-tag/t-picker 等）的视觉与弹层交互不进 simulate
// 断言（渲染由 e2e 覆盖，见 p2-meet「筛选面板渲染 TDesign 组件」）；此处直驱实例方法
// + data 断言，验证选择状态机与对外契约。
const simulate = require('miniprogram-simulate');
const path = require('path');

let id;

beforeAll(() => {
  id = simulate.load(path.resolve(__dirname, '../../miniprogram/components/filter-panel/index'));
});

function render() {
  const comp = simulate.render(id, {});
  comp.attach(document.createElement('parent-wrapper'));
  return comp;
}

describe('components/filter-panel', () => {
  test('默认收起；onToggle 展开/收起', () => {
    const comp = render();
    expect(comp.data.expanded).toBe(false);
    comp.instance.onToggle();
    expect(comp.data.expanded).toBe(true);
    comp.instance.onToggle();
    expect(comp.data.expanded).toBe(false);
    comp.detach();
  });

  test('点击遮蔽层关闭筛选：收起面板且不误触发筛选变更，未应用的临时选择保留', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onToggle();
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selEducations', item: '本科' } } });
    comp.instance.onMaskTap();
    expect(comp.data.expanded).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(comp.data.selEducations).toEqual(['本科']);
    comp.instance.onMaskTouchMove();
    comp.detach();
  });

  test('chipGroups 覆盖三组维度（学历 5 / 婚姻 3 / 职业 11）', () => {
    const comp = render();
    expect(comp.data.chipGroups.map((g) => g.title)).toEqual(['学历', '婚姻状况', '职业']);
    expect(comp.data.chipGroups[0].items).toHaveLength(5);
    expect(comp.data.chipGroups[1].items).toHaveLength(3);
    expect(comp.data.chipGroups[2].items).toHaveLength(11);
    comp.detach();
  });

  test('onToggleSelect 切换多选并同步 chipGroups 选中态', () => {
    const comp = render();
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selEducations', item: '本科' } } });
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selEducations', item: '硕士' } } });
    expect(comp.data.selEducations).toEqual(['本科', '硕士']);
    const edu = comp.data.chipGroups.find((g) => g.title === '学历');
    expect(edu.items.find((i) => i.text === '本科').on).toBe(true);
    expect(edu.items.find((i) => i.text === '大专').on).toBe(false);
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selEducations', item: '本科' } } });
    expect(comp.data.selEducations).toEqual(['硕士']);
    comp.detach();
  });

  test('区间：onTapRange 打开共享 t-picker，onRangeConfirm 写回对应字段', () => {
    const comp = render();
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    expect(comp.data.pickerVisible).toBe(true);
    expect(comp.data.pickerTitle).toBe('年龄下限');
    expect(comp.data.pickerOptions).toHaveLength(54); // 不限 + 18-70 岁
    expect(comp.data.pickerOptions[0]).toEqual({ label: '不限', value: '不限' });
    expect(comp.data.pickerValue).toEqual([]); // 未选过 → 空
    comp.instance.onRangeConfirm({ detail: { value: [25] } });
    expect(comp.data.pickerVisible).toBe(false);
    expect(comp.data.selAgeMin).toBe(25);

    // 已选过 → 回显当前值
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    expect(comp.data.pickerValue).toEqual([25]);

    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMax' } } });
    expect(comp.data.pickerTitle).toBe('身高上限');
    expect(comp.data.pickerOptions).toHaveLength(37); // 不限 + 140-210 步进 2
    expect(comp.data.pickerOptions[0]).toEqual({ label: '不限', value: '不限' });
    comp.instance.onRangeConfirm({ detail: { value: [178] } });
    expect(comp.data.selHeightMax).toBe(178);

    // 取消不写值
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMax' } } });
    comp.instance.onRangeCancel();
    expect(comp.data.pickerVisible).toBe(false);
    expect(comp.data.selAgeMax).toBe('不限');
    comp.detach();
  });

  test('年龄/身高区间可选「不限」清除：单端、双端均可恢复', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    const pick = (field, value) => {
      comp.instance.onTapRange({ currentTarget: { dataset: { field } } });
      comp.instance.onRangeConfirm({ detail: { value: [value] } });
    };
    pick('ageMin', 25);
    pick('ageMax', 35);
    pick('heightMin', 160);
    pick('heightMax', 180);

    pick('ageMin', '不限');
    comp.instance.onApply();
    expect(comp.data.selAgeMin).toBe('不限');
    expect(spy).toHaveBeenLastCalledWith('change', {
      filter: { ageMax: 35, heightMin: 160, heightMax: 180 },
    });

    pick('ageMax', '不限');
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', {
      filter: { heightMin: 160, heightMax: 180 },
    });

    pick('heightMin', '不限');
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', { filter: { heightMax: 180 } });

    pick('heightMax', '不限');
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', { filter: {} });
    comp.detach();
  });

  test('省市：onRegionOpen 载入首省城市，onRegionPick 联动刷新，onRegionConfirm 去重追加，onRemoveCity 删除', () => {
    const comp = render();
    comp.instance.onRegionOpen();
    expect(comp.data.regionVisible).toBe(true);
    expect(comp.data.regionCities.map((c) => c.label)).toContain('东城区'); // 首省=北京市
    comp.instance.onRegionPick({ detail: { column: 0, value: ['广东省'] } });
    expect(comp.data.regionCities.map((c) => c.label)).toContain('深圳市');
    comp.instance.onRegionPick({ detail: { column: 1, value: ['广东省', '深圳市'] } }); // 市列滚动不刷新
    comp.instance.onRegionConfirm({ detail: { value: ['广东省', '深圳市'] } });
    expect(comp.data.selCities).toEqual(['广东省 深圳市']);
    expect(comp.data.regionVisible).toBe(false);
    comp.instance.onRegionConfirm({ detail: { value: ['广东省', '深圳市'] } }); // 重复不加
    expect(comp.data.selCities).toEqual(['广东省 深圳市']);
    comp.instance.onRemoveCity({ currentTarget: { dataset: { item: '广东省 深圳市' } } });
    expect(comp.data.selCities).toEqual([]);
    comp.detach();
  });

  test('应用：emit change 携带完整 filter（只含已选维度，数值为 number）', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selJobs', item: '金融' } } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [25] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenCalledWith('change', { filter: { ageMin: 25, jobs: ['金融'] } });
    comp.detach();
  });

  test('重置：清空全部选择并 emit 空 filter', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [25] } }); // 先写入再验证清空
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selCities', item: '广东省 深圳市' } } });
    comp.instance.onReset();
    expect(comp.data.selAgeMin).toBe('不限');
    expect(comp.data.selCities).toEqual([]);
    expect(comp.data.pickerVisible).toBe(false);
    expect(comp.data.regionVisible).toBe(false);
    expect(spy).toHaveBeenCalledWith('change', { filter: {} });
    comp.detach();
  });

  test('应用与重置都会收起面板（关闭遮蔽层）', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onToggle();
    expect(comp.data.expanded).toBe(true);
    comp.instance.onApply();
    expect(comp.data.expanded).toBe(false);
    expect(spy).toHaveBeenCalledWith('change', { filter: {} });
    comp.instance.onToggle();
    expect(comp.data.expanded).toBe(true);
    comp.instance.onReset();
    expect(comp.data.expanded).toBe(false);
    expect(spy).toHaveBeenLastCalledWith('change', { filter: {} });
    comp.detach();
  });

  test('min>max 自动交换（年龄/身高）', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    // 选 ageMin=40（下标 22）、ageMax=20（下标 2）；heightMin=200（下标 30）、heightMax=160（下标 10）
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [40] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [20] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [200] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [160] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenCalledWith('change', { filter: { ageMin: 20, ageMax: 40, heightMin: 160, heightMax: 200 } });
    comp.detach();
  });

  test('故事话题 picker：选择写回、应用输出、重置清空；故事类型筛选已移除', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;

    // 故事类型是筛选专属的人造分组，与话题冗余且会互相冲突，已移除
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'storyType' } } });
    expect(comp.data.pickerVisible).toBe(false);
    expect(comp.data.pickerTitle).toBe('');

    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'storyTopic' } } });
    expect(comp.data.pickerVisible).toBe(true);
    expect(comp.data.pickerTitle).toBe('故事话题');
    expect(comp.data.pickerOptions[0]).toEqual({ label: '不限', value: '' });
    expect(comp.data.pickerOptions).toHaveLength(13); // 不限 + 12 话题
    comp.instance.onRangeConfirm({ detail: { value: ['我的周末'] } });
    expect(comp.data.selStoryTopic).toBe('我的周末');

    comp.instance.onApply();
    expect(spy).toHaveBeenCalledWith('change', { filter: { storyTopic: '我的周末' } });

    // 回显当前值；选择「不限」(value='') 清空该字段
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'storyTopic' } } });
    expect(comp.data.pickerValue).toEqual(['我的周末']);
    comp.instance.onRangeConfirm({ detail: { value: [''] } });
    expect(comp.data.selStoryTopic).toBe('');
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', { filter: {} });

    // 不选（回显空/不限）不输出字段
    const comp2 = render();
    const spy2 = jest.fn();
    comp2.instance.triggerEvent = spy2;
    comp2.instance.onApply();
    expect(spy2).toHaveBeenCalledWith('change', { filter: {} });

    // 重置清空
    comp.instance.onReset();
    expect(comp.data.selStoryTopic).toBe('');
    expect(spy).toHaveBeenLastCalledWith('change', { filter: {} });
    comp.detach();
    comp2.detach();
  });

  test('区间边界：单端只输出已选端；相等不交换；倒挂仅交换对应区间', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;

    // 仅年龄下限
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [18] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', { filter: { ageMin: 18 } });

    // 仅身高上限
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [210] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', { filter: { ageMin: 18, heightMax: 210 } });

    // 相等边界不交换
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [18] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [210] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', {
      filter: { ageMin: 18, ageMax: 18, heightMin: 210, heightMax: 210 },
    });

    // 仅身高倒挂 → 交换身高；年龄区间保持原样
    comp.instance.onReset();
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [25] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [200] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [160] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', {
      filter: { ageMin: 25, heightMin: 160, heightMax: 200 },
    });
    comp.detach();
  });

  test('全维度组合：选择状态全部映射为 filter，重置清空数据与 chip 选中态', () => {
    const comp = render();
    const spy = jest.fn();
    comp.instance.triggerEvent = spy;
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selEducations', item: '本科' } } });
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selEmotionalStatuses', item: '离异' } } });
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selJobs', item: '金融' } } });
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selJobs', item: '医疗健康' } } });
    comp.instance.onToggleSelect({ currentTarget: { dataset: { group: 'selJobs', item: '金融' } } }); // 再点取消
    comp.instance.onRegionConfirm({ detail: { value: ['广东省', '深圳市'] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [25] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [35] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMin' } } });
    comp.instance.onRangeConfirm({ detail: { value: [160] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'heightMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [180] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'storyTopic' } } });
    comp.instance.onRangeConfirm({ detail: { value: ['我的周末'] } });
    comp.instance.onApply();
    expect(spy).toHaveBeenLastCalledWith('change', {
      filter: {
        ageMin: 25, ageMax: 35, heightMin: 160, heightMax: 180,
        educations: ['本科'], emotionalStatuses: ['离异'], jobs: ['医疗健康'],
        cities: ['广东省 深圳市'], storyTopic: '我的周末',
      },
    });

    comp.instance.onReset();
    expect(comp.data).toMatchObject({
      selAgeMin: '不限', selAgeMax: '不限', selHeightMin: '不限', selHeightMax: '不限',
      selEducations: [], selEmotionalStatuses: [], selJobs: [], selCities: [],
      selStoryTopic: '', pickerVisible: false, regionVisible: false,
    });
    expect(comp.data.chipGroups.every((g) => g.items.every((i) => !i.on))).toBe(true);
    expect(spy).toHaveBeenLastCalledWith('change', { filter: {} });
    comp.detach();
  });

  test('控件事件边界：未知 field 忽略、空确认保留原值、缺城市不追加、遮罩关闭同步 visible', () => {
    const comp = render();
    // 未知 field 不打开 picker
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'unknown' } } });
    expect(comp.data.pickerVisible).toBe(false);

    // 已有值时确认空数组 → 保留旧值并关闭
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [30] } });
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMax' } } });
    comp.instance.onRangeConfirm({ detail: { value: [] } });
    expect(comp.data.selAgeMax).toBe(30);
    expect(comp.data.pickerVisible).toBe(false);

    // 缺城市 / 缺省份不追加
    comp.instance.onRegionConfirm({ detail: { value: ['广东省'] } });
    comp.instance.onRegionConfirm({ detail: { value: [] } });
    expect(comp.data.selCities).toEqual([]);

    // 外部遮罩关闭
    comp.instance.onPickerVisibleChange({ detail: { visible: true } });
    expect(comp.data.pickerVisible).toBe(true);
    comp.instance.onPickerVisibleChange({ detail: {} });
    expect(comp.data.pickerVisible).toBe(false);
    comp.instance.onRegionVisibleChange({ detail: { visible: true } });
    expect(comp.data.regionVisible).toBe(true);
    comp.instance.onRegionVisibleChange({ detail: {} });
    expect(comp.data.regionVisible).toBe(false);
    comp.instance.onRegionOpen();
    comp.instance.onRegionCancel();
    expect(comp.data.regionVisible).toBe(false);
    comp.detach();
  });

  test('事件缺省 detail 与未知地区/删除项的防御分支', () => {
    const comp = render();
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({});
    comp.instance.onTapRange({ currentTarget: { dataset: { field: 'ageMin' } } });
    comp.instance.onRangeConfirm({ detail: {} });
    expect(comp.data.selAgeMin).toBe('不限');
    expect(comp.data.pickerVisible).toBe(false);

    comp.instance.onRegionOpen();
    comp.instance.onRegionPick({});
    comp.instance.onRegionPick({ detail: { column: 0, value: ['火星省'] } });
    expect(comp.data.regionCities).toEqual([]);
    comp.instance.onRegionConfirm({});
    comp.instance.onRegionConfirm({ detail: {} });
    expect(comp.data.selCities).toEqual([]);
    expect(comp.data.regionVisible).toBe(false);

    comp.data.selCities = ['广东省 深圳市'];
    comp.instance.onRemoveCity({ currentTarget: { dataset: { item: '不存在' } } });
    expect(comp.data.selCities).toEqual(['广东省 深圳市']);
    comp.detach();
  });
});
