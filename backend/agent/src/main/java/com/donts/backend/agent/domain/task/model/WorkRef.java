package com.donts.backend.agent.domain.task.model;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;

/**
 * 会话与任务间传递的封闭工作对象引用族；每种变体只携带服务端打开该对象所需的精确身份与版本，不自带读取权限。
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "refType")
@JsonSubTypes({
  @JsonSubTypes.Type(value = MaterialRef.class, name = "material"),
  @JsonSubTypes.Type(value = DocumentRef.class, name = "document"),
  @JsonSubTypes.Type(value = CaptureRef.class, name = "capture"),
  @JsonSubTypes.Type(value = OutputRef.class, name = "output"),
  @JsonSubTypes.Type(value = ProposalRef.class, name = "proposal"),
  @JsonSubTypes.Type(value = TaskRef.class, name = "task")
})
public sealed interface WorkRef
    permits MaterialRef, DocumentRef, CaptureRef, OutputRef, ProposalRef, TaskRef {
  /**
   * 返回稳定对象类型编码（material | document | capture | output | proposal | task）。
   *
   * @return 稳定类型编码
   */
  String refType();

  /**
   * 返回同一会话内同类型去重与索引使用的稳定对象键。
   *
   * @return 稳定对象键
   */
  String objectKey();

  /**
   * 返回该引用类型对应的枚举值。
   *
   * @return 引用类型枚举
   */
  WorkRefType type();
}
