# 插件宿主 API 2

宿主从已验证的安装记录创建实例。官方脚本插件使用 `quietmusic.<platform>` 并通过客户端内置 Ed25519 公钥验证。它的工厂提供 `describe()` 和 `create(host)`，数据入口返回 JSON 文本，`resolve(lineId, song, quality)` 只处理指定线路。宿主决定聚合、换源和失败处理。第三方 HTTP 插件通过受限模板执行，无法注册函数。

## 安装描述与订阅

- `PluginManifest` 的格式有 `script`、`http`、`lx`、`musicfree`。只有签名验证通过的官方脚本可以声明账号权限。第三方插件的权限为 `["network"]`，LX 和 MusicFree 通过隔离的 QuickJS 运行。
- `PluginCatalog` 使用 schema 4、宿主 API 2。条目含身份、系统、格式、权限、HTTPS 文件地址、字节数及文件 SHA-256。客户端只在可信官方目录应用撤销信息。
- `MusicFreeSubscription` 描述原始订阅 JSON，条目为 `{ name, url, version?, sha256? }`。`version` 是字符串，和下载后脚本的 `versionName` 对比。客户端按实际文件识别平台、权限和接口。解锁密文仍需执行相同的身份校验。
- LX 线路以 `targetPlatform` 归入对应平台，通过 `lxSource` 调用原始接口。MusicFree 的 `methods` 和 `data` 来自脚本实际导出的接口。宿主只开放已声明且用户允许的能力。

## 网络与账号

宿主注入 `platform` 和 `request(url, options)`。响应包含 statusCode、键名小写的 headers 和 body。默认尝试解析 JSON，特定二进制请求使用 base64。登录授权按平台及 meta、play 两种用途独立设置。临时账号材料、授权信息和函数对象不会写入平台清单或发送给自定义线路。请求配置中不能使用自定义 Cookie、Authorization、任意请求头或动态域名。

## 数据与播放

- `sourceRegistry` 返回平台资料和能力、登录方式、线路标识、档位。列表包含已关闭平台，宿主按策略过滤。聚合入口为 searchAll、searchMerged、searchMany、allLatest、allCharts、allHotWords。
- 官方登录线路用 `auth.officialQualities` 展示原生名称和档位，`min` 描述最低会员等级。旧插件清单可能在 `line.qualities` 中同时包含别名，宿主只规范化注册视图，保留签名原文。`auth.officialAliases` 兼容历史请求；严格音质会排除实际低于目标档的映射。
- `getPlayUrl` 使用原始 platform 和曲目标识，以及可选 purpose、preferred。命中后返回 url、source、quality、actualQuality、size、referer 和 line。跨平台命中用 line.platform 和 line.lineId 标识实际线路，line.targetSong 保存匹配的目标曲目，原始数据归属不变。
- `sourceAvailability` 和播放共用同一在途任务，默认读取短期证据。check=true 才主动探测。verified 需要媒体、字节长度和时长证据。未知与不可用分开展示。账号、线路和策略变化时旧结果失效。
- `routePreview` 列出当前系统、登录、用途和音质过滤后的候选。结果表示尝试顺序，线路可用性以媒体探测为准。

完整字段定义见 [host-api.ts](../src/host-api.ts) 与 [contract.ts](../src/contract.ts)。

## 生命周期

用户在插件中心选择平台与版本。加密插件保留密文，锁定或重启后重新解锁。宿主验证来源、声明和签名，保存版本和上一版指针，按需创建插件。切换、停用、卸载或回退时关闭原宿主，后续请求使用最新配置。签名认证作者身份，官方代码仍以受信任代码运行。文件扫描无法代替运行期权限控制。

### 手动选线

- `routeOptions({platform, quality, purpose})` 返回按实际尝试顺序去重的 `lines: RouteOption[]`，只包含授权且可用于本次操作的线路。
- `switchCandidates({platform, quality, song, page, size})` 返回 `batches: {source, list: MusicInfo[]}[]`。只搜索允许借用的目标平台，只保留同一录音。
- 将选项的 `platform`、`lineId` 和可选的 `targetSong` 传入 `preferred`。空线路标识按目标平台可用顺序尝试。显式点选使用 `strict: true`，成功后再按用户选择保存，记忆值重播时自动跳过失效线路。响应的 `resolvedQuality` 表示原平台等价档，`actualQuality` 保留实测档。

### 线路偏好

- `publicRoutes({ routes })` 只返回可移植的官方平台设置。公开 ID 白名单覆盖当前官方线路和音质，未知 ID 留在设备。授权、凭据、HTTP 请求内容、自定义线路、第三方插件、启停、固定、播放记录和单曲选择仅在本地管理。
- `mergePublicRoutes({ routes, incoming })` 将云端公开设置合并到本机。未随上传提交的平台保留各自设置。保留私有线路在优先队列中的相对次序和账号开关。明确空列表关闭该项，省略字段表示恢复该项默认值。客户端验证合并结果后用本机版本号原子写入。
- 账号服务 `GET /app/user/plugin-routes` 返回 `{schema: 1, revision, routes}`。同路径 POST 以刚读取的版本覆盖本次选定平台，其他平台保留。并发冲突时重新读取并确认。两端均由用户发起同步。
- 可信目录的根字段 `revokedVersions` 按插件 ID 列出已撤销的版本号。客户端持久保存并暂停相应插件，固定版本也会收到恢复提示。恢复前再次核对目录、SHA-256、版本、大小和签名。第三方目录无撤销权限。
