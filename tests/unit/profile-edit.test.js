// tests/unit/profile-edit.test.js —— 资料编辑：结构合并、选择器/地区/生日/家庭/手机号与保存
jest.mock('../../miniprogram/utils/request.js', () => ({ callFunction: jest.fn() }));
jest.mock('../../miniprogram/utils/auth.js', () => ({
  ensureLogin: jest.fn(),
  bindPhoneWithCode: jest.fn(),
}));
jest.mock('../../miniprogram/utils/upload.js', () => ({ uploadImageWithThumb: jest.fn() }));

const { callFunction } = require('../../miniprogram/utils/request.js');
const { ensureLogin, bindPhoneWithCode } = require('../../miniprogram/utils/auth.js');
const { uploadImageWithThumb } = require('../../miniprogram/utils/upload.js');
const { createEmptyProfile, validateProfileDraft } = require('../../miniprogram/utils/profile.js');
const { getConstellation } = require('../../miniprogram/utils/constellation.js');
const { FAMILY_BACKGROUND } = require('../../miniprogram/utils/options.js');
const { PROVINCES, CITY_MAP } = require('../../miniprogram/utils/region-data.js');
const { capturePages, bindConfig } = require('../helpers/page.js');

let page;
beforeAll(() => {
  [page] = capturePages(['../../miniprogram/pages/profile-edit/profile-edit.js']);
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

function validDraft(over = {}) {
  const base = createEmptyProfile({ userId: 'u1' });
  base.basicInit = true;
  base.basic.nickname = '阿甲';
  return Object.assign(base, over);
}

describe('pages/profile-edit', () => {
  test('onLoad 生成今日日期并深度合并云端资料与空模板', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u1' });
    callFunction.mockResolvedValueOnce({
      profile: {
        userId: 'u1', basicInit: true,
        basic: { nickname: '阿甲', avatarFileID: 'cloud://avatar.png' },
        about: { height: 175, familyBackground: [FAMILY_BACKGROUND[0]] },
        privacy: { asset: { house: '有房' }, contact: { phone: '13800000000' } },
        tags: { hobby: ['跑步'] },
        album: [{ category: 'x' }],
        stories: [{ topic: 't' }],
      },
    });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const draft = ctx.data.draft;
    expect(draft.basic.nickname).toBe('阿甲');
    expect(draft.basic.gender).toBe('');
    expect(draft.about.height).toBe(175);
    expect(draft.about.education).toBe('');
    expect(draft.privacy.asset).toEqual({ house: '有房', car: '', income: '' });
    expect(draft.privacy.contact).toEqual({ phone: '13800000000', wechat: '' });
    expect(draft.tags).toEqual({ hobby: ['跑步'], personality: [], food: [], media: [] });
    expect(draft.album).toEqual([{ category: 'x' }]);
    expect(draft.stories).toEqual([{ topic: 't' }]);
    expect(ctx.data.avatarPreview).toBe('cloud://avatar.png');
    expect(ctx.data.fbMap).toEqual({ [FAMILY_BACKGROUND[0]]: true });
  });

  test('onLoad 云端无资料时用空模板并处理缺省嵌套字段', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u2', guestNo: 'G2' });
    callFunction.mockResolvedValueOnce(null);
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.draft.userId).toBe('u2');
    expect(ctx.data.draft.basic.guestNo).toBe('G2');
    expect(ctx.data.draft.basicInit).toBe(false);
    expect(ctx.data.avatarPreview).toBe('');
    expect(ctx.data.fbMap).toEqual({});
    expect(ctx.data.draft.privacy.asset).toEqual({ house: '', car: '', income: '' });
    expect(ctx.data.draft.tags).toEqual({ hobby: [], personality: [], food: [], media: [] });
  });

  test('onLoad 兼容旧资料缺少 badge/basicInit 等字段', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u3' });
    callFunction.mockResolvedValueOnce({ profile: { basic: { nickname: '旧', gender: '女' }, tags: {} } });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.draft.basic.nickname).toBe('旧');
    expect(ctx.data.draft.basic.signature).toBe('');
    expect(ctx.data.draft.about.loveGoal).toBe('');
    expect(ctx.data.draft.privacy.contact).toEqual({ phone: '', wechat: '' });
    expect(ctx.data.fbMap).toEqual({});
  });

  test('onLoad 云端资料仅含身份字段时各分区均回退空模板', async () => {
    ensureLogin.mockResolvedValueOnce({ userId: 'u4' });
    callFunction.mockResolvedValueOnce({ profile: { userId: 'u4' } });
    const ctx = bindConfig(page);
    await page.onLoad.call(ctx);
    expect(ctx.data.draft.basic.guestNo).toBe('');
    expect(ctx.data.draft.about.height).toBeNull();
    expect(ctx.data.draft.privacy.asset).toEqual({ house: '', car: '', income: '' });
    expect(ctx.data.draft.privacy.contact).toEqual({ phone: '', wechat: '' });
    expect(ctx.data.draft.tags).toEqual({ hobby: [], personality: [], food: [], media: [] });
  });

  test('buildFbMap 处理空列表', () => {
    expect(page.buildFbMap(undefined)).toEqual({});
    expect(page.buildFbMap(['a', 'b'])).toEqual({ a: true, b: true });
  });

  test('onChooseAvatar 忽略空地址，否则暂存本地路径', () => {
    const ctx = bindConfig(page);
    page.onChooseAvatar.call(ctx, { detail: {} });
    expect(ctx._pendingAvatarPath).toBeUndefined();
    page.onChooseAvatar.call(ctx, {});
    expect(ctx._pendingAvatarPath).toBeUndefined();
    page.onChooseAvatar.call(ctx, { detail: { avatarUrl: '/tmp/a.png' } });
    expect(ctx._pendingAvatarPath).toBe('/tmp/a.png');
    expect(ctx.data.avatarPreview).toBe('/tmp/a.png');
  });

  test('onInput 按 data-path 写入草稿', () => {
    const ctx = bindConfig(page, { draft: validDraft() });
    page.onInput.call(ctx, { currentTarget: { dataset: { path: 'basic.nickname' } }, detail: { value: '新昵称' } });
    page.onInput.call(ctx, { currentTarget: { dataset: { path: 'privacy.asset.income' } }, detail: { value: '20万' } });
    expect(ctx.data.draft.basic.nickname).toBe('新昵称');
    expect(ctx.data.draft.privacy.asset.income).toBe('20万');
  });

  test('onOpenPicker 守卫：无草稿/锁定字段/未知字段不打开', () => {
    let ctx = bindConfig(page, { draft: null });
    page.onOpenPicker.call(ctx, { currentTarget: { dataset: { field: 'basic.gender' } } });
    expect(ctx.data.pickerVisible).toBe(false);

    ctx = bindConfig(page, { draft: validDraft({ basicInit: true }) });
    page.onOpenPicker.call(ctx, { currentTarget: { dataset: { field: 'basic.gender' } } });
    expect(ctx.data.pickerVisible).toBe(false);

    page.onOpenPicker.call(ctx, { currentTarget: { dataset: { field: 'unknown.field' } } });
    expect(ctx.data.pickerVisible).toBe(false);

    ctx = bindConfig(page, { draft: validDraft({ privacy: null }) });
    page.onOpenPicker.call(ctx, { currentTarget: { dataset: { field: 'privacy.asset.house' } } });
    expect(ctx.data.pickerVisible).toBe(true);
    expect(ctx.data.pickerValue).toEqual([]);
  });

  test('onOpenPicker 打开字段配置与当前值预选', () => {
    const draft = validDraft();
    draft.about.height = 175;
    let ctx = bindConfig(page, { draft });
    page.onOpenPicker.call(ctx, { currentTarget: { dataset: { field: 'about.height' } } });
    expect(ctx.data.pickerVisible).toBe(true);
    expect(ctx.data.pickerField).toBe('about.height');
    expect(ctx.data.pickerTitle).toBe('身高');
    expect(ctx.data.pickerOptions.length).toBe(71);
    expect(ctx.data.pickerOptions[0]).toEqual({ label: '140cm', value: 140 });
    expect(ctx.data.pickerValue).toEqual([175]);

    ctx = bindConfig(page, { draft: createEmptyProfile({}) });
    page.onOpenPicker.call(ctx, { currentTarget: { dataset: { field: 'basic.gender' } } });
    expect(ctx.data.pickerVisible).toBe(true);
    expect(ctx.data.pickerValue).toEqual([]);
    expect(ctx.data.pickerOptions).toEqual([{ label: '男', value: '男' }, { label: '女', value: '女' }]);
  });

  test('onPickerConfirm 写回字段并关闭；取消与 visible 同步', () => {
    const ctx = bindConfig(page, { draft: validDraft(), pickerField: 'about.loveGoal' });
    page.onPickerConfirm.call(ctx, { detail: { value: ['结婚'] } });
    expect(ctx.data.draft.about.loveGoal).toBe('结婚');
    expect(ctx.data.pickerVisible).toBe(false);

    ctx.data.pickerVisible = true;
    page.onPickerConfirm.call(ctx, { detail: {} });
    expect(ctx.data.draft.about.loveGoal).toBeUndefined();
    expect(ctx.data.pickerVisible).toBe(false);

    page.onPickerCancel.call(ctx);
    expect(ctx.data.pickerVisible).toBe(false);
    page.onPickerVisibleChange.call(ctx, { detail: { visible: true } });
    expect(ctx.data.pickerVisible).toBe(true);
    page.onPickerVisibleChange.call(ctx, { detail: null });
    expect(ctx.data.pickerVisible).toBe(false);
  });

  test('生日选择器：已锁定不打开，未锁定打开并写回生日/星座', () => {
    const locked = bindConfig(page, { draft: validDraft({ basicInit: true }) });
    page.onOpenBirthday.call(locked);
    expect(locked.data.birthdayVisible).toBe(false);

    const ctx = bindConfig(page, { draft: createEmptyProfile({}) });
    page.onOpenBirthday.call(ctx);
    expect(ctx.data.birthdayVisible).toBe(true);
    page.onBirthdayConfirm.call(ctx, { detail: { value: '1995-08-17' } });
    expect(ctx.data.birthdayVisible).toBe(false);
    expect(ctx.data.draft.basic.birthday).toBe('1995-08-17');
    expect(ctx.data.draft.basic.constellation).toBe(getConstellation('1995-08-17'));

    page.onBirthdayCancel.call(ctx);
    expect(ctx.data.birthdayVisible).toBe(false);
  });

  test('地区选择器：无草稿不打开；已选地区预选；旧自由文本/空值清空预选', () => {
    let ctx = bindConfig(page, { draft: null });
    page.onOpenRegion.call(ctx, { currentTarget: { dataset: { field: 'about.city' } } });
    expect(ctx.data.regionVisible).toBe(false);

    const draft = validDraft();
    draft.about.city = '广东省 深圳市';
    ctx = bindConfig(page, { draft });
    page.onOpenRegion.call(ctx, { currentTarget: { dataset: { field: 'about.city' } } });
    expect(ctx.data.regionVisible).toBe(true);
    expect(ctx.data.regionField).toBe('about.city');
    expect(ctx.data.regionTitle).toBe('现居地');
    expect(ctx.data.regionCities).toEqual(CITY_MAP['广东省']);
    expect(ctx.data.regionValue).toEqual(['广东省', '深圳市']);

    const draft2 = validDraft();
    draft2.about.hometown = '不存在的省';
    ctx = bindConfig(page, { draft: draft2 });
    page.onOpenRegion.call(ctx, { currentTarget: { dataset: { field: 'about.hometown' } } });
    expect(ctx.data.regionTitle).toBe('家乡');
    expect(ctx.data.regionCities).toEqual(CITY_MAP[PROVINCES[0].value]);
    expect(ctx.data.regionValue).toEqual([]);

    const draft3 = validDraft();
    draft3.about.hometown = '火星省 火星市';
    ctx = bindConfig(page, { draft: draft3 });
    page.onOpenRegion.call(ctx, { currentTarget: { dataset: { field: 'about.hometown' } } });
    expect(ctx.data.regionCities).toEqual(CITY_MAP[PROVINCES[0].value]);
    expect(ctx.data.regionValue).toEqual([]);
  });

  test('地区联动 pick/confirm/cancel/visibleChange', () => {
    const ctx = bindConfig(page, { draft: validDraft(), regionField: 'about.city', regionVisible: true, regionCities: CITY_MAP[PROVINCES[0].value] });
    page.onRegionPick.call(ctx, { detail: { column: 1, value: ['广东省', '深圳市'] } });
    expect(ctx.data.regionCities).toEqual(CITY_MAP[PROVINCES[0].value]);
    const province = PROVINCES[1].value;
    page.onRegionPick.call(ctx, { detail: { column: 0, value: [province] } });
    expect(ctx.data.regionCities).toEqual(CITY_MAP[province]);
    page.onRegionPick.call(ctx, { detail: { column: 0, value: ['火星省'] } });
    expect(ctx.data.regionCities).toEqual([]);
    page.onRegionPick.call(ctx, {});
    expect(ctx.data.regionCities).toEqual([]);

    const city = CITY_MAP[province][0];
    page.onRegionConfirm.call(ctx, { detail: { value: [province, city] } });
    expect(ctx.data.draft.about.city).toBe(province + ' ' + city);
    expect(ctx.data.regionVisible).toBe(false);

    ctx.data.regionVisible = true;
    page.onRegionConfirm.call(ctx, { detail: { value: [province] } });
    expect(ctx.data.draft.about.city).toBe(province + ' ' + city);
    expect(ctx.data.regionVisible).toBe(false);

    ctx.data.regionVisible = true;
    page.onRegionConfirm.call(ctx, { detail: {} });
    expect(ctx.data.draft.about.city).toBe(province + ' ' + city);
    expect(ctx.data.regionVisible).toBe(false);

    page.onRegionCancel.call(ctx);
    expect(ctx.data.regionVisible).toBe(false);
    page.onRegionVisibleChange.call(ctx, { detail: { visible: true } });
    expect(ctx.data.regionVisible).toBe(true);
    page.onRegionVisibleChange.call(ctx, { detail: undefined });
    expect(ctx.data.regionVisible).toBe(false);
  });

  test('家庭背景多选切换与映射同步', () => {
    const ctx = bindConfig(page, { draft: validDraft(), fbMap: {} });
    page.onToggleFamily.call(ctx, { currentTarget: { dataset: { item: FAMILY_BACKGROUND[0] } } });
    expect(ctx.data.draft.about.familyBackground).toEqual([FAMILY_BACKGROUND[0]]);
    expect(ctx.data.fbMap).toEqual({ [FAMILY_BACKGROUND[0]]: true });
    page.onToggleFamily.call(ctx, { currentTarget: { dataset: { item: FAMILY_BACKGROUND[0] } } });
    expect(ctx.data.draft.about.familyBackground).toEqual([]);
    expect(ctx.data.fbMap).toEqual({});

    const draft = validDraft();
    delete draft.about.familyBackground;
    const ctx2 = bindConfig(page, { draft, fbMap: {} });
    page.onToggleFamily.call(ctx2, { currentTarget: { dataset: { item: FAMILY_BACKGROUND[0] } } });
    expect(ctx2.data.draft.about.familyBackground).toEqual([FAMILY_BACKGROUND[0]]);
  });

  test('onGetPhone 无 code 不请求；成功回填手机号，失败提示', async () => {
    const ctx = bindConfig(page, { draft: validDraft() });
    await page.onGetPhone.call(ctx, { detail: {} });
    expect(bindPhoneWithCode).not.toHaveBeenCalled();
    await page.onGetPhone.call(ctx, {});
    expect(bindPhoneWithCode).not.toHaveBeenCalled();

    bindPhoneWithCode.mockResolvedValueOnce({ phone: '13900000000' });
    await page.onGetPhone.call(ctx, { detail: { code: 'c1' } });
    expect(bindPhoneWithCode).toHaveBeenCalledWith('c1');
    expect(ctx.data.draft.privacy.contact.phone).toBe('13900000000');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '已获取手机号', icon: 'success' });

    bindPhoneWithCode.mockResolvedValueOnce(null);
    await page.onGetPhone.call(ctx, { detail: { code: 'c2' } });
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '获取手机号失败', icon: 'none' });

    bindPhoneWithCode.mockResolvedValueOnce({ phone: '12345' });
    await page.onGetPhone.call(ctx, { detail: { code: 'c3' } });
    expect(ctx.data.draft.privacy.contact.phone).toBe('13900000000');
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '获取手机号失败', icon: 'none' });
  });

  test('onSave 手机号格式非法时拦截保存并提示', async () => {
    const draft = validDraft({ privacy: { asset: { house: '', car: '', income: '' }, contact: { phone: '12345', wechat: '' } } });
    const ctx = bindConfig(page, { draft, saving: false });
    await page.onSave.call(ctx);
    expect(callFunction).not.toHaveBeenCalled();
    expect(ctx.data.saving).toBe(false);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '请输入正确的手机号', icon: 'none' });
    expect(page.onGetPhone).toBeDefined();
  });

  test('onSave 守卫与草稿校验', async () => {
    const saving = bindConfig(page, { saving: true, draft: validDraft() });
    await page.onSave.call(saving);
    const empty = bindConfig(page, { draft: null });
    await page.onSave.call(empty);
    expect(callFunction).not.toHaveBeenCalled();

    const invalid = bindConfig(page, { draft: createEmptyProfile({}), saving: false });
    await page.onSave.call(invalid);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: validateProfileDraft(invalid.data.draft).message, icon: 'none' });
    expect(callFunction).not.toHaveBeenCalled();
  });

  test('onSave 无待传头像：回传六段草稿，成功后关闭页面', async () => {
    jest.useFakeTimers();
    callFunction.mockResolvedValueOnce({ profile: { userId: 'u1' } });
    const draft = validDraft({ album: [{ category: 'x' }], stories: [{ topic: 't' }], tags: { hobby: ['跑步'] } });
    const ctx = bindConfig(page, { draft, saving: false });
    await page.onSave.call(ctx);
    expect(callFunction).toHaveBeenCalledWith('updateProfile', {
      patch: {
        basic: draft.basic, about: draft.about, privacy: draft.privacy,
        album: draft.album, stories: draft.stories, tags: draft.tags,
      },
    });
    expect(ctx.data.saving).toBe(false);
    expect(wx.showToast).toHaveBeenCalledWith({ title: '已保存', icon: 'success' });
    jest.advanceTimersByTime(600);
    expect(wx.navigateBack).toHaveBeenCalled();
  });

  test('onSave 有待传头像：先上传成功写入头像与缩略图并清空待传；失败不调用 updateProfile', async () => {
    jest.useFakeTimers();
    uploadImageWithThumb.mockResolvedValueOnce({
      fileID: 'cloud://new-avatar.png', thumbFileID: 'cloud://new-avatar-thumb.png',
    });
    callFunction.mockResolvedValueOnce({ profile: {} });
    const draft = validDraft();
    const ctx = bindConfig(page, { draft, saving: false });
    ctx._pendingAvatarPath = '/tmp/avatar.png';
    await page.onSave.call(ctx);
    expect(uploadImageWithThumb).toHaveBeenCalledWith('avatars/u1', '/tmp/avatar.png');
    expect(callFunction).toHaveBeenCalledWith('updateProfile', {
      patch: expect.objectContaining({ basic: expect.objectContaining({
        avatarFileID: 'cloud://new-avatar.png', avatarThumbFileID: 'cloud://new-avatar-thumb.png',
      }) }),
    });
    expect(ctx._pendingAvatarPath).toBeNull();
    jest.advanceTimersByTime(600);

    uploadImageWithThumb.mockResolvedValueOnce(null);
    callFunction.mockClear();
    const ctx2 = bindConfig(page, { draft: validDraft({ userId: '' }), saving: false });
    ctx2._pendingAvatarPath = '/tmp/a2.png';
    await page.onSave.call(ctx2);
    expect(uploadImageWithThumb).toHaveBeenLastCalledWith('avatars/unknown', '/tmp/a2.png');
    expect(callFunction).not.toHaveBeenCalled();
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '头像上传失败，请重试', icon: 'none' });
    expect(ctx2.data.saving).toBe(false);
    expect(ctx2._pendingAvatarPath).toBe('/tmp/a2.png');
  });

  test('onSave 更新失败展示云端错误或兜底文案', async () => {
    callFunction.mockResolvedValueOnce({ error: 'invalid profile' });
    let ctx = bindConfig(page, { draft: validDraft(), saving: false });
    await page.onSave.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: 'invalid profile', icon: 'none' });
    expect(ctx.data.saving).toBe(false);

    callFunction.mockResolvedValueOnce(null);
    ctx = bindConfig(page, { draft: validDraft(), saving: false });
    await page.onSave.call(ctx);
    expect(wx.showToast).toHaveBeenLastCalledWith({ title: '保存失败', icon: 'none' });
  });
});
