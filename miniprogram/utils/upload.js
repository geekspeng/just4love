// utils/upload.js —— 云存储直传封装（头像/相册/语音走 wx.cloud.uploadFile，不经云函数）

function genCloudPath(prefix, filePath, fallbackExt) {
  const dot = filePath.lastIndexOf('.');
  const ext = dot >= 0 && dot > filePath.length - 8 ? filePath.slice(dot + 1) : fallbackExt;
  return prefix + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
}

// 成功返回 fileID，失败返回 null（调用方 toast 提示）
function uploadFile(cloudPath, filePath) {
  if (typeof wx === 'undefined' || !wx.cloud) {
    return Promise.resolve(null);
  }
  return wx.cloud
    .uploadFile({ cloudPath, filePath })
    .then((res) => (res && res.fileID) || null)
    .catch((err) => {
      console.error('[upload] failed:', cloudPath, err);
      return null;
    });
}

function uploadImage(prefix, filePath) {
  return uploadFile(genCloudPath(prefix, filePath, 'jpg'), filePath);
}

// wx.compressImage 是重编码压缩（非严格无损）；失败时回退原图，不阻塞上传
function compressImage(src, compressedWidth, quality) {
  if (typeof wx === 'undefined' || typeof wx.compressImage !== 'function') {
    return Promise.resolve(src);
  }
  return new Promise((resolve) => {
    try {
      wx.compressImage({
        src,
        quality,
        compressedWidth,
        success: (res) => resolve((res && res.tempFilePath) || src),
        fail: () => resolve(src),
      });
    } catch (err) {
      resolve(src);
    }
  });
}

// 展示图（长边约 1080）+ 列表缩略图（长边约 360）；缩略图失败回退展示图
function uploadImageWithThumb(prefix, filePath) {
  return Promise.all([
    compressImage(filePath, 1080, 80),
    compressImage(filePath, 360, 60),
  ]).then(([mainPath, thumbPath]) => Promise.all([
    uploadFile(genCloudPath(prefix, mainPath, 'jpg'), mainPath),
    uploadFile(genCloudPath(prefix, thumbPath, 'jpg'), thumbPath),
  ])).then(([fileID, thumbFileID]) => {
    if (!fileID) return null;
    return { fileID, thumbFileID: thumbFileID || fileID };
  });
}

function uploadAudio(prefix, filePath) {
  return uploadFile(genCloudPath(prefix, filePath, 'mp3'), filePath);
}

module.exports = { uploadFile, uploadImage, uploadImageWithThumb, uploadAudio };
