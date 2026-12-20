// utils/share-cover.js —— 分享嘉宾时绘制「嘉宾名片」落地页封面（5:4 卡片）
// 说明：微信分享卡片未提供 imageUrl 时会用当前页截图（常常空白/不是落地页），
// 这里在隐藏 canvas 上按 landing cardMode 的紧凑资料卡重绘封面，生成临时 PNG 供 onShareAppMessage 使用。
const { formatAge } = require('./format.js');

const COVER_WIDTH = 500;
const COVER_HEIGHT = 400;
const COVER_SCALE = 2; // 2x 输出 1000x800，分享预览更清晰

const TAG_KEYS = ['hobby', 'personality', 'food', 'media'];
const COLORS = {
  bg: '#F8F5F2',
  card: '#FFFFFF',
  primary: '#B05248',
  primaryLight: '#FBF0ED',
  textPrimary: '#1D2129',
  textSecondary: '#86909C',
  textBody: '#4E5969',
  textSub: '#7A828F',
  avatarBg: '#F7E5E1',
  avatarRing: '#FBEFEC',
  badgeBg: '#EAF8F1',
  badgeText: '#2D9C68',
  photoBg: '#F2F3F5',
};

const FONT = {
  name: '700 20px sans-serif',
  badge: '600 10.5px sans-serif',
  meta: '12px sans-serif',
  job: '12px sans-serif',
  signature: '12.5px sans-serif',
  tag: '11.5px sans-serif',
  footer: '11px sans-serif',
};

function buildShareCoverData(profile, verified) {
  const p = profile || {};
  const basic = p.basic || {};
  const about = p.about || {};
  const tags = p.tags || {};

  const age = basic.birthday ? formatAge(Number(String(basic.birthday).slice(0, 4))) : '';
  const metaParts = [];
  if (age) metaParts.push(age);
  if (basic.gender) metaParts.push(basic.gender);
  if (about.city) metaParts.push(about.city);
  if (about.education) metaParts.push(about.education);
  const jobParts = [about.job, about.school].filter(Boolean);
  const flatTags = TAG_KEYS.reduce(
    (acc, k) => acc.concat(Array.isArray(tags[k]) ? tags[k] : []),
    []
  );
  const album = Array.isArray(p.album) ? p.album : [];

  return {
    nickname: basic.nickname || basic.guestNo || '未命名',
    verifiedText: verified ? '已实名' : '',
    metaLine: metaParts.join(' · '),
    jobLine: jobParts.join(' · '),
    signature: basic.signature ? '“' + basic.signature + '”' : '',
    tags: flatTags.slice(0, 5),
    albumSrcs: album.slice(0, 3).map((item) => (item && item.fileID) || ''),
    albumCount: album.length,
    hasStories: Array.isArray(p.stories) && p.stories.length > 0,
    avatarSrc: basic.avatarFileID || '',
  };
}

function measureText(ctx, text, font) {
  ctx.font = font;
  const m = ctx.measureText(text);
  return (m && m.width) || 0;
}

function fitText(ctx, text, maxWidth, font) {
  const value = String(text || '');
  ctx.font = font;
  if (!value || ctx.measureText(value).width <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + '…';
}

function wrapText(ctx, text, maxWidth, font, maxLines) {
  const value = String(text || '');
  ctx.font = font;
  if (!value) return [];
  const lines = [];
  let cur = '';
  let consumed = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (cur && ctx.measureText(cur + ch).width > maxWidth) {
      if (lines.length + 1 >= maxLines) {
        let last = cur;
        while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) {
          last = last.slice(0, -1);
        }
        lines.push(last + '…');
        consumed = i;
        break;
      }
      lines.push(cur);
      consumed = i;
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (lines.length < maxLines && cur) {
    lines.push(cur);
    consumed = value.length;
  }
  if (lines.length === maxLines && consumed < value.length && !lines[maxLines - 1].endsWith('…')) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = last + '…';
  }
  return lines;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillRounded(ctx, x, y, w, h, r, color) {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawCenteredText(ctx, text, x, y, font, color) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function drawCoverImage(ctx, imgLike, x, y, w, h) {
  if (!imgLike) return false;
  const img = imgLike.image || imgLike;
  const iw = imgLike.width || imgLike.naturalWidth || img.width || img.naturalWidth || 0;
  const ih = imgLike.height || imgLike.naturalHeight || img.height || img.naturalHeight || 0;
  if (!iw || !ih) {
    // 个别环境 Canvas Image 不暴露宽高：退化为铺满，避免整个头像/照片缺图
    ctx.drawImage(img, x, y, w, h);
    return true;
  }
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  return true;
}

function layoutShareCover(ctx, data) {
  const cardX = 18;
  const cardY = 14;
  const cardW = 464;
  const pad = 16;
  const innerX = cardX + pad;
  const innerRight = cardX + cardW - pad;
  const innerW = innerRight - innerX;
  const innerTop = cardY + pad;

  const avatar = { x: innerX, y: innerTop, w: 56, h: 56, r: 28 };
  const mainX = innerX + avatar.w + 14;
  const mainW = innerRight - mainX;

  // 右上角语音按钮（纯图标圆形，与列表紧凑卡一致）
  const voiceR = 13;
  const voice = data.hasStories
    ? { cx: innerRight - voiceR, cy: innerTop + voiceR, r: voiceR }
    : null;
  const titleMaxW = mainW - (voice ? voiceR * 2 + 8 : 0);

  const badgeW = data.verifiedText ? measureText(ctx, data.verifiedText, FONT.badge) + 14 : 0;
  const nameMaxW = titleMaxW - (data.verifiedText ? badgeW + 8 : 0);
  const nameText = fitText(ctx, data.nickname, Math.max(40, nameMaxW), FONT.name);
  const nameWidth = measureText(ctx, nameText, FONT.name);
  const nameBaseline = innerTop + 19;
  const badge = data.verifiedText
    ? { text: data.verifiedText, x: mainX + nameWidth + 8, y: innerTop + 3, w: badgeW, h: 18, r: 9 }
    : null;

  let mainY = innerTop + 25;
  const meta = data.metaLine
    ? { text: fitText(ctx, data.metaLine, mainW, FONT.meta), x: mainX, y: mainY + 10 }
    : null;
  if (meta) mainY += 16;

  const job = data.jobLine
    ? { text: fitText(ctx, data.jobLine, mainW, FONT.job), x: mainX, y: mainY + 10 }
    : null;
  if (job) mainY += 15;

  const signatureLines = [];
  if (data.signature) {
    const lines = wrapText(ctx, data.signature, mainW, FONT.signature, 2);
    for (const line of lines) {
      signatureLines.push({ text: line, x: mainX, y: mainY + 11 });
      mainY += 16;
    }
  }

  let lastBottom = Math.max(innerTop + avatar.h, mainY + 2);
  const headerBottom = lastBottom;

  const tagPills = [];
  if (data.tags.length) {
    const tagTop = lastBottom + 10;
    const gap = 8;
    const rowGap = 6;
    const pillH = 21;
    let cursorX = innerX;
    let rowY = tagTop;
    for (const raw of data.tags) {
      const text = fitText(ctx, raw, innerW - 24, FONT.tag);
      const w = measureText(ctx, text, FONT.tag) + 20;
      if (cursorX > innerX && cursorX + w > innerRight) {
        cursorX = innerX;
        rowY += pillH + rowGap;
      }
      tagPills.push({ text, x: cursorX, y: rowY, w, h: pillH, r: 11 });
      cursorX += w + gap;
    }
    lastBottom = rowY + pillH;
  }

  const album = data.albumSrcs.length
    ? (() => {
      const top = lastBottom + 10;
      const gap = 10;
      const h = 74;
      const n = data.albumSrcs.length;
      const slotW = (innerW - gap * (n - 1)) / n;
      const slots = data.albumSrcs.map((src, i) => ({
        x: innerX + i * (slotW + gap),
        y: top,
        w: slotW,
        h,
        r: 10,
        src,
      }));
      const badgeText = data.albumCount ? data.albumCount + ' 张生活照' : '';
      const badge = badgeText
        ? (() => {
          const w = measureText(ctx, badgeText, FONT.footer) + 16;
          return {
            text: badgeText,
            x: innerRight - w - 8,
            y: top + 8,
            w,
            h: 18,
            r: 9,
          };
        })()
        : null;
      lastBottom = top + h;
      return { top, h, slots, badge };
    })()
    : null;

  const cardBottom = lastBottom + pad;
  const card = { x: cardX, y: cardY, w: cardW, h: cardBottom - cardY, r: 16 };

  return {
    card,
    avatar,
    name: { text: nameText, x: mainX, y: nameBaseline },
    badge,
    voice,
    meta,
    job,
    signatureLines,
    tags: tagPills,
    album,
    innerX,
    innerRight,
    innerTop,
    headerBottom,
  };
}

function drawShareCover(ctx, data, images) {
  const imgs = images || {};
  const layout = layoutShareCover(ctx, data);

  // 页面暖色背景
  ctx.save();
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, COVER_WIDTH, COVER_HEIGHT);
  ctx.restore();

  // 紧凑资料卡（白底圆角 + 轻阴影）
  ctx.save();
  ctx.shadowColor = 'rgba(29, 33, 41, 0.08)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 4;
  fillRounded(ctx, layout.card.x, layout.card.y, layout.card.w, layout.card.h, layout.card.r, COLORS.card);
  ctx.restore();

  // 头像（圆形裁切；无图保留暖色占位）
  const a = layout.avatar;
  ctx.save();
  ctx.beginPath();
  ctx.arc(a.x + a.w / 2, a.y + a.h / 2, a.w / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = COLORS.avatarBg;
  ctx.fill();
  if (imgs.avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(a.x + a.w / 2, a.y + a.h / 2, a.w / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    drawCoverImage(ctx, imgs.avatar, a.x, a.y, a.w, a.h);
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(a.x + a.w / 2, a.y + a.h / 2, a.w / 2, 0, Math.PI * 2);
  ctx.strokeStyle = COLORS.avatarRing;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // 标题 / 实名徽标
  ctx.font = FONT.name;
  ctx.fillStyle = COLORS.textPrimary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(layout.name.text, layout.name.x, layout.name.y);
  if (layout.badge) {
    const b = layout.badge;
    fillRounded(ctx, b.x, b.y, b.w, b.h, b.r, COLORS.badgeBg);
    drawCenteredText(ctx, b.text, b.x + b.w / 2, b.y + b.h / 2, FONT.badge, COLORS.badgeText);
  }

  // 基础信息行
  if (layout.meta) {
    ctx.font = FONT.meta;
    ctx.fillStyle = COLORS.textSecondary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(layout.meta.text, layout.meta.x, layout.meta.y);
  }
  if (layout.job) {
    ctx.font = FONT.job;
    ctx.fillStyle = COLORS.textSub;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(layout.job.text, layout.job.x, layout.job.y);
  }
  for (const line of layout.signatureLines) {
    ctx.font = FONT.signature;
    ctx.fillStyle = COLORS.textBody;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(line.text, line.x, line.y);
  }

  // 右上角语音播放图标：暖色外圈 + 主色圆 + 白色播放三角
  if (layout.voice) {
    const v = layout.voice;
    ctx.save();
    ctx.beginPath();
    ctx.arc(v.cx, v.cy, v.r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = COLORS.primaryLight;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(176, 82, 72, 0.18)';
    ctx.stroke();
    const innerR = v.r - 4;
    ctx.beginPath();
    ctx.arc(v.cx, v.cy, innerR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = COLORS.primary;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(v.cx - innerR * 0.32, v.cy - innerR * 0.5);
    ctx.lineTo(v.cx - innerR * 0.32, v.cy + innerR * 0.5);
    ctx.lineTo(v.cx + innerR * 0.62, v.cy);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();
  }

  // 标签
  for (const pill of layout.tags) {
    fillRounded(ctx, pill.x, pill.y, pill.w, pill.h, pill.r, COLORS.primaryLight);
    drawCenteredText(ctx, pill.text, pill.x + pill.w / 2, pill.y + pill.h / 2, FONT.tag, COLORS.primary);
  }

  // 相册缩略图（最多 3 张）与照片数量角标
  if (layout.album) {
    const albumImgs = Array.isArray(imgs.album) ? imgs.album : [];
    layout.album.slots.forEach((slot, i) => {
      ctx.save();
      roundedRectPath(ctx, slot.x, slot.y, slot.w, slot.h, slot.r);
      ctx.fillStyle = COLORS.photoBg;
      ctx.fill();
      ctx.clip();
      if (albumImgs[i]) drawCoverImage(ctx, albumImgs[i], slot.x, slot.y, slot.w, slot.h);
      ctx.restore();
    });
    if (layout.album.badge) {
      const b = layout.album.badge;
      fillRounded(ctx, b.x, b.y, b.w, b.h, b.r, 'rgba(29, 33, 41, 0.48)');
      drawCenteredText(ctx, b.text, b.x + b.w / 2, b.y + b.h / 2, FONT.footer, '#FFFFFF');
    }
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

// 云文件/网络图片 → 画布可加载的本地临时路径
function toLocalImage(src) {
  if (!src) return Promise.resolve('');
  if (src.indexOf('cloud://') === 0) {
    if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.downloadFile !== 'function') {
      return Promise.resolve('');
    }
    return new Promise((resolve) => {
      wx.cloud.downloadFile({
        fileID: src,
        success: (res) => resolve((res && res.tempFilePath) || ''),
        fail: () => resolve(''),
      });
    });
  }
  if (/^https?:\/\//.test(src)) {
    if (typeof wx === 'undefined' || typeof wx.getImageInfo !== 'function') {
      return Promise.resolve(src);
    }
    return new Promise((resolve) => {
      wx.getImageInfo({
        src,
        success: (res) => resolve((res && res.path) || src),
        fail: () => resolve(''),
      });
    });
  }
  return Promise.resolve(src);
}

// 读取图片真实尺寸（Canvas Image 对象在部分基础库不暴露 width/height）
function readImageSize(src) {
  if (typeof wx === 'undefined' || typeof wx.getImageInfo !== 'function' || !src) {
    return Promise.resolve({ width: 0, height: 0 });
  }
  return new Promise((resolve) => {
    wx.getImageInfo({
      src,
      success: (res) => resolve({
        width: (res && res.width) || 0,
        height: (res && res.height) || 0,
      }),
      fail: () => resolve({ width: 0, height: 0 }),
    });
  });
}

function loadCanvasImage(canvas, src) {
  if (!src || !canvas || typeof canvas.createImage !== 'function') return Promise.resolve(null);
  return Promise.all([
    readImageSize(src),
    new Promise((resolve) => {
      let img;
      try {
        img = canvas.createImage();
      } catch (e) {
        resolve(null);
        return;
      }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      try {
        img.src = src;
      } catch (e) {
        resolve(null);
      }
    }),
  ]).then(([meta, img]) => {
    if (!img) return null;
    const width = meta.width || img.width || img.naturalWidth || 0;
    const height = meta.height || img.height || img.naturalHeight || 0;
    return { image: img, width, height, src };
  });
}

function generateShareCover(page, profile, verified) {
  if (typeof wx === 'undefined' || typeof wx.createSelectorQuery !== 'function') {
    return Promise.resolve('');
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value || '');
    };
    try {
      wx.createSelectorQuery()
        .in(page)
        .select('#shareCanvas')
        .fields({ node: true, size: true })
        .exec(async (res) => {
          try {
            const nodeInfo = Array.isArray(res) ? res[0] : null;
            const canvas = nodeInfo && nodeInfo.node;
            if (!canvas || typeof canvas.getContext !== 'function') {
              done('');
              return;
            }
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              done('');
              return;
            }
            canvas.width = COVER_WIDTH * COVER_SCALE;
            canvas.height = COVER_HEIGHT * COVER_SCALE;
            ctx.scale(COVER_SCALE, COVER_SCALE);

            const data = buildShareCoverData(profile, verified);
            const avatarPath = await toLocalImage(data.avatarSrc);
            const albumPaths = await Promise.all(data.albumSrcs.map(toLocalImage));
            const avatarImg = avatarPath ? await loadCanvasImage(canvas, avatarPath) : null;
            const albumImgs = await Promise.all(
              albumPaths.map((src) => (src ? loadCanvasImage(canvas, src) : Promise.resolve(null)))
            );

            drawShareCover(ctx, data, { avatar: avatarImg, album: albumImgs });

            if (typeof wx.canvasToTempFilePath !== 'function') {
              done('');
              return;
            }
            wx.canvasToTempFilePath({
              canvas,
              destWidth: COVER_WIDTH * COVER_SCALE,
              destHeight: COVER_HEIGHT * COVER_SCALE,
              fileType: 'png',
              success: (out) => done((out && out.tempFilePath) || ''),
              fail: () => done(''),
            });
          } catch (e) {
            done('');
          }
        });
    } catch (e) {
      done('');
    }
  });
}

module.exports = {
  buildShareCoverData,
  drawShareCover,
  generateShareCover,
  COVER_WIDTH,
  COVER_HEIGHT,
};
