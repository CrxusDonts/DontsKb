package com.donts.backend.knowledge.infrastructure.content.markdown;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import org.springframework.stereotype.Component;

/**
 * Markdown 交换入口，直接适配唯一的原生编辑器正文。
 */
@Component
public class CommonMarkMarkdownCodec implements MarkdownCodec {
  /**
   * 原生编辑器的纯 AST 适配，不访问外部资源。
   */
  private final NativeMarkdownAdapter nativeAdapter = new NativeMarkdownAdapter();

  @Override
  public MarkdownImportPlan prepare(String markdown) {
    return nativeAdapter.prepare(markdown);
  }

  @Override
  public MarkdownExportResult render(DocumentContent content) {
    if (content == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return nativeAdapter.render(content.editor());
  }
}
