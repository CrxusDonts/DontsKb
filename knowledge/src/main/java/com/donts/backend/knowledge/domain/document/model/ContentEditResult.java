package com.donts.backend.knowledge.domain.document.model;

import java.util.List;

/**
 * 成功编辑的不可变有界确认，不复制整篇正文。
 *
 * @param documentId        文档标识
 * @param operationId       客户端操作UUID
 * @param baseRevision      基准修订
 * @param revision          本次成功的新修订，重放不代表当前最新状态
 * @param resultHash        当次标题与正文摘要
 * @param changedBlockIds   最多200个变化块身份，包含已删除身份
 * @param changedBlockCount 全部变化身份数
 * @param truncated         变化身份是否截断
 * @param replayed          是否读取既有回执
 */
public record ContentEditResult(
    String documentId,
    String operationId,
    long baseRevision,
    long revision,
    String resultHash,
    List<String> changedBlockIds,
    int changedBlockCount,
    boolean truncated,
    boolean replayed) {
  public ContentEditResult {
    changedBlockIds = List.copyOf(changedBlockIds);
  }

  public ContentEditResult replay() {
    return new ContentEditResult(
        documentId,
        operationId,
        baseRevision,
        revision,
        resultHash,
        changedBlockIds,
        changedBlockCount,
        truncated,
        true);
  }
}
