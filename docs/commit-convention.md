# Git 提交规范

[首页](../README.md) / [文档中心](README.md) / 开发、测试与运维

DontsApp 的新提交统一采用 Conventional Commits 类型前缀与中文说明。历史提交保持原样，不重写。

## 首行格式

```text
<type>(<scope>): <中文摘要>
```

`scope` 可省略。破坏性变更在类型或 `scope` 后添加 `!`：

```text
feat(api)!: 调整文档变更请求结构
```

首行不超过 72 个字符。摘要至少包含一个中文字符，使用「增加、修复、调整、统一、移除」等动词直接说明最终结果，结尾不加句号或感叹号。

## 类型

| type | 使用场景 |
| --- | --- |
| `feat` | 新增用户可见能力 |
| `fix` | 修复缺陷 |
| `refactor` | 调整内部结构，不改变外部行为 |
| `perf` | 性能优化 |
| `docs` | 仅修改文档 |
| `test` | 仅修改测试或测试辅助 |
| `build` | 构建、依赖、镜像与产物配置 |
| `ci` | CI/CD 工作流 |
| `chore` | 其他仓库维护（如版本发布） |
| `revert` | 回退已有提交 |

可以准确归类为功能、修复或重构的提交，不要用 `chore` 笼统代替。

## Scope

`scope` 表示本次改动的主要边界，使用小写字母、数字与连字符，优先复用仓库已有名称：

```text
web backend api flutter client editor editor-host ui agent captures blog
auth assets search settings cli sdk extension brand ops deploy repo deps
```

改动横跨多个模块且没有单一主边界时可省略 `scope`。新增 `scope` 应对应长期稳定的模块或职责，不使用临时分支名、任务号或文件名。

## 提交内容

一次提交表达一个清晰意图，并可独立理解与回退。同一行为所需的测试、数据库迁移、OpenAPI 生成产物与专题文档应随实现一并提交，不为凑类型机械拆分。

需要补充背景时，首行后空一行写正文，说明变更动机、最终行为或边界限制，不逐行复述文件增删。关联单号放在末尾：

```text
feat(agent): 支持使用 Markdown 片段生成内容提案

由应用负责内容转换与新区块身份分配，模型无需手工构造完整编辑器节点树。

Refs: #123
```

破坏性变更正文使用英文标识加中文说明，便于发布工具解析：

```text
feat(api)!: 调整文档变更请求结构

BREAKING CHANGE: 客户端必须直接提交 edits 对象，不再接受 requestJson 字符串。
```

## 示例

推荐：

```text
fix(web): 修复文章切换时工具栏闪烁
feat(editor): 支持表格单元格背景色
refactor(agent): 统一工具失败的恢复信息
docs(repo): 重构全仓文档中心与专题索引
build(deps): 升级 Tiptap 至 3.31.3
ci(deploy): 缓存 pnpm 下载和构建产物
```

避免：

```text
fix bug
更新代码
feat: 完成剩余修改
chore: changes
修复若干问题
```

## 本地 Hook

仓库提供版本化的 `commit-msg` hook（脚本位于 `scripts/validate-commit-message.mjs`）。新克隆或新工作树执行一次即可启用：

```bash
git config core.hooksPath .githooks
```

hook 会校验首行格式并输出中文提示。Git 自动生成的 merge、revert 以及 `fixup!`、`squash!` 提交不受阻断；`--no-verify` 虽可绕过本地检查，提交者与编码代理仍应遵守上述约定。
