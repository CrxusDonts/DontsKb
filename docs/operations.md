# Java 后端运行与客户端交付边界

[文档导航](README.md) · [客户端与后端边界](client-backend-boundary.md)

## 唯一后端与数据服务

唯一业务服务位于同级 DontsKb-server。开发中间件由该仓库 scripts/dev.py up 管理，Java 应用通过 scripts/dev.py run 或 workspace.py 启动。Java Dockerfile 消费已验证的 backend-app/target/donts-backend.jar；PostgreSQL、Redis、S3、Flyway 与会话配置均由服务端管理。

本仓库旧 Node API、迁移容器、运维镜像、备份/恢复/资源清理器及 SSH 自动部署已退役。不用旧 .env、旧库或附件目录启动新系统，也不自动迁移或删除它们。

## 客户端镜像与显式 Java 上游

根 compose.yaml 仅包含 Web 与 Astro reader，项目名 dontskb-java-clients 不复用旧生产栈。先确保独立 Java API、数据库、Redis 和私有 S3 已按服务端规范运行，并配置实际网页 origin 与 S3 CORS。JAVA_API_UPSTREAM 是容器可达的 host:port，不含凭据；不要将容器内的 localhost 当作宿主机。

```sh
JAVA_API_UPSTREAM=java-api.internal:8080 APP_ORIGIN=https://kb.example.com docker compose --env-file /dev/null config --quiet
# 实际构建和启动只在单独获得目标环境交付授权后执行。
```

Web 默认仅绑定宿主回环 8081。/api 和 /health 转发 Java；/blog、/blog-preview、/_astro 转发 reader，去除应用 Authorization/Cookie。SSE 使用即时刷新代理与 authenticated fetch，应用凭据不进入 URL。域名、TLS、回源及 Java 的容器网络应按实际目标环境配置；本轮没有远程配置或生产交付。

<a id="authentication-lifecycle"></a>
## 认证生命周期

Java 认证为用户名与有限期 opaque Bearer，最长十二小时、设备可撤销，没有 JWT refresh 或 Cookie 授权。Web 使用现有 origin 绑定的 localStorage opaque 会话，原生壳使用其安全存储，CLI 和扩展保留各自存储及 java-v1 命名空间，不认领旧凭据。设备授权只在 URL 传短期确认码，不传长凭据。过期后重新登录/授权，不能回退旧服务。

## 健康与真实验证

/health/ready 检查 Java/数据库/Redis，不证明 S3 或模型可用；/health/liveness 只看进程活性。验证还需实际登录、正文 CAS/历史、私有上传下载及对应业务流程。客户端默认 verify workflow 不自动部署；tag 发行也不能替代服务器部署与公网核验。

## 联合备份与空目标恢复

权威工具位于服务端 scripts/ops/maintenance.py，规则见该仓库 docs/operations.md：停止全部写入与对象清理、联合保存 PostgreSQL 与完整 S3 字节；恢复只接受全新空数据库和空私有桶，成功后再启动正式 JAR 做 Flyway 校验/迁移。工具只消费显式 BACKEND_* 环境，不自动读取客户端 .env，不清库、不覆盖已有对象，也不会替操作者停止写进程。

不要使用本仓库已退役的 backup.mjs/restore.mjs 或清理器处理 Java 数据。Redis 会话不随归档恢复；恢复后重新登录。失败目标留待核查，不擅自清理或覆盖重试。没有获得数据操作授权时，只查看文档和验证脚本，不能执行备份停写、恢复或删除。

<a id="external-postgresql"></a>
## 外部 PostgreSQL

连接与 SSL 配置以 Java 服务端文档为准，数据库角色、迁移权限与对象桶由目标环境管理员预先配置。没有自动将旧 Node DATABASE_URL 或旧卷交给 Java 的兼容模式。

APP_ORIGIN 为实际 Web origin；BLOG_ORIGIN 默认与它相同，可显式配置独立公开博客 origin。APP_ORIGINS 默认 APP_ORIGIN，使用原生预览时应列出明确的受信 origin，不使用通配符，不放松 iframe CSP 或消息来源检查。
