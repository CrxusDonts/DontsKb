# 七模块收敛验证

日期：2026-11-07；后端目录DontsKb-server，基线8f3ba7c。验证时变更尚未提交；现按用户要求提交后端仓库，未推送或部署。客户端既有迁移及其验收脚本留在原工作区，本次不提交客户端仓库。

## 范围

十一Maven子模块收敛为common、identity、asset、knowledge、capture、blog、backend-app。错误类型归common.error，偏好归identity，搜索归app，博客归blog，导入导出归knowledge。HTTP/OpenAPI、迁移SQL和业务逻辑保持原有语义。

## 当前执行证据

- 拓扑测试先在旧十一模块上失败，迁移后通过；保留架构测试对公开API、纯领域、错误包和搜索编排的依赖约束。
- `./mvnw -B -ntp clean spotless:apply verify -Pintegration`：BUILD
  SUCCESS；360项快速测试及18组70项真实IT全部通过（0失败、0错误、0跳过）。真实链路使用本次专用Testcontainers
  PostgreSQL、Redis和S3，包含正式Dockerfile启动、偏好、全局搜索、收集、博客公开快照与媒体、导入导出、内容操作和事务回滚。
- `python3 -m unittest discover -s scripts/tests`：21项通过。
- `python3 scripts/test_client.py --client-root /Users/donts/Desktop/DontsKb --skip-blog-build`：已通过26项检查；证据位于忽略目录
  `.local/client-tests/f4eb21d7c185/browser-report.json`。复用现有博客前端构建，客户端产品代码与公开契约均未改动。

`python3 scripts/check_docs.py`：74份Markdown、0处失效本地链接；`git diff --check`通过。独立复核、产物审计与目录清理证据如下。

## 客户端验收时序修复

首次与复现运行均在登录HTTP200后，于Playwright读取login.json时报响应体随全页跳转消失。修正现有客户端
`apps/web/scripts/java-acceptance.mjs`：跳转前注册真实鉴权请求观察，使用浏览器实际发出的Bearer请求供后续API断言；不额外登录，不拦截或伪造响应，不记录凭据。现有登录状态和工作区可见性断言保留。
`node --check`通过，修复后完整26项验收通过。此处是唯一客户端变更，其他已有迁移修改未覆盖。

## 源码与目录审计

- 独立只读复核覆盖基线490个Java文件；无本次引入的运行逻辑缺陷。复核指出的偏好专题归属和编码规范中的旧core描述均已同步。
- 89个迁移Java文件在包名、导入排序与空白归一化后业务体一致；90项迁移清单（含blog POM）目标全部存在。
-
最终JAR含common、identity、asset、knowledge、capture、blog六个本项目依赖库；app及这些库无core/settings/search/publishing/exchange旧顶层命名空间，无退休工程Jar。
-
已清理107个迁移后空源码目录；随后按用户要求核实并清理五个旧模块中仅存的target构建产物，共180个生成文件；publishing、exchange、settings、search、platform-core目录已全部移除。不操作已有数据、容器或卷。
- OpenAPI与全部数据库迁移相对8f3ba7c无差异。
