# 私有附件预签名直传验收

[文档导航](../README.md) · [附件契约](../features/assets.md) · [设计](../superpowers/specs/2026-11-08-presigned-asset-upload.md)

## 本次结果

正常文件上传已改为后端准备JSON票据、客户端原始PUT直达S3、后端核对对象后发布附件元数据。确认仍从S3有界读取并计算实际SHA-256，不以客户端摘要或PUT成功代替完整性校验。Web、共享Java SDK和CLI接入同一协议；内部Agent与导入保留服务端附件API。

公开入口为`POST /api/v1/assets/uploads`、`GET /api/v1/assets/uploads/{id}`、`POST /api/v1/assets/uploads/{id}/complete`，旧`POST /api/v1/assets`返回404。OpenAPI和客户端生成类型同步；既有私有下载与元数据读取保持归属校验。

新文件上限6MiB，multipart请求上限8MiB，历史对象读取与导出预算20MiB。票据固定10分钟，每账号最多20个有效待完成会话；校验使用全进程8个并发名额。完成和清理使用数据库状态、行锁和重试租约协调；过期超过1小时的未发布对象才进入清理，已完成对象不被该工作删除。仅新增V31，V1—V30保持原始字节。

## 安全与恢复边界

官方AWS SDK S3Presigner绑定长度、类型和`If-None-Match: *`，原始字节不可覆盖。客户端S3请求不携带应用Bearer、Cookie或Referer，不自动跟随重定向；签名URL和授权头不进入报告、checkpoint或日志。SigV4能力URL包含访问键标识与派生签名，不包含秘密访问键或应用凭据。生产存储必须配置浏览器可达的HTTPS端点和明确CORS来源，示例见[操作说明](../operations.md#s3直传端点与cors)。本次未修改任何远端桶。

同账号、同operationId的输入固定，失败恢复优先读取已完成元数据或原上传票据。PUT返回412仍由后端核对对象。提交结果不明不会删除可能已发布的对象。完成票据显式返回`method: null`、`url: null`和空headers，不能重新签出写能力。

普通编辑器保留原有内存File、插入位置和离页取消边界，原有重试按钮恢复同一assetId；未新增IndexedDB文件队列或刷新后自动插入行为。HTML既有持久化草稿、CLI权限600的原子checkpoint记录稳定id；账号、服务来源和文件指纹隔离，取消后的迟到响应不能覆盖另一账号草稿。

最终复核发现纳秒时钟与PostgreSQL微秒精度可能导致确认和GET元数据不同；权威附件时间统一到微秒，并通过固定纳秒时钟的真实PG发布回归验证。

## 实际执行

以下均为本次执行，不以历史缓存报告代替重跑：

| 验证 | 实际结果 | 本地证据 |
| --- | --- | --- |
| `./mvnw -B -ntp clean spotless:apply verify` | 518项快速测试、89类通过 | `/tmp/donts-presign-full-fast.log` |
| `./mvnw -B -ntp spotless:apply verify -Pintegration` | 518项快速、83项真实集成、19组，失败/错误/跳过均0；9分35秒 | `/tmp/donts-presign-full-integration.log` |
| `python3 scripts/test_agent.py --client-root /Users/donts/Desktop/DontsKb --skip-browser` | 33项真实适配器、18项HTTP通过 | `.local/agent-tests/f58c6b49c4fb/` |
| `python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb --skip-blog-build` | 29组浏览器、CLI、知识功能、扩展联调通过 | `.local/client-tests/cd19bb7da584/browser-report.json` |
| 客户端快速回归与类型检查 | Web1167、api-client22、SDK132、CLI195通过；SDK/CLI实际构建通过 | 客户端本次命令输出、各包测试报告 |
| 脚本回归 | 28项通过 | `python3 -m unittest discover -s scripts/tests` |

全量集成在03:50:26完成。其后仅修复上述时间精度并定向复跑；结果见下方收尾检查。Agent使用本地合成模型/MCP夹具，PG、Redis、S3均真实运行。`--skip-blog-build`复用本次先前构建的未改reader；SDK与CLI使用本次新构建产物。

真实浏览器使用文件选择器上传PNG，断言API只接收JSON、不同来源S3收到原始字节及条件头、实际CORS成功、无应用凭据、图片可见和正文持久化。仅以CDP阻断确认POST，实际失败占位后点击原有重试按钮，断言同一id、一次prepare、真实第二次PUT为412，最终正文引用同一附件。负向来源测试使用原始Node OPTIONS，实际响应不授予不可信Origin；不冒充浏览器负向验收。

## 失败与修复证据

实现前观察到后端/存储20项中的19项预期失败，后续分别新增清理、内容损坏映射、completed显式null、亚秒过期和第9个并发确认的失败用例，再修复到上述完整通过结果。

真实浏览器两次早期运行失败保留在`.local/client-tests/d482ac46aff1/`和`5271b0c761b6/`：前者是Playwright无法读取流式请求体，改用只读原生fetch克隆观察；后者是CDP按URL阻断同时影响预检，改为仅失败确认POST。两次均未替换业务响应，最终报告有真实网络与业务结果硬断言。

## Sonar和交付限制

用户解锁后补做IDEA全工程复扫：11:03发现6文件9条，其中8条来自本次直传实现；整改后11:04为2条，11:06最终为1条。唯一保留项是`BlogSyndication.java:29`的`BLOG_PATH_PREFIX = "/blog/"`（S1075），按用户要求不改代码、不加抑制注解、不作误报标记。Security Hotspots与Taint Vulnerabilities均为空。此前记录把这条误写为sitemap XML命名空间，本次已按实际定位纠正。

本次只证明本地Docker SeaweedFS和Chromium及本地CLI；未验证真实云厂商S3、真实模型、原生设备或物理中文输入法。保留原有工作树、其他聊天修改及诊断产物；未提交、推送、合并或部署。

## 收尾检查

- 时间精度真实回归先失败后通过：`/tmp/donts-presign-time-red.log`与`/tmp/donts-presign-time-green.log`。最终`./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=DirectAssetUploadIT`重新通过518项快速测试和5项直传真实集成；仅定向重跑受影响的集成组。
- 最终只读复核确认唯一P2已修复，未发现新增回归。
- `./mvnw -B -ntp -N spotless:apply spotless:check`通过；93份Markdown的本地链接有效；Python28项通过；两个仓库`git diff --check`通过。
- 30份历史迁移与HEAD逐字节一致；CORS示例JSON合法；客户端生成OpenAPI与后端权威文件逐字节一致。
- 最终不含日志/环境属性的测试摘要保存在`.local/presign-tests/final/verification-summary.json`。

## 解锁后Sonar收尾

新增8条涉及S9439数组简写2条、S5778异常断言准备2条、S6885有界数值1条、S6244官方SDK Consumer Builder 1条、S5838直接AssertJ断言2条。异常断言只把参数准备移出断言lambda；其余保持原验证含义和签名约束。

第一轮`./mvnw -B -ntp spotless:apply verify -Pintegration -Dit.test=DirectAssetUploadIT`于11:06:42通过518项快速测试及5项真实直传集成，日志`/tmp/donts-presign-sonar-final.log`。随后将内层PutObjectRequest也改为SDK Consumer Builder，执行`./mvnw -B -ntp spotless:apply verify -Pintegration '-Dit.test=DirectAssetUploadIT#signatureRequiresConditionalCreationAndReplayCannotOverwritePublishedBytes'`，于11:07:50重新通过518项快速测试及1项真实签名/条件防覆盖/确认重放场景；日志`/tmp/donts-presign-sonar-builder-final.log`。摘要保存在`.local/presign-tests/final/sonar-followup-summary.json`。Maven始终串行运行，未触发跨聊天写入或提交。
