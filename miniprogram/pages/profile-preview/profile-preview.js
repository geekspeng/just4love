// pages/profile-preview/profile-preview.js —— 我的资料卡预览（他人视角）
const { callFunction } = require('../../utils/request.js');
const { ensureLogin } = require('../../utils/auth.js');
const { createEmptyProfile } = require('../../utils/profile.js');

Page({
  data: {
    profile: null,
    verified: false,
  },

  async onLoad() {
    const user = await ensureLogin();
    const res = await callFunction('getMyProfile');
    // 实名口径与详情页一致：verified / admin 均展示「已实名」
    const account = (res && res.user) || user;
    const role = account && account.role;
    this.setData({
      // 云调用失败时用空模板兜底（E2E 无后端也可渲染）
      profile: (res && res.profile) || createEmptyProfile(user),
      verified: role === 'verified' || role === 'admin',
    });
  },

  // 预览页只演示他人未授权视角；真实申请入口在详情页
  onPreviewConsent() {
    wx.showToast({ title: '这是预览效果，他人可在详情页向你申请', icon: 'none' });
  },
});
