// tests/integration/updateProfile.test.js
const { createMockDb } = require('../helpers/mock-db.js');
const { updateProfileByOpenid } = require('../../cloudfunctions/updateProfile/index.js');
const { loginWithOpenid } = require('../../cloudfunctions/login/index.js');

const INIT_PATCH = {
  basic: { nickname: '小鱼', gender: '女', birthday: '1995-06-15', constellation: '双子座', signature: '你好' },
};

describe('cloudfunctions/updateProfile', () => {
  test('未登录用户返回错误', async () => {
    const res = await updateProfileByOpenid('openid-x', { about: {} }, createMockDb());
    expect(res.error).toBe('user not found');
  });

  test('首次提交基本资料：写入并置 basicInit=true', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const res = await updateProfileByOpenid('openid-a', INIT_PATCH, db);
    expect(res.error).toBeUndefined();
    expect(res.profile.basicInit).toBe(true);
    expect(res.profile.basic.nickname).toBe('小鱼');
    expect(res.profile.userId).toBeTruthy();
    expect(res.profile).not.toHaveProperty('voiceIntroFileID');
  });

  test('已移除的 voiceIntroFileID 顶层字段按未知字段拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const res = await updateProfileByOpenid('openid-a', {
      voiceIntroFileID: 'cloud://intro.mp3',
    }, db);
    expect(res.error).toBe('invalid patch key: voiceIntroFileID');
  });

  test('basicInit 后修改昵称被拒绝（basic locked）', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    await updateProfileByOpenid('openid-a', INIT_PATCH, db);
    const res = await updateProfileByOpenid('openid-a', {
      basic: { nickname: '大鱼', gender: '女', birthday: '1995-06-15' },
    }, db);
    expect(res.error).toBe('basic locked');
  });

  test('basicInit 后原值重提 + 修改签名是允许的', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const saved = await updateProfileByOpenid('openid-a', INIT_PATCH, db);
    const res = await updateProfileByOpenid('openid-a', {
      basic: { nickname: '小鱼', gender: '女', birthday: '1995-06-15', signature: '新签名' },
    }, db);
    expect(res.error).toBeUndefined();
    expect(res.profile.basic.signature).toBe('新签名');
    expect(res.profile.basicInit).toBe(true);
  });

  test('patch 含未知顶层字段被拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const res = await updateProfileByOpenid('openid-a', { role: 'admin' }, db);
    expect(res.error).toBe('invalid patch key: role');
  });

  test('about 段校验：height 非 number 拒绝；familyBackground 超 12 项拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const bad1 = await updateProfileByOpenid('openid-a', { about: { height: '170' } }, db);
    expect(bad1.error).toBe('invalid about.height');
    const arr13 = Array.from({ length: 13 }, (_, i) => '项' + i);
    const bad2 = await updateProfileByOpenid('openid-a', { about: { familyBackground: arr13 } }, db);
    expect(bad2.error).toBe('invalid about.familyBackground');
  });

  test('about.weight：number 入库、非 number 拒绝（与 height 同型）', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const bad = await updateProfileByOpenid('openid-a', { about: { weight: '50' } }, db);
    expect(bad.error).toBe('invalid about.weight');
    const ok = await updateProfileByOpenid('openid-a', { about: { weight: 50, height: 165 } }, db);
    expect(ok.error).toBeUndefined();
    expect(ok.profile.about.weight).toBe(50);
    expect(ok.profile.about.height).toBe(165);
    const cleared = await updateProfileByOpenid('openid-a', { about: { weight: null } }, db);
    expect(cleared.error).toBeUndefined();
    expect(cleared.profile.about.weight).toBeNull();
  });

  test('album 超 5 项或 category 重复拒绝；合法 album 整段替换', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const six = Array.from({ length: 6 }, (_, i) => ({ category: '类' + i, fileID: 'f' + i }));
    expect((await updateProfileByOpenid('openid-a', { album: six }, db)).error).toBe('invalid album');
    const dup = [
      { category: '日常生活', fileID: 'f1' },
      { category: '日常生活', fileID: 'f2' },
    ];
    expect((await updateProfileByOpenid('openid-a', { album: dup }, db)).error).toBe('duplicate album category');
    const ok = await updateProfileByOpenid('openid-a', {
      album: [{ category: '日常生活', fileID: 'f1' }, { category: '旅行经历', fileID: 'f2' }],
    }, db);
    expect(ok.profile.album).toHaveLength(2);
    // 再提交 1 项：整段替换为 1 项（而非追加）
    const shrink = await updateProfileByOpenid('openid-a', { album: [{ category: '日常生活', fileID: 'f9' }] }, db);
    expect(shrink.profile.album).toEqual([{ category: '日常生活', fileID: 'f9' }]);
  });

  test('stories：topic 缺失/重复拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    expect((await updateProfileByOpenid('openid-a', {
      stories: [{ topic: '', audioFileID: 'a1' }],
    }, db)).error).toBe('invalid story item');
    expect((await updateProfileByOpenid('openid-a', {
      stories: [{ topic: '我的周末', audioFileID: 'a1' }, { topic: '我的周末', audioFileID: 'a2' }],
    }, db)).error).toBe('duplicate story topic');
  });

  test('tags：未知分类键拒绝；合法 tags 保存', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    expect((await updateProfileByOpenid('openid-a', { tags: { sport: ['跑步'] } }, db)).error)
      .toBe('invalid tags key: sport');
    const ok = await updateProfileByOpenid('openid-a', { tags: { hobby: ['旅行', '美食'] } }, db);
    expect(ok.profile.tags.hobby).toEqual(['旅行', '美食']);
  });

  test('privacy 段保存且入 profiles 文档', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const res = await updateProfileByOpenid('openid-a', {
      privacy: { asset: { house: '有房', car: '' }, contact: { phone: '13800000000', wechat: 'wxid_x' } },
    }, db);
    expect(res.profile.privacy.contact.phone).toBe('13800000000');
  });

  test('联系电话：非法格式拒绝保存，首尾空白 trim 后保存，允许清空', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const bad = await updateProfileByOpenid('openid-a', {
      privacy: { contact: { phone: '12345' } },
    }, db);
    expect(bad.error).toBe('invalid phone');
    const bad2 = await updateProfileByOpenid('openid-a', {
      privacy: { contact: { phone: '12800000000' } },
    }, db);
    expect(bad2.error).toBe('invalid phone');

    const trimmed = await updateProfileByOpenid('openid-a', {
      privacy: { contact: { phone: ' 13900000000 ' } },
    }, db);
    expect(trimmed.profile.privacy.contact.phone).toBe('13900000000');

    const cleared = await updateProfileByOpenid('openid-a', {
      privacy: { contact: { phone: '  ' } },
    }, db);
    expect(cleared.profile.privacy.contact.phone).toBe('');
  });

  test('首次建档写入 createdAt，再次更新保留原值（P2 列表排序依赖）', async () => {
    const db = createMockDb({ users: { u1: { _id: 'u1', openid: 'o1', role: 'normal', guestNo: 'J0001' } } });
    const first = await updateProfileByOpenid('o1', { basic: { nickname: '小鱼' } }, db);
    expect(first.profile.createdAt).toBeTruthy();
    await new Promise((r) => setTimeout(r, 5)); // 保证时间戳可区分
    const second = await updateProfileByOpenid('o1', { basic: { signature: '新签名' } }, db);
    expect(second.profile.createdAt).toBe(first.profile.createdAt);
    expect(second.profile.updatedAt >= first.profile.updatedAt).toBe(true);
  });

  test('patch 不允许写入 dna（只能经 submitDna）', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const res = await updateProfileByOpenid('openid-a', { dna: { type: 'ENFP' } }, db);
    expect(res.error).toBe('invalid patch key: dna');
  });
});

describe('updateProfile 边界校验', () => {
  test('patch 非对象或数组拒绝；既有资料缺 basic 时合并仍可用', async () => {
    const db = createMockDb({
      users: { u1: { _id: 'u1', openid: 'o1', role: 'normal' } },
      profiles: { p1: { _id: 'p1', openid: 'o1', userId: 'u1', basicInit: false } },
    });
    for (const patch of [null, 'x', []]) {
      expect((await updateProfileByOpenid('o1', patch, db)).error).toBe('invalid patch');
    }
    const ok = await updateProfileByOpenid('o1', { about: { city: '深圳市' } }, db);
    expect(ok.error).toBeUndefined();
    expect(ok.profile.about.city).toBe('深圳市');
  });

  test('basic：null/字符串/数组拒绝；未知键剔除；非字符串字段拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    for (const basic of [null, 'x', []]) {
      expect((await updateProfileByOpenid('openid-a', { basic }, db)).error).toBe('invalid basic');
    }
    const unknown = await updateProfileByOpenid('openid-a', { basic: { foo: 'bar' } }, db);
    expect(unknown.error).toBeUndefined();
    expect(unknown.profile.basic).toEqual({});
    expect((await updateProfileByOpenid('openid-a', { basic: { nickname: 123 } }, db)).error)
      .toBe('invalid basic.nickname');
  });

  test('about：null/字符串/数组拒绝；未知字段忽略；合法文本与家庭背景保存', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    for (const about of [null, 'x', []]) {
      expect((await updateProfileByOpenid('openid-a', { about }, db)).error).toBe('invalid about');
    }
    expect((await updateProfileByOpenid('openid-a', { about: { aboutMe: 123 } }, db)).error)
      .toBe('invalid about.aboutMe');
    const ok = await updateProfileByOpenid('openid-a', {
      about: { aboutMe: '你好', city: '深圳市', familyBackground: ['父', '母'], ignoreMe: 'x' },
    }, db);
    expect(ok.error).toBeUndefined();
    expect(ok.profile.about.aboutMe).toBe('你好');
    expect(ok.profile.about.city).toBe('深圳市');
    expect(ok.profile.about.familyBackground).toEqual(['父', '母']);
    expect(ok.profile.about.ignoreMe).toBeUndefined();
  });

  test('privacy：null/字符串/数组拒绝；缺省子段跳过、null 子段空对象兜底、子段与字段类型校验', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    for (const privacy of [null, 'x', []]) {
      expect((await updateProfileByOpenid('openid-a', { privacy }, db)).error).toBe('invalid privacy');
    }
    for (const bad of [
      { contact: 'x' },
      { contact: [] },
      { contact: { phone: 123 } },
      { asset: { house: 1 } },
    ]) {
      expect((await updateProfileByOpenid('openid-a', { privacy: bad }, db)).error)
        .toBe('invalid privacy');
    }
    const onlyContact = await updateProfileByOpenid('openid-a', {
      privacy: { contact: { phone: '13800000000' } },
    }, db);
    expect(onlyContact.profile.privacy).toEqual({ contact: { phone: '13800000000' } });
    const nullAsset = await updateProfileByOpenid('openid-a', {
      privacy: { asset: null, contact: { wechat: 'wx1' } },
    }, db);
    expect(nullAsset.profile.privacy).toEqual({ asset: {}, contact: { wechat: 'wx1' } });
  });

  test('album item：缺项/空类别/空 fileID 均拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    for (const album of [
      [null],
      [{ category: '', fileID: 'f1' }],
      [{ category: '日常生活', fileID: '' }],
    ]) {
      expect((await updateProfileByOpenid('openid-a', { album }, db)).error)
        .toBe('invalid album item');
    }
  });

  test('stories：非数组/超 5 项拒绝；合法列表保存并整段替换', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    expect((await updateProfileByOpenid('openid-a', { stories: 'x' }, db)).error).toBe('invalid stories');
    const six = Array.from({ length: 6 }, (_, i) => ({ topic: '话题' + i, audioFileID: 'a' + i }));
    expect((await updateProfileByOpenid('openid-a', { stories: six }, db)).error).toBe('invalid stories');
    const ok = await updateProfileByOpenid('openid-a', {
      stories: [{ topic: '我的周末', audioFileID: 'cloud://a.mp3' }],
    }, db);
    expect(ok.error).toBeUndefined();
    expect(ok.profile.stories).toEqual([{ topic: '我的周末', audioFileID: 'cloud://a.mp3' }]);
  });

  test('tags：null/字符串/数组拒绝；分类值非字符串数组/重复拒绝', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    for (const tags of [null, 'x', []]) {
      expect((await updateProfileByOpenid('openid-a', { tags }, db)).error).toBe('invalid tags');
    }
    for (const bad of [
      { hobby: '旅行' },
      { hobby: ['旅行', '旅行'] },
      { hobby: [1] },
    ]) {
      expect((await updateProfileByOpenid('openid-a', { tags: bad }, db)).error)
        .toBe('invalid tags.hobby');
    }
  });

  test('basic.avatarThumbFileID 保存；album.thumbFileID 可选保存、非法拒绝并剔除未知键', async () => {
    const db = createMockDb();
    await loginWithOpenid('openid-a', db);
    const basic = await updateProfileByOpenid('openid-a', {
      basic: { ...INIT_PATCH.basic, avatarFileID: 'cloud://a.jpg', avatarThumbFileID: 'cloud://a-thumb.jpg' },
    }, db);
    expect(basic.error).toBeUndefined();
    expect(basic.profile.basic.avatarThumbFileID).toBe('cloud://a-thumb.jpg');

    const bad = await updateProfileByOpenid('openid-a', {
      album: [{ category: '日常生活', fileID: 'f1', thumbFileID: '' }],
    }, db);
    expect(bad.error).toBe('invalid album item');

    const ok = await updateProfileByOpenid('openid-a', {
      album: [{ category: '日常生活', fileID: 'f1', thumbFileID: 't1', extra: 'drop' }],
    }, db);
    expect(ok.error).toBeUndefined();
    expect(ok.profile.album).toEqual([{ category: '日常生活', fileID: 'f1', thumbFileID: 't1' }]);
  });
});
