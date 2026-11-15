# 博客缓存：命中不查库，写后清理（2026-11-15）

## 当前流程

1. Redis有完整HTML：直接返回，不访问数据库、不执行模板。
2. Redis没有：执行原数据库查询和页面模板，返回后将成功HTML存入Redis。
3. 发布、更新、文章撤回或站点撤回事务提交后：统一清空这20页缓存；失败/回滚不清理。

保留原20页LRU、单页1MiB、10分钟TTL、匿名GET及预览/凭据/错误排除规则。未增加数据库迁移、全局Redis策略、事件总线或恢复状态机。简单的本地缓存标记确保清理前的在途渲染即使写回，也不会被后续请求命中；当前按单Java实例运行，未增加跨实例失效协议。

## 改动

- `BlogHtmlCacheFilter` 移除 PublicBlogService、数据库版本查询、模板/环境指纹读取；命中路径只有本地键拼装和Redis读取。
- 删除 service/repository/MyBatis 的 `publicPageStamp`、修订聚合SQL和专用测试；原公开搜索权限检查保留。
- `BlogPageCache` / `RedisBlogPageCache` 增加本地标记和统一清理；原LRU、TTL、大小限制不变，不触碰会话键。
- `PublicationService` 的发布、文章撤回、站点撤回共用提交后清理方法。没有事务的单元夹具直接清理，真实事务回滚不清理。缓存清理异常不将已提交的发布改成失败，也不记录凭据或正文。
- 新增/更新测试覆盖命中不执行数据库回调、提交与回滚、写失败、旧请求回填、清理不影响会话。更新当前博客/测试文档，历史报告保留。

## 验证

- 先运行旧JAR：暂停本轮专用PostgreSQL后，已缓存页面仍因查询数据库而超时；失败证据在服务端 `.local/blog-tests/5c94d17fcd88/`。
- 最终正常 Maven 打包通过：`./mvnw -q -pl backend-app -am -Dmaven.test.skip=true -Dblog.assets.directory=<资源目录> package`，没有跳过Spotless/Checkstyle；这是main与资源打包验证，不冒充全量测试。
- 全新隔离target执行 `./mvnw -q -pl blog -am test`：376项，375通过、1项真实Redis默认门控跳过，0失败/错误。该Redis用例另在本轮专用Redis中显式运行；相关适配/集成3项通过。
- 真实Java/专用PG/Redis/S3与浏览器：9组通过，停止Vite后的Caddy7项通过，保存18张截图；保留发布、更新、撤回、预览、SEO及阅读交互。
- **关键实测：暂停本轮专用PostgreSQL，缓存页面仍返回HTTP200/HIT和完整正文。** `cache-no-database-report.json` 保存该结果。测试finally恢复自己暂停的数据库，不操作日常库。
- 原缓存未命中与Redis暂停/恢复验证继续通过；应用运行仍只有Java/Caddy，没有博客Node或Java子进程。
- 服务端相关脚本/部署/文档检查测试18项通过；验收脚本语法、文档本地链接和两仓库diff --check通过。

最终运行命令（服务端根目录）：

```bash
python3 scripts/test_blog.py \
  --client-root /Users/donts/Desktop/DontsKb \
  --jar /Users/donts/Desktop/DontsKb-server/.local/blog-builds/cache-clear-01/backend-app/target/donts-backend.jar \
  --caddy
```

证据目录：`/Users/donts/Desktop/DontsKb-server/.local/blog-tests/ef6d93f65554/`。

包含 `cache-no-database-report.json`、`browser-report.json`、`caddy-report.json`、`cache-outage-report.json`、`runtime-report.json` 和截图。运行使用新建专用资源、随机端口与显式TEST_DATABASE_URL，验证完只清理本轮资源。

未修改业务JSON API、生成类型、Agent、模型/E2B/Tavily配置或.env；未提交、推送、合并、部署。没有生产压力基准或多实例验收；浏览器移动视口不代表物理手机。
