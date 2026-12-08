package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 任务逐项交付要求的业务类别，与数据库 agent_task_deliveries.kind 约束严格一致。
 */
@Getter
@RequiredArgsConstructor
public enum DeliveryKind {
  /**
   * 面向用户的直接文字答复或总结。
   */
  ANSWER("answer", "会话答复"),

  /**
   * 工作区正式发布的文件产物。
   */
  OUTPUT("output", "工作区产物"),

  /**
   * 正式修改既有知识库文档。
   */
  DOCUMENT_EDIT("document_edit", "文档修改"),

  /**
   * 正式新建知识库文档。
   */
  DOCUMENT_CREATE("document_create", "新建文档"),

  /**
   * 正式写入收集条目。
   */
  CAPTURE_NOTE("capture_note", "收集条目"),

  /**
   * 外部受控连接操作执行。
   */
  MCP_ACTION("mcp_action", "外部操作"),

  /**
   * 通用系统级写操作执行。
   */
  SYSTEM_ACTION("system_action", "系统操作");

  /**
   * 数据库与公开协议沿用的稳定小写编码。
   */
  private final String code;

  /**
   * 交付类别的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析交付类别；未知编码按非法输入拒绝。
   *
   * @param code 交付类别编码
   * @return 对应的交付类别枚举
   */
  public static DeliveryKind fromCode(String code) {
    for (DeliveryKind kind : values()) {
      if (kind.code.equals(code)) {
        return kind;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
