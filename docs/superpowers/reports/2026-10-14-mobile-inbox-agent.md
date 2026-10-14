# Android 0.1.1 收集箱与 Agent

默认进入收集箱，主导航为收集箱、Agent、知识库。快捷收集入口和弹窗宿主独立于可隐藏的列表面板；详情交给 Agent 时附上原始输入、来源、已保存备注和卡片地址，不自动发送。Agent 使用完整主页面，保留背后的阅读位置，按真实账号隔离未发送草稿。

旋转采用 Android fullUser 与 WindowManager。四边 Insets 在 ready 时完整同步；IME 高度用于处理 Android 17 边到边窗口未缩小视口的实际遮挡。垂直分隔折痕使用连续区域，水平半折的 Agent 对话/输入可分置上下。

## 验证证据

| 范围 | 实际结果 |
| --- | --- |
| Web 全量单测 | 164 文件、1158 项通过；之后新增键盘单测 3 项通过，最新收集相关回归 68 项通过 |
| 窗口、键盘与 Agent 草稿定向回归 | 14 文件、66 项通过 |
| 工作区与 Agent 行为回归 | 13 文件、75 项通过 |
| 文档与移动导航回归 | 2 文件、83 项通过；冷启动前先有界等待编辑入口就绪，再执行移动/保存断言 |
| 类型、代码规范、差异 | 全工作区 12 个类型任务通过；Web 最新类型、lint、format、diff check 通过 |
| Tooling | 全量 87 项通过；版本专用 7 项通过 |
| 浏览器 | Chromium/WebKit 共 26 项上下文、导航与选区交互通过；新增短横屏 IME 布局分别通过 |
| Android 原生 | Rust check、2 项 Rust 测试、3 项 instrumentation 测试及 Kotlin/APK 构建通过 |
| Android 17 窗口与 Agent | [10 项原生验收](../../evidence/android-0.1.1/native-navigation.json)全部通过：首屏安全区、三入口、回车换行、强停恢复、四方向、旋转锁、加速度自动横竖旋转、IME 避让及扩展/收窄 |
| Android 17 业务 | 登录、私有图片、HTML、搜索、内部链接/返回、系统图文分享、原文交给 Agent、详情快捷收集/焦点、展开双栏、编辑、本机离线草稿、覆盖安装后的恢复均通过 |

设备为隔离的 API 37 / Android 17 arm64 模拟器，服务与数据来自专用 Android E2E 环境。中文字符由自动化插入，另验证了 Android 键盘 ASCII 输入。细指针在 Android 中为受控媒体查询模拟；真实细指针由浏览器覆盖。模拟器原生 `fold=null`，展开/收窄证据来自窗口尺寸调整；真实半折布局仅用浏览器模拟事件验证，尚未连接小米折叠屏或验收物理中文输入法。

## 界面

![收集详情与快捷入口](../../evidence/android-0.1.1/inbox-detail.png)

![展开列表与详情](../../evidence/android-0.1.1/inbox-expanded.png)

![Agent 输入避开真实软键盘](../../evidence/android-0.1.1/agent-keyboard.png)

## 发布契约

源码和 APK 版本为 0.1.1 / versionCode 1001，沿用原签名证书。产物清单记录 sourceCommit、APK SHA-256、证书指纹及 16 KiB 对齐。发布目标为现有 [共享产物仓库](https://github.com/CrxusDonts/DontsKb-desktop-releases)，Android tag 为 android-v0.1.1，设置 latest=false。生产交付与公开资源是否完成，以对应 Actions、服务器 deployed-commit、公开 readiness 和 Release 实际状态核对；本报告的本地验收不替代这些发布证据。
