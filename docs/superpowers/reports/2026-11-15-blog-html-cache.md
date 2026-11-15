# 博客 Redis 完整 HTML 缓存（2026-11-15）

## 交付行为

复用现有 Redis/Redisson 4.8.0，为公开博客增加独立 `RMapCache<String,String>`，全应用最多20页LRU、10分钟TTL，单页UTF-8最大1MiB。缓存保存完整HTML；命中后跳过正文快照查询/反序列化与Thymeleaf执行。没有Redis全局淘汰策略改动、独立缓存后端或新数据库迁移。

每次可缓存请求仍执行一次数据库公开状态与版本戳查询。它只读站点/文章公开指针、修订及该作者所有文章修订总和，不加载snapshot正文。版本变化后旧键不再可命中；旧条目由LRU/TTL回收，不依赖发布后删除Redis成功。当前版本算法依赖已有业务的无文章物理删除、修订单调递增约束；将来新增删除/回退修订时需同步调整。

匿名GET的首页、文章、列表、标签、归档和关于页可缓存。预览、搜索、JSON/XML、静态资源、错误响应、非GET、带Authorization/Cookie的直接请求绕过。超大页面正常返回但不写入缓存。HTTP HTML仍为no-store，公开授权不改；Redis异常回退原MVC渲染，数据库无法确认公开状态时不返回旧缓存。

## 关键文件

服务端类路径位于 `blog/src/main/java/com/donts/backend/blog/`：

- `application/cache/BlogPageCache.java`：HTML缓存端口。
- `infrastructure/cache/RedisBlogPageCache.java`：独立命名空间、StringCodec、LRU/TTL/UTF-8大小限制。每次合格写入重申最大容量，Redis重启或map删除后仍保持20页；不对每次命中增加容量配置往返。
- `interfaces/http/BlogHtmlCacheFilter.java`：规范化路由/分页、先核验版本、完整HTML捕获、HIT/MISS/BYPASS及故障降级。键包含公开origin、模板/资源和页面控制器版本指纹，避免跨软件版本使用旧页面。
- `application/PublicBlogService.java` 与发布仓储/MyBatis：单条轻量版本戳查询及NOT_FOUND边界，未给发布事务添加Redis/异步事件依赖。
- `blog/pom.xml`：显式复用已有Redisson版本；未引入新的Redis客户端。

新增过滤器、版本戳、Redis适配/真实Redis测试。客户端只调整 `apps/web/scripts/blog-java-acceptance.mjs` 的缓存验收；服务端 `scripts/test_blog.py` 增加本轮专用Redis故障与恢复演练。同步两端博客、依赖和测试文档，未改业务JSON API或OpenAPI契约。

## 先失败再修复

- 旧Java JAR在真实HTTP验收中没有MISS头，`null != MISS`失败，证据位于服务端 `.local/blog-tests/3cd605accd6e/`。
- Redis map被删除后，初始实现未重设容量，实际存入21页；补写入容量配置后真实Redis测试通过，session桶保持完整。
- 带凭据请求最初读写了缓存，新增测试先失败；补入口绕过后测试通过。
- 单元测试中的Mockito异常桩重设方式曾导致测试自身抛错，已修复测试桩；没有为此改变生产行为。

## 实际验证结果

| 命令/检查 | 结果 |
| --- | --- |
| `./mvnw -q -pl blog -am test`，全新隔离源码target | 373项：372通过、1默认门控跳过，0失败/错误；blog46、上游327 |
| 专用Redis的适配/集成测试 | 2项通过，包含21页LRU、读取刷新、TTL、UTF-8上限、map删除后容量恢复和session命名空间隔离；上述默认跳过项已显式执行 |
| Web博客与代理Vitest | 8文件、64项通过 |
| Web类型检查、相关Biome与验收脚本语法 | 通过 |
| 服务端启动/部署/工作流/文档检查测试 | 18项通过 |
| 两端文档本地链接、两仓库diff --check | 通过 |
| 真实Java/PG/Redis/S3与Chromium | 9组通过；18张截图 |
| 停止Vite后的真实Caddy代理 | 7项通过，最终HTTP进程仅Java/Caddy，无博客Node、无Java子进程 |
| 暂停本轮专用Redis并恢复 | 故障期间HTTP200、完整HTML、BYPASS；恢复后HIT |

Java全量应用的普通打包在并行Agent的 `ConversationModelSelection.java` 格式检查处失败。未修改或格式化该Agent文件。验收JAR来自私有快照，明确使用 `-Dspotless.check.skip=true -Dmaven.test.skip=true package`；main编译、Checkstyle与资源打包通过，不把它当成全量测试通过。本任务373项定向测试使用正常格式/Checkstyle检查。计数来自全新target，未拿主工作区残留的旧测试XML当作当前结果。

## 最终运行命令与证据

从服务端执行：

```bash
python3 scripts/test_blog.py \
  --client-root /Users/donts/Desktop/DontsKb \
  --jar /Users/donts/Desktop/DontsKb-server/.local/blog-builds/cache-v1-02/backend-app/target/donts-backend.jar \
  --caddy
```

证据：`/Users/donts/Desktop/DontsKb-server/.local/blog-tests/63f77de11c03/`，包含 `browser-report.json`、`caddy-report.json`、`runtime-report.json`、`cache-outage-report.json`、`cache-sample.json` 与18张截图。实际校验首次MISS、重复HIT且全文一致、分页隔离、预览不缓存、发布/更新/撤回版本失效、私有修改不公开，以及原阅读交互与SEO。

本地单次首页样本约61.7ms（首次MISS）与9.2ms（重复HIT）；首次值含模板/缓存初始化，这不是稳态对照、压力测试或生产性能承诺。功能测试另验证命中后页面执行次数不增加。

使用本轮新建专用PG/Redis/S3与显式TEST_DATABASE_URL；Redis暂停/恢复、容器删除仅操作该运行拥有的资源。未覆盖.env、模型/E2B/Tavily配置，未改Agent，未提交、推送、合并或部署。

## 限制

- 每次命中仍有一次数据库版本查询与一次Redis读取，不是零数据库访问；版本查询会聚合当前作者的文章修订，当前未针对大量文章做压测。
- 没有增加分布式锁、预热或冷请求合并；并发冷MISS可各自渲染。20页之外的访问会按LRU置换。
- 旧HTML条目是逻辑失效后由LRU/TTL回收，并非发布时物理清空整个Redis。其他用途、会话键与全局配置保持。
- 已开始且通过公开校验的在途请求沿普通HTTP边界完成，不能撤回已经发送的字节。
- 未在真实低配服务器、物理手机或生产环境压测；移动视口与浏览器自动化不冒充真机或输入法验收。
