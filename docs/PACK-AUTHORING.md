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

## LX、MusicFree 与加密插件

- 安装时在 PC 或 UniApp X 的「插件中心」选择文件，或粘贴 HTTPS 下载链接并预览。HTTP 插件最多 64 KiB，兼容脚本和加密文件最多 4 MiB。
- LX 脚本需提供名称和 `musicUrl` 处理器，并在初始化时声明支持的平台与音质。已识别的 `wy`、`tx`、`kw`、`kg`、`mg` 会分别成为网易、QQ、酷我、酷狗、咪咕的播放线路。用户可以在原平台排序、停用和配置借用规则。
- MusicFree 脚本通过 `module.exports` 导出平台信息和接口，安装后成为独立平台。根据脚本提供的接口开放搜索、歌词、榜单、歌单及播放等入口。更新请保持插件类型、平台名称和作者一致，并递增版本号。
- 兼容脚本在隔离的 QuickJS 中执行，仅可走宿主的匿名公网请求，无法读取客户端登录凭据或本机文件。依赖完整客户端 API、Node 原生模块或设备接口的脚本需要适配。

在 SDK 仓库安装依赖后，先校验源文件，再按需生成密文和独立解锁码文件。

```sh
node scripts/plugin-check.mjs source.js
node scripts/plugin-encrypt.mjs source.js release.qtplugin unlock.txt
node scripts/plugin-check.mjs release.qtplugin --key-file unlock.txt
```

同一工具也支持声明式 HTTP JSON。加密使用 AES-256-GCM，每次生成独立的随机 256 位密钥及随机 nonce。只分发 `release.qtplugin`，通过独立渠道向使用者交付 `unlock.txt` 中的 `qt1_` 解锁码。客户端落盘保存密文，锁定或应用重启后需要重新解锁。解锁后的插件明文用于执行，持有解锁码且掌控运行设备的人仍有能力提取内容。官方发布身份仍由官方签名验证。

## 声明式数据和播放线路

`data.search` 的 `path` 指到结果数组，`fields` 把 id、name、singer、album、picUrl、interval（秒）、musicId、version、isrc 映射到各行字段。至少提供 id 和 name。歌词 `lyric` 可返回一个字符串或包含 lyric、translation、wordByWord、romanization 的对象。封面 `cover` 返回 URL 或含 url 的对象。只提供部分数据能力的插件可以设置空线路列表。

`lines` 中的线路标识在当前插件内唯一，`qualities` 为支持的档名。常见值为 128、320、flac、flac24bit。可设 `download: false` 或 `borrow: false`。线路的 `request.path` 指向音频 URL。GET 地址占位符自动做百分号编码。POST 使用 JSON 对象 `body`，字段值按原文展开再统一编码。响应路径用点分隔，数组下标用数字。接口禁止自动重定向，且无法读取用户凭据、文件和任意 JavaScript。

允许的变量为 id、musicId、name、singer、album、interval、isrc、version、quality、platform、keyword、page、size。仅引用功能需要的字段。可选 `qualityMap` 在发出请求前映射音质名称。

## 调试与迁移

用合成歌曲验证搜索、URL 编码、歌词与封面，再测试线路降档、跨平台匹配、停用和卸载。测试 URL 应返回真正的音频并正确回应 Range。示例域名用于演示字段映射，需替换为作者有权使用的服务。旧双包由客户端迁移到独立官方插件。
