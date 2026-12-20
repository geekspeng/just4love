// tests/unit/agreement-content.test.js —— 设置内协议/隐私/帮助/关于内容完整度守卫
const { capturePages, bindConfig } = require('../helpers/page.js');

let agreement;
beforeAll(() => {
  [agreement] = capturePages(['../../miniprogram/pages/agreement/agreement.js']);
});

function loadDoc(type) {
  global.wx = { setNavigationBarTitle: jest.fn() };
  const ctx = bindConfig(agreement);
  agreement.onLoad.call(ctx, { type });
  return ctx.data.doc;
}

describe('设置内静态文案详细度', () => {
  test('用户协议覆盖完整条款而非简短模板', () => {
    const doc = loadDoc('user');
    const text = doc.paragraphs.join('');
    expect(doc.title).toBe('用户协议');
    expect(doc.updatedAt).toBeTruthy();
    expect(doc.paragraphs.length).toBeGreaterThanOrEqual(10);
    ['18 周岁', '行为规范', '隐私政策', '认证', '账号注销', '知识产权', '协议变更', '法律适用', '举报']
      .forEach((kw) => expect(text).toContain(kw));
  });

  test('隐私政策详细说明收集、使用、共享、存储与用户权利', () => {
    const doc = loadDoc('privacy');
    const text = doc.paragraphs.join('');
    expect(doc.title).toBe('隐私政策');
    expect(doc.updatedAt).toBeTruthy();
    expect(doc.paragraphs.length).toBeGreaterThanOrEqual(10);
    ['openid', '相册', '语音故事', '恋爱 DNA', '认证材料', '举报', '共享', '存储', '安全', '未成年人', '注销', '联系我们']
      .forEach((kw) => expect(text).toContain(kw));
  });

  test('帮助中心覆盖当前功能与常见操作', () => {
    const doc = loadDoc('help');
    const text = doc.paragraphs.join('');
    expect(doc.paragraphs.length).toBeGreaterThanOrEqual(8);
    ['相册', '语音故事', '标签', '每日查看', '认证', '举报', '退出登录', '注销']
      .forEach((kw) => expect(text).toContain(kw));
    expect(text).not.toContain('后续版本将开放举报入口');
  });

  test('关于页使用新名称「遇见爱」且不再暴露旧英文名', () => {
    const doc = loadDoc('about');
    const text = doc.paragraphs.join('');
    expect(doc.title).toBe('关于遇见爱');
    expect(doc.paragraphs.length).toBeGreaterThanOrEqual(4);
    expect(text).toContain('遇见爱');
    expect(text).not.toContain('just4love');
  });
});
