package com.donts.backend.knowledge.application.document;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.Locale;
import java.util.UUID;

/**
 * 创建正文、父子关系及幂等回执的单次输入，归属只来自服务端认证。
 *
 * @param title       标题，空值和首尾空白归一化为空标题
 * @param content     已校验的版本化正文
 * @param operationId 可选的客户端创建 UUID，同一账号重试必须复用
 * @param parentId    可选的归属父文档 UUID，null 表示根节点
 * @param position    可选的同级位置，null 表示追加末尾
 */
public record CreateDocumentCommand(
    String title, DocumentContent content, String operationId, String parentId, Integer position) {
  public CreateDocumentCommand {
    title = title == null ? "" : title.strip();
    operationId = normalizedId(operationId);
    parentId = normalizedId(parentId);
    if (content == null || (position != null && position < 0)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static String normalizedId(String value) {
    if (value == null) {
      return null;
    }
    try {
      if (value.length() != 36 || !UUID.fromString(value).toString().equalsIgnoreCase(value)) {
        throw new IllegalArgumentException("Invalid UUID");
      }
      return value.toLowerCase(Locale.ROOT);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
