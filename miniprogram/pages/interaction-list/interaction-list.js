// pages/interaction-list/interaction-list.js —— 互动列表（谁看过我/喜欢我的/我心动的/我无感的）
const { callFunction } = require('../../utils/request.js');

const CONFIG = {
  view: { title: '谁看过我', emptyDesc: '还没有人查看过你，完善资料更受关注' },
  like: { title: '喜欢我的', emptyDesc: '还没有人心动你，再等等' },
  liked: { title: '我心动的', emptyDesc: '还没有心动的人，去遇见看看吧' },
  passed: { title: '我无感的', emptyDesc: '还没有无感的嘉宾' },
};

function buildSubtitle(type, item) {
  if (type === 'view') return '查看了你的资料';
  if (type === 'like') return item.matched ? '互相心动，已匹配' : '对你心动了';
  if (type === 'liked') return item.matched ? '互相心动，已匹配' : '你已心动，等待对方回应';
  return '已标记无感';
}

Page({
  data: {
    type: 'view',
    title: '谁看过我',
    emptyDesc: CONFIG.view.emptyDesc,
    list: [],
    loading: false,
  },

  onLoad(options) {
    const raw = (options && options.type) || 'view';
    const type = CONFIG[raw] ? raw : 'view';
    const cfg = CONFIG[type];
    wx.setNavigationBarTitle({ title: cfg.title });
    this.setData({ type, title: cfg.title, emptyDesc: cfg.emptyDesc });
    this.loadList(type);
  },

  async loadList(type) {
    if (this.data.loading) return;
    this.setData({ loading: true });
    const res = await callFunction('getInteractions', { type });
    this.setData({ loading: false });
    if (!res || res.error) {
      wx.showToast({ title: '加载失败，请稍后再试', icon: 'none' });
      return;
    }
    const showMatchType = type === 'like' || type === 'liked';
    const list = (res.list || []).map((item) => Object.assign({}, item, {
      subtitle: buildSubtitle(type, item),
      showMatch: showMatchType && !!item.matched,
    }));
    this.setData({ list });
  },

  onTapItem(e) {
    const { id } = e.currentTarget.dataset;
    if (id) wx.navigateTo({ url: '/pages/profile-detail/profile-detail?id=' + id, fail: () => {} });
  },
});
