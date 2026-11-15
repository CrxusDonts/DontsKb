package com.donts.backend.agent.application.content.artifact.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.util.List;

/**
 * @param source   完整原始源码，保存时不重写
 * @param pages    图源解码后的全部页面，HTML/Mermaid为空
 * @param warnings 真实校验限制，不声称运行正确
 */
public record ValidatedSource(
    String source, List<SourcePage> pages, List<MarkdownWarning> warnings) {
  public ValidatedSource {
    pages = List.copyOf(pages);
    warnings = List.copyOf(warnings);
  }

  @Override
  public String toString() {
    return "ValidatedSource[source=REDACTED, pages="
        + pages.size()
        + ", warnings="
        + warnings
        + "]";
  }
}
