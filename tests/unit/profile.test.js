// tests/unit/profile.test.js —— 空资料模板与草稿校验
const { createEmptyProfile, validateProfileDraft, isValidPhone } = require('../../miniprogram/utils/profile.js');

describe('utils/profile', () => {
  test('空模板结构与契约一致', () => {
    const p = createEmptyProfile({ userId: 'u1', guestNo: 'J0007', openid: 'ox' });
    expect(p.userId).toBe('u1');
    expect(p.openid).toBe('ox');
    expect(p.basicInit).toBe(false);
    expect(p.basic.guestNo).toBe('J0007');
    expect(p.about.height).toBeNull();
    expect(p.about.weight).toBeNull();
    expect(p.about.familyBackground).toEqual([]);
    expect(p.privacy.asset).toEqual({ house: '', car: '', income: '' });
    expect(p.album).toEqual([]);
    expect(p.stories).toEqual([]);
    expect(p).not.toHaveProperty('voiceIntroFileID');
    expect(p.tags).toEqual({ hobby: [], personality: [], food: [], media: [] });
  });

  test('user 为 null 时给出安全默认值', () => {
    const p = createEmptyProfile(null);
    expect(p.userId).toBe('');
    expect(p.basic.guestNo).toBe('');
  });

  test('两次调用不共享引用（深结构各自独立）', () => {
    const a = createEmptyProfile(null);
    const b = createEmptyProfile(null);
    a.about.familyBackground.push('独生子女');
    a.tags.hobby.push('旅行');
    expect(b.about.familyBackground).toEqual([]);
    expect(b.tags.hobby).toEqual([]);
  });

  test('草稿为空时返回未加载提示', () => {
    expect(validateProfileDraft(null)).toEqual({ ok: false, message: '资料未加载' });
  });

  test('草稿缺少 basic 分区时按未填写昵称处理', () => {
    expect(validateProfileDraft({ basicInit: false })).toEqual({ ok: false, message: '请填写昵称' });
  });

  test('未初始化基本资料时：昵称/性别/生日缺一不可', () => {
    const p = createEmptyProfile(null);
    expect(validateProfileDraft(p).ok).toBe(false);
    p.basic.nickname = '小鱼';
    expect(validateProfileDraft(p).message).toBe('请选择性别');
    p.basic.gender = '女';
    expect(validateProfileDraft(p).message).toBe('请选择生日');
    p.basic.birthday = '1995-06-15';
    expect(validateProfileDraft(p).ok).toBe(true);
  });

  test('已初始化（basicInit）时允许其余字段为空直接保存', () => {
    const p = createEmptyProfile(null);
    p.basicInit = true;
    const r = validateProfileDraft(p);
    expect(r.ok).toBe(true);
  });

  test('昵称纯空白视为未填写', () => {
    const p = createEmptyProfile(null);
    p.basic.nickname = '   ';
    expect(validateProfileDraft(p).message).toBe('请填写昵称');
  });

  test('isValidPhone：仅接受 11 位大陆手机号，允许首尾空白', () => {
    expect(isValidPhone('13800000000')).toBe(true);
    expect(isValidPhone(' 19912345678 ')).toBe(true);
    expect(isValidPhone('12800000000')).toBe(false);
    expect(isValidPhone('1380000000')).toBe(false);
    expect(isValidPhone('138000000000')).toBe(false);
    expect(isValidPhone('+8613800000000')).toBe(false);
    expect(isValidPhone('1380000000a')).toBe(false);
    expect(isValidPhone('')).toBe(false);
    expect(isValidPhone(null)).toBe(false);
    expect(isValidPhone(undefined)).toBe(false);
  });

  test('联系电话选填；填写时校验格式，basicInit 后同样生效', () => {
    const p = createEmptyProfile(null);
    p.basicInit = true;
    p.privacy.contact.phone = '12345';
    expect(validateProfileDraft(p)).toEqual({ ok: false, message: '请输入正确的手机号' });
    p.privacy.contact.phone = '   ';
    expect(validateProfileDraft(p)).toEqual({ ok: true });
    p.privacy.contact.phone = ' 13900000000 ';
    expect(validateProfileDraft(p)).toEqual({ ok: true });

    const noPrivacy = { basicInit: true };
    expect(validateProfileDraft(noPrivacy)).toEqual({ ok: true });
  });
});
