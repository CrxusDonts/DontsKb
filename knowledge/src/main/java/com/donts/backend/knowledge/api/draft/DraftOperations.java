package com.donts.backend.knowledge.api.draft;

import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.util.List;

/**
 * 适配后的原生操作或可定位问题，不包含业务写入。
 */
public record DraftOperations(
    List<ContentEditOperation> operations,
    List<DraftIssue> issues,
    List<MarkdownWarning> warnings) {
  public DraftOperations(List<ContentEditOperation> operations, List<DraftIssue> issues) {
    this(operations, issues, List.of());
  }

  public DraftOperations {
    operations = List.copyOf(operations);
    issues = List.copyOf(issues);
    warnings = List.copyOf(warnings);
  }
}
