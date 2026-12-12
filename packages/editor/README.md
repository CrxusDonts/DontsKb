# 编辑器核心与内容契约（`@dontskb/editor`）

[项目首页](../../README.md) · [文档中心](../../docs/README.md) · [正文内容契约](../../docs/content-contracts.md) · [文档变更 API](../../docs/content-changes-api.md)

> DontsApp 跨端共享的 Tiptap 3 正文核心包。Web 工作区、原生编辑器宿主和公开博客前端共同依赖它，以保证同一篇文档在不同端上的块结构、校验规则、Markdown 转换结果和检索投影完全一致。

## 常用命令

在仓库根目录执行：

```bash
corepack pnpm --filter @dontskb/editor build
corepack pnpm --filter @dontskb/editor check
corepack pnpm --filter @dontskb/editor test
```

## 导出入口与基本用法

| 导出路径 | 主要能力 |
| --- | --- |
| `@dontskb/editor` | 扩展工厂（`createContentExtensions`、`createEditorExtensions`）、自定义块（`Callout`、`Columns`/`Column`、`Diagram`、`HtmlEmbed`、`AssetImage`、`Attachment`、`InternalLink`、`BlockTarget`）、版本化校验（`parseVersionedDocument`、`validateDocumentContent`）、块级变更引擎（`applyContentOperations`、`summarizeContentChanges`、`buildImageReplacement`、`buildDiagramReplacement`）、`blockId` 修复与投影函数（`extractPlainText`、`extractSearchBlocks`、`extractInternalDocumentLinks`、`extractAssetReferences`） |
| `@dontskb/editor/markdown` | Markdown 双向编解码（`fromMarkdown`、`toMarkdown` 及转换告警 `ConversionWarning`） |
| `@dontskb/editor/rich-blocks` | 富文本块与代码块结构定义 |
| `@dontskb/editor/browser/*` | 跨端复用的浏览器渲染辅助与基础样式（含 `browser/rich-blocks.css`） |

```ts
import {
  CURRENT_CONTENT_SCHEMA_VERSION,
  createEmptyDocument,
  parseVersionedDocument,
  toMarkdown,
} from '@dontskb/editor';

const doc = createEmptyDocument();
const validated = parseVersionedDocument({
  schemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
  editor: doc,
});
const { markdown } = toMarkdown(validated.editor);
```

## 核心约定与边界

- 权威存储格式：正文始终以带稳定 `blockId` 的版本化 Tiptap JSON（当前 `schemaVersion: 4`）为权威格式；Markdown 只负责导入导出和检索投影，不替代正文原数据。
- 严格校验不静默吞错：节点属性、安全链接（`normalizeSafeLink`）、表格结构、分栏比例和块操作全部经过 Zod 与领域规则校验，不合法的数据会立即抛错。
- 公开博客共享样式中立：`src/browser/rich-blocks.css` 与浏览器渲染模块会被 `backend/blog/frontend` 直接引入。本包保持样式中立，工作区的 Native 液态玻璃定制统一写在 `apps/web` 和 `apps/editor-host` 侧。
- 无网络与鉴权依赖：本包不依赖 `@dontskb/api-client` 或任何后端传输代码，可以在浏览器、Node.js 和原生离线沙箱中独立运行。

## 相关文档

- [正文内容契约](../../docs/content-contracts.md)
- [文档变更 API](../../docs/content-changes-api.md)
- [媒体操作协议](../../docs/media-operations.md)
- [原生编辑器宿主](../../apps/editor-host/README.md)
