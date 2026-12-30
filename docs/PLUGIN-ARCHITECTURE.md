# 轻听平台插件架构

平台标识绑定曲目、账号和数据。插件标识绑定发布者、安装记录和版本。线路标识只在平台内部唯一。跨平台路由用 `platform + lineId`，不能只使用平台名或当前数组下标。

## 运行范围

原生端负责文件、签名、网络、凭据和音频。SDK 的单份宿主负责能力发现、策略、合并、同曲匹配和有预算的取链。官方插件按平台加载，登录授权只提供给匹配的官方平台。

- 声明式 HTTP 插件用固定域名的请求模板提供数据和播放线路。
- LX 脚本提供的线路归入对应平台。需要先安装该平台，之后可在平台内调整线路顺序和借用范围。
- MusicFree 脚本注册独立平台。搜索、歌单、榜单、歌词和播放等能力由脚本导出的接口决定。
- 两种脚本均使用 QuickJS WASM 隔离执行。每次调用使用独立运行时，内存上限 32 MiB，初始化限时 3.5 秒，执行限时 8 秒。网络请求经宿主匿名转发，单次调用最多 12 个请求，同时最多 4 个。

## 目录和兼容层

- 轻听目录使用 `schema: 4` 与 `hostApiVersion: 2`。宿主从实际文件核对身份、版本、权限和摘要；官方发布身份由内置公钥验证。
- MusicFree 的 `plugins` 订阅只描述候选文件。浏览订阅时展示去重后的下载项，选中一项后才下载脚本。预览阶段隔离读取接口，并核对订阅提供的版本和摘要。一个订阅不能代表一个可执行插件。
- `scripts/plugin-input.mjs` 为离线校验和加密共享入口。HTTP 描述通过宿主校验，脚本调用与客户端相同的隔离预览。加密工具只接收单个合规插件。
- 编辑兼容层后，`npm run build:compat` 会生成运行时、移动端 UTS 源码和依赖许可。维护客户端镜像时用 `npm run sync -- --check` 比较这三项及路由宿主。

## 加密分发

第三方作者工具用随机 256 位密钥和 96 位 nonce，通过 AES-256-GCM 保护文件。解锁码由作者独立交付。客户端保存密文，解锁后在内存中运行，重启后需重新解锁。解密后仍按原插件格式校验和隔离。掌控运行设备且持有解锁码的用户有能力读取运行中的内容。详见[作者指南](PACK-AUTHORING.md)。

### 官方发行与导入

1. 构建仓为平台清单与脚本签名，再用每个文件独立的 AES-256-GCM 密钥加密。外层沿用 `QTENC1.` 加无填充 Base64URL，依次编码 12 字节 nonce、密文、16 字节认证标签。认证附加数据为 `QuietMusic/qtplugin/A256GCM/v1` 的 UTF-8 字节。
2. 发行方从完整清单选取公开字段并绑定下载地址、大小、密文 SHA-256、修订标识和密钥标识。每条记录的 `proof` 保留这些字段的 JSON 原文，`receipt` 是对 `QuietMusic/official/receipt/v1\n` 与该原文的 UTF-8 字节所做的 Ed25519 签名。前缀末尾为一个换行符。线路实现、账号描述和解锁码都留在公开目录之外。
3. 自动授权发行附带成对的 `recipient`（Astral 接收公钥 SPKI 的 SHA-256 小写十六进制）和 `grant`（RSA-2048 OAEP-SHA256、MGF1-SHA256 封装的单文件密钥，标准 Base64）。OAEP 标签为 `QuietMusic/official/grant/v1\n<sha256>`，其中 `\n` 为换行，摘要为密文文件的 64 位小写十六进制。二者都包含在签名原文中。旧密文可同时省略这两项。
4. Astral 从签名目录导入时校验密文和内层官方签名，按当前系统、版本、渠道和撤销记录发放授权。客户端请求官方目录时声明 `grantVersion=1`，只对该目录中标注同一版本的密文申请授权。旧宿主继续看到兼容发行。单独的文件、链接、第三方目录和历史加密文件走手动解锁流程。
5. 宿主对每次授权生成一次性 P-256 密钥对。双方用未压缩的 65 字节点交换公钥，通过 ECDH 和 HKDF-SHA256 派生 32 字节会话密钥。盐为文件摘要原始字节，info 和 AES-GCM 附加认证数据都为 `QuietMusic/official/device/v1\n<id>\n<versionCode>\n<sha256>` 的 UTF-8 字节。授权响应为 12 字节 nonce、单文件密钥的 32 字节密文和 16 字节认证标签。公钥和响应使用标准 Base64。
6. 宿主验签、核对清单并完成安装后，才在系统安全存储中保存按摘要区分的授权。启动优先离线恢复，安全存储不可用时联网重试。显式锁定后需用户主动解锁。卸载和发现撤销记录时清理对应授权。已经离线的设备在下次读取目录后获知撤销。第三方脚本继续使用匿名隔离环境。

## 生命周期和限制

- 官方插件分别注册、独立更新、按需创建。重载会销毁旧路由及缓存。只有通过官方签名校验的脚本可在受信任的引擎中直接执行。
- 请求模板只支持固定 HTTPS 域名和白名单变量，接口重定向由宿主拒绝。网络层仍需负责公网地址和响应大小校验。插件配置中的自定义接口地址可能包含个人信息，跨设备同步时应只保留可移植的排序与线路选择。
- 已发出的网络请求可以在功能停用后返回。每次策略或登录授权更新都会使旧结果过期，播放队列按新策略继续。
- 已有资源以平台 ID 保持归属。旧双包架构的接口不在 API 2 中提供。详见[平台开关和路由](./SOURCE-POLICY.md)。

## 设计对照与许可

MyGo **框架为 MIT**，按许可证保留版权与许可声明后可复用相应代码；
mygo-cloudmusic **应用为 AGPL-3.0**，直接复制其代码需要按该许可证评估衍生与分发义务。
两者不能混为一谈。当前修改独立编写，未复制应用实现，也未改变本 SDK 的 MIT 许可证。

固定版本依据：

- [框架 plugin.go](https://github.com/egoist/mygo/blob/da3657e7f86a0e9fe9d34adaaa4aa0b8a8adaf1c/plugin.go)
- [框架插件文档](https://github.com/egoist/mygo/blob/da3657e7f86a0e9fe9d34adaaa4aa0b8a8adaf1c/docs/plugins.md)
- [Fetch：取消、流、Allow 与跳转](https://github.com/egoist/mygo/blob/da3657e7f86a0e9fe9d34adaaa4aa0b8a8adaf1c/docs/plugins/fetch.md)
- [Watch：根目录与资源管理](https://github.com/egoist/mygo/blob/da3657e7f86a0e9fe9d34adaaa4aa0b8a8adaf1c/docs/plugins/watch.md)
- [Updater](https://github.com/egoist/mygo/blob/da3657e7f86a0e9fe9d34adaaa4aa0b8a8adaf1c/docs/plugins/updater.md)
- [框架 MIT 许可](https://github.com/egoist/mygo/blob/da3657e7f86a0e9fe9d34adaaa4aa0b8a8adaf1c/LICENSE)
- [云音乐 GitCode 镜像](https://gitcode.com/gh_mirrors/my/mygo-cloudmusic)
- [GitHub 原仓下架说明](https://github.com/egoist/mygo-cloudmusic)
