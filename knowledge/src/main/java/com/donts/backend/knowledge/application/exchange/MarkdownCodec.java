package com.donts.backend.knowledge.application.exchange;

import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * Markdown交换边界，权威正文仍为领域结构，不在此接口触发网络或持久化。
 */
public interface MarkdownCodec {
  MarkdownImportPlan prepare(String markdown);

  default MarkdownImportResult parse(String markdown) {
    return prepare(markdown).resolve(List.of());
  }

  MarkdownExportResult render(DocumentContent content);
}
