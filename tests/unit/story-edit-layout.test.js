// tests/unit/story-edit-layout.test.js —— 故事编辑页语音试听按钮居中布局守卫
const fs = require('fs');
const path = require('path');

const WXML = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/story-edit/story-edit.wxml'),
  'utf8'
);
const WXSS = fs.readFileSync(
  path.resolve(__dirname, '../../miniprogram/pages/story-edit/story-edit.wxss'),
  'utf8'
);

function rule(selector) {
  const m = WXSS.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!m) throw new Error('缺少规则: ' + selector);
  return m[1];
}

describe('故事编辑页试听按钮布局', () => {
  test('试听按钮自身声明 flex 居中与单行行高', () => {
    const play = rule('.story__play');
    expect(play).toMatch(/display:\s*(inline-)?flex;/);
    expect(play).toMatch(/align-items:\s*center;/);
    expect(play).toMatch(/justify-content:\s*center;/);
    expect(play).toMatch(/line-height:\s*1;/);
    expect(play).toMatch(/box-sizing:\s*border-box;/);
  });

  test('语音介绍与故事试听按钮文案紧贴，不带缩进换行空白导致视觉偏移', () => {
    const buttons = WXML.match(/<(?:view|text)[^>]*class="story__play[\s\S]*?<\/(?:view|text)>/g) || [];
    expect(buttons).toHaveLength(2);
    const intro = buttons.find((b) => b.includes('onToggleIntroPlay'));
    const story = buttons.find((b) => b.includes('onTogglePlay'));
    expect(intro).toBeTruthy();
    expect(intro).toMatch(/>\{\{introPlaying \? '■ 停止' : '▶ 试听'\}\}<\/(?:view|text)>/);
    expect(story).toBeTruthy();
    expect(story).toMatch(/>\{\{playingIndex === index \? '■ 停止' : '▶ 试听'\}\}<\/(?:view|text)>/);
  });
});
