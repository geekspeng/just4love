// tests/unit/recommend-binding.test.js —— 遇见列表卡片绑定
// listProfiles CardVO 已含 verified 布尔值；页面漏传会让认证嘉宾在列表恒显示「未实名」。
// 列表使用紧凑卡片模式，避免整张完整资料卡在推荐流里过长。
const fs = require('fs');
const path = require('path');

const WXML = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/recommend/recommend.wxml'),
  'utf8'
);

test('遇见页 profile-card 绑定 verified={{item.verified}}', () => {
  expect(WXML).toMatch(/<profile-card[\s\S]*?verified="\{\{item\.verified\}\}"/);
});

test('遇见页 profile-card 绑定 liked={{item.liked}}', () => {
  expect(WXML).toMatch(/<profile-card[\s\S]*?liked="\{\{item\.liked\}\}"/);
});

test('遇见页 profile-card 使用紧凑卡片模式', () => {
  expect(WXML).toMatch(/<profile-card[\s\S]*?compact="\{\{true\}\}"/);
});
