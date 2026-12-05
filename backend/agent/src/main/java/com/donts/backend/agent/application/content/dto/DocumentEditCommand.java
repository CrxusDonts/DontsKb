package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import java.util.List;
import lombok.Builder;

/**
 * 无状态局部文档编辑请求命令。
 *
 * @param documentId 目标文档标识
 * @param baseRevision 已读取的正基准修订号
 * @param title 可选新标题
 * @param operations 有序局部编辑原语列表
 * @param draftScope 可选受限文档草稿范围约束
 */
@Builder
public record DocumentEditCommand(
    String documentId,
    long baseRevision,
    String title,
    List<DocumentEditOp> operations,
    DocumentDraftRequest draftScope) {
  public DocumentEditCommand {
    operations = operations == null ? List.of() : List.copyOf(operations);
  }
}
