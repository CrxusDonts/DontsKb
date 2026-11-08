package com.donts.backend.knowledge.application.exchange.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * 尚未持久化的导入预览，确认后复用文档创建或保存接口。
 *
 * @param content  已通过领域校验的当前版本正文；资源归属在确认写入时验证
 * @param warnings 转换中需要用户核对的告警
 */
public record MarkdownImportResult(DocumentContent content, List<MarkdownWarning> warnings) {
  public MarkdownImportResult {
    warnings = List.copyOf(warnings);
  }
}
