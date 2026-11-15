# 旧 DontsKb 生产退役记录

[部署说明](../production-deployment.md)

2026-11-15 用户明确确认立即清空旧库并删除旧容器，接受知识库和博客停站；保留 S3、宿主附件/证书/配置/备份目录及全部 Docker 卷，不触碰其他项目。

## 已执行与核验

- 本地原样导出与 Java 转换包共28项文件校验通过，转换包中的20篇正常文章及6个正文附件完整。停写前线上20篇正常文章和全部13条附件元数据仍与原始导出一致。
- 核实数据库为 `dontskb`、连接角色为 `dontskb`，公开 schema 52张旧业务表与 drizzle 迁移表均具备删除权限。
- 停止旧 api、blog、web、caddy 四个容器后，在数据库事务中锁定全部53张表，再次核对文章/附件指纹，删除这份明确清单及空 drizzle schema。数据库和 public schema 保留，未删除数据库角色或扩展。
- 删除 `dontskb-production-api-1`、`dontskb-production-blog-1`、`dontskb-production-web-1`、`dontskb-production-caddy-1`；没有使用 `docker rm -v`、Compose down、卷清理或全局 prune。
- 另启本次专用只读连接独立核验：`database=dontskb`，`application_tables=0`，`drizzle_schemas=0`。核验完成后删除本次维护容器及临时凭据文件。
- 所有原有 Docker 卷和绑定目录仍在，其他容器未被删除；S3 操作次数为0。旧镜像、网络、宿主文件没有随容器删除。

远端执行回执：`/home/ubuntu/dontskb/private-config/retirement-9eb86a899c00.json`。旧容器运行配置独立保存在同目录受限文件，权限600，包含秘密配置，不进入 Git、报告正文或本地日志。

本地不含凭据的证据：`.local/production-pipeline/retirement-result.json`、`retirement-independent-verification.json`。原始文章备份与转换 SQL 位于客户端同级 `DontsKb-exports/prod-articles-20261115-121358/`，未删除或改写。

## 当前状态

旧站已经下线。Java 尚未部署、文章尚未导入正式 Java 库、AUTO_DEPLOY 仍关闭；数据库 V1 归并也尚未在本轮执行。后续需初始化空库、创建 owner、导入转换结果、部署 Java/Web 并重建公网 HTTPS 入口。原有证书目录保留，但已没有旧入口容器运行。
