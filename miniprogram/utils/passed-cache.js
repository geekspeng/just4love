// utils/passed-cache.js —— 本次会话内「无感」嘉宾的本地标记
// 用途：详情页无感返回遇见列表时，列表可立即剔除该嘉宾，无需等待重新拉取；
// 后端 listProfiles 本身也会排除已无感目标，这里只补返回瞬间的本地同步。
const passed = new Set();

function markPassed(id) {
  if (id) passed.add(id);
}

function clearPassed(id) {
  passed.delete(id);
}

function isPassed(id) {
  return passed.has(id);
}

function resetPassed() {
  passed.clear();
}

module.exports = { markPassed, clearPassed, isPassed, resetPassed };
