package com.donts.backend.knowledge.api.draft;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.List;

/**
 * 已验证原生候选或诊断，两者互斥；没有写入或批准副作用。
 */
public record DraftResult(
    DocumentContent content, List<DraftIssue> issues, List<MarkdownWarning> warnings) {
  public DraftResult {
    issues = List.copyOf(issues);
    warnings = List.copyOf(warnings);
  }
}
