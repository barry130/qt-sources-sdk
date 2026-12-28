# 轻听平台插件 SDK

桌面和移动端共用 `src/plugin-host.js`（API 2）。一个平台插件提供该平台的数据和播放线路，用户可分别设置音质、用途及备用范围。第三方插件使用 UTF-8 JSON；官方可执行插件使用独立签名。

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
npm test
```

编辑宿主后在同级检出桌面和移动仓库，执行 `npm run sync` 更新镜像，`npm run sync -- --check` 检查一致性。只维护 SDK 中的原始 JS。数据模型和作者文档由构建仓的 `pnpm sync:sdk` 和 `pnpm check:sdk` 保持一致。

## 许可

[MIT](LICENSE)。插件引用的第三方脚本、平台接口与商标归各自权利人所有——本仓不包含它们。
