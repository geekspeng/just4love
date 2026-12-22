// pages/profile-detail/profile-detail.js —— 嘉宾资料详情（遇见列表/分享落地进入）
// 状态优先级：needLogin（游客）> quotaExceeded > notFound > loadError > 正常渲染。
// P3：心动互配/无感/隐私申请/联系方式查看全部激活；聊天=解锁后展示并复制（导流微信，不自建 IM）。
const { callFunction } = require('../../utils/request.js');
const { ensureLogin, clearLogin } = require('../../utils/auth.js');
const { generateShareCover } = require('../../utils/share-cover.js');
const { markPassed, clearPassed } = require('../../utils/passed-cache.js');
const { markLiked, clearLiked } = require('../../utils/liked-cache.js');

// DNA 维度标签（key 同时为 axes[key] 的两个字段名）
const DNA_AXIS_LABELS = {
  EI: ['外向 E', '内向 I'], SN: ['实感 S', '直觉 N'],
  TF: ['思考 T', '情感 F'], JP: ['判断 J', '感知 P'],
};

// 匹配度视图模型（WXML 表达式受限，文案在此预计算）
function buildMatchView(m) {
  if (!m || m.score === null || m.score === undefined) return null;
  if (m.source === 'llm') {
    return {
      score: m.score,
      tagLine: m.reason ? '推荐理由：' + m.reason : '大模型综合推荐',
      dnaLine: '',
    };
  }
  const tag = (m.tagScore === null || m.tagScore === undefined) ? '暂无数据' : m.tagScore + '%';
  const dna = (m.compatScore === null || m.compatScore === undefined) ? '暂无数据' : m.compatScore + '%';
  const types = (m.myType && m.theirType) ? '（' + m.myType + ' × ' + m.theirType + '）' : '';
  return { score: m.score, tagLine: '标签重合：' + tag, dnaLine: 'DNA 契合：' + dna + types };
}

// 统一隐私授权状态：目标有 DNA 时三项全部 approved 才算已解锁
function resolveConsentStatus(consents, hasDna) {
  const fields = hasDna ? ['contact', 'asset', 'dna'] : ['contact', 'asset'];
  const statuses = fields.map((f) => consents[f] || 'none');
  if (statuses.every((s) => s === 'approved')) return 'approved';
  if (statuses.some((s) => s === 'pending')) return 'pending';
  if (statuses.some((s) => s === 'rejected')) return 'rejected';
  if (statuses.some((s) => s === 'revoked')) return 'revoked';
  return 'none';
}

// DNA 四维轴 → 展示行（缺省 0）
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

Page({
  data: {
    profile: null,
    verified: false,
    self: false,
    quota: null,
    consents: { contact: 'none', asset: 'none', dna: 'none' }, // none/pending/approved/rejected/revoked
    consentStatus: 'none', // 统一隐私授权单行状态
    needLogin: false,
    quotaExceeded: false,
    notFound: false,
    loadError: false,   // 云调用失败（网络/未部署），区别于 notFound（P2 终审遗留）
    profileId: '',
    interacting: '', // 按钮防重 + 当前进行中的动作（'like' | 'pass' | ''），只让被点的按钮转圈
    requesting: '',     // 正在申请中的授权（固定为 all），防重
    match: null,
    matchView: null,
    dnaAxes: [],
    cardMode: false, // 分享落地：仅展示列表同款紧凑资料卡，点击卡片进入完整详情
    shareImage: '', // 分享封面（隐藏 canvas 绘制的嘉宾名片临时 PNG）
  },

  async onLoad(options) {
    const id = (options && options.id) || '';
    const cardMode = !!(options && options.mode === 'card');
    this.setData({ profileId: id, cardMode });
    if (cardMode) {
      wx.setNavigationBarTitle({ title: '嘉宾名片' });
    }
    await this.loadDetail(id);
  },

  onReady() {
    this._shareReady = true;
    this.prepareShareImage();
  },

  // 分享封面按落地页「嘉宾名片」重绘：资料加载就绪且 canvas 可用时生成
  prepareShareImage() {
    if (!this._shareReady) return;
    const profile = this.data.profile;
    if (!profile) return;
    const key = [
      this.data.profileId || profile._id || '',
      this.data.verified ? '1' : '0',
      (profile.basic && profile.basic.avatarFileID) || '',
    ].join('|');
    if (this._shareKey === key) return;
    this._shareKey = key;
    generateShareCover(this, profile, this.data.verified).then((path) => {
      if (!path) {
        if (this._shareKey === key) this._shareKey = '';
        return;
      }
      if (this._shareKey !== key) return;
      this.setData({ shareImage: path });
    }).catch(() => {
      if (this._shareKey === key) this._shareKey = '';
    });
  },

  async loadDetail(id) {
    if (!id) {
      this.setData({ notFound: true });
      return;
    }
    const res = await callFunction('getProfileDetail', { profileId: id });
    if (!res) {
      // 云调用失败 ≠ 嘉宾不存在：单独状态，给重试入口
      this.setData({ loadError: true });
      return;
    }
    if (res.error === 'login required') {
      this.setData({ needLogin: true });
      return;
    }
    if (res.error === 'quota exceeded') {
      this.setData({ quotaExceeded: true, quota: res.quota || null });
      return;
    }
    if (res.error || !res.profile) {
      this.setData({ notFound: true });
      return;
    }
    const match = res.match || null;
    const dnaDetail = (res.profile && res.profile.dnaDetail) || null;
    const consents = res.consents || { contact: 'none', asset: 'none', dna: 'none' };
    this.setData({
      profile: res.profile,
      verified: !!res.verified,
      self: !!res.self,
      quota: res.quota || null,
      consents,
      consentStatus: resolveConsentStatus(consents, !!(res.profile && res.profile.dna)),
      match,
      matchView: buildMatchView(match),
      dnaAxes: dnaDetail ? buildDnaAxes(dnaDetail.axes) : [],
      notFound: false,
      loadError: false,
    });
    this.prepareShareImage();
  },

  onRetryLoad() {
    this.setData({ loadError: false });
    this.loadDetail(this.data.profileId);
  },

  // 游客引导：静默登录后重试；缓存与服务端档不一致时强刷一次（P2 终审遗留）
  async onLoginRetry() {
    let user = await ensureLogin();
    this.setData({ needLogin: false });
    await this.loadDetail(this.data.profileId);
    if (!user || this.data.needLogin) {
      clearLogin();
      user = await ensureLogin(); // 强制走云函数 login 重建档
      if (user) {
        this.setData({ needLogin: false });
        await this.loadDetail(this.data.profileId);
      }
    }
    if (!user) {
      wx.showToast({ title: '登录失败，请稍后再试', icon: 'none' });
    }
  },

  // 心动：互配成功弹窗引导申请联系方式
  async onLike() {
    if (this.data.interacting) return;
    this.setData({ interacting: 'like' });
    const res = await callFunction('interact', { targetProfileId: this.data.profileId, type: 'like' });
    this.setData({ interacting: '' });
    if (!res || res.error) {
      wx.showToast({ title: '操作失败，请稍后再试', icon: 'none' });
      return;
    }
    clearPassed(this.data.profileId); // 改回心动后不应再被本地无感缓存过滤
    markLiked(this.data.profileId); // 返回遇见列表时立即显示「已心动」标识
    if (res.matched) {
      const that = this;
      wx.showModal({
        title: '匹配成功！',
        content: '你们互相心动，可申请查看对方隐私信息（联系方式、资产信息与恋爱 DNA 分析结果）',
        confirmText: '申请查看',
        success: (m) => {
          if (m.confirm) that.onRequestConsent('all');
        },
      });
    } else {
      wx.showToast({ title: '已心动，互相心动即匹配', icon: 'none' });
    }
  },

  // 无感：记录后返回列表（列表不再出现该嘉宾）
  async onPass() {
    if (this.data.interacting) return;
    this.setData({ interacting: 'pass' });
    const res = await callFunction('interact', { targetProfileId: this.data.profileId, type: 'pass' });
    this.setData({ interacting: '' });
    if (!res || res.error) {
      wx.showToast({ title: '操作失败，请稍后再试', icon: 'none' });
      return;
    }
    markPassed(this.data.profileId); // 返回遇见列表时立即剔除
    clearLiked(this.data.profileId); // 无感后不再显示「已心动」标识
    wx.showToast({ title: '已无感', icon: 'none' });
    setTimeout(() => wx.navigateBack({ fail: () => {} }), 600);
  },

  // 聊天：联系方式已解锁 → 展示并复制微信号；未解锁 → 引导互配（导流微信，不自建 IM）
  onChat() {
    const contact = this.data.profile && this.data.profile.privacy && this.data.profile.privacy.contact;
    if (contact && (contact.wechat || contact.phone)) {
      const text = contact.wechat || contact.phone;
      wx.showModal({
        title: '对方联系方式',
        content: '微信号：' + (contact.wechat || '未填写') + '\n手机号：' + (contact.phone || '未填写'),
        confirmText: '复制' + (contact.wechat ? '微信号' : '手机号'),
        success: (m) => {
          if (m.confirm) {
            wx.setClipboardData({ data: text, fail: () => {} });
          }
        },
      });
      return;
    }
    wx.showToast({ title: '互相心动后可申请查看联系方式', icon: 'none' });
  },

  // 统一隐私申请：一次申请即覆盖联系方式/资产信息/恋爱 DNA 分析结果
  async onRequestConsent() {
    if (this.data.requesting) return;
    this.setData({ requesting: 'all' });
    const res = await callFunction('requestConsent', { ownerProfileId: this.data.profileId, field: 'all' });
    this.setData({ requesting: '' });
    if (!res || res.error) {
      wx.showToast({ title: (res && res.error === 'cannot request self') ? '自己的资料无需申请' : '申请失败，请稍后再试', icon: 'none' });
      return;
    }
    const status = res.status || 'pending';
    const consents = { contact: status, asset: status, dna: status };
    this.setData({
      consents,
      consentStatus: resolveConsentStatus(consents, !!(this.data.profile && this.data.profile.dna)),
    });
    wx.showToast({ title: res.status === 'approved' ? '对方已同意，已解锁' : '已发送申请，等待对方同意', icon: 'none' });
    if (res.status === 'approved') {
      await this.loadDetail(this.data.profileId); // 幂等已同意：重载解锁后的隐私/DNA 详情
    }
  },

  // 举报入口 → 举报表单页（T10 提供页面后接通；本任务先留跳转）
  onReport() {
    wx.navigateTo({ url: '/pages/report/report?id=' + this.data.profileId });
  },

  // 嘉宾名片卡 → 完整嘉宾详情（分享落地后点击卡片直接进入）
  onOpenDetail() {
    wx.navigateTo({ url: '/pages/profile-detail/profile-detail?id=' + this.data.profileId });
  },

  // 分享转发卡片：落地为嘉宾名片（紧凑基础信息），封面同步用名片页绘制
  onShareAppMessage() {
    const p = this.data.profile;
    const name = (p && p.basic && p.basic.nickname) || '遇见爱';
    const payload = {
      title: name + ' 的嘉宾名片',
      path: '/pages/profile-detail/profile-detail?id=' + this.data.profileId + '&mode=card',
    };
    if (this.data.shareImage) payload.imageUrl = this.data.shareImage;
    return payload;
  },
});
