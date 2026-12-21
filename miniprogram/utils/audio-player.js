// utils/audio-player.js —— 语音播放公共能力
// 1) 云存储 fileID（cloud://）优先下载为本地临时文件再播放，避免体验版/正式版 downloadFile 合法域名校验拦截临时 HTTPS 地址；
//    下载失败再回退 getTempFileURL；
// 2) 全局单活：开始播放新语音时自动暂停上一个语音（跨卡片/跨嘉宾），避免多路同时发声；
// 3) 统一关闭静音开关服从并置满音量，保证 iOS 静音键开启时仍能听到语音。
let active = null; // { owner, stop }

function requestCloudApi(method, options, extract) {
  return new Promise((resolve) => {
    if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud[method] !== 'function') {
      resolve('');
      return;
    }
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value || '');
    };
    let maybe;
    try {
      maybe = wx.cloud[method](Object.assign({}, options, {
        success: (res) => done(extract(res)),
        fail: () => done(''),
      }));
    } catch (e) {
      done('');
      return;
    }
    // 兼容仅返回 Promise、不调用 success/fail 的实现
    if (maybe && typeof maybe.then === 'function') {
      maybe.then((res) => done(extract(res))).catch(() => done(''));
    }
  });
}

function extractTempUrl(res) {
  const item = res && res.fileList && res.fileList[0];
  return (item && (item.tempFileURL || item.tempFileUrl)) || '';
}

function extractTempPath(res) {
  return (res && res.tempFilePath) || '';
}

// 云文件 → 本地临时路径优先（云 SDK 下载不受合法域名限制），失败回退临时 URL；普通网络/本地路径原样返回
function resolveAudioSrc(fileID) {
  if (!fileID) return Promise.resolve('');
  if (typeof fileID !== 'string' || fileID.indexOf('cloud://') !== 0) {
    return Promise.resolve(fileID);
  }
  return requestCloudApi('downloadFile', { fileID }, extractTempPath)
    .then((path) => path || requestCloudApi('getTempFileURL', { fileList: [fileID] }, extractTempUrl));
}

function configureAudio(audio) {
  if (!audio) return audio;
  audio.obeyMuteSwitch = false;
  audio.volume = 1;
  if (typeof wx !== 'undefined' && typeof wx.setInnerAudioOption === 'function') {
    try {
      wx.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: false });
    } catch (e) {
      // 旧基础库不支持时忽略，context 级属性已设置
    }
  }
  return audio;
}

// 停止当前任何页面正在播放的语音（如开始录音前，避免音频通道冲突）
function stopActivePlayback() {
  const prev = active;
  if (!prev) return;
  active = null;
  try {
    prev.stop();
  } catch (e) {
    // 忽略旧实例已卸载等异常
  }
}

// 声明当前正在播放者；若上一播放者不同，先调用其 stop 回调（暂停并复位 UI）
function claimPlayback(owner, stop) {
  if (active && active.owner !== owner) stopActivePlayback();
  active = { owner, stop };
}

function releasePlayback(owner) {
  if (active && active.owner === owner) active = null;
}

module.exports = {
  resolveAudioSrc,
  configureAudio,
  claimPlayback,
  releasePlayback,
  stopActivePlayback,
};
