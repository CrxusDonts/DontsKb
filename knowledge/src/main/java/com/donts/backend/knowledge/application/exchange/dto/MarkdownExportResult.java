package com.donts.backend.knowledge.application.exchange.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.util.List;

/**
 * Markdown交换文本，不包含文档定位和编辑修订。
 *
 * @param markdown 由成熟语法库渲染的Markdown文本
 * @param warnings 无法无损表达的内容说明
 */
public record MarkdownExportResult(String markdown, List<MarkdownWarning> warnings) {
  public MarkdownExportResult {
    warnings = List.copyOf(warnings);
  }
}
