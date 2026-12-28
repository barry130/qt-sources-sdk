# 轻听平台插件架构

平台标识绑定曲目、账号和数据。插件标识绑定发布者、安装记录和版本。线路标识只在平台内部唯一。跨平台路由用 `platform + lineId`，不能只使用平台名或当前数组下标。

## 运行范围

原生端负责文件、签名、网络、凭据和音频。SDK 的单份宿主负责能力发现、策略、合并、同曲匹配和有预算的取链。独立插件提供本平台数据和解析实现。第三方通过声明式 HTTP 扩展，界面、存储及权限由客户端管理。脚本、Go 插件和本地二进制文件不能作为 HTTP 插件加载。

## 生命周期和限制

- 官方插件分别注册、独立更新、按需创建。重载会销毁旧路由及缓存。可执行插件共享受信任的引擎进程，签名只用于确认发布身份。
- 请求模板只支持固定 HTTPS 域名和白名单变量，接口重定向由宿主拒绝。网络层仍需负责公网址和响应大小校验。插件配置中的自定义接口地址可能包含个人信息，跨设备同步时应只保留可移植的排序与线路选择。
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
