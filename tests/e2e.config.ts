// E2E 运行配置
//
// 2026-08-23 起 helpers 改经 wechatide 官方自动化 CLI 驱动（wechatide -c Claude
// automation_* --project <projectPath>）；此时只有 projectPath 被使用。
// cliPath / port 属旧 miniprogram-automator 通道（cli auto + 9420），已不再被 helpers 使用，
// 保留字段仅作环境记录。E2E 需要本机登录的微信开发者工具 + wechatide 授权。
import path from 'path';

export interface E2EConfig {
  /** [legacy] 微信开发者工具 CLI 路径（旧 automator 通道；现未使用） */
  cliPath: string;
  /** 项目根目录（project.config.json 所在）——wechatide automation_* 的唯一路径参数 */
  projectPath: string;
  /** [legacy] 旧 automator 自动化端口，默认 9420（现未使用） */
  port: number;
}

const config: E2EConfig = {
  cliPath: '/Applications/wechatwebdevtools.app/Contents/MacOS/cli',
  projectPath: path.resolve(__dirname, '..'),
  port: 9420,
};

export default config;
