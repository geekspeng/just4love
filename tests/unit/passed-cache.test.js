// tests/unit/passed-cache.test.js —— 会话内「无感」本地缓存
const passedCache = require('../../miniprogram/utils/passed-cache.js');

beforeEach(() => passedCache.resetPassed());

describe('utils/passed-cache', () => {
  test('标记/查询/清除/重置', () => {
    passedCache.markPassed('p1');
    passedCache.markPassed('p2');
    expect(passedCache.isPassed('p1')).toBe(true);
    expect(passedCache.isPassed('p2')).toBe(true);
    expect(passedCache.isPassed('p3')).toBe(false);

    passedCache.clearPassed('p1');
    expect(passedCache.isPassed('p1')).toBe(false);
    expect(passedCache.isPassed('p2')).toBe(true);

    passedCache.resetPassed();
    expect(passedCache.isPassed('p2')).toBe(false);
  });

  test('空 id 不写入', () => {
    passedCache.markPassed('');
    passedCache.markPassed(null);
    passedCache.markPassed(undefined);
    expect(passedCache.isPassed('')).toBe(false);
    expect(passedCache.isPassed(undefined)).toBe(false);
  });
});
