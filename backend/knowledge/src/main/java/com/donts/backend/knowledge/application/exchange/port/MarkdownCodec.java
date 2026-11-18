package com.donts.backend.knowledge.application.exchange.port;

import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * 转换 Markdown 与正文结构；调用此接口不会访问网络或写入存储。
 */
public interface MarkdownCodec {
  MarkdownImportPlan prepare(String markdown);

  default MarkdownImportResult parse(String markdown) {
    return prepare(markdown).resolve(List.of());
  }

  MarkdownExportResult render(DocumentContent content);
}
