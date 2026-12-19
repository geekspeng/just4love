// pages/dna/dna.js —— 我的恋爱 DNA：三级问卷（真实云函数 getDna / submitDna）
const { callFunction } = require('../../utils/request.js');
const { ensureLogin } = require('../../utils/auth.js');

const LEVEL_TEXT = { 1: '初级', 2: '进阶', 3: '深层' };

Page({
  data: {
    loading: true,
    loadError: false,
    levels: [],
    dna: null,
    result: null,
    expandedKey: '',
    submitting: false,
  },

  async onShow() {
    await ensureLogin();
    await this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  async load() {
    this.setData({ loading: true, loadError: false });
    const res = await callFunction('getDna');
    if (!res || res.error) {
      this.setData({ loading: false, loadError: true, levels: [], result: null });
      return;
    }
    this._bank = res.levels || [];
    this.apply(res.dna || null, '');
  },

  apply(dna, expandedKey) {
    const completed = (dna && dna.completedLevels) || [];
    const saved = (dna && dna.answers) || {};
    const prevLevels = this.data.levels || [];
    const bank = this._bank || [];
    const levels = bank.map((lv, idx) => {
      const prev = prevLevels.find((x) => x.key === lv.key);
      const prevDone = idx === 0 || completed.indexOf(bank[idx - 1].key) >= 0;
      const questions = lv.questions.map((q) => {
        const prevSel = ((prev && prev.questions && prev.questions.find((oq) => oq.id === q.id)) || {}).selected;
        const sel = prevSel || saved[q.id] || '';
        return {
          id: q.id,
          text: q.text,
          selected: sel,
          options: q.options.map((o) => ({ value: o.value, label: o.label, selected: o.value === sel })),
        };
      });
      return {
        key: lv.key,
        title: lv.title,
        intro: lv.intro || '',
        unlocked: prevDone,
        completed: completed.indexOf(lv.key) >= 0,
        expanded: expandedKey === lv.key,
        questions,
      };
    });
    const result = dna && dna.type
      ? { type: dna.type, typeLabel: dna.typeLabel || '', levelText: LEVEL_TEXT[dna.level] || '' }
      : null;
    this.setData({ levels, dna, result, expandedKey, loading: false });
  },

  onToggleLevel(e) {
    const { key } = e.currentTarget.dataset;
    const lv = this.data.levels.find((x) => x.key === key);
    if (!lv) return;
    if (!lv.unlocked) {
      wx.showToast({ title: '请先完成上一级', icon: 'none' });
      return;
    }
    const next = this.data.expandedKey === key ? '' : key;
    this.setData({
      expandedKey: next,
      levels: this.data.levels.map((x) => Object.assign({}, x, { expanded: x.key === next })),
    });
  },

  onSelectOption(e) {
    const { level, qid, value } = e.currentTarget.dataset;
    const levels = this.data.levels.map((lv) => {
      if (lv.key !== level) return lv;
      return Object.assign({}, lv, {
        questions: lv.questions.map((q) => {
          if (q.id !== qid) return q;
          return Object.assign({}, q, {
            selected: value,
            options: q.options.map((o) => Object.assign({}, o, { selected: o.value === value })),
          });
        }),
      });
    });
    this.setData({ levels });
  },

  async onSubmitLevel(e) {
    if (this.data.submitting) return;
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || this.data.expandedKey;
    const lv = this.data.levels.find((x) => x.key === key);
    if (!lv) return;
    const answers = {};
    for (const q of lv.questions) {
      if (!q.selected) {
        wx.showToast({ title: '请完成全部题目', icon: 'none' });
        return;
      }
      answers[q.id] = q.selected;
    }
    this.setData({ submitting: true });
    const res = await callFunction('submitDna', { levelKey: key, answers });
    this.setData({ submitting: false });
    if (!res || res.error || !res.dna) {
      const msg = (res && res.error === 'level locked') ? '请先完成上一级' : '提交失败，请稍后再试';
      wx.showToast({ title: msg, icon: 'none' });
      return;
    }
    wx.showToast({ title: '已生成你的恋爱 DNA', icon: 'none' });
    this.apply(res.dna, key);
  },
});
