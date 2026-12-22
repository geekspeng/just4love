// pages/mine/mine.js —— 【我的】tab（登录态 + 资料概览 + 分组功能入口）
const { callFunction } = require('../../utils/request.js');
const { ensureLogin, getCachedUser } = require('../../utils/auth.js');

// 菜单入口：已接通的 id → navigateTo；未接通的保持 toast 占位。
// 分组渲染：互动（谁看过我/喜欢我的/我心动的/我无感的，原消息页顶部入口迁入）/ 我的资料 / 认证与服务 / 其他。
// 菜单按登录态动态构建（P4）：所有人可见「我的认证/加入交友群」，管理员追加「管理后台」。
const WIRED = {
  view: '/pages/interaction-list/interaction-list?type=view',
  like: '/pages/interaction-list/interaction-list?type=like',
  liked: '/pages/interaction-list/interaction-list?type=liked',
  passed: '/pages/interaction-list/interaction-list?type=passed',
  edit: '/pages/profile-edit/profile-edit',
  album: '/pages/album-edit/album-edit',
  story: '/pages/story-edit/story-edit',
  tags: '/pages/tags-edit/tags-edit',
  preview: '/pages/profile-preview/profile-preview',
  dna: '/pages/dna/dna',
  verify: '/pages/verification/verification',
  group: '/pages/group-qrcode/group-qrcode',
  admin: '/pages/admin/admin',
  settings: '/pages/settings/settings',
};

function buildMenuGroups(role) {
  return [
    {
      id: 'interaction',
      title: '互动',
      menus: [
        { id: 'view', label: '谁看过我', icon: 'browse' },
        { id: 'like', label: '喜欢我的', icon: 'heart-filled' },
        { id: 'liked', label: '我心动的', icon: 'heart' },
        { id: 'passed', label: '我无感的', icon: 'close-circle' },
      ],
    },
    {
      id: 'profile',
      title: '我的资料',
      menus: [
        { id: 'edit', label: '编辑资料', icon: 'edit' },
        { id: 'album', label: '我的相册', icon: 'image' },
        { id: 'story', label: '我的故事', icon: 'microphone' },
        { id: 'tags', label: '我的标签', icon: 'tag' },
        { id: 'preview', label: '预览我的资料卡', icon: 'browse' },
        { id: 'dna', label: '我的恋爱 DNA', icon: 'heart-filled' },
      ],
    },
    {
      id: 'service',
      title: '认证与服务',
      menus: [
        { id: 'verify', label: '我的认证', icon: 'certificate' },
        { id: 'group', label: '加入交友群', icon: 'usergroup' },
      ].concat(role === 'admin' ? [{ id: 'admin', label: '管理后台', icon: 'user-setting' }] : []),
    },
    {
      id: 'other',
      title: '其他',
      menus: [{ id: 'settings', label: '设置', icon: 'setting' }],
    },
  ];
}

function buildMenus(role) {
  return buildMenuGroups(role).reduce((all, group) => all.concat(group.menus), []);
}

const INITIAL_GROUPS = buildMenuGroups();

Page({
  data: {
    user: null,           // UserVO | null
    profileSummary: null, // { nickname, signature, avatarFileID, avatarThumbFileID }
    menuGroups: INITIAL_GROUPS, // [{ id, title, menus: [{ id, label, icon }] }]
    menus: buildMenus(),        // 展平列表（与 menuGroups 顺序一致，兼容既有消费）
  },

  async onShow() {
    const cached = getCachedUser();
    if (cached) {
      this.setData({ user: cached, menuGroups: buildMenuGroups(cached.role), menus: buildMenus(cached.role) });
    }
    const user = await ensureLogin();
    if (user) {
      this.setData({ user, menuGroups: buildMenuGroups(user.role), menus: buildMenus(user.role) });
    }
    const res = await callFunction('getMyProfile');
    if (res && res.profile && res.profile.basic) {
      const b = res.profile.basic;
      this.setData({
        profileSummary: {
          nickname: b.nickname || '',
          signature: b.signature || '',
          avatarFileID: b.avatarFileID || '',
          avatarThumbFileID: b.avatarThumbFileID || '',
        },
      });
    }
  },

  // 头像区点击：未登录 → 触发登录；已登录 → 进编辑资料（Task 14 接通）
  onTapProfile() {
    if (this.data.user) {
      this.navigateTo_('edit');
      return;
    }
    wx.showToast({ title: '登录中…', icon: 'none' });
    ensureLogin().then((u) => {
      if (u) {
        this.setData({ user: u, menuGroups: buildMenuGroups(u.role), menus: buildMenus(u.role) });
      } else {
        wx.showToast({ title: '登录失败，请检查云环境配置', icon: 'none' });
      }
    });
  },

  onTapMenu(e) {
    const { id } = e.currentTarget.dataset;
    this.navigateTo_(id);
  },

  navigateTo_(id) {
    if (WIRED[id]) {
      wx.navigateTo({ url: WIRED[id] });
    } else {
      wx.showToast({ title: '即将上线', icon: 'none' });
    }
  },
});
