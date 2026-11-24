package com.donts.backend.agent.domain.task.model;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;

/**
 * 用于核实交付要求的权威事实证据族；所有证据必须由服务端从持久化回执、产物或校验结果重建。
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "evidenceType")
@JsonSubTypes({
  @JsonSubTypes.Type(value = AnswerEvidence.class, name = "answer"),
  @JsonSubTypes.Type(value = PublishedOutputEvidence.class, name = "published_output"),
  @JsonSubTypes.Type(value = DraftOutputEvidence.class, name = "draft_output"),
  @JsonSubTypes.Type(value = SavedEditEvidence.class, name = "saved_edit"),
  @JsonSubTypes.Type(value = PreparedEditEvidence.class, name = "prepared_edit"),
  @JsonSubTypes.Type(value = CreatedDocumentEvidence.class, name = "created_document"),
  @JsonSubTypes.Type(value = PreparedDocumentEvidence.class, name = "prepared_document"),
  @JsonSubTypes.Type(value = SavedCaptureEvidence.class, name = "saved_capture"),
  @JsonSubTypes.Type(value = PreparedCaptureEvidence.class, name = "prepared_capture"),
  @JsonSubTypes.Type(value = ExecutedActionEvidence.class, name = "executed_action"),
  @JsonSubTypes.Type(value = PendingActionEvidence.class, name = "pending_action"),
  @JsonSubTypes.Type(value = UnknownActionEvidence.class, name = "unknown_action")
})
public sealed interface DeliveryEvidence
    permits AnswerEvidence,
        PublishedOutputEvidence,
        DraftOutputEvidence,
        SavedEditEvidence,
        PreparedEditEvidence,
        CreatedDocumentEvidence,
        PreparedDocumentEvidence,
        SavedCaptureEvidence,
        PreparedCaptureEvidence,
        ExecutedActionEvidence,
        PendingActionEvidence,
        UnknownActionEvidence {
  /**
   * 返回该证据所对应的交付项标识；答复或通用产物类证据可为空以匹配默认要求。
   *
   * @return 绑定的交付项标识，可为空
   */
  String deliveryId();
}
