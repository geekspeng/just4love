// utils/audio-player.js —— 语音播放公共能力
// 1) 云存储 fileID（cloud://）先换为可播放的临时 URL / 本地临时文件，再交给 InnerAudioContext；
// 2) 全局单活：开始播放新语音时自动暂停上一个语音（跨卡片/跨嘉宾），避免多路同时发声；
// 3) 统一关闭静音开关服从，保证 iOS 静音键开启时仍能听到语音。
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

// 云文件 → 可播 URL；失败回退下载到本地临时路径；普通网络/本地路径原样返回
function resolveAudioSrc(fileID) {
  if (!fileID) return Promise.resolve('');
  if (typeof fileID !== 'string' || fileID.indexOf('cloud://') !== 0) {
    return Promise.resolve(fileID);
  }
  return requestCloudApi('getTempFileURL', { fileList: [fileID] }, extractTempUrl)
    .then((url) => url || requestCloudApi('downloadFile', { fileID }, extractTempPath));
}

function configureAudio(audio) {
  if (!audio) return audio;
  audio.obeyMuteSwitch = false;
  if (typeof wx !== 'undefined' && typeof wx.setInnerAudioOption === 'function') {
    try {
      wx.setInnerAudioOption({ obeyMuteSwitch: false });
    } catch (e) {
      // 旧基础库不支持时忽略，context 级属性已设置
    }
  }
  return audio;
}

// 声明当前正在播放者；若上一播放者不同，先调用其 stop 回调（暂停并复位 UI）
function claimPlayback(owner, stop) {
  if (active && active.owner !== owner) {
    const prev = active;
    active = null;
    try {
      prev.stop();
    } catch (e) {
      // 忽略旧实例已卸载等异常
    }
  }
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
};
