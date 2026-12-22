// utils/profile.js —— 资料空模板与草稿校验（结构契约见实现计划）

function createEmptyProfile(user) {
  const u = user || {};
  return {
    userId: u.userId || '',
    openid: u.openid || '',
    basicInit: false,
    basic: {
      guestNo: u.guestNo || '',
      nickname: '',
      gender: '',
      birthday: '',
      constellation: '',
      avatarFileID: '',
      avatarThumbFileID: '',
      signature: '',
    },
    about: {
      aboutMe: '', aboutYou: '', loveGoal: '', emotionalStatus: '',
      height: null, weight: null, education: '', job: '', city: '', hometown: '', school: '',
      familyBackground: [],
      smoke: '', drink: '', gamble: '',
    },
    privacy: {
      asset: { house: '', car: '', income: '' },
      contact: { phone: '', wechat: '' },
    },
    album: [],
    stories: [],
    tags: { hobby: [], personality: [], food: [], media: [] },
  };
}

// 大陆手机号：1 开头 + 第二位 3-9 + 共 11 位数字
const PHONE_RE = /^1[3-9]\d{9}$/;

function isValidPhone(value) {
  return PHONE_RE.test(String(value === null || value === undefined ? '' : value).trim());
}

// 编辑页保存前校验：basicInit 为 false 时昵称/性别/生日必填；
// 联系电话选填，但填写时必须是有效的大陆手机号格式（basicInit 后同样校验）。
function validateProfileDraft(draft) {
  if (!draft) return { ok: false, message: '资料未加载' };
  if (!draft.basicInit) {
    const b = draft.basic || {};
    if (!b.nickname || !String(b.nickname).trim()) return { ok: false, message: '请填写昵称' };
    if (!b.gender) return { ok: false, message: '请选择性别' };
    if (!b.birthday) return { ok: false, message: '请选择生日' };
  }
  const contact = (draft.privacy && draft.privacy.contact) || {};
  const phone = String(contact.phone === null || contact.phone === undefined ? '' : contact.phone).trim();
  if (phone && !PHONE_RE.test(phone)) return { ok: false, message: '请输入正确的手机号' };
  return { ok: true };
}

module.exports = { createEmptyProfile, validateProfileDraft, isValidPhone };
