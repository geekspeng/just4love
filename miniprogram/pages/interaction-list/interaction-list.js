// pages/interaction-list/interaction-list.js —— 互动列表（谁看过我/喜欢我的/我心动的/我无感的）
// 我心动的/我无感的支持移除（interact type=remove），移除后同步清理本地缓存并即时过滤列表。
const { callFunction } = require('../../utils/request.js');
const { clearLiked } = require('../../utils/liked-cache.js');
const { clearPassed } = require('../../utils/passed-cache.js');

const CONFIG = {
  view: { title: '谁看过我', emptyDesc: '还没有人查看过你，完善资料更受关注' },
  like: { title: '喜欢我的', emptyDesc: '还没有人心动你，再等等' },
  liked: { title: '我心动的', emptyDesc: '还没有心动的人，去遇见看看吧', removable: true, removeTip: '从「我心动的」中移除这位嘉宾？移除后可重新选择心动。' },
  passed: { title: '我无感的', emptyDesc: '还没有无感的嘉宾', removable: true, removeTip: '从「我无感的」中移除这位嘉宾？移除后该嘉宾会重新出现在遇见列表。' },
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
    removable: false,
    removeTip: '',
    removingId: '',
    list: [],
    loading: false,
  },

  onLoad(options) {
    const raw = (options && options.type) || 'view';
    const type = CONFIG[raw] ? raw : 'view';
    const cfg = CONFIG[type];
    wx.setNavigationBarTitle({ title: cfg.title });
    this.setData({
      type,
      title: cfg.title,
      emptyDesc: cfg.emptyDesc,
      removable: !!cfg.removable,
      removeTip: cfg.removeTip || '',
    });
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

  // 移除心动/无感记录：二次确认 → 云函数删除 outgoing 记录 → 清本地缓存并即时过滤
  onTapRemove(e) {
    const { id } = e.currentTarget.dataset;
    const type = this.data.type;
    if (!id || this.data.removingId) return;
    if (type !== 'liked' && type !== 'passed') return;
    wx.showModal({
      title: '移除确认',
      content: this.data.removeTip || '确定移除这位嘉宾？',
      confirmText: '移除',
      success: (m) => {
        if (m && m.confirm) this.removeItem(id, type);
      },
    });
  },

  async removeItem(id, type) {
    if (this.data.removingId) return;
    this.setData({ removingId: id });
    const res = await callFunction('interact', { targetProfileId: id, type: 'remove' });
    this.setData({ removingId: '' });
    if (!res || res.error) {
      wx.showToast({ title: '移除失败，请稍后再试', icon: 'none' });
      return;
    }
    if (type === 'liked') clearLiked(id);
    else clearPassed(id);
    this.setData({ list: this.data.list.filter((item) => item.profileId !== id) });
    wx.showToast({ title: '已移除', icon: 'none' });
  },
});
