# SDK 独立 API 验证

先构建 API 和 SDK，显式指定**已有专用测试** PostgreSQL Docker 容器。runner 只接受名称含独立 `test` 片段、数据库角色含 `test`、PostgreSQL 端口绑定 `127.0.0.1` 的容器；不会读取根 `.env` 或连接日常数据库。

```bash
corepack pnpm --filter @dontskb/api build
corepack pnpm --filter @dontskb/sdk build
SDK_TEST_POSTGRES_CONTAINER=<专用测试容器名> node packages/sdk/tests/integration/runner.mjs
```

每次创建随机 `dontskb_sdk_test_*` 数据库、随机端口 API、新账号和独立 local 附件目录。容器凭据仅从 Docker inspect 读入内存；自动化账号密码由随机数生成，通过进程环境传给 bootstrap。临时目录权限为 0700，凭据及诊断文件为 0600，控制台只输出不含凭据的验收证据。新数据库和附件在结束后保留以供诊断；runner 仅停止自己启动的 API，不删除或重置数据库、容器和用户附件。

真实公开 API 闭环覆盖：登录 → 创建正文 → 搜索 → 读取块 → local 图片上传 → 替换现有段落与图片预览 → 丢弃一次已经成功提交的 HTTP 响应 → 原 envelope 自动重试与新 SDK 实例重新登录后从文件恢复重放 → 最终 revision 为 2、仅一份变更回执、三份策略要求的历史快照（创建 initial/revision 1、before-change/revision 1 和 change/revision 2）。数据库只读核验用于确认持久化副作用没有重复。

上述 local 命令不覆盖 S3。使用以下命令运行真实 MinIO 验证：

```bash
SDK_TEST_POSTGRES_CONTAINER=<专用测试容器名> node packages/sdk/tests/integration/s3-runner.mjs
```

S3 runner 创建独立随机端口、随机凭据的临时 MinIO 容器与 Bucket，以私有 JSON 将存储配置传给同一个 API runner。结束后只删除自己创建的 tmpfs MinIO 容器，保留随机测试数据库及私有诊断目录。验证条件 PUT 成功响应丢失后同一 grant 重试、412 后安全完成、上传完成/下载字节一致、对象请求不携带应用凭据，以及图表 preview 上传失败后复用已成功的 source。

两个专项均不覆盖 Web 本地草稿、浏览器及中文输入法。
