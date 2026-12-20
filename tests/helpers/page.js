// tests/helpers/page.js —— Page/Component 配置加载与模拟上下文（仅测试辅助）
// 提供与小程序 setData 相近的路径写回（'stories[0].topic'、'items[0].shots'）。

function setByPath(target, path, value) {
  const keys = [];
  String(path).replace(/[^.[\]]+|\[(\d+)\]/g, (_, idx) => {
    keys.push(_.startsWith('[') ? Number(_.slice(1, -1)) : _);
    return _;
  });
  let cur = target;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const k = keys[i];
    if (cur[k] === undefined || cur[k] === null) cur[k] = typeof keys[i + 1] === 'number' ? [] : {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}

function cloneData(data) {
  return data === undefined ? {} : JSON.parse(JSON.stringify(data));
}

function bindConfig(config, overrides) {
  const ctx = {
    data: Object.assign(cloneData(config.data), overrides || {}),
    setData(patch) {
      for (const key of Object.keys(patch || {})) {
        if (key.indexOf('.') >= 0 || key.indexOf('[') >= 0) setByPath(this.data, key, patch[key]);
        else this.data[key] = patch[key];
      }
    },
  };
  for (const key of Object.keys(config)) {
    if (typeof config[key] === 'function') ctx[key] = config[key];
  }
  return ctx;
}

function capturePages(paths) {
  const pages = [];
  const previous = global.Page;
  global.Page = (cfg) => { pages.push(cfg); };
  try {
    for (const p of paths) require(p);
  } finally {
    global.Page = previous;
  }
  return pages;
}

module.exports = { bindConfig, cloneData, capturePages, setByPath };
