# 博客 Redis HTML 缓存实施计划

> 使用 writing-plans、test-driven-development 技能；按用户已授权的 Terra 并行方式实施，不提交、不部署。

**目标：** 复用 Redis/Redisson，为公开博客增加最多 20 页完整 HTML 的 LRU；命中跳过正文读取与模板执行。

**架构：** 现有公开服务增加单条数据库轻量版本戳查询，只读取指针/修订。GET 页面过滤器先验证当前公开状态与版本，再读独立 Redis RMapCache；未命中走现有 MVC，只有成功完整 HTML 写入。公开内容、站点、文章修订变化使版本键失效；旧条目受 LRU 和 10 分钟 TTL 回收。无数据库迁移、发布构建或 Redis 全局策略修改。

## 约束与接口

- Redis 端口使用现有 RedissonClient，独立 map `dontskb:blog:html:v1`，最大20条、LRU、单页UTF-8最大1MiB；超大页面正常返回但不缓存。
- 公开 GET 的首页、文章、列表、标签、归档和关于页可缓存。预览、搜索、JSON/XML、静态资源、错误响应、非GET不缓存。
- `BlogPageCache.get(String)` 返回 Optional<String>，`put(String,String)` 写完整HTML；Redis故障降级原渲染，不返回旧版本。
- `PublicBlogService.publicPageStamp(String,String)` 基于既有公开语义，未发布/撤回返回 NOT_FOUND；不读取/反序列化快照。
- 戳包含站点公开指针/修订与该作者所有文章修订总和；利用当前无物理删除、修订单调递增约束，避免仅 max/count 的碰撞。私有草稿变化保守使缓存失效，但不输出私有数据。
- 键同时区分规范化路径、分页、公开origin和模板/资源版本；不把应用凭据、Cookie、私有预览或HTML放进日志。
- 保留 no-store、nosniff、SEO、HTTP状态、预览origin/window/nonce与撤回授权。检查后发生的在途并发撤回沿普通HTTP请求边界，不承诺跨事务线性化。
- 保存两仓库现有并行修改、工作树和本地产物；测试只用自建专用PG/Redis/S3及显式TEST_DATABASE_URL，不动Agent、凭据或生产环境。

## 步骤

- [x] Redis代理先红测，再完成有界LRU适配；专用真实Redis覆盖21页淘汰、触摸更新、TTL、UTF-8上限及会话隔离。
- [x] 数据代理先红测，再完成轻量戳查询与公开服务边界；根代理真实PG验证更新、撤回及列表的戳变化。
- [x] 根代理先通过实际HTTP测试证明缓存缺口，再接入页面过滤器、规范化键与成功响应捕获；测试命中跳过渲染、分页隔离、版本变化、Redis故障、预览/错误/超大页面排除。
- [x] 构建独立JAR并使用原专用验收入口运行真实Java/PG/Redis/S3与浏览器；新增MISS/HIT、发布/更新/撤回失效和完整正文验证，保存截图与实际结果。
- [x] 独立复核，更新文档与报告，执行相关Java/资源/代理测试、文档链接和两仓库diff --check；准确报告全量检查的无关失败。不提交、不部署。
