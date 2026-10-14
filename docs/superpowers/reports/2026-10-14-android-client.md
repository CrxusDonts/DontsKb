# Android 客户端验收记录（2026-10-14）

交付版本 0.1.0，源码位于 `apps/mobile`，本地签名 APK 位于 `apps/mobile/releases/0.1.0/DontsKb_0.1.0_arm64.apk`。默认连接 `https://kb.ddonts.com`。模拟器验收完成后，按用户追加授权发布了 Android 产物；APK 发布阶段未提交或推送源码，Web 未部署。后续用户已追加授权提交、推送及部署。

用户明确选择先完成模拟器验证，暂不连接小米真机。本记录将已执行的模拟器证据与待进行的物理验收分开。

## 构建与安装

| 项目 | 当前证据 |
| --- | --- |
| Android | API 37 / Android 17，arm64，实际内存页 16,384 字节 |
| APK | `com.ddonts.dontskb.mobile`，0.1.0，versionCode 1000，约 15 MiB |
| 签名 | apksigner 校验成功；私有密钥保存在仓库外，之后复用同一密钥 |
| 对齐 | zipalign `-P 16` 成功；所有原生 ELF LOAD 段为 16 KiB 对齐，导出脚本强制验证 |
| 正式版启动 | 开启代码压缩的 Release 成功安装并进入登录页，显示正确 HTTPS 服务地址 |
| 正式版覆盖安装 | 同一签名临时版本 0.1.1（1001）成功覆盖 0.1.0（1000），首次安装时间不变 |
| 数据保留 | 独立 `.debug` 包从 1000 升到 1001 后，Keystore 登录和 IndexedDB 离线草稿恢复；随后检查专用服务器保存结果 |

临时升级包通过配置覆盖版本生成，用于验证更新链路。源码和交付版本保持 0.1.0；临时升级包不是本次正式交付版本。

APK SHA-256：`d259619c06a3905577fd23b030b06785ef345caa5bdd0ddb2b6c89f861231861`。

签名证书 SHA-256：`0e242918247006b5701c2f91ef93305d9ee7d8ae00e195ef05d937ab36a3b501`。

## 实际执行结果

| 检查 | 结果 |
| --- | --- |
| 全部 Web 单元测试 | 160 个文件、1,128 项通过 |
| Chromium 折叠屏测试 | 2 项通过；编辑器实例、正文、选区节点/偏移与折叠后继续输入均保持；导航触控目标至少 48 px |
| Rust 桥接测试 | 2 项通过；服务地址限制与刷新凭据格式/长度校验 |
| Android instrumentation | 3 项通过；真实 Keystore 加密/服务隔离、分享重复接收/账号归属、URI 失效后的图片副本及拒绝跨账号读取 |
| 原生 WebView 业务流程 | 登录、刷新凭据不落 localStorage、宽度切换与阅读锚点、正文内部链接、Android 返回、私有图片和 HTML 预览、中文搜索、文字/链接和跨应用图片分享通过 |
| 编辑与恢复 | 软键盘展开时底部导航隐藏；返回键收起键盘；自动化中文正文插入与原生键盘文字输入；断网保存本机草稿、强制停止、覆盖安装、恢复后同步至专用 API 通过 |
| 原生文件保存 | ACTION_CREATE_DOCUMENT 的系统保存界面、成功回执和 Downloads 中的实际文件字节一致 |
| 工程检查 | Web TypeScript、Rust fmt、所改文件 Biome lint/format、脚本语法、工作流 YAML、Markdown 本地链接及 git diff --check 通过 |

图片分享通过 AndroidTest APK 中独立发送 Activity，向客户端发送真实 `ACTION_SEND` 和临时 content URI 授权，再确认上传与服务端卡片附件。原先在 instrumentation 进程中启动 Tauri Activity 的方式触发 Wry 生命周期异常，已替换；最终通过流程不使用该方式。分享确认需要认证与原生 IPC，验收按语义等待，不以固定睡眠判断完成。

业务测试仅连接新建专用 PostgreSQL 数据库 `dontskb_android_e2e` 与 `127.0.0.1:30380` 测试 API，使用合成文章、图片、HTML 和独立账号。正式服务只验证 Release 配置和登录页启动，未使用真实账号执行业务写入。凭据文件、签名材料和运行日志不进入仓库；认证流程关闭 trace/HAR。新工作流仅完成静态校验，未在 GitHub 执行。

## 界面证据

[Stitch 折叠稿](../../../.stitch/designs/mobile/m01-reading.png) · [Stitch 展开稿](../../../.stitch/designs/mobile/m02-reading.png)。实际实现复用现有暖白/墨绿 token 和工作区组件，按窗口宽度切换布局，保留同一编辑器。

![模拟器折叠阅读](2026-10-14-android-client/folded-reading.png)

![模拟器展开阅读](2026-10-14-android-client/expanded-reading.png)

![模拟器软键盘布局](2026-10-14-android-client/keyboard.png)

![正式版登录页](2026-10-14-android-client/release-login.png)

## 验收边界

- 模拟器用窗口宽度变化验证布局与状态，不能替代小米实际折叠姿态、铰链/挖孔和设备系统差异。
- 中文字符通过自动化插入，软键盘与原生文字输入另有设备证据；尚未验证物理中文输入法候选、组合输入和手写。
- 首版提供本机未同步草稿和分享队列保护，不提供完整离线知识库、离线搜索或自动多端合并。
- APK 内置 Web 界面；界面更新需新 APK，后续升级必须使用原签名材料。

[Android 构建与隔离测试](../../android.md) · [实施计划](../plans/2026-10-14-android-client.md)。

## 产物发布（追加授权）

用户要求复用 macOS 的产物仓库，已公开发布 [Android 0.1.0](https://github.com/CrxusDonts/DontsKb-desktop-releases/releases/tag/android-v0.1.0)。

- 发布时间：`2026-10-13T19:20:47Z`。
- 标签：`android-v0.1.0`，正式公开 Release，未标记为 Latest。
- 匿名下载 APK、SHA256SUMS、manifest.json，均与本地验收产物逐字节一致，APK SHA-256 与上文一致。
- 仓库的 Latest 仍为 `desktop-v0.1.1`，公开 `releases/latest/download/latest.json` 与发布前逐字节一致。
- 已补充手动签名构建/发布工作流，约束原签名身份并防止覆盖已公开版本；工作流仍在本地，完成静态及发布条件验证，尚未在 GitHub 执行。
- 未上传签名私钥或本机 GitHub 凭据；未推送源码、触发生产部署或改动 macOS 产物。

## 源码与生产交付授权

用户随后要求提交、推送并部署。交付通过 main 的 Deploy production 工作流执行，核对对应提交的验证门禁、实际部署 SHA、容器健康与公网 readiness。原生 Rust 检查调整为专用 mobile:check/mobile:test，不进入 Ubuntu 生产通用 test/check。Android APK 仍保留已发布的签名与版本；生产部署更新共享 Web/API 镜像。完成结果以本次最终交付消息为准。
