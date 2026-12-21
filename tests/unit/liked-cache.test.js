// tests/unit/liked-cache.test.js —— 会话内「心动」本地状态覆盖
const likedCache = require('../../miniprogram/utils/liked-cache.js');

beforeEach(() => likedCache.resetLiked());

describe('utils/liked-cache', () => {
  test('标记心动覆盖服务端 false；清除覆盖服务端 true；重置清空', () => {
    expect(likedCache.resolveLiked('p1', false)).toBe(false);
    likedCache.markLiked('p1');
    expect(likedCache.resolveLiked('p1', false)).toBe(true);
    expect(likedCache.resolveLiked('p1', true)).toBe(true);

    likedCache.clearLiked('p1');
    expect(likedCache.resolveLiked('p1', true)).toBe(false);

    likedCache.resetLiked();
    expect(likedCache.resolveLiked('p1', true)).toBe(true);
  });

  test('未知 id 回退服务端值；空 id 不写入', () => {
    expect(likedCache.resolveLiked('p9', 1)).toBe(true);
    expect(likedCache.resolveLiked(null, true)).toBe(true);
    likedCache.markLiked('');
    likedCache.clearLiked(undefined);
    expect(likedCache.resolveLiked('', false)).toBe(false);
  });
});
