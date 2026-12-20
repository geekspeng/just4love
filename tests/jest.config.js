// Jest 配置 —— 用 projects 区分 unit / integration / e2e 三套测试环境
const path = require('path');

// 项目根目录（project.config.json 所在）
const root = path.resolve(__dirname, '..');

// 覆盖率统计范围：小程序源码 + 云函数入口（不含依赖与测试辅助代码）
const COVERAGE_FROM = [
  'miniprogram/**/*.js',
  '!miniprogram/node_modules/**',
  '!miniprogram/miniprogram_npm/**',
  'cloudfunctions/*/index.js',
];

module.exports = {
  rootDir: root,
  collectCoverageFrom: COVERAGE_FROM,
  coverageDirectory: '<rootDir>/tests/coverage',
  // 覆盖率门禁：小程序源码与云函数入口须保持 100%（npm run test:coverage）
  coverageThreshold: {
    global: {
      statements: 100,
      branches: 100,
      functions: 100,
      lines: 100,
    },
  },
  projects: [
    {
      displayName: 'unit',
      rootDir: root,
      testMatch: ['<rootDir>/tests/unit/**/*.test.js'],
      setupFiles: ['<rootDir>/tests/jest.setup.js'],
      // miniprogram-simulate 依赖浏览器 DOM 环境
      testEnvironment: 'jsdom',
      transform: {},
      collectCoverageFrom: COVERAGE_FROM,
    },
    {
      displayName: 'integration',
      rootDir: root,
      testMatch: ['<rootDir>/tests/integration/**/*.test.js'],
      setupFiles: ['<rootDir>/tests/jest.setup.js'],
      testEnvironment: 'node',
      transform: {},
      collectCoverageFrom: COVERAGE_FROM,
    },
    {
      displayName: 'e2e',
      rootDir: root,
      // E2E 用 TS 编写，由 ts-jest 转换
      testMatch: ['<rootDir>/tests/e2e/**/*.test.ts'],
      // 整套 e2e 结束后退出微信开发者工具（cli quit，一次性，勿挪进各文件的 afterAll）
      globalTeardown: '<rootDir>/tests/e2e/teardown.js',
      testEnvironment: 'node',
      // 单用例超时（launch DevTools 可能较慢）；也防止 CLI 缺失时无限等待
      testTimeout: 120000,
      transform: {
        '^.+\\.tsx?$': [
          'ts-jest',
          {
            tsconfig: {
              target: 'ES2019',
              module: 'CommonJS',
              esModuleInterop: true,
              skipLibCheck: true,
              strict: true,
              types: ['jest', 'node'],
              lib: ['ES2019'],
            },
          },
        ],
      },
    },
  ],
};
