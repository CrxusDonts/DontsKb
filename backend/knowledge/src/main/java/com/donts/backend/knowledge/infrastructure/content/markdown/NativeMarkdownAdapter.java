package com.donts.backend.knowledge.infrastructure.content.markdown;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.api.edit.MarkdownWarningCode;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import java.util.List;
import java.util.Map;
import org.commonmark.Extension;
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension;
import org.commonmark.ext.gfm.tables.TablesExtension;
import org.commonmark.ext.task.list.items.TaskListItemsExtension;
import org.commonmark.parser.IncludeSourceSpans;
import org.commonmark.parser.Parser;
import org.commonmark.renderer.markdown.MarkdownRenderer;

/**
 * 原生 Markdown 交换入口，共享 CommonMark 配置与一致的损失告警。
 */
final class NativeMarkdownAdapter {
  /**
   * 私有资源交换链接的统一协议前缀。
   */
  static final String ASSET_PREFIX = "asset:";

  /**
   * 官方同版本扩展，解析和渲染使用同一组能力。
   */
  private static final List<Extension> EXTENSIONS =
      List.of(
          StrikethroughExtension.create(),
          TablesExtension.create(),
          TaskListItemsExtension.create());

  /**
   * 库本身启用解析栈保护，不捕获栈溢出当作正常控制流。
   */
  static final Parser PARSER =
      Parser.builder()
          .extensions(EXTENSIONS)
          .includeSourceSpans(IncludeSourceSpans.BLOCKS_AND_INLINES)
          .maxOpenBlockParsers(100)
          .maxInlineNesting(100)
          .build();

  /**
   * 所有语法转义、表格和任务标记由官方渲染器生成。
   */
  static final MarkdownRenderer RENDERER =
      MarkdownRenderer.builder().extensions(EXTENSIONS).build();

  /**
   * Markdown 无法表示的原生格式使用固定告警，不输出来源片段。
   */
  private static final MarkdownWarning LOSS = MarkdownWarningCode.LOSSY_FORMAT.toWarning();

  static void loss(Map<String, MarkdownWarning> warnings) {
    warnings.putIfAbsent(LOSS.code(), LOSS);
  }

  MarkdownImportPlan prepare(String source) {
    return NativeMarkdownImport.prepare(source);
  }

  MarkdownExportResult render(EditorNode editor) {
    return NativeMarkdownExport.render(editor);
  }
}
