package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 指向知识库正式文章及其观察修订的引用。
 *
 * @param documentId 知识文档标识
 * @param revision 关联时的文档修订号（0 表示尚未读取具体修订）
 */
public record DocumentRef(String documentId, long revision) implements WorkRef {
  public DocumentRef {
    if (documentId == null || documentId.isBlank() || revision < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    documentId = documentId.strip();
  }

  @Override
  public String refType() {
    return WorkRefType.DOCUMENT.getCode();
  }

  @Override
  public String objectKey() {
    return documentId + ":r" + revision;
  }

  @Override
  public WorkRefType type() {
    return WorkRefType.DOCUMENT;
  }
}
