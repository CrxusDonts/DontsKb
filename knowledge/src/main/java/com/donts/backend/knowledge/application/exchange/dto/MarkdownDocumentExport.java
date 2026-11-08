package com.donts.backend.knowledge.application.exchange.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.util.List;

/**
 * 已校验归属的当前文档 Markdown 导出，不改变正文与修订。
 *
 * @param documentId 读取的文档标识
 * @param title      读取时的文档标题
 * @param revision   读取时的当前修订号
 * @param markdown   转换后的 Markdown 文本
 * @param warnings   需要调用方核对的固定告警，不包含原文片段
 */
public record MarkdownDocumentExport(
    String documentId,
    String title,
    long revision,
    String markdown,
    List<MarkdownWarning> warnings) {
  public MarkdownDocumentExport {
    warnings = List.copyOf(warnings);
  }
}
