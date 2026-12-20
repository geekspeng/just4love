// tests/unit/app-config.test.js —— 小程序全局配置：开启按需注入，避免代码质量扫描告警
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const APP_JSON_PATH = path.join(ROOT, 'miniprogram/app.json');

describe('miniprogram/app.json', () => {
  test('开启组件按需注入（lazyCodeLoading=requiredComponents）', () => {
    const app = JSON.parse(fs.readFileSync(APP_JSON_PATH, 'utf8'));
    expect(app.lazyCodeLoading).toBe('requiredComponents');
  });

  test('不依赖全局 usingComponents（按需注入需在页面/组件内声明依赖）', () => {
    const app = JSON.parse(fs.readFileSync(APP_JSON_PATH, 'utf8'));
    expect(app.usingComponents).toBeUndefined();
  });

  test('全局导航标题使用小程序名称「遇见爱」', () => {
    const app = JSON.parse(fs.readFileSync(APP_JSON_PATH, 'utf8'));
    expect(app.window.navigationBarTitleText).toBe('遇见爱');
  });
});
