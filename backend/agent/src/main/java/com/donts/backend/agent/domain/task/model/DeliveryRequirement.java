package com.donts.backend.agent.domain.task.model;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import java.util.List;

/**
 * 绑定到具体任务与目标修订的交付要求族；每种要求自行识别能够满足自己的权威证据，避免收口规则散落。
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "kind")
@JsonSubTypes({
  @JsonSubTypes.Type(value = AnswerRequirement.class, name = "answer"),
  @JsonSubTypes.Type(value = OutputRequirement.class, name = "output"),
  @JsonSubTypes.Type(value = EditRequirement.class, name = "document_edit"),
  @JsonSubTypes.Type(value = CreateDocumentRequirement.class, name = "document_create"),
  @JsonSubTypes.Type(value = CaptureRequirement.class, name = "capture_note"),
  @JsonSubTypes.Type(value = ActionRequirement.class, name = "mcp_action"),
  @JsonSubTypes.Type(value = SystemActionRequirement.class, name = "system_action")
})
public sealed interface DeliveryRequirement
    permits AnswerRequirement,
        OutputRequirement,
        EditRequirement,
        CreateDocumentRequirement,
        CaptureRequirement,
        ActionRequirement,
        SystemActionRequirement {
  /**
   * 返回稳定交付项标识；目标被引导进入新修订后会分配新标识，防止旧回执冒充新目标交付。
   *
   * @return 交付项稳定标识
   */
  String deliveryId();

  /**
   * 返回所属目标修订号。
   *
   * @return 正整数目标修订号
   */
  long goalRevision();

  /**
   * 返回面向用户展示的交付项名称。
   *
   * @return 交付项名称
   */
  String label();

  /**
   * 指示该交付项是否为本轮目标的必选交付项。
   *
   * @return 必选时返回 true
   */
  boolean required();

  /**
   * 返回该要求对应的强类型交付类别枚举。
   *
   * @return 交付类别枚举
   */
  DeliveryKind deliveryKind();

  /**
   * 基于本轮收集到的权威证据列表评估该交付项的当前状态。
   *
   * @param evidence 服务端重建的权威证据集合
   * @return 本项交付的评估结果
   */
  DeliveryItem evaluate(List<DeliveryEvidence> evidence);
}
