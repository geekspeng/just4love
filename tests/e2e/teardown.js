// E2E globalTeardown：整套测试结束后退出微信开发者工具（全程唯一一次）。
//
// IDE 由首个需要的测试文件 launch（helpers.connectOrLaunch 内部），后续套件经端口
// connect 复用；测试文件的 afterAll 一律不 close 会话、不 quit IDE——实测 close→重连
// 会把自动化服务打进「端口在、连接即断」坏态，且 quit 会使下个文件 launch 撞上正在
// 退出的 IDE 挂死（实测）。各套件的 websocket 随 jest 进程退出自然消亡。
//
// 注意：若你正手动开着 DevTools 调试，跑 e2e 后它也会被关闭。
// CLI 路径与 tests/e2e.config.ts 的 cliPath 保持一致（此处为 plain JS，无法 require TS 配置）。
const { execFile } = require('child_process');
const { existsSync } = require('fs');

module.exports = async function teardown() {
  const cliPath = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli';
  if (!existsSync(cliPath)) return; // 无 CLI 的环境（CI）直接跳过
  await new Promise((resolve) => {
    execFile(cliPath, ['quit'], (err) => {
      if (err) console.warn(`[e2e] 退出微信开发者工具失败（可手动关闭）: ${err.message}`);
      resolve();
    });
  });
};
