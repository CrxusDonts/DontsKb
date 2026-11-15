package com.donts.backend.knowledge.infrastructure.persistence.creation;

import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class CreationRow {
  /**
   * 归属账号与创建操作共同标识回执。
   */
  private String ownerId;

  /**
   * 客户端重试复用的 UUID。
   */
  private String operationId;

  /**
   * 稳定编码后的输入摘要，禁止不同输入复用操作标识。
   */
  private String requestHash;

  /**
   * 首次创建的归属文档主键。
   */
  private String documentId;

  /**
   * 不可变创建快照 JSON，不读取之后的当前正文代替。
   */
  private String receiptJson;
}
