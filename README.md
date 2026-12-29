# 轻听平台插件 SDK

桌面和移动端共用 `src/plugin-host.js`（API 2）。一个平台插件提供该平台的数据和播放线路，用户可分别设置音质、用途及备用范围。官方插件经过签名验证。第三方作者可以提供声明式 HTTP 插件、LX 播放线路或 MusicFree 平台，也可以加密后分发。

- [作者指南与文件格式](docs/PACK-AUTHORING.md)
- [数据模型、请求和宿主能力](docs/HOST-API.md)
- [平台开关与线路优先级](docs/SOURCE-POLICY.md)
- [架构与隔离边界](docs/PLUGIN-ARCHITECTURE.md)
- [声明式示例](examples/radio.qtplugin)

## 开发

```sh
npm ci
npm run typecheck
npm run check
npm run build:compat
npm test
```

作者可用 `node scripts/plugin-check.mjs source.js` 检查插件。用 `node scripts/plugin-encrypt.mjs source.js release.qtplugin unlock.txt` 生成两个独立文件。单独保管解锁码，用 `node scripts/plugin-check.mjs release.qtplugin --key-file unlock.txt` 验证交付文件。

编辑宿主后在同级检出桌面和移动仓库，执行 `npm run sync` 更新宿主、兼容运行时和许可文件，`npm run sync -- --check` 检查一致性。统一维护 SDK 中的原始 JS。数据模型和作者文档由构建仓的 `pnpm sync:sdk` 和 `pnpm check:sdk` 保持一致。

## 许可

[MIT](LICENSE)。插件引用的第三方脚本、平台接口与商标归各自权利人所有——本仓不包含它们。
