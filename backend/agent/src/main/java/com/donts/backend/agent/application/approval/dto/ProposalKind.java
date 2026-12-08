package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 不可变用户审批提案的业务类型。
 */
@Getter
@RequiredArgsConstructor
public enum ProposalKind {
  /**
   * 新建知识页面。
   */
  DOCUMENT_CREATE("document_create", "新建知识页面"),
  /**
   * 修改知识页面。
   */
  DOCUMENT_EDIT("document_edit", "修改知识页面"),
  /**
   * 新建收集条目。
   */
  CAPTURE_NOTE("capture_note", "新建收集条目"),
  /**
   * 外部服务操作。
   */
  MCP_ACTION("mcp_action", "外部服务操作"),

  /**
   * 向用户确认。
   */
  USER_INPUT("user_input", "向用户确认"),
  /** 用户确认连接和业务资源权限。 */
  MCP_ACCESS("mcp_access", "批准连接访问"),
  /**
   * 通用系统操作。
   */
  SYSTEM_ACTION("system_action", "系统操作");

  /**
   * 持久化与公开协议沿用的稳定编码。
   */
  private final String code;

  /**
   * 提案类型的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为提案类型枚举。
   *
   * @param code 提案类型编码
   * @return 对应的提案类型
   */
  public static ProposalKind fromCode(String code) {
    for (ProposalKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
