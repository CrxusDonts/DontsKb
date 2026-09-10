# Git 提交规范

[返回项目首页](../README.md) · [文档导航](README.md)

DontsKb 的新提交使用 Conventional Commits 类型前缀和中文说明。已有英文提交历史保持不变，不重写。

## 首行格式

```text
<type>(<scope>): <中文摘要>
```

`scope` 可省略。破坏性变更在类型或 scope 后增加 `!`：

```text
feat(api)!: 调整文档变更请求结构
```

首行最多 72 个字符。摘要至少包含一个中文字符，使用“增加、修复、调整、统一、移除”等直接表达最终结果，不使用句号或感叹号结尾。

## 类型

| type | 使用场景 |
| --- | --- |
| `feat` | 新增用户可见能力 |
| `fix` | 修复缺陷 |
| `refactor` | 调整内部结构，不改变用户行为 |
| `perf` | 性能优化 |
| `docs` | 只修改文档 |
| `test` | 只修改测试或测试辅助 |
| `build` | 构建、依赖、镜像和产物配置 |
| `ci` | CI/CD 工作流 |
| `chore` | 其他仓库维护 |
| `revert` | 回退已有提交 |

不要用 `chore` 模糊代替可以准确归类的功能、修复或重构。

## Scope

scope 表示本次修改的主要边界，使用小写字母、数字和连字符。优先使用仓库已有的稳定名称：

```text
web api editor agent auth assets search settings sdk ops repo deps
```

跨越多个模块而没有单一主要边界时可以省略 scope。新增 scope 应对应可长期识别的模块或职责，不使用临时任务名、分支名或文件名。

## 提交内容

一次提交表达一个主要意图，并保持可独立理解和回退。实现同一行为所需的测试、迁移、生成契约和专题文档应随该行为一起提交，不为凑类型机械拆分。

需要解释背景时，在首行后空一行写正文。正文说明为什么改变、最终行为或重要限制，不逐项复述文件操作。关联事项放在末尾：

```text
feat(agent): 支持使用 Markdown 片段生成内容提案

由应用负责内容转换和新区块身份分配，模型无需构造完整编辑器节点树。

Refs: #123
```

破坏性变更使用英文标识和中文说明，以兼容常用发布工具：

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
docs(repo): 补充产品与工程共识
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

仓库提供版本化的 `commit-msg` hook。新克隆或新工作树执行一次：

```bash
git config core.hooksPath .githooks
```

hook 校验首行格式并给出中文错误提示。Git 自动生成的 merge、revert 消息以及 `fixup!`、`squash!` 提交可以正常使用；`--no-verify` 仍可跳过本地检查，因此规范本身仍是提交者和编码代理必须遵守的仓库约定。
