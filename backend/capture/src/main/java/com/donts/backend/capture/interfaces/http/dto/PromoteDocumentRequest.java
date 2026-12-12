package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/**
 * 将收集卡片一步转正为知识库正式页面的可选参数请求体。
 */
@Getter
@Setter
public class PromoteDocumentRequest {
  /**
   * 可选客户端幂等操作 UUID；省略时不记录可供客户端重放的回执。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String clientOperationId;

  /**
   * 可选正式文档标题；省略时沿用卡片显示标题。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String title;

  /**
   * 可选知识树父文档 UUID。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String parentId;

  /**
   * 可选兄弟排序位置。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private Integer position;
}
