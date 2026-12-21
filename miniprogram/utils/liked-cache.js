// utils/liked-cache.js —— 本次会话内「心动」状态的本地覆盖
// 用途：详情页心动/无感、互动列表移除后，遇见列表卡片立即同步「已心动」标识，
// 无需等待重新拉取；显式 false 表示已移除心动/改为无感，覆盖服务端旧标记。
const state = new Map();

function markLiked(id) {
  if (id) state.set(id, true);
}

function clearLiked(id) {
  if (id) state.set(id, false);
}

function resolveLiked(id, serverLiked) {
  if (id && state.has(id)) return state.get(id);
  return !!serverLiked;
}

function resetLiked() {
  state.clear();
}

module.exports = { markLiked, clearLiked, resolveLiked, resetLiked };
