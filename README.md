# 轻听平台插件 SDK

桌面和移动端共用 `src/plugin-host.js`（API 2）。一个平台插件提供该平台的数据和播放线路，用户可分别设置音质、用途及备用范围。官方加密插件封装完整的签名脚本。历史签名插件也可按原格式加载。第三方作者可以提供声明式 HTTP 插件、LX 播放线路或 MusicFree 平台，也可以加密后分发。

- [作者指南与文件格式](docs/PACK-AUTHORING.md)
- [数据模型、请求和宿主能力](docs/HOST-API.md)
- [平台开关与线路优先级](docs/SOURCE-POLICY.md)
- [架构与隔离边界](docs/PLUGIN-ARCHITECTURE.md)
- [声明式 HTTP](examples/radio.qtplugin) · [LX 线路](examples/lx-radio.js) · [MusicFree 平台](examples/musicfree-radio.js) · [订阅 JSON](examples/musicfree-subscription.json)

## 开发

```sh
npm ci
npm run typecheck
npm run check
npm run build:compat
npm test
```

在「插件中心」导入 `.qtplugin`、`.js`、HTTP JSON 或 MusicFree 订阅。LX 将线路加入已启用的目标平台，MusicFree 脚本注册为独立平台。订阅支持逐项预览。

运行 `node scripts/plugin-check.mjs source.js` 校验单个插件，或用 `node scripts/plugin-check.mjs examples/musicfree-subscription.json` 离线校验订阅。脚本通过隔离运行时读取接口，目录校验只核对字段和链接格式。

用 `node scripts/plugin-encrypt.mjs source.js release.qtplugin unlock.txt` 生成两个独立文件。单独保管解锁码，用 `node scripts/plugin-check.mjs release.qtplugin --key-file unlock.txt` 验证交付文件。

在 SDK 目录运行 `node scripts/plugin-check.mjs quietmusic.wyy.qtplugin --catalog plugins.json`，即可核对官方目录签名、授权信封字段、文件大小和密文摘要。此操作离线完成，脚本保持密封。掌握单文件维护码的发行人员可用 `--key-file ../keys/wyy.unlock` 复验内层签名和清单。

支持自动授权的客户端从轻听官方目录安装或更新时，由宿主与授权服务完成单文件密钥交换。宿主只在通过内层验签后加载插件，并可借助系统安全存储离线恢复。第三方加密文件和手动导入的密文使用作者提供的解锁码。详见[插件架构](docs/PLUGIN-ARCHITECTURE.md)。

编辑宿主后在同级检出桌面和移动仓库，执行 `npm run sync` 更新宿主、兼容运行时和许可文件，`npm run sync -- --check` 检查一致性。统一维护 SDK 中的原始 JS。数据模型和作者文档由构建仓的 `pnpm sync:sdk` 和 `pnpm check:sdk` 保持一致。

## 许可

[MIT](LICENSE)。插件引用的第三方脚本、平台接口与商标归各自权利人所有——本仓不包含它们。
