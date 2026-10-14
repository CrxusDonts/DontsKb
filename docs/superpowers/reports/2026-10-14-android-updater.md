# Android 应用内更新验收

0.1.2 / versionCode 1002 为手动更新首版。入口在设置的通用分类，复用现有界面。版本查询、APK 下载与文件验证在 Kotlin 层，Web 仅显示状态和触发固定命令。更新源是现有公开产物仓库的正式 Android Release，macOS Latest 保持独立。

## 本轮实际验证

- 设置与平台单测：17 文件、74 用例通过。覆盖当前版本、新版本说明按文本展示、下载与取消、安装授权返回后重试、网络失败不显示已是最新版本。
- Web 类型检查、受影响文件 Biome 检查通过；Android 发布工具测试 7 用例通过；宿主 Rust 单测 2 用例通过。
- Android 17 / API 37 专用 arm64 模拟器原生 instrumentation：4 用例通过。筛选版本数值顺序并排除 macOS、草稿、预发布；拒绝非法清单、损坏字节、证书不匹配与同版/降级；真实 APK 下载、哈希与签名验证后生成 content URI；授权后实际打开系统 Package Installer，由 Accessibility 根节点包名确认；取消后的迟到任务不能变成 ready，网络异常不能成为 current。
- 更新下载测试使用精简并重新 debug 签名的同版本 APK，以模拟已安装前一版本。它未公开发布，也没有在系统安装器确认安装。正式更新保留 100 MB 上限。
- 真实 Android WebView 通过设置按钮读取公开 GitHub Android Releases，确认原生安装版本 0.1.2 / 1002 并显示 current。此时公开 Android 版本为 0.1.1。证据：[状态](../../evidence/android-0.1.2/update-current.json)、[设置页](../../evidence/android-0.1.2/settings-update.png)。该流程读取专用测试配置，未记录访问凭据、trace 或 HAR。
- 正式签名 APK 本地构建通过，使用原证书 `0e242918247006b5701c2f91ef93305d9ee7d8ae00e195ef05d937ab36a3b501`，ZIP 与 ELF 均验证 16 KiB 对齐；模拟器从 1001 覆盖安装到 1002 成功，并启动正式 Activity。

## 边界

没有接入小米真机，也未做物理中文输入法验收。系统未知来源授权与最终安装确认属于 Android 系统操作，应用只打开对应界面。下载状态在同一原生进程中可跨页面查看；进程被结束后重新检查和下载。0.1.1 客户端需要先手动安装一次 0.1.2。

源码提交、线上部署和正式 APK 发布分别以交付时的 SHA、流水线、公开 manifest 和下载校验和核实。本报告的测试证据不代表尚未执行的发布步骤已经完成。
