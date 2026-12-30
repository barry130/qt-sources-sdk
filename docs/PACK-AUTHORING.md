# 平台插件作者指南 · API 2

独立平台插件使用长期稳定的 `platform` 标识曲目，`id` 标识发布者和插件。LX 插件可为多个已安装的平台添加线路。
请从 [radio.qtplugin](../examples/radio.qtplugin) 复制一份 UTF-8 JSON 模板，替换示例域名、
接口及字段路径，再在 SDK 仓库执行 `node scripts/plugin-check.mjs 文件.qtplugin`。脚本作者也可直接校验 `.js` 文件。

## 安装与更新

- 声明式 HTTP 文件上限 64 KiB。插件中心支持从本地文件或 HTTPS 地址预览。更新需要保持插件与平台标识，递增正整数 `versionCode`。用户看到 `versionName` 和 `notes`。
- `systems` 列出支持的宿主平台号。声明式插件使用 `format: "http"`，权限清单仅含 `network`，
  并在 `domains` 中列出全部请求域名。地址使用 HTTPS 默认端口，域名不能包含占位符。
- 官方平台标识、`quietmusic.*`、本地音乐 `local` 为保留值。官方可执行插件由专用构建流程签名，客户端每次载入都校验。第三方插件可使用声明式 HTTP、LX 或 MusicFree 格式。
- 可用 `{ "schema": 4, "hostApiVersion": 2, "plugins": [...] }` 提供目录；每一项列出清单、绝对下载地址 `url`、字节数 `size` 和小写十六进制 `sha256`。安装时以实际文件为准。

## LX 播放线路和 MusicFree 平台

在 SDK 目录执行 `npm ci` 和 `npm run check`，可离线校验四个示例。脚本使用 QuickJS WASM 沙箱，初始化时请直接返回插件信息，把网络请求放在实际调用的接口里。运行时只能经宿主匿名访问公网，无法读取轻听账号、平台登录凭据或本机文件。

| 需要的能力 | 示例 | 安装后的入口 |
|---|---|---|
| 给已有平台增加播放地址 | [LX 脚本](../examples/lx-radio.js) | 安装并启用目标平台，在它的「播放线路」中排序、停用或限制借用与下载 |
| 自己提供搜索、歌词或播放 | [MusicFree 脚本](../examples/musicfree-radio.js) | 独立平台，按实际导出的接口开放功能 |
| 让用户从多个 MusicFree 插件中选择 | [订阅 JSON](../examples/musicfree-subscription.json) | 在「插件中心」打开文件或粘贴订阅地址，逐项预览和确认安装 |

- LX 在注释头提供 `@name`、`@author` 和 `@version`，注册 `EVENT_NAMES.request` 并发送 `EVENT_NAMES.inited`。只接入声明了 `musicUrl` 的线路。平台对应关系为 `wy → wyy`、`tx → qq`、`kw → kw`、`kg → kg`、`mg → migu`。
- MusicFree 用 `module.exports` 导出 `platform`、`author`、`version` 和接口。搜索使用 `search`，取链使用 `getMediaSource`，歌词使用 `getLyric`。榜单需要同时提供 `getTopLists` 和 `getTopListDetail`。示例中的服务域名仅演示请求结构。
- 脚本身份由类型、名称和作者共同决定。升级时保持三者稳定，递增版本号。建议使用 `1.2.3` 形式，次版本和修订号各最多三位。只更改后缀可能对应同一个数值版本。
- 轻听的 `128 / 320 / flac / flac24bit` 依次对应 LX 的 `128k / 320k / flac / flac24bit` 和 MusicFree 的 `low / standard / high / super`。请按实际能力填写 `qualitys` 或 `qualities`。官方登录音质由目标平台单独声明。

## MusicFree 订阅

在 `plugins` 数组中填写 1 至 128 项。每项必填 `name`（最多 120 个字符）和 `url`（公网 HTTPS 直链，默认端口，最长 4096 字节，省略用户信息和片段）。重复地址按第一项展示。订阅根对象只需要 `plugins`，保留 `schema`、`hostApiVersion`、`apiVersion` 和 `format` 给轻听目录或插件清单使用。

```json
{
  "plugins": [
    {
      "name": "示例电台",
      "url": "https://music.example.org/plugins/musicfree-radio.js",
      "version": "1.0.0"
    }
  ]
}
```

- 可选 `version` 为最长 64 个字符的字符串，需与所选脚本的版本名完全一致。可选 `sha256` 为最终下载文件的 64 位十六进制 SHA-256。加密后重新计算文件摘要。
- 运行 `node scripts/plugin-check.mjs examples/musicfree-subscription.json` 检查结构、URL 格式和去重数量。校验全程离线。请另行校验单个脚本，再在客户端验证下载和预览。
- 订阅条目指向单个 MusicFree 插件。客户端读取实际文件，核对格式和提供的版本、摘要，从沙箱中的脚本获取身份与能力。嵌套订阅、LX 文件及仅凭目录声明的身份均无法作为 MusicFree 插件安装。

## 加密单个插件

HTTP 描述文件最多 64 KiB，兼容脚本和加密后的交付文件最多 4 MiB。作者工具会在生成密钥前校验输入。订阅 JSON 保持明文，分别加密需要保护的 HTTP、LX 或 MusicFree 文件。

```sh
node scripts/plugin-check.mjs examples/musicfree-radio.js
node scripts/plugin-encrypt.mjs examples/musicfree-radio.js release.qtplugin unlock.txt
node scripts/plugin-check.mjs release.qtplugin --key-file unlock.txt
```

每次加密使用 AES-256-GCM、随机 256 位密钥和独立 nonce。工具拒绝覆盖已有文件。仅发布 `release.qtplugin`，通过独立渠道交付 `unlock.txt` 中的 `qt1_` 解锁码。请将码文件留在发行目录和版本库之外。用户解锁后可预览，设备保存密文，锁定或重启后需要重新解锁。运行设备持有解锁码时可以访问明文。加密插件沿用原格式的权限与运行限制，官方身份仍需通过签名校验。

## 核验官方加密插件

官方发行流程将带有 Ed25519 签名的完整脚本封装为 `QTENC1`。公开的 `plugins.json` 记录平台、版本、权限、系统、文件地址、密文摘要和发行签名。支持自动授权的条目还包含接收公钥指纹和单文件授权信封，均受签名保护。历史签名文件仍可按原格式加载。

新版轻听从官方目录安装时会向 Astral 获取当前文件的授权，再解密、验签和核对清单。授权可通过本机系统安全存储离线恢复。官方目录的自动授权仅适用于符合投放条件的官方发行。手动导入加密文件时仍需对应的解锁码。

在 SDK 目录中运行以下命令。第一条用配套目录验证密文和公开签名。第二条供持有单文件维护码的发行人员在内存中复验内层签名与清单。两条命令均只校验文件。

```sh
node scripts/plugin-check.mjs quietmusic.wyy.qtplugin --catalog plugins.json
node scripts/plugin-check.mjs quietmusic.wyy.qtplugin --key-file ../keys/wyy.unlock
```

手动解锁码与具体文件一一对应。文件摘要更新后，维护人员应使用新文件对应的码。请将码文件留在公开目录、版本库和发行附件之外。第三方作者工具仅接受上文列出的 HTTP、LX 和 MusicFree 文件。

## 声明式数据和播放线路

`data.search` 的 `path` 指到结果数组，`fields` 把 id、name、singer、album、picUrl、interval（秒）、musicId、version、isrc 映射到各行字段。至少提供 id 和 name。歌词 `lyric` 可返回一个字符串或包含 lyric、translation、wordByWord、romanization 的对象。封面 `cover` 返回 URL 或含 url 的对象。只提供部分数据能力的插件可以设置空线路列表。

`lines` 中的线路标识在当前插件内唯一，`qualities` 为支持的档名。常见值为 128、320、flac、flac24bit。可设 `download: false` 或 `borrow: false`。线路的 `request.path` 指向音频 URL。GET 地址占位符自动做百分号编码。POST 使用 JSON 对象 `body`，字段值按原文展开再统一编码。响应路径用点分隔，数组下标用数字。接口禁止自动重定向，且无法读取用户凭据、文件和任意 JavaScript。

允许的变量为 id、musicId、name、singer、album、interval、isrc、version、quality、platform、keyword、page、size。仅引用功能需要的字段。可选 `qualityMap` 在发出请求前映射音质名称。

## 调试与迁移

在插件中心通过「从文件安装」或「选择文件」预览，也可粘贴可信的 HTTPS 文件链接。用合成歌曲验证搜索、URL 编码、歌词与封面，再测试线路降档、跨平台匹配、停用和卸载。测试 URL 应返回真正的音频并正确回应 Range。示例域名用于演示字段映射，需替换为作者有权使用的服务。旧双包由客户端迁移到独立官方插件。
