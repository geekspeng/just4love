// tests/unit/recommend-binding.test.js —— 遇见列表卡片写回 verified 徽标数据
// listProfiles CardVO 已含 verified 布尔值；页面漏传会让认证嘉宾在列表恒显示「未实名」。
const fs = require('fs');
const path = require('path');

test('遇见页 profile-card 绑定 verified={{item.verified}}', () => {
  const wxml = fs.readFileSync(
    path.resolve(__dirname, '../../miniprogram/pages/recommend/recommend.wxml'),
    'utf8'
  );
  expect(wxml).toMatch(/<profile-card[\s\S]*?verified="\{\{item\.verified\}\}"/);
});
